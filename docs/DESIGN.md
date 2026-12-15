# Design notes

SARIF Triage is small: a SARIF parser, a Jira writer, a Teamwork Graph reader and a
Rovo agent prompt. Most of the engineering is in the parser, because SARIF files from
different scanners look very different, and in deduplication, because an import that
creates duplicates is worse than no import at all.

## Data flow

```
SARIF text ──parseSarif──▶ findings ──fingerprintQueries──▶ Jira search (existing labels)
                                  │
                                  └─ new ones ──toIssueFields──▶ Jira bulk create (50 per call)

Jira issues (label sarif-triage) ─┬─toFinding──▶ finding objects ──byPriority──▶ UI table
Teamwork Graph blocking query ────┘                                  └──────────▶ Rovo action
```

Pure modules (`sarif.js`, `findings.js`, `jql.js`, `graphParse.js`) hold every decision and
are unit tested; `jira.js`, `graph.js`, `index.js` and `actions.js` only move data in and out
of Forge APIs.

## Parsing SARIF the way scanners actually write it

| SARIF feature | Where it shows up | Handling |
|---|---|---|
| Rules in `tool.extensions[].rules` | CodeQL (query packs) | Rules are indexed across the driver and every extension; `result.rule.index` + `toolComponent.index` are honoured, then `ruleId`. |
| `rule.properties["security-severity"]` | CodeQL, many GitHub-integrated tools | Mapped with GitHub's thresholds (≥9 critical, ≥7 high, ≥4 medium, >0 low). Falls back to the SARIF level. |
| `message.id` + `arguments` | CodeQL, SARIF SDK output | Looked up in `rule.messageStrings`; `{0}` placeholders filled, `{{`/`}}` unescaped. |
| `artifactLocation.index` | Tools that de-duplicate paths into `run.artifacts` | Resolved through `run.artifacts`; `file://`, `./` and percent-encoding are normalised. |
| `kind` other than `fail`/`open`/`review` | Tools that report passing checks | Skipped (`pass`, `notApplicable`, `informational` are not findings). |
| `baselineState: "absent"` | Scans run with a baseline | Skipped: the problem is gone. |
| `suppressions` | In-source or external suppressions | Skipped, unless every suppression has `status: "rejected"`. |

Files with more than 5000 actionable results are refused with a message rather than
risking a resolver timeout halfway through.

## Identity and deduplication

Each finding gets a 12-hex-digit fingerprint stored as a Jira label (`sarif-fp-…`).

- If the scanner provides `fingerprints` or `partialFingerprints` (CodeQL's
  `primaryLocationLineHash`, Semgrep's match ids), the fingerprint is built from
  tool + rule + file + those values. That survives line shifts *and* message rewording.
- Otherwise it is built from tool + rule + file + message. That survives line shifts.
- Identical results in the same file get an occurrence index so they stay distinct.

Before creating anything the resolver asks Jira only for the fingerprints that are in
the file (`labels in (…)`, 100 per query) across every status. Closed issues count, so a
finding someone resolved as a false positive is not recreated by the next scan.

**Compatibility.** Version 1.0 fingerprinted every result by message and listed at most
2000 existing issues, so large projects could get duplicates. 1.1 computes the 1.0
fingerprint as `legacyFingerprint` too and treats a match on either as "already imported".
For plain SARIF (no scanner fingerprints) the two are identical, and a test pins the
1.0 values for the sample file.

## Import batching

Jira's bulk create takes 50 issues per call. The resolver keeps creating batches until a
15-second budget is spent (Forge resolvers stop at 25 s), then reports how many remain;
clicking Import again continues, and deduplication makes the retry safe. If a whole batch
fails (wrong issue type, missing permission) it stops instead of repeating the same error.

## Ordering

`byPriority` sorts by severity (critical → info), then by how many other issues a
finding blocks in the Teamwork Graph, then by age, then by issue key. The Rovo action
returns the first 100 in that order, with `truncated`/`totalOpen` so the agent knows when
it is seeing a subset, and computes file hotspots over all open findings.

## Teamwork Graph

Relationships come from one persisted Cypher query registered for the app. The call
never throws: if the graph is unavailable the app and the agent work without
relationship context, and the action says so in `teamworkGraph`.

## Not done

- Updating or closing Jira issues when a finding disappears from later scans.
- Importing directly from GitHub code scanning instead of pasting SARIF.
- Code flows / related locations in the issue description.
