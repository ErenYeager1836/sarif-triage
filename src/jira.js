import api, { route } from '@forge/api';

const JSON_HEADERS = { 'Content-Type': 'application/json', Accept: 'application/json' };
export const PROJECT_KEY_RE = /^[A-Za-z][A-Za-z0-9_]{1,19}$/;

async function check(res, what) {
  if (!res.ok) throw new Error(`${what} failed (${res.status}): ${(await res.text()).slice(0, 300)}`);
  return res.json();
}

export async function searchIssues(jql, fields, max = 100) {
  const out = [];
  let token;
  do {
    const res = await api.asUser().requestJira(route`/rest/api/3/search/jql`, {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({ jql, fields, maxResults: 100, ...(token ? { nextPageToken: token } : {}) }),
    });
    const data = await check(res, 'Jira search');
    out.push(...(data.issues ?? []));
    token = data.nextPageToken;
  } while (token && out.length < max);
  return out.slice(0, max);
}

export async function bulkCreate(issueUpdates) {
  if (issueUpdates.length === 0) return { issues: [], errors: [] };
  const res = await api.asUser().requestJira(route`/rest/api/3/issue/bulk`, {
    method: 'POST',
    headers: JSON_HEADERS,
    body: JSON.stringify({ issueUpdates }),
  });
  // Jira returns 201 on success and 400 with per-issue "errors" on partial failure.
  const data = await res.json().catch(() => ({}));
  if (!res.ok && !data.errors && !data.issues) {
    throw new Error(`Jira bulk create failed (${res.status})`);
  }
  return { issues: data.issues ?? [], errors: data.errors ?? [] };
}

export async function existingFingerprints(projectKey) {
  const issues = await searchIssues(`project = "${projectKey}" AND labels = "sarif-triage"`, ['labels'], 2000);
  const set = new Set();
  for (const i of issues) {
    for (const l of i.fields?.labels ?? []) if (l.startsWith('sarif-fp-')) set.add(l.slice(9));
  }
  return set;
}

export async function listOpenFindings(projectKey) {
  const scope = projectKey ? `project = "${projectKey}" AND ` : '';
  return searchIssues(
    `${scope}labels = "sarif-triage" AND statusCategory != Done ORDER BY created DESC`,
    ['summary', 'status', 'labels', 'description', 'created'],
    200,
  );
}
