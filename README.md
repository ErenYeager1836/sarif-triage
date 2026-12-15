# SARIF Triage for Jira

[![CI](https://github.com/ErenYeager1836/sarif-triage/actions/workflows/ci.yml/badge.svg)](https://github.com/ErenYeager1836/sarif-triage/actions/workflows/ci.yml)

Turn any **SARIF 2.1.0** scan into deduplicated, severity-labelled Jira work items — then let a **Rovo agent** tell your team **what to fix first**, using context from Jira and the **Teamwork Graph**.

Built for **Atlassian Codegeist 2026** — *Build with context. Ship with confidence.*

**Demo video:** [youtu.be/-5c5iEs-mws](https://youtu.be/-5c5iEs-mws) · **Devpost submission:** [devpost.com/software/sarif-triage-for-jira](https://devpost.com/software/sarif-triage-for-jira)

![SARIF Triage findings page with Teamwork Graph blocking links and the Rovo Triage Agent answering what to fix first](docs/screenshots/rovo-agent.png)

## Why this exists

Static analysis tools (Semgrep, CodeQL, Bandit, and others) already find real security bugs. The slow part is everything after the scan: copying findings into Jira, deduplicating re-scans, and deciding what to fix first. That decision needs context that is not in the SARIF file — which file is a hotspot, how old a finding is, and which work item it is blocking.

SARIF Triage turns a scan into a working Jira backlog in seconds, then puts a Rovo agent on top of it that ranks open findings by severity and exploitability, points out hotspots, and calls out likely false positives.

## What it does

1. **Imports real-world SARIF 2.1.0** — paste a `.sarif` file from CodeQL, Semgrep, Bandit, or any SARIF-compatible scanner. Each actionable result becomes a Jira issue with severity, rule id, file and line, scanner, finding text, and fix guidance (when the SARIF rule provides it). The parser handles what scanners actually emit: rules shipped in `tool.extensions` (CodeQL), `security-severity` scores mapped to CRITICAL / HIGH / MEDIUM / LOW, templated `message.id` + `arguments`, `artifactLocation.index`, percent-encoded and `./`-prefixed URIs, and passing, baseline-absent or accepted-suppression results (skipped; rejected suppressions are kept).
2. **Deduplicates exactly** — every issue carries a stable fingerprint label (`sarif-fp-…`, 12 hex characters). Re-importing the same scan creates nothing new, in a project of any size. Before creating anything, the resolver asks Jira only for the fingerprints present in the file (`labels in (…)`, 100 per query) across every status, so closed findings are never recreated. Scanner fingerprints (`fingerprints` / `partialFingerprints`, such as CodeQL's `primaryLocationLineHash` or Semgrep's match ids) are preferred when present, so findings survive line shifts and message rewording. Plain SARIF keeps the 1.0 fingerprints so existing installs do not re-import duplicates.
3. **Shows one global findings view** — a Jira global page lists every open finding across projects in fix-first order, with summary badges (critical / high / medium / low / blocking) and a link to each issue.
4. **Triages with a Rovo agent** — the **SARIF Triage Agent** calls the app's `list-sarif-findings` action first, then gives an ordered fix list with a reason and effort estimate (S/M/L), groups findings by rule and file, highlights per-file hotspots, and flags findings that look like likely false positives (with how to verify them).
5. **Uses Teamwork Graph context** — the app executes a persisted Cypher query against the Teamwork Graph to read `blocks` relationships between findings. Findings that block other work are surfaced in the findings table and ranked earlier by the agent.
6. **Exposes an MCP tool** — the same `list-sarif-findings` action is exposed through a `rovo:mcp` module, so custom agents in Rovo Studio and MCP-compatible clients can reuse the triage data.

| Findings page | Re-import dedupe |
|---|---|
| ![Findings table showing blocking relationships](docs/screenshots/findings.png) | ![Re-importing the same scan creates zero new issues](docs/screenshots/import-dedupe.png) |

## How it works

```mermaid
flowchart LR
  S[SARIF 2.1.0 scan<br/>Semgrep, CodeQL, Bandit, ...] -->|paste| UI[Jira global page<br/>Forge UI Kit]
  UI -->|importSarif| R[Forge resolver<br/>parse, fingerprint, batch]
  R -->|fingerprint labels in JQL| J[(Jira issues<br/>label: sarif-triage)]
  R -->|bulk create, 50 per call| J
  J -->|open findings JQL| F[listFindings / list-sarif-findings]
  G[(Teamwork Graph<br/>persisted Cypher query)] -->|source blocks target| F
  F --> UI
  F --> A[Rovo agent &amp; MCP tool]
```

### Modules

| Module | Key | Purpose |
|---|---|---|
| `jira:globalPage` | `sarif-triage-page` | Findings table and SARIF import tab (UI Kit, native render) |
| `rovo:agent` | `sarif-triage-agent` | SARIF Triage Agent with conversation starters and the `list-sarif-findings` action |
| `action` | `list-sarif-findings` | Read-only (`GET`) action returning open findings in fix-first order, with file hotspots, `totalOpen` / `truncated` and blocking relationships |
| `rovo:mcp` | `sarif-triage-mcp` | Exposes `list-sarif-findings` as an MCP tool |

### Source layout

| File | What it does |
|---|---|
| `src/sarif.js` | Pure SARIF 2.1.0 parser, fingerprinting and Jira field builder |
| `src/jql.js` | Pure JQL builders for fingerprint lookup and open-findings search |
| `src/jira.js` | Jira REST helpers: JQL search, existing fingerprint lookup, bulk create |
| `src/graph.js` / `src/graphParse.js` | Teamwork Graph persisted-query call and pure result parser |
| `src/findings.js` | Flattens Jira issues into finding objects; fix-first ordering and file hotspots |
| `src/index.js` | Resolver handlers for import (15 s batching budget) and findings list |
| `src/actions.js` | Rovo action / MCP tool handler |
| `src/frontend/index.jsx` | Global page UI (Findings and Import tabs) |
| `test/` | 20 unit tests and a CodeQL-style fixture; `npm run coverage` enforces 90% line coverage on the pure modules |

More detail on parsing rules, fingerprint compatibility and deliberate limits: [docs/DESIGN.md](docs/DESIGN.md).

## Permissions

- `read:jira-work`, `write:jira-work` — search Jira issues created by the app and bulk-create new ones as the signed-in user.
- `read:graph:issue:jira`, `read:graph:user:atlassian` — read issue relationships from the Teamwork Graph for the signed-in user.

The app makes **no external network requests**, has no database or storage of its own, and sends no data outside Atlassian. See [PRIVACY.md](PRIVACY.md) and [TERMS.md](TERMS.md).

## Try it

1. Install the app on a Jira Cloud site using the installation link in the Devpost submission (you need to be a site admin). Rovo features need a site where Rovo is available.
2. In Jira, open **Apps → SARIF Triage**. Enter your Jira project key (for example `SCRUM` or `DESIGN`), open **Import a scan**, and click **Load sample scan**.
3. Click **Import findings**. Five findings are created as deduplicated issues; open **Findings** to see them sorted by severity.
4. Click **Import findings** again with the same sample: the result is **0 created, 5 already existed**.
5. Open **Rovo chat** (or **Ask Rovo** on the findings page), choose **SARIF Triage Agent**, and ask: *"Triage my open SARIF findings. What should I fix first?"*
6. Optional: add a Jira **Blocks** link between two findings (for example `DESIGN-8 blocks DESIGN-10`). Refresh **Findings** to see **blocks / blocked by** in the Blocking column, then ask the agent again — it will mention the blocked key.

![Agent explaining which finding is likely a false positive and how to verify it](docs/screenshots/rovo-false-positives.png)

## Teamwork Graph query

The blocking relationships come from a persisted Cypher query named `findings-blocking`, registered once against this app in the Teamwork Graph Query Builder (or via its REST endpoint — `forge deploy` does not register it). The query key is `ead6e96d-e36f-418d-994f-50818cd55d6a`.

```cypher
MATCH (user:AtlassianUser {ari: $me})-[:atlassian_user_created_jira_work_item]->(a:JiraWorkItem)-[r:jira_work_item_blocks_jira_work_item]->(b:JiraWorkItem)
RETURN a AS source, b AS target
```

`$me` is supplied automatically by the graph for the signed-in user. If the query is not registered or the graph is unavailable, the app and agent still work: the Blocking column shows `none` and the action reports `teamworkGraph` as unavailable.

## Develop

```bash
npm install
npm test          # 20 unit tests (node --test)
npm run lint      # ESLint
npm run coverage  # unit tests + 90% line coverage gate on pure modules
forge lint
forge deploy      # add -e production for the production environment
forge install --site <your-site>.atlassian.net --product Jira
```

CI runs lint, the coverage-gated tests and an esbuild bundle check for the resolver, action and UI entries.

`forge deploy` does not register the Teamwork Graph query. Register it once in the Teamwork Graph Query Builder against this app before relying on blocking context.

## Notes and limits

- One import click creates issues in batches of 50 while the resolver's 15-second time budget allows (Forge resolvers time out at 25 s). If new findings remain, the UI reports how many are waiting; click **Import findings** again to continue. Deduplication makes the retry safe.
- The agent and MCP tool are **read-only**: they inspect open findings and never change Jira issues.
- Findings are Jira issues labelled `sarif-triage`, so normal Jira permissions, workflows and JQL apply.
- Rovo agent and MCP features require Rovo to be available on the site.

[Privacy](PRIVACY.md) · [Terms](TERMS.md) · [MIT License](LICENSE)
