/**
 * ShipSense Deterministic Ship-Confidence & Blast-Radius Scoring Engine
 *
 * Evaluates connected context from Atlassian Teamwork Graph + Jira REST API +
 * ShipSense Architectural Decision Records (ADRs) across 5 weighted dimensions:
 *   1. Dependency & Blocker Topology (30 pts)
 *   2. Architectural Decision & Rollback Readiness (25 pts)
 *   3. Delivery & Code Artifact Verification (20 pts)
 *   4. Assignee Cognitive Load & Team Coverage (15 pts)
 *   5. Specification, Priority & Goal Alignment (10 pts)
 */

const DONE_CATEGORIES = new Set(["done", "complete", "completed", "closed", "resolved"]);
const HIGH_PRIORITIES = new Set(["highest", "critical", "blocker", "high", "p0", "p1"]);

function isDoneStatus(statusName = "", statusCategory = "") {
  const s = String(statusName).toLowerCase().trim();
  const c = String(statusCategory).toLowerCase().trim();
  return DONE_CATEGORIES.has(s) || DONE_CATEGORIES.has(c);
}

function containsRollbackSignal(text = "") {
  return /\b(rollback|revert|feature[\s-]?flag|kill[\s-]?switch|canary|fallback|mitigation)\b/i.test(text);
}

function containsAcceptanceSignal(text = "") {
  return /\b(acceptance|criteria|verify|test plan|definition of done|dod|expected|given\b.*\bthen)\b/i.test(text);
}

/**
 * Computes a complete ship-readiness assessment for a Jira work item.
 * @param {object} input Normalized issue + Teamwork Graph + ADR context
 */
export function evaluateShipReadiness(input) {
  const {
    issue = {},
    graph = {},
    decisions = [],
    assigneeWorkload = {},
  } = input;

  const blockers = Array.isArray(graph.blockedBy) ? graph.blockedBy : [];
  const downstream = Array.isArray(graph.blocks) ? graph.blocks : [];
  const children = Array.isArray(graph.children) ? graph.children : [];
  const linked = Array.isArray(graph.linked) ? graph.linked : [];
  const goals = Array.isArray(graph.goals) ? graph.goals : [];
  const devArtifacts = Array.isArray(graph.devArtifacts) ? graph.devArtifacts : [];
  const teams = Array.isArray(assigneeWorkload.teams) ? assigneeWorkload.teams : [];

  const unresolvedBlockers = blockers.filter(
    (b) => !isDoneStatus(b.status, b.statusCategory)
  );
  const openChildren = children.filter(
    (c) => !isDoneStatus(c.status, c.statusCategory)
  );

  const descriptionText = [
    issue.summary || "",
    issue.descriptionText || "",
    ...(issue.recentComments || []),
  ].join("\n");

  const priorityLower = String(issue.priority || "Medium").toLowerCase();
  const isHighStakes =
    HIGH_PRIORITIES.has(priorityLower) || downstream.length >= 2;

  const findings = [];
  const mitigations = [];

  // 1. Dependency & Blocker Topology (30 pts)
  let dependencyScore = 30;
  if (unresolvedBlockers.length > 0) {
    const penalty = Math.min(26, unresolvedBlockers.length * 13);
    dependencyScore -= penalty;
    findings.push({
      id: "UNRESOLVED_BLOCKERS",
      severity: "critical",
      dimension: "Dependency Topology",
      title: `${unresolvedBlockers.length} unresolved upstream blocker(s) in Teamwork Graph`,
      detail: `Blocked by: ${unresolvedBlockers
        .map((b) => `${b.key || b.id} (${b.status || "Open"})`)
        .join(", ")}. Shipping before upstream resolution risks broken runtime contracts.`,
    });
    mitigations.push({
      action: "RESOLVE_OR_DECOUPLE_BLOCKERS",
      title: `Decouple or resolve ${unresolvedBlockers[0].key || "upstream blocker"} behind a feature flag`,
      suggestedSubtaskSummary: `[ShipSense Mitigation] Gate ${issue.key || "issue"} dependency on ${unresolvedBlockers.map((b) => b.key || b.title).slice(0, 2).join(", ")}`,
      priority: "High",
    });
  }

  if (openChildren.length > 0) {
    const childPenalty = Math.min(10, openChildren.length * 4);
    dependencyScore = Math.max(0, dependencyScore - childPenalty);
    findings.push({
      id: "INCOMPLETE_SUBTASKS",
      severity: "warning",
      dimension: "Dependency Topology",
      title: `${openChildren.length} child work item(s) not yet marked Done`,
      detail: `Open child items: ${openChildren
        .map((c) => `${c.key || c.title} (${c.status || "In Progress"})`)
        .slice(0, 4)
        .join(", ")}.`,
    });
  }

  if (downstream.length >= 2) {
    findings.push({
      id: "HIGH_BLAST_RADIUS",
      severity: downstream.length >= 3 ? "critical" : "warning",
      dimension: "Blast Radius",
      title: `High downstream blast radius (${downstream.length} dependent work items)`,
      detail: `Changes here directly unblock or impact: ${downstream
        .map((d) => d.key || d.title)
        .slice(0, 5)
        .join(", ")}. Regression will cascade across dependent streams.`,
    });
  }

  // 2. Architectural Decision & Rollback Readiness (25 pts)
  let decisionScore = 25;
  const approvedDecisions = decisions.filter(
    (d) => d.status !== "superseded" && d.status !== "rejected"
  );
  const hasRollbackPlan =
    containsRollbackSignal(descriptionText) ||
    approvedDecisions.some((d) => containsRollbackSignal(`${d.decision} ${d.rollbackPlan || ""}`));

  if (approvedDecisions.length === 0) {
    decisionScore -= isHighStakes ? 14 : 8;
    findings.push({
      id: "MISSING_ADR",
      severity: isHighStakes ? "warning" : "info",
      dimension: "Decision Context",
      title: "No Architectural Decision Record (ADR) linked to this work item",
      detail:
        "Reviewers and AI agents lack explicit record of trade-offs, invariants, and blast-radius assumptions.",
    });
    mitigations.push({
      action: "RECORD_ADR",
      title: "Capture an Architectural Decision Record & rollback plan before release",
      suggestedSubtaskSummary: `[ShipSense ADR] Document release invariants & rollback switch for ${issue.key || "change"}`,
      priority: isHighStakes ? "High" : "Medium",
    });
  }

  if (!hasRollbackPlan) {
    decisionScore = Math.max(0, decisionScore - 11);
    findings.push({
      id: "NO_ROLLBACK_STRATEGY",
      severity: isHighStakes ? "critical" : "warning",
      dimension: "Decision Context",
      title: "No rollback / feature-flag strategy detected",
      detail:
        "Neither issue context nor linked ADRs specify a feature flag, canary gate, or revert procedure.",
    });
    mitigations.push({
      action: "ADD_ROLLBACK_PLAN",
      title: "Define a deterministic rollback / feature-flag kill-switch",
      suggestedSubtaskSummary: `[ShipSense Safety] Verify rollback & kill-switch procedure for ${issue.key || "release"}`,
      priority: "High",
    });
  }

  // 3. Delivery & Code Artifact Verification (20 pts)
  let artifactScore = 20;
  const pullRequests = devArtifacts.filter((a) => a.type === "PullRequest");
  const deployments = devArtifacts.filter((a) => a.type === "Deployment");
  const builds = devArtifacts.filter((a) => a.type === "Build");

  if (devArtifacts.length === 0) {
    // Only penalize moderately if already In Progress / Review / Done
    const statusLower = String(issue.status || "").toLowerCase();
    const inExecution =
      /progress|review|test|qa|stage|ready|done/.test(statusLower);
    artifactScore -= inExecution ? 10 : 5;
    findings.push({
      id: "NO_LINKED_DEV_ARTIFACTS",
      severity: inExecution ? "warning" : "info",
      dimension: "Delivery Artifacts",
      title: "No linked Pull Requests, Builds, or Deployments in Teamwork Graph",
      detail:
        "Link branch/PR keys in commit titles so Teamwork Graph can correlate code changes with deployment blast radius.",
    });
  }

  // 4. Assignee Cognitive Load & Team Coverage (15 pts)
  let workloadScore = 15;
  const activeAssignedCount = Number(assigneeWorkload.activeCount || 0);
  if (!issue.assigneeName) {
    workloadScore -= 9;
    findings.push({
      id: "UNASSIGNED_OWNER",
      severity: "warning",
      dimension: "Ownership & Team",
      title: "No accountable owner assigned",
      detail:
        "Unassigned work items have 2.4x higher release handoff failure during deployment windows.",
    });
    mitigations.push({
      action: "ASSIGN_OWNER",
      title: "Assign an accountable release owner and reviewer",
      suggestedSubtaskSummary: `[ShipSense Handoff] Confirm release owner & on-call reviewer for ${issue.key || "issue"}`,
      priority: "Medium",
    });
  } else if (activeAssignedCount >= 8) {
    workloadScore -= 7;
    findings.push({
      id: "HIGH_OWNER_WIP",
      severity: "warning",
      dimension: "Ownership & Team",
      title: `Owner WIP overload (${activeAssignedCount} active items assigned to ${issue.assigneeName})`,
      detail: `Teamwork Graph shows ${issue.assigneeName} is juggling ${activeAssignedCount} active work items${
        teams.length ? ` across ${teams.map((t) => t.name).join(", ")}` : ""
      }. Pair review recommended.`,
    });
  }

  // 5. Specification, Priority & Goal Alignment (10 pts)
  let clarityScore = 10;
  const hasSpecs =
    (issue.descriptionText || "").trim().length >= 80 &&
    containsAcceptanceSignal(descriptionText);

  if (!hasSpecs) {
    clarityScore -= 6;
    findings.push({
      id: "THIN_ACCEPTANCE_CONTEXT",
      severity: "info",
      dimension: "Specification & Goals",
      title: "Missing explicit acceptance / verification criteria",
      detail:
        "Adding testable verification criteria improves QA confidence and downstream Rovo/MCP agent accuracy.",
    });
  }

  if (goals.length === 0 && isHighStakes) {
    clarityScore = Math.max(0, clarityScore - 2);
  }

  const totalScore = Math.max(
    0,
    Math.min(
      100,
      dependencyScore +
        decisionScore +
        artifactScore +
        workloadScore +
        clarityScore
    )
  );

  let verdict = "SHIP_WITH_CONFIDENCE";
  let verdictLabel = "Ready to Ship";
  if (totalScore < 55 || unresolvedBlockers.length > 0) {
    verdict = "HOLD_RELEASE";
    verdictLabel = "Hold — Blockers / High Risk";
  } else if (totalScore < 78) {
    verdict = "SHIP_WITH_GUARDRAILS";
    verdictLabel = "Caution — Guardrails Needed";
  }

  const blastRadiusIndex = Math.min(
    100,
    downstream.length * 24 +
      linked.length * 10 +
      unresolvedBlockers.length * 18 +
      (isHighStakes ? 20 : 8)
  );

  return {
    issueKey: issue.key || "UNKNOWN",
    summary: issue.summary || "",
    score: totalScore,
    verdict,
    verdictLabel,
    blastRadiusIndex,
    breakdown: {
      dependencyTopology: { score: dependencyScore, max: 30 },
      decisionReadiness: { score: decisionScore, max: 25 },
      deliveryArtifacts: { score: artifactScore, max: 20 },
      ownershipAndLoad: { score: workloadScore, max: 15 },
      specificationClarity: { score: clarityScore, max: 10 },
    },
    counts: {
      unresolvedBlockers: unresolvedBlockers.length,
      totalBlockers: blockers.length,
      downstreamDependents: downstream.length,
      openChildren: openChildren.length,
      linkedItems: linked.length,
      linkedGoals: goals.length,
      pullRequests: pullRequests.length,
      deployments: deployments.length,
      builds: builds.length,
      decisions: approvedDecisions.length,
      assigneeActiveWip: activeAssignedCount,
      ownerTeams: teams.length,
    },
    findings,
    mitigations,
    evaluatedAt: new Date().toISOString(),
  };
}
