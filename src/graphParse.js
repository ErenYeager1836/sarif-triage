// Pure helper: turns a customQuery result into [{ blocker, blocked }] key pairs.
export function parseBlocking(data) {
  const edges = data?.data?.customQuery?.edges ?? [];
  const pairs = [];
  for (const e of edges) {
    const cols = e?.node?.columns ?? [];
    const keyOf = (name) => cols.find((c) => c.key === name)?.value?.data?.key;
    const blocker = keyOf('source');
    const blocked = keyOf('target');
    if (blocker && blocked) pairs.push({ blocker, blocked });
  }
  return pairs;
}
