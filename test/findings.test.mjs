import test from 'node:test';
import assert from 'node:assert/strict';
import { toFinding, byPriority, fileHotspots } from '../src/findings.js';
import { parseBlocking } from '../src/graphParse.js';
import { fingerprintQueries, openFindingsQuery, LABELS_PER_QUERY } from '../src/jql.js';
import { parseSarif, toIssueFields } from '../src/sarif.js';

const DAY = 86400000;

function issueFrom(fields, key, createdDaysAgo, now) {
  return {
    key,
    fields: { ...fields, status: { name: 'To Do' }, created: new Date(now - createdDaysAgo * DAY).toISOString() },
  };
}

test('toFinding round-trips what toIssueFields wrote', () => {
  const now = Date.UTC(2026, 0, 31);
  const [f] = parseSarif(JSON.stringify({
    version: '2.1.0',
    runs: [{ tool: { driver: { name: 't', rules: [{ id: 'R1', help: { text: 'fix it' } }] } },
      results: [{ ruleId: 'R1', level: 'error', message: { text: 'bad' },
        locations: [{ physicalLocation: { artifactLocation: { uri: 'src/a:b.js' }, region: { startLine: 7 } } }] }] }],
  }));
  const issue = issueFrom(toIssueFields(f, 'SEC'), 'SEC-1', 3, now);
  const out = toFinding(issue, [{ blocker: 'SEC-1', blocked: 'APP-9' }], now);
  assert.equal(out.severity, 'HIGH');
  assert.equal(out.rule, 'R1');
  assert.equal(out.file, 'src/a:b.js', 'a colon inside the path is kept');
  assert.equal(out.line, 7);
  assert.equal(out.guidance, 'fix it');
  assert.deepEqual(out.blocks, ['APP-9']);
  assert.equal(out.ageDays, 3);
});

test('toFinding tolerates a missing description and bad dates', () => {
  const out = toFinding({ key: 'X-1', fields: { summary: 's', labels: [], created: 'garbage' } });
  assert.equal(out.file, 'unknown-file');
  assert.equal(out.line, null);
  assert.equal(out.severity, 'UNKNOWN');
  assert.equal(out.ageDays, 0);
});

test('byPriority: severity, then blocking, then age, then key', () => {
  const list = [
    { key: 'A-10', severity: 'HIGH', blocks: [], ageDays: 1 },
    { key: 'A-2', severity: 'HIGH', blocks: [], ageDays: 1 },
    { key: 'A-3', severity: 'MEDIUM', blocks: ['B-1', 'B-2'], ageDays: 90 },
    { key: 'A-4', severity: 'HIGH', blocks: ['B-1'], ageDays: 0 },
    { key: 'A-5', severity: 'HIGH', blocks: [], ageDays: 30 },
    { key: 'A-6', severity: 'CRITICAL', blocks: [], ageDays: 0 },
    { key: 'A-7', severity: 'UNKNOWN', blocks: [], ageDays: 0 },
  ];
  assert.deepEqual(list.sort(byPriority).map((f) => f.key), ['A-6', 'A-4', 'A-5', 'A-2', 'A-10', 'A-3', 'A-7']);
});

test('fileHotspots counts only files with more than one finding', () => {
  const hs = fileHotspots([{ file: 'b' }, { file: 'a' }, { file: 'b' }, { file: 'a' }, { file: 'a' }, { file: 'c' }]);
  assert.deepEqual(hs, [{ file: 'a', findings: 3 }, { file: 'b', findings: 2 }]);
});

test('parseBlocking keeps only complete pairs', () => {
  const col = (key, k) => ({ key, value: { data: { key: k } } });
  const body = { data: { customQuery: { edges: [
    { node: { columns: [col('source', 'A-1'), col('target', 'A-2')] } },
    { node: { columns: [col('source', 'A-3')] } },
    { node: null },
  ] } } };
  assert.deepEqual(parseBlocking(body), [{ blocker: 'A-1', blocked: 'A-2' }]);
  assert.deepEqual(parseBlocking(undefined), []);
});

test('fingerprintQueries chunks, deduplicates and drops anything that is not a fingerprint', () => {
  const fps = Array.from({ length: LABELS_PER_QUERY + 5 }, (_, i) => i.toString(16).padStart(12, '0'));
  const qs = fingerprintQueries('SEC', [...fps, fps[0], 'x" OR project = OTHER', null]);
  assert.equal(qs.length, 2);
  assert.match(qs[0], /^project = "SEC" AND labels in \("sarif-fp-000000000000", /);
  assert.equal((qs[1].match(/sarif-fp-/g) ?? []).length, 5);
  assert.ok(qs.every((q) => !q.includes('OTHER')));
  assert.deepEqual(fingerprintQueries('SEC', []), []);
  assert.throws(() => fingerprintQueries('SEC" OR 1=1', fps), /Invalid project key/);
});

test('openFindingsQuery scopes by project only when given one', () => {
  assert.equal(openFindingsQuery(), 'labels = "sarif-triage" AND statusCategory != Done ORDER BY created DESC');
  assert.match(openFindingsQuery('SEC'), /^project = "SEC" AND /);
  assert.throws(() => openFindingsQuery('bad key'), /Invalid/);
});
