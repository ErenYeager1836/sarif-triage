import Resolver from '@forge/resolver';
import { parseSarif, toIssueFields } from './sarif.js';
import { blockingPairs } from './graph.js';
import { toFinding, byPriority } from './findings.js';
import { bulkCreate, existingFingerprints, listOpenFindings, PROJECT_KEY_RE } from './jira.js';

const BATCH = 50; // Jira bulk-create limit per request
// Forge resolvers time out at 25 s. Stop starting new batches after this many
// milliseconds and report the rest as "remaining"; the user clicks Import again.
const TIME_BUDGET_MS = 15000;

const resolver = new Resolver();

resolver.define('importSarif', async ({ payload }) => {
  const started = Date.now();
  const { projectKey, sarifText, issueType } = payload ?? {};
  if (!PROJECT_KEY_RE.test(projectKey ?? '')) throw new Error('Enter a valid Jira project key, for example SCRUM.');
  const findings = parseSarif(sarifText ?? '');
  const candidates = findings.flatMap((f) => [f.fingerprint, f.legacyFingerprint].filter(Boolean));
  const existing = await existingFingerprints(projectKey, candidates);
  const fresh = findings.filter((f) => !existing.has(f.fingerprint) && !existing.has(f.legacyFingerprint));

  const keys = [];
  const errors = [];
  let attempted = 0;
  while (attempted < fresh.length && Date.now() - started < TIME_BUDGET_MS) {
    const batch = fresh.slice(attempted, attempted + BATCH);
    attempted += batch.length;
    const res = await bulkCreate(batch.map((f) => ({ fields: toIssueFields(f, projectKey, issueType || 'Task') })));
    keys.push(...res.issues.map((i) => i.key));
    errors.push(...res.errors);
    // Every element failed: the same error would repeat for the rest (bad
    // issue type, missing permission). Stop instead of hammering Jira.
    if (res.issues.length === 0 && res.errors.length > 0) break;
  }

  return {
    total: findings.length,
    skipped: findings.skipped ?? 0,
    duplicates: findings.length - fresh.length,
    created: keys.length,
    failed: errors.length,
    remaining: fresh.length - attempted,
    keys,
    errors: errors.slice(0, 3).map((e) => JSON.stringify(e.elementErrors ?? e).slice(0, 200)),
  };
});

resolver.define('listFindings', async ({ payload }) => {
  const key = payload?.projectKey;
  if (key && !PROJECT_KEY_RE.test(key)) throw new Error('Invalid project key.');
  const [issues, graph] = await Promise.all([listOpenFindings(key), blockingPairs()]);
  return issues.map((i) => toFinding(i, graph.pairs)).sort(byPriority);
});

export const handler = resolver.getDefinitions();
