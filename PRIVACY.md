# Privacy policy for ShipSense Release Guardian

Effective date: December 21, 2026

ShipSense Release Guardian ("ShipSense") is an Atlassian Forge app built on the Runs on Atlassian platform for Jira Cloud, Rovo, and Atlassian MCP.

## Data accessed

ShipSense executes exclusively within Atlassian-managed Forge compute and reads Jira work item metadata and Atlassian Teamwork Graph relationships on behalf of the active Jira user (`asUser()`) to compute release readiness scores and blast-radius graphs.

## Data stored

ShipSense stores only user-authored Architectural Decision Records (ADRs) and rollback plans inside Atlassian-hosted Forge Key-Value Storage (`@forge/kvs`, `storage:app`) scoped to your Atlassian Cloud tenant.

## External data sharing and egress

ShipSense declares zero external network egress permissions. No customer data, source code, Jira content, or user identifiers ever leave Atlassian's Forge infrastructure or are transmitted to third-party servers.

## Contact and support

For support inquiries, bug reports, or privacy questions, open an issue in this GitHub repository.
