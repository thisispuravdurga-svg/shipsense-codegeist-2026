# Privacy policy for ShipSense Release Guardian

Effective date: December 21, 2026

ShipSense Release Guardian ("ShipSense") is an Atlassian Forge app built on the Runs on Atlassian platform for Jira Cloud, Rovo, and Atlassian MCP.

## Data accessed

ShipSense executes exclusively within Atlassian-managed Forge compute and reads the following data on behalf of the active Jira user (`asUser()`) to compute release readiness scores and blast-radius graphs:

- Jira work item metadata (issue keys, summaries, descriptions, statuses, priorities, issue links, subtasks, and comments).
- Atlassian Teamwork Graph relationships (blocking and dependent work items, linked goals, linked pull requests, builds, deployments, and team memberships) strictly filtered by the invoking user's Atlassian permissions.

## Data stored

ShipSense stores only user-authored Architectural Decision Records (ADRs) and rollback plans inside Atlassian-hosted Forge Key-Value Storage (`@forge/kvs`, `storage:app`) scoped to your Atlassian Cloud tenant, and posts optional audit comments back to the corresponding Jira issue when initiated by a user.

## External data sharing and egress

ShipSense declares zero external network egress permissions.
No customer data, source code, Jira content, or user identifiers ever leave Atlassian's Forge infrastructure or are transmitted to third-party servers.

## Data retention and deletion

All ADR records reside in your tenant's Forge app storage (`storage:app`).
Uninstalling ShipSense from your Atlassian Cloud site removes app access immediately, and stored app data is managed and purged in accordance with Atlassian Forge data lifecycle policies.

## Contact and support

For support inquiries, bug reports, or privacy questions, open an issue in the public ShipSense GitHub repository or contact the developer via the repository support tracker.
