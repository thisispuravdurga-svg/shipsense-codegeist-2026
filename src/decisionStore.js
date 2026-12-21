import { kvs } from "@forge/kvs";

function issueKeyStorage(issueKey) {
  return `shipsense:adr:issue:${String(issueKey).toUpperCase().trim()}`;
}

function projectLedgerStorage(projectKey) {
  return `shipsense:adr:project:${String(projectKey).toUpperCase().trim()}`;
}

export async function getIssueDecisions(issueKey) {
  if (!issueKey) return [];
  const list = await kvs.get(issueKeyStorage(issueKey));
  return Array.isArray(list) ? list : [];
}

export async function getProjectDecisions(projectKey) {
  if (!projectKey) return [];
  const list = await kvs.get(projectLedgerStorage(projectKey));
  return Array.isArray(list) ? list : [];
}

export async function saveArchitecturalDecision({
  issueKey,
  projectKey,
  title,
  decision,
  rollbackPlan,
  blastRadiusNotes,
  authorName,
  authorAccountId,
}) {
  const normalizedIssue = String(issueKey || "").toUpperCase().trim();
  const inferredProject =
    projectKey ||
    (normalizedIssue.includes("-") ? normalizedIssue.split("-")[0] : "GLOBAL");

  const entry = {
    id: `ADR-${Date.now().toString(36).toUpperCase()}`,
    issueKey: normalizedIssue,
    projectKey: String(inferredProject).toUpperCase().trim(),
    title: String(title || "Release Invariant & Guardrail Decision").trim(),
    decision: String(decision || "").trim(),
    rollbackPlan: String(rollbackPlan || "").trim(),
    blastRadiusNotes: String(blastRadiusNotes || "").trim(),
    status: "approved",
    authorName: authorName || "ShipSense User",
    authorAccountId: authorAccountId || null,
    createdAt: new Date().toISOString(),
  };

  const existingIssue = await getIssueDecisions(normalizedIssue);
  const updatedIssue = [entry, ...existingIssue].slice(0, 30);
  await kvs.set(issueKeyStorage(normalizedIssue), updatedIssue);

  const existingProject = await getProjectDecisions(entry.projectKey);
  const updatedProject = [entry, ...existingProject].slice(0, 60);
  await kvs.set(projectLedgerStorage(entry.projectKey), updatedProject);

  return entry;
}
