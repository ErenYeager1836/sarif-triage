import Resolver from '@forge/resolver';
import { parseSarif, toIssueFields } from './sarif';
import { blockingPairs } from './graph';
import { toFinding, bySeverity } from './findings';
import { bulkCreate, existingFingerprints, listOpenFindings, PROJECT_KEY_RE } from './jira';

const BATCH = 50; // Jira bulk-create limit

const resolver = new Resolver();

resolver.define('importSarif', async ({ payload }) => {
  const { projectKey, sarifText, issueType } = payload ?? {};
  if (!PROJECT_KEY_RE.test(projectKey ?? '')) throw new Error('Enter a valid Jira project key, for example SCRUM.');
  const findings = parseSarif(sarifText ?? '');
  const existing = await existingFingerprints(projectKey);
  const fresh = findings.filter((f) => !existing.has(f.fingerprint));
  const batch = fresh.slice(0, BATCH);
  const { issues, errors } = await bulkCreate(
    batch.map((f) => ({ fields: toIssueFields(f, projectKey, issueType || 'Task') })),
  );
  return {
    total: findings.length,
    duplicates: findings.length - fresh.length,
    created: issues.length,
    remaining: fresh.length - batch.length,
    keys: issues.map((i) => i.key),
    errors: errors.slice(0, 3).map((e) => JSON.stringify(e.elementErrors ?? e).slice(0, 200)),
  };
});

resolver.define('listFindings', async ({ payload }) => {
  const key = payload?.projectKey;
  if (key && !PROJECT_KEY_RE.test(key)) throw new Error('Invalid project key.');
  const [issues, graph] = await Promise.all([listOpenFindings(key), blockingPairs()]);
  return issues.map((i) => toFinding(i, graph.pairs)).sort(bySeverity);
});

export const handler = resolver.getDefinitions();
