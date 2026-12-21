---
name: shipsense-release-guardian
description: Pre-flight Jira release risk, Teamwork Graph blast-radius check, and Architectural Decision Record (ADR) workflow powered by the ShipSense Atlassian MCP server (`rovo:mcp`). Invoke before merging PRs, cutting releases, or closing high-impact Jira tickets.
---

# ShipSense Release Guardian Skill (Atlassian MCP Integration)

Use this skill whenever a developer or coding agent (Claude Code, Cursor, Codex, Antigravity, or Rovo Studio) is preparing to merge a pull request, ship a feature, or triage release readiness tied to a Jira issue key (such as `PROJ-42`).

## Connected Atlassian MCP Tools (`shipsense-mcp`)

ShipSense exposes five Forge-hosted tools through the Atlassian MCP Server (`rovo:mcp` key `shipsense-mcp`):

1. `analyze-ship-readiness` (`issueKey`)
   - Returns the deterministic `0–100` Ship-Confidence Score, Verdict (`SHIP_WITH_CONFIDENCE`, `SHIP_WITH_GUARDRAILS`, `HOLD_RELEASE`), `0–100` Blast-Radius Index, 5-dimension risk breakdown, and linked Architectural Decision Records (ADRs).
2. `trace-blast-radius` (`issueKey`)
   - Traverses Atlassian Teamwork Graph curated queries (`jiraWorkItemHierarchy`, `jiraWorkItemGoals`, `jiraWorkItemDevelopmentArtifacts`) to return upstream blockers, downstream dependent work items, linked Townsquare goals, and linked PR/build/deployment artifacts.
3. `get-project-radar` (`projectKey`)
   - Scans active work items in a Jira project and identifies blocked or high-blast-radius tickets holding back a sprint or release train.
4. `record-decision` (`issueKey`, `title`, `decision`, `rollbackPlan`)
   - Writes an immutable Architectural Decision Record (ADR) and rollback / kill-switch plan to ShipSense's Forge KVS ledger and posts a synchronized audit comment on the Jira issue.
5. `create-mitigation-task` (`issueKey`, `summary`, `mitigationPlan`)
   - Creates a linked Jira subtask or guardrail work item when an unresolved blocker or missing safety switch is discovered.

## Standard Pre-Merge / Pre-Release Playbook

When asked *"Can we ship `PROJ-42`?"* or *"Prepare `PROJ-42` for release"*:

1. **Inspect Connected Context First**
   - Call `analyze-ship-readiness` and `trace-blast-radius` for the target `issueKey`.
2. **Enforce Blocker & Blast-Radius Gates**
   - If `verdict === "HOLD_RELEASE"` or `counts.unresolvedBlockers > 0`, **do not recommend merging unprotected changes**. List every blocking issue key and affected downstream consumer discovered in Teamwork Graph.
   - Propose decoupling behind a feature flag and offer to call `create-mitigation-task` immediately.
3. **Verify Rollback & ADR Documentation**
   - If `MISSING_ADR` or `NO_ROLLBACK_STRATEGY` appears in `findings`, inspect the local repository diff / feature flags, draft a concise rollback plan, confirm with the developer, and call `record-decision` so reviewers and on-call engineers have the exact kill-switch documented in Jira.
4. **Re-Verify Score**
   - Call `analyze-ship-readiness` again after recording the ADR or creating mitigation tasks to confirm the updated Ship-Confidence Score (`>= 78` for `SHIP_WITH_CONFIDENCE`).
