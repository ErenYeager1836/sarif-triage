import { createHash } from 'crypto';

const SEVERITY = { error: 'HIGH', warning: 'MEDIUM', note: 'LOW', none: 'INFO' };

const clean = (s, max) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const labelSafe = (s, max = 60) => String(s).replace(/[^A-Za-z0-9_.-]/g, '_').slice(0, max);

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
  for (const run of doc.runs) {
    const tool = run?.tool?.driver?.name ?? 'unknown-tool';
    const rules = new Map((run?.tool?.driver?.rules ?? []).map((r) => [r.id, r]));
    for (const res of run?.results ?? []) {
      if (Array.isArray(res.suppressions) && res.suppressions.length > 0) continue;
      const ruleId = res.ruleId ?? res.rule?.id ?? 'unknown-rule';
      const rule = rules.get(ruleId);
      const level = (res.level ?? rule?.defaultConfiguration?.level ?? 'warning').toLowerCase();
      const loc = res.locations?.[0]?.physicalLocation;
      const uri = loc?.artifactLocation?.uri ?? 'unknown-file';
      const line = loc?.region?.startLine ?? 0;
      const message = clean(res.message?.text ?? rule?.shortDescription?.text ?? ruleId, 600);
      const base = `${tool}|${ruleId}|${uri}|${message}`;
      const n = seen.get(base) ?? 0;
      seen.set(base, n + 1);
      const fp = createHash('sha256').update(`${base}|${n}`).digest('hex').slice(0, 12);
      findings.push({
        tool, ruleId, level, severity: SEVERITY[level] ?? 'MEDIUM',
        uri, line, message, fingerprint: fp,
        help: clean(rule?.help?.text ?? rule?.fullDescription?.text ?? '', 800),
      });
    }
  }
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
