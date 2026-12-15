// Pure JQL builders. Kept apart from jira.js so they can be unit tested
// without the Forge runtime.

export const PROJECT_KEY_RE = /^[A-Za-z][A-Za-z0-9_]{1,19}$/;
const FINGERPRINT_RE = /^[0-9a-f]{12}$/;

// Jira caps a JQL query at a few thousand characters; 100 labels of
// "sarif-fp-xxxxxxxxxxxx" stay comfortably below that.
export const LABELS_PER_QUERY = 100;

/**
 * JQL queries that find existing issues carrying any of the given fingerprint
 * labels. Asking only for the fingerprints in the file (instead of listing
 * every finding in the project) keeps deduplication exact however many
 * findings the project already holds.
 */
export function fingerprintQueries(projectKey, fingerprints) {
  if (!PROJECT_KEY_RE.test(projectKey ?? '')) throw new Error('Invalid project key.');
  const unique = [...new Set(fingerprints)].filter((f) => FINGERPRINT_RE.test(f));
  const queries = [];
  for (let i = 0; i < unique.length; i += LABELS_PER_QUERY) {
    const labels = unique.slice(i, i + LABELS_PER_QUERY).map((f) => `"sarif-fp-${f}"`).join(', ');
    queries.push(`project = "${projectKey}" AND labels in (${labels})`);
  }
  return queries;
}

export function openFindingsQuery(projectKey) {
  if (projectKey && !PROJECT_KEY_RE.test(projectKey)) throw new Error('Invalid project key.');
  const scope = projectKey ? `project = "${projectKey}" AND ` : '';
  return `${scope}labels = "sarif-triage" AND statusCategory != Done ORDER BY created DESC`;
}
