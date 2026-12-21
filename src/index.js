import Resolver from "@forge/resolver";
import {
  extractCloudId,
  extractPlainTextFromAdf,
  fetchConnectedTeamworkContext,
  fetchJiraIssueDetails,
  searchJiraIssues,
} from "./graphService.js";
import { evaluateShipReadiness } from "./riskEngine.js";
import {
  getIssueDecisions,
  getProjectDecisions,
  saveArchitecturalDecision,
} from "./decisionStore.js";
import {
  createMitigationWorkItem,
  postJiraComment,
  seedRealisticDemoGraph,
} from "./demoSeeder.js";

const ResolverCtor = typeof Resolver === "function" ? Resolver : Resolver.default;
const resolver = new ResolverCtor();

function unwrapActionInputs(payload = {}) {
  if (!payload || typeof payload !== "object") return {};
  if (payload.inputs && typeof payload.inputs === "object") {
    return { ...payload.inputs, ...payload };
  }
  return payload;
}

function resolveIssueKeyFromPayload(payload = {}, context = {}) {
  const inp = unwrapActionInputs(payload);
  const raw =
    inp.issueKey ||
    inp?.context?.jira?.issueKey ||
    context?.extension?.issue?.key ||
    null;
  return raw ? String(raw).toUpperCase().trim() : null;
}

function resolveProjectKeyFromPayload(payload = {}, context = {}) {
  const inp = unwrapActionInputs(payload);
  if (inp.projectKey) return String(inp.projectKey).toUpperCase().trim();
  if (inp?.context?.jira?.projectKey) {
    return String(inp.context.jira.projectKey).toUpperCase().trim();
  }
  if (context?.extension?.project?.key) {
    return String(context.extension.project.key).toUpperCase().trim();
  }
  const ik = resolveIssueKeyFromPayload(inp, context);
  if (ik && String(ik).includes("-")) {
    return String(ik).split("-")[0].toUpperCase().trim();
  }
  return null;
}

async function buildFullIssueIntelligence(issueKey, context = {}, payload = {}) {
  const issue = await fetchJiraIssueDetails(issueKey);
  const cloudId = extractCloudId(context, payload, issue.cloudId);
  const [twgBundle, decisions] = await Promise.all([
    fetchConnectedTeamworkContext(issue, cloudId),
    getIssueDecisions(issue.key),
  ]);

  const assessment = evaluateShipReadiness({
    issue,
    graph: twgBundle.graph,
    decisions,
    assigneeWorkload: twgBundle.assigneeWorkload,
  });

  return {
    issue: {
      id: issue.id,
      key: issue.key,
      projectKey: issue.projectKey,
      projectName: issue.projectName,
      summary: issue.summary,
      status: issue.status,
      priority: issue.priority,
      assigneeName: issue.assigneeName,
      reporterName: issue.reporterName,
      labels: issue.labels,
      updated: issue.updated,
    },
    telemetry: twgBundle.telemetry,
    graph: twgBundle.graph,
    decisions,
    assessment,
  };
}

async function buildProjectRadar(projectKey, context = {}, payload = {}) {
  const jql = projectKey
    ? `project = "${projectKey}" ORDER BY updated DESC`
    : `updated >= -90d ORDER BY updated DESC`;
  const rawIssues = await searchJiraIssues(jql, 12);
  const projectDecisions = projectKey
    ? await getProjectDecisions(projectKey)
    : [];

  const decisionsByIssue = new Map();
  for (const d of projectDecisions) {
    const arr = decisionsByIssue.get(d.issueKey) || [];
    arr.push(d);
    decisionsByIssue.set(d.issueKey, arr);
  }

  const items = rawIssues.map((raw) => {
    const f = raw.fields || {};
    const links = Array.isArray(f.issuelinks) ? f.issuelinks : [];
    const blockedBy = [];
    const blocks = [];
    const linked = [];

    for (const l of links) {
      const inward = String(l.type?.inward || "").toLowerCase();
      const outward = String(l.type?.outward || "").toLowerCase();
      if (l.inwardIssue) {
        const node = {
          key: l.inwardIssue.key,
          title: l.inwardIssue.fields?.summary || l.inwardIssue.key,
          status: l.inwardIssue.fields?.status?.name || "Open",
          statusCategory:
            l.inwardIssue.fields?.status?.statusCategory?.key || "",
        };
        if (inward.includes("blocked")) blockedBy.push(node);
        else linked.push(node);
      }
      if (l.outwardIssue) {
        const node = {
          key: l.outwardIssue.key,
          title: l.outwardIssue.fields?.summary || l.outwardIssue.key,
          status: l.outwardIssue.fields?.status?.name || "Open",
          statusCategory:
            l.outwardIssue.fields?.status?.statusCategory?.key || "",
        };
        if (outward.includes("blocks")) blocks.push(node);
        else linked.push(node);
      }
    }

    const children = (f.subtasks || []).map((s) => ({
      key: s.key,
      title: s.fields?.summary || s.key,
      status: s.fields?.status?.name || "Open",
      statusCategory: s.fields?.status?.statusCategory?.key || "",
    }));

    const issueObj = {
      key: raw.key,
      summary: f.summary || "",
      descriptionText: extractPlainTextFromAdf(f.description),
      status: f.status?.name || "To Do",
      statusCategory: f.status?.statusCategory?.key || "",
      priority: f.priority?.name || "Medium",
      assigneeName: f.assignee?.displayName || null,
      recentComments: [],
    };

    const issueDecisions = decisionsByIssue.get(raw.key) || [];
    const evalResult = evaluateShipReadiness({
      issue: issueObj,
      graph: {
        blockedBy,
        blocks,
        children,
        linked,
        goals: [],
        devArtifacts: [],
      },
      decisions: issueDecisions,
      assigneeWorkload: { activeCount: issueObj.assigneeName ? 2 : 0, teams: [] },
    });

    return {
      key: raw.key,
      summary: issueObj.summary,
      status: issueObj.status,
      priority: issueObj.priority,
      assigneeName: issueObj.assigneeName,
      score: evalResult.score,
      verdict: evalResult.verdict,
      verdictLabel: evalResult.verdictLabel,
      blastRadiusIndex: evalResult.blastRadiusIndex,
      unresolvedBlockers: evalResult.counts.unresolvedBlockers,
      downstreamDependents: evalResult.counts.downstreamDependents,
      decisionsCount: issueDecisions.length,
      topFinding: evalResult.findings[0]?.title || "All release guardrails healthy",
    };
  });

  const avgScore = items.length
    ? Math.round(items.reduce((acc, i) => acc + i.score, 0) / items.length)
    : 100;

  return {
    projectKey: projectKey || "ALL",
    cloudId: extractCloudId(context, payload),
    summaryMetrics: {
      evaluatedCount: items.length,
      averageConfidence: avgScore,
      holdCount: items.filter((i) => i.verdict === "HOLD_RELEASE").length,
      cautionCount: items.filter((i) => i.verdict === "SHIP_WITH_GUARDRAILS").length,
      readyCount: items.filter((i) => i.verdict === "SHIP_WITH_CONFIDENCE").length,
      totalDecisionsLogged: projectDecisions.length,
    },
    items,
    recentDecisions: projectDecisions.slice(0, 8),
  };
}

// ============================================================================
// Custom UI Resolver Definitions (Jira Issue Panel + Jira Project Page)
// ============================================================================

resolver.define("getContextData", async ({ payload, context }) => {
  const moduleKey = context?.moduleKey || "";
  const issueKey = resolveIssueKeyFromPayload(payload, context);
  const projectKey = resolveProjectKeyFromPayload(payload, context);

  if (issueKey && (!payload?.forceProjectView && !moduleKey.includes("project-radar"))) {
    const intel = await buildFullIssueIntelligence(issueKey, context);
    return { mode: "issue", ...intel };
  }

  const radar = await buildProjectRadar(projectKey, context);
  return { mode: "project", ...radar };
});

resolver.define("inspectIssue", async ({ payload, context }) => {
  const issueKey = resolveIssueKeyFromPayload(payload, context);
  if (!issueKey) throw new Error("issueKey is required");
  const intel = await buildFullIssueIntelligence(issueKey, context);
  return { mode: "issue", ...intel };
});

resolver.define("recordDecision", async ({ payload, context }) => {
  const issueKey = resolveIssueKeyFromPayload(payload, context);
  if (!issueKey) throw new Error("issueKey is required to record an ADR");

  const entry = await saveArchitecturalDecision({
    issueKey,
    projectKey: resolveProjectKeyFromPayload(payload, context),
    title: payload.title,
    decision: payload.decision,
    rollbackPlan: payload.rollbackPlan,
    blastRadiusNotes: payload.blastRadiusNotes,
    authorName: payload.authorName || "Engineering Reviewer",
    authorAccountId: context?.accountId || null,
  });

  if (payload.syncToJiraComment !== false) {
    await postJiraComment(issueKey, [
      `[ShipSense ADR ${entry.id}] ${entry.title}`,
      `Decision & Invariants: ${entry.decision}`,
      entry.rollbackPlan ? `Rollback / Kill-Switch: ${entry.rollbackPlan}` : null,
      entry.blastRadiusNotes ? `Blast-Radius Notes: ${entry.blastRadiusNotes}` : null,
    ]);
  }

  const intel = await buildFullIssueIntelligence(issueKey, context);
  return { savedDecision: entry, intel };
});

resolver.define("createMitigation", async ({ payload, context }) => {
  const issueKey = resolveIssueKeyFromPayload(payload, context);
  const projectKey = resolveProjectKeyFromPayload(payload, context);
  if (!issueKey || !projectKey) {
    throw new Error("Both issueKey and projectKey are required");
  }

  const created = await createMitigationWorkItem({
    parentIssueKey: issueKey,
    projectKey,
    summary: payload.summary,
    descriptionLines: [
      `Created by ShipSense Context Engine to mitigate release risk on ${issueKey}.`,
      payload.detail || "Verify upstream blocker resolution and rollback switch.",
      "Acceptance Criteria: Document verification evidence and link PR/deployment artifact.",
    ],
  });

  const intel = await buildFullIssueIntelligence(issueKey, context);
  return { created, intel };
});

resolver.define("postReadinessBrief", async ({ payload, context }) => {
  const issueKey = resolveIssueKeyFromPayload(payload, context);
  if (!issueKey) throw new Error("issueKey is required");

  const intel = await buildFullIssueIntelligence(issueKey, context);
  const a = intel.assessment;
  const lines = [
    `[ShipSense Release Confidence Brief] Score: ${a.score}/100 — ${a.verdictLabel} (Blast-Radius Index: ${a.blastRadiusIndex}/100)`,
    `Topology: ${a.counts.unresolvedBlockers} unresolved blocker(s), ${a.counts.downstreamDependents} downstream dependent(s), ${a.counts.decisions} linked ADR(s), ${a.counts.pullRequests + a.counts.deployments} dev artifact(s).`,
    ...a.findings.slice(0, 4).map(
      (f) => `• [${f.severity.toUpperCase()}] ${f.title}: ${f.detail}`
    ),
  ];

  await postJiraComment(issueKey, lines);
  return { ok: true, postedLines: lines.length };
});

resolver.define("seedDemoScenario", async ({ payload, context }) => {
  const projectKey = resolveProjectKeyFromPayload(payload, context);
  const anchorIssueKey = resolveIssueKeyFromPayload(payload, context);
  if (!projectKey) throw new Error("projectKey could not be resolved");

  const seeded = await seedRealisticDemoGraph(projectKey, anchorIssueKey);
  if (anchorIssueKey) {
    const intel = await buildFullIssueIntelligence(anchorIssueKey, context);
    return { seeded, mode: "issue", ...intel };
  }
  const radar = await buildProjectRadar(projectKey, context);
  return { seeded, mode: "project", ...radar };
});

export const handler = resolver.getDefinitions();

// ============================================================================
// Rovo Agent & Atlassian MCP Server (rovo:mcp) Tool Action Handlers
// ============================================================================

export async function analyzeShipReadinessAction(payload, context) {
  const issueKey = resolveIssueKeyFromPayload(payload, context);
  if (!issueKey) {
    return {
      error: "Please provide a Jira issueKey (for example, 'PROJ-12').",
    };
  }
  const intel = await buildFullIssueIntelligence(issueKey, context, payload);
  return {
    issue: intel.issue,
    teamworkGraphConnected: intel.telemetry.teamworkGraphConnected,
    workItemAri: intel.telemetry.workItemAri,
    score: intel.assessment.score,
    verdict: intel.assessment.verdict,
    verdictLabel: intel.assessment.verdictLabel,
    blastRadiusIndex: intel.assessment.blastRadiusIndex,
    breakdown: intel.assessment.breakdown,
    counts: intel.assessment.counts,
    findings: intel.assessment.findings,
    recommendedMitigations: intel.assessment.mitigations,
    architecturalDecisions: intel.decisions.slice(0, 5),
  };
}

export async function traceBlastRadiusAction(payload, context) {
  const issueKey = resolveIssueKeyFromPayload(payload, context);
  if (!issueKey) {
    return {
      error: "Please provide a Jira issueKey (for example, 'PROJ-12').",
    };
  }
  const intel = await buildFullIssueIntelligence(issueKey, context, payload);
  return {
    issueKey: intel.issue.key,
    summary: intel.issue.summary,
    workItemAri: intel.telemetry.workItemAri,
    teamworkGraphQueries: intel.telemetry.queriesExecuted,
    blastRadiusIndex: intel.assessment.blastRadiusIndex,
    upstreamBlockers: intel.graph.blockedBy,
    downstreamDependents: intel.graph.blocks,
    childWorkItems: intel.graph.children,
    relatedWorkItems: intel.graph.linked,
    linkedGoals: intel.graph.goals,
    developmentArtifacts: intel.graph.devArtifacts,
  };
}

export async function getProjectRadarAction(payload, context) {
  const projectKey = resolveProjectKeyFromPayload(payload, context);
  const radar = await buildProjectRadar(projectKey, context, payload);
  return radar;
}

export async function recordDecisionAction(payload, context) {
  const inp = unwrapActionInputs(payload);
  const issueKey = resolveIssueKeyFromPayload(inp, context);
  if (!issueKey) {
    return { error: "issueKey is required to record an Architectural Decision." };
  }

  const entry = await saveArchitecturalDecision({
    issueKey,
    projectKey: resolveProjectKeyFromPayload(inp, context),
    title: inp.title || "Architectural & Release Guardrail Decision",
    decision: inp.decision || "",
    rollbackPlan: inp.rollbackPlan || "",
    blastRadiusNotes: inp.blastRadiusNotes || "",
    authorName: "Rovo / MCP Agent",
    authorAccountId: context?.accountId || inp?.context?.accountId || null,
  });

  await postJiraComment(issueKey, [
    `[ShipSense ADR ${entry.id} via Rovo/MCP] ${entry.title}`,
    `Decision: ${entry.decision}`,
    entry.rollbackPlan ? `Rollback Plan: ${entry.rollbackPlan}` : null,
  ]);

  return {
    status: "recorded",
    decisionRecord: entry,
  };
}

export async function createMitigationAction(payload, context) {
  const inp = unwrapActionInputs(payload);
  const issueKey = resolveIssueKeyFromPayload(inp, context);
  const projectKey = resolveProjectKeyFromPayload(inp, context);
  if (!issueKey || !projectKey) {
    return {
      error: "Valid Jira issueKey (e.g. 'PROJ-12') is required to create a mitigation work item.",
    };
  }

  const created = await createMitigationWorkItem({
    parentIssueKey: issueKey,
    projectKey,
    summary:
      inp.summary ||
      `[ShipSense Guardrail] Mitigate release risk for ${issueKey}`,
    descriptionLines: [
      inp.mitigationPlan ||
        `Verify upstream dependencies and rollback switch for ${issueKey}.`,
      "Acceptance Criteria: Confirm zero contract regressions across dependent Teamwork Graph items.",
    ],
  });

  return {
    status: "created",
    parentIssueKey: issueKey,
    mitigationIssueKey: created.key,
    isSubtask: created.isSubtask,
  };
}
