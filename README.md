# SARIF Triage for Jira

[![CI](https://github.com/ErenYeager1836/sarif-triage/actions/workflows/ci.yml/badge.svg)](https://github.com/ErenYeager1836/sarif-triage/actions/workflows/ci.yml)

A [Forge](https://developer.atlassian.com/platform/forge/) app that turns static-analysis results into Jira issues and lets a Rovo agent tell your team **what to fix first**, using context from Jira and the Teamwork Graph.

Built for Atlassian Codegeist 2026 (theme: *Build with context*).

## What it does
1. **Import**: paste a SARIF 2.1.0 file (for example, output from Semgrep, CodeQL or [ast-guard](https://github.com/ErenYeager1836/ast-guard)). Each finding becomes a Jira issue with severity, rule, file and line, and fix guidance. The parser handles what real scanners emit: rules shipped in tool extensions (CodeQL), `security-severity` scores, templated messages, artifact indexes, passing and baseline-absent results, and rejected suppressions.
2. **Deduplicate**: re-importing the same scan creates nothing new, in any project size. Scanner fingerprints (for example CodeQL's `primaryLocationLineHash`) are used when present, so findings survive line shifts and message rewording; closed issues are never recreated.
3. **Triage with a Rovo agent**: the *SARIF Triage Agent* reads your open findings and ranks them by severity and exploitability, groups them by file, and flags likely false positives.
4. **Context from the Teamwork Graph**: the app queries the graph for relationships between findings (for example, "DESIGN-8 blocks DESIGN-10"), and the agent factors that into the order.
5. **MCP tool**: the findings action is exposed through a `rovo:mcp` module, so other agents in Rovo Studio can reuse it.

## Modules
| Module | Purpose |
|---|---|
| `jira:globalPage` (UI Kit) | Findings table and SARIF import |
| `rovo:agent` | SARIF Triage Agent |
| `action` | `list-sarif-findings` (findings, files, blocking relationships) |
| `rovo:mcp` | Exposes the action as a tool |

## Permissions
`read:jira-work`, `write:jira-work` (create and read the findings), `read:graph:issue:jira`, `read:graph:user:atlassian` (Teamwork Graph relationships). No external network access; no data leaves Atlassian.

## Try it
1. Install the app on a Jira site (installation link in the Devpost submission).
2. Open **Apps → SARIF Triage → Import a scan**, click **Load sample scan**, then **Import findings**.
3. Open Rovo chat, pick **SARIF Triage Agent**, and ask: *"Triage my open SARIF findings. What should I fix first?"*

## Develop
```
npm install
forge deploy
forge install
```
Tests: `npm test` (unit tests for the parser, dedup queries and ordering; `npm run coverage` enforces 90% line coverage on the pure modules).

How parsing, fingerprints and deduplication work, and what is deliberately left out: [docs/DESIGN.md](docs/DESIGN.md).

## Notes
- The Teamwork Graph query is a persisted Cypher query registered for the app; if the graph is unavailable the app and agent still work without relationship context.
- Rovo features need a site where Rovo chat is available.

[Privacy](PRIVACY.md) · [Terms](TERMS.md) · [MIT License](LICENSE)
