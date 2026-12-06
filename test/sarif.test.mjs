import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseSarif, toIssueFields, severityFromLabels, ruleFromLabels } from '../src/sarif.js';

const text = fs.readFileSync(new URL('../sample/sample.sarif.json', import.meta.url), 'utf8');

test('parses all sample findings with severities', () => {
  const f = parseSarif(text);
  assert.equal(f.length, 5);
  assert.deepEqual(f.map((x) => x.severity), ['HIGH', 'HIGH', 'HIGH', 'MEDIUM', 'LOW']);
});

test('fingerprints are unique, stable, and survive line shifts', () => {
  const a = parseSarif(text);
  assert.equal(new Set(a.map((x) => x.fingerprint)).size, 5);
  const shifted = JSON.parse(text);
  shifted.runs[0].results[2].locations[0].physicalLocation.region.startLine = 99;
  const b = parseSarif(JSON.stringify(shifted));
  assert.equal(a[2].fingerprint, b[2].fingerprint);
});

test('issue fields are valid shape and labels round-trip', () => {
  const f = parseSarif(text)[0];
  const fields = toIssueFields(f, 'SCRUM', 'Task');
  assert.equal(fields.project.key, 'SCRUM');
  assert.ok(fields.summary.length <= 255);
  assert.ok(fields.labels.every((l) => !/\s/.test(l)));
  assert.equal(severityFromLabels(fields.labels), 'HIGH');
  assert.equal(ruleFromLabels(fields.labels), 'PY-SQLI-001');
  assert.equal(fields.description.type, 'doc');
});

test('suppressed results are skipped', () => {
  const d = JSON.parse(text);
  d.runs[0].results[0].suppressions = [{ kind: 'inSource' }];
  assert.equal(parseSarif(JSON.stringify(d)).length, 4);
});

test('bad input gives friendly errors', () => {
  assert.throws(() => parseSarif('nope'), /not valid JSON/);
  assert.throws(() => parseSarif('{}'), /SARIF/);
});
