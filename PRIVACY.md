# Privacy Policy: SARIF Triage for Jira

_Last updated: 6 December 2026_

SARIF Triage for Jira ("the app") is a Forge app that runs entirely on Atlassian's infrastructure.

## What the app accesses
- **Jira work items**: the app creates Jira issues from SARIF scan results you paste into it, and reads the issues it created (summary, description, status, labels, creation date) so it can list them and help the Rovo agent rank them.
- **Atlassian Teamwork Graph**: the app reads relationships between those work items (for example, "blocks") for the signed-in user.

## What the app stores or sends
- The app does **not** store your data outside Jira. It has no database and no storage of its own.
- The app does **not** send data to any server outside Atlassian. It makes no external network requests.
- The SARIF text you paste is processed in memory to create Jira issues and is not kept.

## Who can see data
Only users who already have permission in Jira. The app acts as the signed-in user for Jira and Teamwork Graph calls, so Jira's normal permissions apply.

## Contact
Questions or requests: open an issue at https://github.com/ErenYeager1836/sarif-triage/issues
