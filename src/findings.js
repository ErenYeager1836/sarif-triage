import { severityFromLabels, ruleFromLabels } from './sarif.js';

export const SEVERITY_ORDER = { CRITICAL: 0, HIGH: 1, MEDIUM: 2, LOW: 3, INFO: 4, UNKNOWN: 5 };
const rank = (s) => SEVERITY_ORDER[s] ?? SEVERITY_ORDER.UNKNOWN;

// Flatten an Atlassian Document Format description into plain text lines.
function adfLines(node, out = []) {
  if (!node) return out;
  if (node.type === 'paragraph') {
    out.push((node.content ?? []).map((c) => c.text ?? '').join(''));
  } else {
    for (const c of node.content ?? []) adfLines(c, out);
  }
  return out;
}

function field(lines, name) {
  const prefix = `${name}: `;
  const l = lines.find((x) => x.startsWith(prefix));
  return l ? l.slice(prefix.length) : '';
}

/** Turn a Jira issue created by this app into a flat finding object. */
export function toFinding(issue, pairs = [], now = Date.now()) {
  const lines = adfLines(issue.fields.description);
  const location = field(lines, 'Location');
  const m = location.match(/^(.*?)(?::(\d+))?$/);
  const created = Date.parse(issue.fields.created);
  return {
    key: issue.key,
    summary: issue.fields.summary,
    status: issue.fields.status?.name ?? '',
    severity: severityFromLabels(issue.fields.labels),
    rule: ruleFromLabels(issue.fields.labels),
    file: m?.[1] || 'unknown-file',
    line: m?.[2] ? Number(m[2]) : null,
    guidance: field(lines, 'Guidance'),
    blocks: pairs.filter((p) => p.blocker === issue.key).map((p) => p.blocked),
    blockedBy: pairs.filter((p) => p.blocked === issue.key).map((p) => p.blocker),
    ageDays: Number.isFinite(created) ? Math.max(0, Math.floor((now - created) / 86400000)) : 0,
  };
}

export const bySeverity = (a, b) => rank(a.severity) - rank(b.severity);

/**
 * Fix-first order: severity, then findings that block other work, then the
 * oldest, then issue key so the order is deterministic.
 */
export const byPriority = (a, b) =>
  bySeverity(a, b) ||
  (b.blocks?.length ?? 0) - (a.blocks?.length ?? 0) ||
  (b.ageDays ?? 0) - (a.ageDays ?? 0) ||
  String(a.key).localeCompare(String(b.key), 'en', { numeric: true });

/** Files with more than one finding, most findings first. */
export function fileHotspots(findings) {
  const perFile = new Map();
  for (const f of findings) perFile.set(f.file, (perFile.get(f.file) ?? 0) + 1);
  return [...perFile.entries()]
    .filter(([, n]) => n > 1)
    .map(([file, n]) => ({ file, findings: n }))
    .sort((a, b) => b.findings - a.findings || a.file.localeCompare(b.file));
}
