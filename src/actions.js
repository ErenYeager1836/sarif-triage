import { listOpenFindings } from './jira.js';
import { blockingPairs } from './graph.js';
import { toFinding, byPriority, fileHotspots } from './findings.js';

export const MAX_ACTION_FINDINGS = 100;

// Rovo action: returns the open SARIF-derived issues for the agent to reason over.
export async function listFindings() {
  const [issues, graph] = await Promise.all([listOpenFindings(), blockingPairs()]);
  const all = issues.map((i) => toFinding(i, graph.pairs)).sort(byPriority);
  const findings = all.slice(0, MAX_ACTION_FINDINGS);
  return {
    count: findings.length,
    totalOpen: all.length,
    truncated: all.length > findings.length,
    teamworkGraph: graph.available ? 'connected' : graph.note,
    // Hotspots are counted over every open finding, not only the ones returned.
    fileHotspots: fileHotspots(all),
    findings,
  };
}
