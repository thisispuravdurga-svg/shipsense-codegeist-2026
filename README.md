# ShipSense — Teamwork Graph Blast-Radius & Ship-Confidence Engine

> **Built for Atlassian Codegeist 2026: *Build with context. Ship with confidence.***
> - **Main Category:** Apps for Software Teams
> - **Bonus Prizes Targeted:**
>   1. **Best Agents — Rovo/Assignable agents** (`rovo:agent` + 5 `action` modules)
>   2. **Best app with Atlassian MCP** (`rovo:mcp` module exposing 5 release-governance tools + open-source [`SKILL.md`](./skills/shipsense-release-guardian/SKILL.md))
>   3. **Best apps with Teamwork Graph integration** (`api.asUser().requestTeamworkGraph(...)` traversing `jiraWorkItemHierarchy`, `jiraWorkItemGoals`, `jiraWorkItemDevelopmentArtifacts`, `atlassianUserAssignedJiraWorkItems`, and `atlassianUserInTeams`)

---

## The Problem

Engineering teams rarely ship production incidents because an engineer couldn't write code — incidents happen because **critical organizational context was disconnected at ship time**:
- An upstream identity or schema ticket in another stream is still **In Progress** (`BLOCKED_BY`),
- Three downstream consumer services depend on the contract being changed (`BLOCKS` blast radius),
- No **Architectural Decision Record (ADR)** or **feature-flag rollback switch** was documented on the issue, or
- The assigned release owner is juggling 9 concurrent work items across two teams.

## How ShipSense Solves It

**ShipSense** turns Atlassian's **Teamwork Graph** into an actionable, deterministic **0–100 Ship-Confidence & Blast-Radius Engine** embedded directly inside Jira, Rovo Chat, and any third-party MCP coding agent:

1. **5-Dimension Ship-Confidence Engine (`src/riskEngine.js`)**
   - Scores every Jira work item across **Dependency & Blocker Topology (30 pts)**, **Architectural Decision & Rollback Readiness (25 pts)**, **PR/Build/Deployment Artifacts (20 pts)**, **Owner WIP & Team Coverage (15 pts)**, and **Specification & Goal Alignment (10 pts)**.
2. **Teamwork Graph Curated GraphQL Traversals (`src/graphService.js`)**
   - Executes typed Teamwork Graph curated queries (`jiraWorkItemHierarchy`, `jiraWorkItemGoals`, `jiraWorkItemDevelopmentArtifacts`, `atlassianUserAssignedJiraWorkItems`, `atlassianUserInTeams`) using per-object Teamwork Graph scopes (`read:graph:issue:jira`, `read:graph:goal:atlassian`, `read:graph:user:atlassian`, `read:graph:team:atlassian`, `read:graph:pull-request:external`, `read:graph:deployment:external`), seamlessly hydrated with Jira REST API v3 (`/rest/api/3/search/jql`).
3. **Interactive Jira Issue Panel & Project Release Radar (`static/shipsense-ui/`)**
   - Visualizes upstream blockers, evaluated work item, child tasks, linked goals, and downstream blast radius; includes a **1-Click "Seed Demo Graph"** button so judges testing in a brand-new Jira sandbox can generate a realistic 4-issue linked dependency topology + ADR in seconds.
4. **Rovo Release Guardian Agent (`rovo:agent`) & Atlassian MCP Server (`rovo:mcp`)**
   - Exposes 5 tools (`analyze-ship-readiness`, `trace-blast-radius`, `get-project-radar`, `record-decision`, `create-mitigation-task`) to both Rovo and external AI coding agents, paired with [`skills/shipsense-release-guardian/SKILL.md`](./skills/shipsense-release-guardian/SKILL.md).

---

## Quick Judge Installation & Testing Guide

1. Open the **Forge Installation Link** provided in the Devpost submission and install **ShipSense** onto your test Atlassian Cloud Jira site (granting the requested Jira and Teamwork Graph read scopes).
2. Open any Jira project:
   - Click **ShipSense Release Radar** in the left project sidebar (or open any Jira issue and click the **ShipSense Release Confidence** panel).
   - *(Optional for empty test sandboxes)* Click **Seed Demo Graph** in the top-right bar of ShipSense — this creates 4 real linked Jira issues (`OAuth2 Session Token v3 Migration` → `Checkout Idempotency Coordinator` → `Mobile SDK Retry` & `Finance Reconciliation Webhook`) plus an initial ADR.
3. Test all three tabs in the Jira Issue Panel:
   - **Teamwork Graph Blast Radius**: Inspect upstream blockers, linked goals/artifacts, and downstream blast radius.
   - **Risk Findings & Guardrails**: Click **Create Guardrail Task** to automatically create a linked Jira mitigation subtask.
   - **Decision Ledger / ADRs**: Record an Architectural Decision + rollback switch and watch the Ship-Confidence Score recalculate live and post an audit comment to Jira.
4. Open **Rovo Chat** and select **ShipSense Release Guardian** (or invoke via **Atlassian MCP** using [`SKILL.md`](./skills/shipsense-release-guardian/SKILL.md)) and click any conversation starter!

---

## Local Development & Verification

```bash
npm install
npm run build:ui
npm test
forge register
forge deploy -e production
forge install -e production
```
