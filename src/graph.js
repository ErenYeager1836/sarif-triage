import api from '@forge/api';
import { parseBlocking } from './graphParse.js';

// Persisted Cypher query "findings-blocking", registered in the Teamwork Graph
// Query Builder against this app. $me (the calling user) is supplied by the graph.
const BLOCKING_QUERY_KEY = 'ead6e96d-e36f-418d-994f-50818cd55d6a';

const QUERY = `
query sarif_blocking($queryKey: String!, $queryParams: CypherRequestParams) {
  customQuery(queryKey: $queryKey, queryParams: $queryParams, first: 25) {
    edges { node { columns { key value {
      __typename
      ... on CypherQueryResultNode { id data { __typename ... on JiraWorkItem { key summary } } }
    } } } }
  }
}`;

/** Returns { available, pairs, note }. Never throws: the agent must work without the graph. */
export async function blockingPairs() {
  try {
    const res = await api.asUser().requestTeamworkGraph(QUERY, {
      queryKey: BLOCKING_QUERY_KEY,
      queryParams: {},
    });
    const body = await res.json();
    if (body?.errors?.length) {
      console.error('Teamwork Graph errors:', JSON.stringify(body.errors).slice(0, 500));
      return { available: false, pairs: [], note: 'Teamwork Graph returned an error.' };
    }
    return { available: true, pairs: parseBlocking(body), note: '' };
  } catch (e) {
    console.error('Teamwork Graph call failed:', String(e?.message ?? e).slice(0, 300));
    return { available: false, pairs: [], note: 'Teamwork Graph is not reachable.' };
  }
}
