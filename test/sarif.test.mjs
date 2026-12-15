import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  parseSarif, toIssueFields, severityFromLabels, ruleFromLabels, formatMessage, severityFromScore, MAX_RESULTS,
} from '../src/sarif.js';

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
const text = read('../sample/sample.sarif.json');
const codeql = read('./fixtures/codeql-style.sarif.json');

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

test('fingerprints of plain SARIF are unchanged from version 1.0', () => {
  // Values produced by the 1.0 parser for sample/sample.sarif.json. If these
  // change, every existing install would re-import duplicates.
  const v1 = ['249616e728dd', '56a3a1d7ae49', 'd557c3c8b0e8', '41ab090074fb', '9db15046b25f'];
  const f = parseSarif(text);
  assert.deepEqual(f.map((x) => x.fingerprint), v1);
  assert.deepEqual(f.map((x) => x.legacyFingerprint), v1);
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
  const f = parseSarif(JSON.stringify(d));
  assert.equal(f.length, 4);
  assert.equal(f.skipped, 1);
});

test('bad input gives friendly errors', () => {
  assert.throws(() => parseSarif('nope'), /not valid JSON/);
  assert.throws(() => parseSarif('{}'), /SARIF/);
  assert.throws(() => parseSarif('null'), /SARIF/);
});

test('CodeQL-style: rules found in tool.extensions, security-severity used', () => {
  const f = parseSarif(codeql);
  const byRule = Object.fromEntries(f.map((x) => [x.ruleId, x]));
  assert.equal(byRule['py/sql-injection'].severity, 'HIGH'); // 8.8
  assert.equal(byRule['py/sql-injection'].help, 'Use parameterized queries.');
  assert.equal(byRule['py/code-injection'].severity, 'CRITICAL'); // 9.3
  assert.equal(byRule['py/unused-import'].severity, 'LOW'); // level note from defaultConfiguration
});

test('CodeQL-style: message strings, arguments and artifact index are resolved', () => {
  const f = parseSarif(codeql);
  const inj = f.find((x) => x.ruleId === 'py/code-injection');
  assert.equal(inj.message, 'This code execution depends on a user-provided value from request.args.');
  assert.equal(inj.uri, 'app/views.py');
  assert.equal(inj.line, 40);
  const sqli = f.find((x) => x.uri === 'app/my db.py');
  assert.ok(sqli, 'percent-encoded, ./-prefixed URIs are normalised');
});

test('pass, absent and accepted-suppression results are skipped; rejected suppressions are kept', () => {
  const f = parseSarif(codeql);
  assert.equal(f.length, 4);
  assert.equal(f.skipped, 3);
  assert.ok(f.some((x) => x.uri === 'app/admin.py' && x.line === 3));
  assert.ok(!f.some((x) => x.uri === 'app/old.py'));
});

test('scanner fingerprints make identity survive message rewording', () => {
  const a = parseSarif(codeql);
  const d = JSON.parse(codeql);
  d.runs[0].results[0].message.text = 'Reworded by a newer CodeQL release.';
  d.runs[0].results[0].locations[0].physicalLocation.region.startLine = 300;
  const b = parseSarif(JSON.stringify(d));
  assert.equal(a[0].fingerprint, b[0].fingerprint);
});

test('formatMessage handles placeholders, escaped braces and missing arguments', () => {
  assert.equal(formatMessage({ text: 'a {0} b {1}', arguments: ['x', 'y'] }), 'a x b y');
  assert.equal(formatMessage({ text: '{{literal}} {0}', arguments: ['v'] }), '{literal} v');
  assert.equal(formatMessage({ text: 'keep {3}', arguments: [] }), 'keep {3}');
  assert.equal(formatMessage({ id: 'm' }, { messageStrings: { m: { text: 'from rule' } } }), 'from rule');
  assert.equal(formatMessage(undefined), '');
});

test('severityFromScore uses GitHub thresholds', () => {
  assert.equal(severityFromScore('9.0'), 'CRITICAL');
  assert.equal(severityFromScore(7), 'HIGH');
  assert.equal(severityFromScore('6.9'), 'MEDIUM');
  assert.equal(severityFromScore('0.1'), 'LOW');
  assert.equal(severityFromScore('0'), null);
  assert.equal(severityFromScore('n/a'), null);
  assert.equal(severityFromScore(undefined), null);
});

test('oversized files are refused with a clear message', () => {
  const results = Array.from({ length: MAX_RESULTS + 1 }, (_, i) => ({ ruleId: 'R', message: { text: `m${i}` } }));
  const doc = JSON.stringify({ version: '2.1.0', runs: [{ tool: { driver: { name: 't' } }, results }] });
  assert.throws(() => parseSarif(doc), /more than 5000 results/);
});
