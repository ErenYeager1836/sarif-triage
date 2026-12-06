import { severityFromLabels, ruleFromLabels } from './sarif';

export const SEVERITY_ORDER = { HIGH: 0, MEDIUM: 1, LOW: 2, INFO: 3, UNKNOWN: 4 };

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
    ageDays: Math.max(0, Math.floor((now - Date.parse(issue.fields.created)) / 86400000)) || 0,
  };
}

export const bySeverity = (a, b) => (SEVERITY_ORDER[a.severity] ?? 4) - (SEVERITY_ORDER[b.severity] ?? 4);
