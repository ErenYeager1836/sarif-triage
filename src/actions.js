import { listOpenFindings } from './jira';
import { blockingPairs } from './graph';
import { toFinding, bySeverity } from './findings';

// Rovo action: returns the open SARIF-derived issues for the agent to reason over.
export async function listFindings() {
  const [issues, graph] = await Promise.all([listOpenFindings(), blockingPairs()]);
  const findings = issues.map((i) => toFinding(i, graph.pairs)).sort(bySeverity).slice(0, 100);

  const perFile = new Map();
  for (const f of findings) perFile.set(f.file, (perFile.get(f.file) ?? 0) + 1);
  const fileHotspots = [...perFile.entries()]
    .filter(([, n]) => n > 1)
    .map(([file, n]) => ({ file, findings: n }))
    .sort((a, b) => b.findings - a.findings);

  return { count: findings.length, teamworkGraph: graph.available ? 'connected' : graph.note, fileHotspots, findings };
}
