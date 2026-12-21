import api, { route } from "@forge/api";

/**
 * Extracts plain readable text from Atlassian Document Format (ADF) or string.
 */
export function extractPlainTextFromAdf(node) {
  if (!node) return "";
  if (typeof node === "string") return node;
  if (Array.isArray(node)) {
    return node.map(extractPlainTextFromAdf).filter(Boolean).join(" ");
  }
  if (typeof node === "object") {
    if (node.type === "text" && typeof node.text === "string") {
      return node.text;
    }
    if (Array.isArray(node.content)) {
      const separator =
        node.type === "doc" ||
        node.type === "bulletList" ||
        node.type === "orderedList" ||
        node.type === "blockquote"
          ? "\n"
          : " ";
      return node.content
        .map(extractPlainTextFromAdf)
        .filter(Boolean)
        .join(separator);
    }
  }
  return "";
}

/**
 * Resolves cloudId reliably from Forge invocation context, Rovo/MCP action payload, or issue URL.
 */
export function extractCloudId(context = {}, payload = {}, fallbackCloudId = null) {
  if (context?.cloudId) return context.cloudId;
  if (payload?.context?.cloudId) return payload.context.cloudId;
  if (context?.payload?.context?.cloudId) return context.payload.context.cloudId;
  const installCtx = context?.installContext || payload?.context?.installContext || "";
  const siteMatch = String(installCtx).match(/ari:cloud:[a-z-]+::site\/([a-f0-9-]{20,})/i);
  if (siteMatch) return siteMatch[1];
  const match = String(installCtx).match(/ari:cloud:[a-z-]+:([a-f0-9-]{20,})/i);
  if (match) return match[1];
  return fallbackCloudId || null;
}

/**
 * Safe wrapper around api.asUser().requestTeamworkGraph(...)
 */
async function queryTeamworkGraph(query, variables, operationName) {
  try {
    const res = await api
      .asUser()
      .requestTeamworkGraph(query, variables, operationName);
    if (!res.ok) {
      return { ok: false, status: res.status, data: null };
    }
    const payload = await res.json();
    return {
      ok: !payload.errors || Boolean(payload.data),
      status: res.status,
      data: payload.data || null,
      errors: payload.errors || null,
    };
  } catch (err) {
    return { ok: false, error: err.message, data: null };
  }
}

/**
 * Fetches core Jira issue metadata, issue links, subtasks, and recent comments.
 */
export async function fetchJiraIssueDetails(issueKey) {
  const res = await api
    .asUser()
    .requestJira(
      route`/rest/api/3/issue/${issueKey}?fields=summary,description,status,priority,assignee,reporter,issuelinks,subtasks,parent,project,comment,labels,updated`,
      { headers: { Accept: "application/json" } }
    );

  if (!res.ok) {
    const body = await res.text();
    throw new Error(
      `Unable to read Jira issue ${issueKey} (HTTP ${res.status}): ${body.slice(0, 180)}`
    );
  }

  const raw = await res.json();
  const fields = raw.fields || {};
  const selfMatch = String(raw.self || "").match(/\/ex\/jira\/([a-f0-9-]{20,})\//i);
  const comments = (fields.comment?.comments || [])
    .slice(-5)
    .map((c) => extractPlainTextFromAdf(c.body));

  return {
    id: String(raw.id),
    key: raw.key,
    cloudId: selfMatch ? selfMatch[1] : null,
    projectKey: fields.project?.key || raw.key.split("-")[0],
    projectId: fields.project?.id ? String(fields.project.id) : null,
    projectName: fields.project?.name || "",
    summary: fields.summary || "",
    descriptionText: extractPlainTextFromAdf(fields.description),
    status: fields.status?.name || "To Do",
    statusCategory: fields.status?.statusCategory?.key || "",
    priority: fields.priority?.name || "Medium",
    assigneeAccountId: fields.assignee?.accountId || null,
    assigneeName: fields.assignee?.displayName || null,
    reporterName: fields.reporter?.displayName || null,
    labels: Array.isArray(fields.labels) ? fields.labels : [],
    updated: fields.updated || null,
    recentComments: comments,
    rawLinks: Array.isArray(fields.issuelinks) ? fields.issuelinks : [],
    rawSubtasks: Array.isArray(fields.subtasks) ? fields.subtasks : [],
    rawParent: fields.parent || null,
  };
}

/**
 * Searches Jira issues using the current /rest/api/3/search/jql endpoint
 * with automatic fallback for older sandbox sites.
 */
export async function searchJiraIssues(jql, maxResults = 15) {
  const fields = [
    "summary",
    "status",
    "priority",
    "assignee",
    "issuelinks",
    "subtasks",
    "updated",
    "description",
  ];

  let res = await api.asUser().requestJira(route`/rest/api/3/search/jql`, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ jql, maxResults, fields }),
  });

  if (!res.ok) {
    const fieldsCsv = fields.join(",");
    res = await api
      .asUser()
      .requestJira(
        route`/rest/api/3/search?jql=${jql}&maxResults=${maxResults}&fields=${fieldsCsv}`,
        { headers: { Accept: "application/json" } }
      );
  }

  if (!res.ok) {
    return [];
  }

  const data = await res.json();
  return Array.isArray(data.issues) ? data.issues : [];
}

function mapEdgesNodes(connection) {
  if (!connection || !Array.isArray(connection.edges)) return [];
  return connection.edges.map((e) => e?.node).filter(Boolean);
}

/**
 * Traverses Atlassian Teamwork Graph Curated Queries for a Jira Work Item
 * and merges results with live Jira issue relationships so every node is
 * hydrated with exact keys, statuses, and provenance tags.
 */
export async function fetchConnectedTeamworkContext(issue, cloudId) {
  const telemetry = {
    teamworkGraphConnected: false,
    queriesExecuted: [],
    workItemAri: cloudId ? `ari:cloud:jira:${cloudId}:issue/${issue.id}` : null,
    userAri: issue.assigneeAccountId
      ? `ari:cloud:identity::user/${issue.assigneeAccountId}`
      : null,
  };

  // Seed baseline relationships from Jira REST API links
  const blockedByMap = new Map();
  const blocksMap = new Map();
  const linkedMap = new Map();
  const childrenMap = new Map();

  for (const link of issue.rawLinks) {
    const typeName = String(link.type?.name || "").toLowerCase();
    const inwardDesc = String(link.type?.inward || "").toLowerCase();
    const outwardDesc = String(link.type?.outward || "").toLowerCase();

    if (link.inwardIssue) {
      const item = {
        id: String(link.inwardIssue.id),
        key: link.inwardIssue.key,
        title: link.inwardIssue.fields?.summary || link.inwardIssue.key,
        status: link.inwardIssue.fields?.status?.name || "Open",
        statusCategory:
          link.inwardIssue.fields?.status?.statusCategory?.key || "",
        source: "jira+graph",
      };
      if (inwardDesc.includes("blocked by") || typeName.includes("block")) {
        blockedByMap.set(item.key || item.id, item);
      } else {
        linkedMap.set(item.key || item.id, item);
      }
    }

    if (link.outwardIssue) {
      const item = {
        id: String(link.outwardIssue.id),
        key: link.outwardIssue.key,
        title: link.outwardIssue.fields?.summary || link.outwardIssue.key,
        status: link.outwardIssue.fields?.status?.name || "Open",
        statusCategory:
          link.outwardIssue.fields?.status?.statusCategory?.key || "",
        source: "jira+graph",
      };
      if (outwardDesc.includes("blocks") || typeName.includes("block")) {
        blocksMap.set(item.key || item.id, item);
      } else {
        linkedMap.set(item.key || item.id, item);
      }
    }
  }

  for (const sub of issue.rawSubtasks) {
    childrenMap.set(sub.key || String(sub.id), {
      id: String(sub.id),
      key: sub.key,
      title: sub.fields?.summary || sub.key,
      status: sub.fields?.status?.name || "Open",
      statusCategory: sub.fields?.status?.statusCategory?.key || "",
      source: "jira+graph",
    });
  }

  const goals = [];
  const devArtifacts = [];
  let assigneeActiveCount = 0;
  const assigneeTeams = [];

  // Execute Teamwork Graph Curated GraphQL Queries
  if (telemetry.workItemAri) {
    const buildWorkItemGraphQuery = (itemFields) => `
      query shipsense_workItemContext($workItemAri: ID!) {
        blockedBy: jiraWorkItemHierarchy(id: $workItemAri, kinds: [BLOCKED_BY], first: 20) {
          edges {
            node {
              ... on JiraWorkItem {
                ${itemFields}
              }
            }
          }
        }
        blocks: jiraWorkItemHierarchy(id: $workItemAri, kinds: [BLOCKS], first: 20) {
          edges {
            node {
              ... on JiraWorkItem {
                ${itemFields}
              }
            }
          }
        }
        children: jiraWorkItemHierarchy(id: $workItemAri, kinds: [CHILD], first: 20) {
          edges {
            node {
              ... on JiraWorkItem {
                ${itemFields}
              }
            }
          }
        }
        linked: jiraWorkItemHierarchy(id: $workItemAri, kinds: [LINKED], first: 20) {
          edges {
            node {
              ... on JiraWorkItem {
                ${itemFields}
              }
            }
          }
        }
        goals: jiraWorkItemGoals(id: $workItemAri, first: 10) {
          edges {
            node {
              __typename
              ... on AtlassianGoal {
                id
              }
            }
          }
        }
        artifacts: jiraWorkItemDevelopmentArtifacts(id: $workItemAri, first: 25) {
          edges {
            node {
              __typename
              ... on ExternalPullRequest {
                id
                title
              }
              ... on ExternalDeployment {
                id
              }
              ... on ExternalBuild {
                id
              }
              ... on ExternalRepository {
                id
                name
              }
            }
          }
        }
      }
    `;

    let twgRes = await queryTeamworkGraph(
      buildWorkItemGraphQuery("id key summary status { name }"),
      { workItemAri: telemetry.workItemAri },
      "shipsense_workItemContext"
    );
    if (!twgRes.ok || !twgRes.data) {
      twgRes = await queryTeamworkGraph(
        buildWorkItemGraphQuery("id summary status { name }"),
        { workItemAri: telemetry.workItemAri },
        "shipsense_workItemContext"
      );
    }
    telemetry.queriesExecuted.push("shipsense_workItemContext");

    if (twgRes.ok && twgRes.data) {
      telemetry.teamworkGraphConnected = true;

      const mergeNodes = (conn, targetMap) => {
        for (const n of mapEdgesNodes(conn)) {
          const nodeSummary = n.summary || n.title || "";
          const existing = [...targetMap.values()].find(
            (v) =>
              (n.key && v.key === n.key) ||
              n.id?.endsWith(`/${v.id}`) ||
              (nodeSummary && v.title === nodeSummary)
          );
          if (existing) {
            existing.source = "teamwork-graph";
            existing.ari = n.id;
            if (n.key && !existing.key) existing.key = n.key;
            if (nodeSummary && (!existing.title || existing.title === existing.key)) {
              existing.title = nodeSummary;
            }
          } else if (n.id) {
            const resolvedKey = n.key || n.id.split("/").pop();
            targetMap.set(n.key || n.id, {
              id: n.id,
              key: resolvedKey,
              title: nodeSummary || resolvedKey || n.id,
              status: n.status?.name || "Open",
              statusCategory: "",
              source: "teamwork-graph",
              ari: n.id,
            });
          }
        }
      };

      mergeNodes(twgRes.data.blockedBy, blockedByMap);
      mergeNodes(twgRes.data.blocks, blocksMap);
      mergeNodes(twgRes.data.children, childrenMap);
      mergeNodes(twgRes.data.linked, linkedMap);

      for (const g of mapEdgesNodes(twgRes.data.goals)) {
        goals.push({
          id: g.id,
          type: g.__typename || "AtlassianGoal",
          source: "teamwork-graph",
        });
      }

      for (const art of mapEdgesNodes(twgRes.data.artifacts)) {
        const typename = String(art.__typename || "");
        let type = "Artifact";
        if (typename.includes("PullRequest")) type = "PullRequest";
        else if (typename.includes("Deployment")) type = "Deployment";
        else if (typename.includes("Build")) type = "Build";
        else if (typename.includes("Repository")) type = "Repository";

        devArtifacts.push({
          id: art.id,
          type,
          title: art.title || art.name || art.id,
          source: "teamwork-graph",
        });
      }
    }
  }

  // Query Assignee WIP & Team Membership from Teamwork Graph
  if (telemetry.userAri) {
    const userGraphQuery = `
      query shipsense_ownerContext($userId: ID!) {
        assigned: atlassianUserAssignedJiraWorkItems(userId: $userId, first: 25) {
          edges {
            node {
              ... on JiraWorkItem {
                id
                summary
                status { name }
              }
            }
          }
        }
        teams: atlassianUserInTeams(userId: $userId, first: 10) {
          edges {
            node {
              __typename
              ... on AtlassianTeam {
                id
              }
            }
          }
        }
      }
    `;

    const userRes = await queryTeamworkGraph(
      userGraphQuery,
      { userId: telemetry.userAri },
      "shipsense_ownerContext"
    );
    telemetry.queriesExecuted.push("shipsense_ownerContext");

    if (userRes.ok && userRes.data) {
      telemetry.teamworkGraphConnected = true;
      const assignedNodes = mapEdgesNodes(userRes.data.assigned);
      assigneeActiveCount = assignedNodes.filter(
        (n) => !/done|closed|resolved|complete/i.test(n.status?.name || "")
      ).length;

      for (const t of mapEdgesNodes(userRes.data.teams)) {
        assigneeTeams.push({
          id: t.id,
          name: `Team ${String(t.id).split("/").pop().slice(0, 8)}`,
        });
      }
    }
  }

  // Fallback WIP count via JQL if Teamwork Graph user scope returned 0
  if (assigneeActiveCount === 0 && issue.assigneeAccountId) {
    const activeIssues = await searchJiraIssues(
      `assignee = "${issue.assigneeAccountId}" AND statusCategory != Done`,
      20
    );
    assigneeActiveCount = activeIssues.length;
  }

  return {
    telemetry,
    graph: {
      blockedBy: [...blockedByMap.values()],
      blocks: [...blocksMap.values()],
      children: [...childrenMap.values()],
      linked: [...linkedMap.values()],
      goals,
      devArtifacts,
    },
    assigneeWorkload: {
      activeCount: assigneeActiveCount,
      teams: assigneeTeams,
    },
  };
}
