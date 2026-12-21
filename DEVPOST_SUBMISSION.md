# ShipSense Release Guardian: Codegeist 2026 Devpost submission

## Project name

ShipSense Release Guardian

## Elevator pitch (under 200 characters)

Turn Atlassian Teamwork Graph into a deterministic 0-100 Jira Ship-Confidence score, multi-hop blast-radius visualizer, 1-click guardrail creator, ADR ledger, and Rovo/MCP release teammate.

## Primary category

Apps for Software Teams

## Bonus prize categories

- Best apps with Teamwork Graph integration
- Best app with Atlassian MCP (include if demonstrated in video)
- Best Agents: Rovo/Assignable agents (include only if Rovo Chat is demonstrated in video)

## Project story

### Inspiration

Production incidents rarely happen because an engineer forgot syntax.
They happen because organizational context was fragmented at release time: an upstream schema migration ticket in another board is still In Progress, two downstream services depend on the contract being changed, no rollback flag was documented, or the release owner is juggling too many active work items.

We built ShipSense Release Guardian to connect all of that context right inside Jira, Rovo, and Atlassian MCP before a risky change ships.

### What it does

1. **Deterministic 0-100 Ship-Confidence Engine**: Evaluates every Jira work item across five weighted dimensions: Dependency and Blocker Topology (30 pts), Architectural Decision and Rollback Readiness (25 pts), PR/Build/Deployment Artifacts (20 pts), Assignee WIP and Team Coverage (15 pts), and Specification and Goal Alignment (10 pts).
2. **Live Teamwork Graph Blast-Radius Traversal**: Queries Atlassian Teamwork Graph curated queries (`jiraWorkItemHierarchy`, `jiraWorkItemGoals`, `jiraWorkItemDevelopmentArtifacts`, `atlassianUserAssignedJiraWorkItems`, and `atlassianUserInTeams`) via `api.asUser().requestTeamworkGraph(...)` with granular graph scopes, hydrated with Jira REST API v3 (`/rest/api/3/search/jql`).
3. **1-Click Guardrail Tasks and ADR Ledger**: Lets engineers create linked Jira mitigation subtasks in one click, record Architectural Decision Records (ADRs) with explicit rollback switches in Forge KVS (`@forge/kvs`), recalculate the release score live, and sync structured audit comments to Jira.
4. **1-Click Demo Graph Seeder for Judges**: Includes a "Seed Demo Graph" button in both the Jira Project Release Radar (`jira:projectPage`) and Jira Issue Panel (`jira:issuePanel`) that generates a realistic linked dependency chain and ADR in any fresh Jira sandbox.
5. **Rovo Agent and Atlassian MCP Tools**: Exposes 5 Forge `action` tools (`analyze-ship-readiness`, `trace-blast-radius`, `get-project-radar`, `record-decision`, `create-mitigation-task`) through both `rovo:agent` and `rovo:mcp`, paired with an open-source `SKILL.md`.

### How we built it

- **Platform**: Atlassian Forge (`nodejs24.x`, zero external egress, Runs on Atlassian eligible).
- **Forge Modules**: `jira:issuePanel`, `jira:projectPage`, `rovo:agent`, `rovo:mcp`, 5 `action` modules, and `@forge/kvs` tenant storage.
- **APIs**: Atlassian Teamwork Graph GraphQL API (`requestTeamworkGraph`) and Jira Cloud REST API v3.
- **Frontend**: Custom UI bundled with `esbuild` and `@forge/bridge`.

### Challenges we ran into

- Aligning Teamwork Graph `JiraWorkItem` GraphQL selections (`key` and `summary` rather than Confluence-style `title`) and resolving tenant `cloudId` consistently across Custom UI `installContext` ARIs, Rovo actions, and Jira REST payloads.
- Handling Jira Cloud's `POST /rest/api/3/issueLink` directional semantics for `Blocks` links so seeded upstream blockers and downstream dependents map accurately in both Jira and Teamwork Graph.
- Ensuring bounded JQL queries for Jira Cloud's `/rest/api/3/search/jql` endpoint.

### Accomplishments that we're proud of

- Zero-egress Runs on Atlassian architecture that keeps all customer data inside Atlassian Forge.
- Deterministic, explainable 0-100 scoring that responds immediately when a team logs an ADR rollback plan or creates a mitigation subtask.
- Seamless multi-surface experience across Jira Issue Panel, Jira Project Sidebar Radar, Rovo Agent actions, and Atlassian MCP.

### What's next for ShipSense Release Guardian

- Automated release-gate workflow validators that block Jira transitions to "Released" when unresolved Teamwork Graph blockers remain without an approved feature-flag ADR.
- Historical sprint release-confidence trend analytics across multi-project release trains.
