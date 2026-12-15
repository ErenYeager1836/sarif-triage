import { createHash } from 'crypto';

// SARIF result levels mapped to the app's severity scale. SARIF 2.1.0 §3.27.10.
const LEVEL_SEVERITY = { error: 'HIGH', warning: 'MEDIUM', note: 'LOW', none: 'INFO' };

// Result kinds that describe a problem someone has to look at. "pass",
// "notApplicable" and "informational" results are not findings (SARIF §3.27.9).
const ACTIONABLE_KINDS = new Set(['fail', 'open', 'review']);

export const MAX_RESULTS = 5000;

const clean = (s, max) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const labelSafe = (s, max = 60) => String(s).replace(/[^A-Za-z0-9_.-]/g, '_').slice(0, max);
const sha12 = (s) => createHash('sha256').update(s).digest('hex').slice(0, 12);

/**
 * Map a GitHub-style "security-severity" score (a CVSS-like number stored in
 * rule.properties) to a severity. CodeQL and many other scanners set it; it is
 * a much better signal than the SARIF level, which is "error" for nearly
 * everything security-related. Thresholds match GitHub code scanning.
 */
export function severityFromScore(score) {
  const n = Number.parseFloat(score);
  if (!Number.isFinite(n) || n <= 0) return null;
  if (n >= 9) return 'CRITICAL';
  if (n >= 7) return 'HIGH';
  if (n >= 4) return 'MEDIUM';
  return 'LOW';
}

/**
 * All rule descriptors of a run, keyed so a result can find its rule however
 * it points at it. CodeQL, for example, keeps its rules in tool.extensions[]
 * (query packs), not in tool.driver.rules.
 */
function ruleIndex(run) {
  const components = [run?.tool?.driver, ...(run?.tool?.extensions ?? [])];
  const byId = new Map();
  const byPos = new Map(); // `${componentIndex}:${ruleIndex}` -> rule
  components.forEach((comp, ci) => {
    (comp?.rules ?? []).forEach((r, ri) => {
      byPos.set(`${ci}:${ri}`, r);
      // The driver's rules win on an id clash; extensions are only a fallback.
      if (r?.id && !byId.has(r.id)) byId.set(r.id, r);
    });
  });
  return { byId, byPos };
}

function findRule(res, rules) {
  // result.rule.toolComponent.index is an index into tool.extensions, so the
  // driver is component 0 and extension i is component i + 1.
  const ext = res.rule?.toolComponent?.index;
  const comp = Number.isInteger(ext) ? ext + 1 : 0;
  const idx = Number.isInteger(res.rule?.index) ? res.rule.index : res.ruleIndex;
  if (Number.isInteger(idx) && rules.byPos.has(`${comp}:${idx}`)) return rules.byPos.get(`${comp}:${idx}`);
  const id = res.ruleId ?? res.rule?.id;
  return id ? rules.byId.get(id) ?? rules.byId.get(id.split('/')[0]) : undefined;
}

/**
 * Render a SARIF message: plain text, or a message string looked up in the
 * rule by id, with {0}, {1}... placeholders replaced by message.arguments.
 * "{{" and "}}" are literal braces (SARIF §3.11.5).
 */
export function formatMessage(message, rule) {
  if (!message) return '';
  const template = message.text ?? rule?.messageStrings?.[message.id]?.text ?? message.markdown ?? '';
  const args = Array.isArray(message.arguments) ? message.arguments : [];
  return template.replace(/\{\{|\}\}|\{(\d+)\}/g, (m, n) => {
    if (m === '{{') return '{';
    if (m === '}}') return '}';
    return Number(n) < args.length ? String(args[Number(n)]) : m;
  });
}

function artifactUri(loc, run) {
  const al = loc?.artifactLocation;
  let uri = al?.uri;
  if (uri == null && Number.isInteger(al?.index)) uri = run?.artifacts?.[al.index]?.location?.uri;
  if (!uri) return 'unknown-file';
  uri = uri.replace(/^file:\/\//, '');
  try {
    uri = decodeURIComponent(uri);
  } catch {
    // Keep the raw value if it is not valid percent-encoding.
  }
  return uri.replace(/^\.\//, '');
}

/**
 * Stable identity of a result. When the scanner supplies fingerprints (CodeQL's
 * primaryLocationLineHash, Semgrep's matchBasedId...) we trust them: they are
 * built to survive unrelated edits. Otherwise we fall back to tool + rule +
 * file + message, which survives line shifts but not message rewording.
 */
function identity(tool, ruleId, uri, res, message) {
  const fps = res.fingerprints && Object.keys(res.fingerprints).length ? res.fingerprints : res.partialFingerprints;
  if (fps && Object.keys(fps).length) {
    const sorted = Object.keys(fps).sort().map((k) => `${k}=${fps[k]}`).join(',');
    return `${tool}|${ruleId}|${uri}|fp:${sorted}`;
  }
  return `${tool}|${ruleId}|${uri}|${message}`;
}

/** Parse SARIF 2.1.0 text into a flat list of findings. Throws on invalid input. */
export function parseSarif(text) {
  let doc;
  try {
    doc = JSON.parse(text);
  } catch {
    throw new Error('That is not valid JSON. Paste the contents of a .sarif file.');
  }
  if (!doc || !Array.isArray(doc.runs)) {
    throw new Error('No "runs" array found. This does not look like a SARIF 2.1.0 file.');
  }
  const findings = [];
  const seen = new Map();
  const legacySeen = new Map();
  let skipped = 0;
  for (const run of doc.runs) {
    const tool = run?.tool?.driver?.name ?? 'unknown-tool';
    const rules = ruleIndex(run);
    // Version 1.0 looked rules up in the driver only. Keep that lookup for the
    // legacy fingerprint so issues imported by 1.0 are still recognised.
    const driverRules = new Map((run?.tool?.driver?.rules ?? []).map((r) => [r.id, r]));
    for (const res of run?.results ?? []) {
      if (!res || typeof res !== 'object') continue;
      const ruleId = res.ruleId ?? res.rule?.id ?? 'unknown-rule';
      const rule = findRule(res, rules);
      const loc = res.locations?.[0]?.physicalLocation;
      const uri = artifactUri(loc, run);

      // The legacy (1.0) fingerprint counts every unsuppressed result, so it
      // is computed before the newer kind/baseline filters.
      const suppressed = Array.isArray(res.suppressions) && res.suppressions.some((s) => s?.status !== 'rejected');
      let legacyFingerprint = null;
      if (!(Array.isArray(res.suppressions) && res.suppressions.length > 0)) {
        const legacyRule = driverRules.get(ruleId);
        const legacyMsg = clean(res.message?.text ?? legacyRule?.shortDescription?.text ?? ruleId, 600);
        const legacyUri = loc?.artifactLocation?.uri ?? 'unknown-file';
        const lb = `${tool}|${ruleId}|${legacyUri}|${legacyMsg}`;
        const ln = legacySeen.get(lb) ?? 0;
        legacySeen.set(lb, ln + 1);
        legacyFingerprint = sha12(`${lb}|${ln}`);
      }

      // A suppression whose status is "rejected" means the suppression was
      // refused, so the result still counts (SARIF §3.35.3).
      const kind = res.kind ?? 'fail';
      if (suppressed || !ACTIONABLE_KINDS.has(kind) || res.baselineState === 'absent') {
        skipped += 1;
        continue;
      }
      if (findings.length >= MAX_RESULTS) {
        throw new Error(`This file has more than ${MAX_RESULTS} results. Split the scan or filter it before importing.`);
      }

      const level = String(res.level ?? rule?.defaultConfiguration?.level ?? 'warning').toLowerCase();
      const line = loc?.region?.startLine ?? 0;
      const message = clean(formatMessage(res.message, rule) || rule?.shortDescription?.text || ruleId, 600);
      const score = rule?.properties?.['security-severity'] ?? res.properties?.['security-severity'];
      const severity = severityFromScore(score) ?? LEVEL_SEVERITY[level] ?? 'MEDIUM';

      const base = identity(tool, ruleId, uri, res, message);
      const n = seen.get(base) ?? 0;
      seen.set(base, n + 1);
      findings.push({
        tool, ruleId, level, severity, uri, line, message,
        fingerprint: sha12(`${base}|${n}`),
        legacyFingerprint,
        help: clean(rule?.help?.text ?? rule?.fullDescription?.text ?? '', 800),
      });
    }
  }
  Object.defineProperty(findings, 'skipped', { value: skipped, enumerable: false });
  return findings;
}

const para = (text) => ({ type: 'paragraph', content: [{ type: 'text', text }] });

/** Build the Jira issue "fields" object for a finding. */
export function toIssueFields(f, projectKey, issueType = 'Task') {
  const where = f.line ? `${f.uri}:${f.line}` : f.uri;
  const content = [
    para(`Severity: ${f.severity} (SARIF level: ${f.level})`),
    para(`Rule: ${f.ruleId}`),
    para(`Location: ${where}`),
    para(`Scanner: ${f.tool}`),
    para(`Finding: ${f.message}`),
  ];
  if (f.help) content.push(para(`Guidance: ${f.help}`));
  return {
    project: { key: projectKey },
    issuetype: { name: issueType },
    summary: clean(`[${f.severity}] ${f.ruleId}: ${f.message}`, 250),
    description: { type: 'doc', version: 1, content },
    labels: [
      'sarif-triage',
      `sarif-fp-${f.fingerprint}`,
      `sev-${f.severity.toLowerCase()}`,
      `rule-${labelSafe(f.ruleId)}`,
    ],
  };
}

export function severityFromLabels(labels = []) {
  const l = labels.find((x) => x.startsWith('sev-'));
  return l ? l.slice(4).toUpperCase() : 'UNKNOWN';
}
export function ruleFromLabels(labels = []) {
  const l = labels.find((x) => x.startsWith('rule-'));
  return l ? l.slice(5) : 'unknown';
}
