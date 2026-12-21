import api, { route } from "@forge/api";
import { saveArchitecturalDecision } from "./decisionStore.js";

function toAdfDoc(paragraphs = []) {
  return {
    type: "doc",
    version: 1,
    content: paragraphs
      .filter(Boolean)
      .map((line) => ({
        type: "paragraph",
        content: [{ type: "text", text: String(line) }],
      })),
  };
}

export async function postJiraComment(issueKey, lines) {
  const res = await api
    .asUser()
    .requestJira(route`/rest/api/3/issue/${issueKey}/comment`, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ body: toAdfDoc(lines) }),
    });
  return res.ok;
}

async function getProjectIssueTypes(projectKey) {
  const res = await api
    .asUser()
    .requestJira(route`/rest/api/3/project/${projectKey}`, {
      headers: { Accept: "application/json" },
    });
  if (!res.ok) return { standardType: "Task", subtaskType: null };
  const proj = await res.json();
  const types = Array.isArray(proj.issueTypes) ? proj.issueTypes : [];
  const standard =
    types.find((t) => !t.subtask && /task|story|bug/i.test(t.name)) ||
    types.find((t) => !t.subtask);
  const sub = types.find((t) => t.subtask);
  return {
    projectId: proj.id,
    standardTypeId: standard?.id || null,
    standardTypeName: standard?.name || "Task",
    subtaskTypeId: sub?.id || null,
  };
}

async function getAvailableLinkType() {
  const res = await api
    .asUser()
    .requestJira(route`/rest/api/3/issueLinkType`, {
      headers: { Accept: "application/json" },
    });
  if (!res.ok) return "Blocks";
  const data = await res.json();
  const types = Array.isArray(data.issueLinkTypes) ? data.issueLinkTypes : [];
  const blocks = types.find((t) => /block/i.test(t.name));
  const relates = types.find((t) => /relat/i.test(t.name));
  return (blocks || relates || types[0])?.name || "Blocks";
}

export async function linkJiraIssues(blockedKey, blockerKey, linkTypeName) {
  const typeName = linkTypeName || (await getAvailableLinkType());
  // In Jira POST /rest/api/3/issueLink for "Blocks", inwardIssue blocks outwardIssue
  // (so GET on outwardIssue reports inwardIssue under "is blocked by").
  const res = await api.asUser().requestJira(route`/rest/api/3/issueLink`, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      type: { name: typeName },
      inwardIssue: { key: blockerKey },
      outwardIssue: { key: blockedKey },
    }),
  });
  return res.ok;
}

export async function createMitigationWorkItem({
  parentIssueKey,
  projectKey,
  summary,
  descriptionLines,
}) {
  const meta = await getProjectIssueTypes(projectKey);
  const useSubtask = Boolean(meta.subtaskTypeId && parentIssueKey);

  const fields = {
    project: { key: projectKey },
    summary: summary || `[ShipSense Mitigation] Release guardrail for ${parentIssueKey}`,
    description: toAdfDoc(
      descriptionLines?.length
        ? descriptionLines
        : [
            `Automated ShipSense mitigation task created for ${parentIssueKey}.`,
            "Acceptance Criteria: Verify upstream contract, feature-flag kill-switch, and rollback procedure before production cutover.",
          ]
    ),
    issuetype: useSubtask
      ? { id: meta.subtaskTypeId }
      : meta.standardTypeId
      ? { id: meta.standardTypeId }
      : { name: meta.standardTypeName },
  };

  if (useSubtask) {
    fields.parent = { key: parentIssueKey };
  }

  const res = await api.asUser().requestJira(route`/rest/api/3/issue`, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ fields }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Failed to create mitigation issue (${res.status}): ${errText.slice(0, 200)}`);
  }

  const created = await res.json();

  if (!useSubtask && parentIssueKey) {
    await linkJiraIssues(parentIssueKey, created.key);
  }

  return {
    key: created.key,
    id: created.id,
    isSubtask: useSubtask,
  };
}

/**
 * 1-Click Live Demo Scenario Seeder for Hackathon Judges & New Sandboxes:
 * Creates a realistic 4-issue release dependency chain + ADR in the current project.
 */
export async function seedRealisticDemoGraph(projectKey, anchorIssueKey = null) {
  const meta = await getProjectIssueTypes(projectKey);
  const issueTypeField = meta.standardTypeId
    ? { id: meta.standardTypeId }
    : { name: meta.standardTypeName };

  const specs = [
    {
      role: "UPSTREAM_BLOCKER",
      summary: "[ShipSense Demo] OAuth2 Session Token v3 Schema Migration",
      lines: [
        "Upstream identity schema change introducing rotating refresh claims.",
        "Acceptance Criteria: Backward-compatible dual-signing enabled for 14 days.",
      ],
    },
    {
      role: "RELEASE_CANDIDATE",
      summary: "[ShipSense Demo] Checkout Idempotency & Retry Coordinator",
      lines: [
        "Core payment orchestration upgrade preventing duplicate charges on network retries.",
        "Acceptance Criteria: Given a retried checkout request with identical idempotency-key, return cached settlement response within 40ms.",
        "Rollback Strategy: Controlled via feature-flag checkout.idempotency.v2 with instant fallback.",
      ],
    },
    {
      role: "DOWNSTREAM_1",
      summary: "[ShipSense Demo] Mobile SDK Payment Retry Handler",
      lines: [
        "Client retry backoff consumer depending on Checkout Idempotency v2 headers.",
        "Acceptance Criteria: Verify exponential jitter and idempotency header propagation.",
      ],
    },
    {
      role: "DOWNSTREAM_2",
      summary: "[ShipSense Demo] Finance Reconciliation Webhook Pipeline",
      lines: [
        "Downstream ledger consumer reading deduplicated settlement events.",
        "Acceptance Criteria: Zero duplicate ledger rows during replay stress test.",
      ],
    },
  ];

  const createdKeys = {};
  for (const item of specs) {
    if (anchorIssueKey && item.role === "RELEASE_CANDIDATE") {
      createdKeys.RELEASE_CANDIDATE = anchorIssueKey;
      continue;
    }
    const res = await api.asUser().requestJira(route`/rest/api/3/issue`, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        fields: {
          project: { key: projectKey },
          summary: item.summary,
          description: toAdfDoc(item.lines),
          issuetype: issueTypeField,
          labels: ["shipsense-demo", "release-graph"],
        },
      }),
    });

    if (res.ok) {
      const data = await res.json();
      createdKeys[item.role] = data.key;
    }
  }

  const linkType = await getAvailableLinkType();
  const centerKey = anchorIssueKey || createdKeys.RELEASE_CANDIDATE;

  // Wire multi-hop dependency topology:
  // UPSTREAM_BLOCKER blocks centerKey; centerKey blocks DOWNSTREAM_1 and DOWNSTREAM_2
  if (createdKeys.UPSTREAM_BLOCKER && centerKey) {
    await linkJiraIssues(centerKey, createdKeys.UPSTREAM_BLOCKER, linkType);
  }
  if (centerKey && createdKeys.DOWNSTREAM_1) {
    await linkJiraIssues(createdKeys.DOWNSTREAM_1, centerKey, linkType);
  }
  if (centerKey && createdKeys.DOWNSTREAM_2) {
    await linkJiraIssues(createdKeys.DOWNSTREAM_2, centerKey, linkType);
  }

  if (centerKey) {
    await saveArchitecturalDecision({
      issueKey: centerKey,
      projectKey,
      title: "Dual-Read Idempotency Key Envelope & Kill-Switch",
      decision:
        "Enforce deterministic SHA-256 idempotency keys in Redis + Postgres outbox before enabling downstream Mobile SDK retries.",
      rollbackPlan:
        "Toggle feature-flag checkout.idempotency.v2=false to revert immediately to legacy synchronous checkout path (<15s propagation).",
      blastRadiusNotes: `Touches ${createdKeys.DOWNSTREAM_1 || "Mobile SDK"} and ${
        createdKeys.DOWNSTREAM_2 || "Webhook Pipeline"
      }; gated until ${createdKeys.UPSTREAM_BLOCKER || "OAuth2 Migration"} completes.`,
      authorName: "ShipSense Architecture Guard",
    });
  }

  return {
    projectKey,
    centerKey,
    createdKeys,
    linkType,
  };
}
