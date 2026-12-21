import test from "node:test";
import assert from "node:assert/strict";
import { evaluateShipReadiness } from "../src/riskEngine.js";
import { extractCloudId, extractPlainTextFromAdf } from "../src/graphService.js";

test("holds release when unresolved upstream blockers exist in Teamwork Graph", () => {
  const result = evaluateShipReadiness({
    issue: {
      key: "SHIP-42",
      summary: "Checkout Idempotency Coordinator",
      descriptionText:
        "Acceptance Criteria: Deduplicate retried checkout requests within 40ms. Rollback via feature-flag checkout.v2.",
      status: "In Review",
      priority: "High",
      assigneeName: "Aarav Mehta",
    },
    graph: {
      blockedBy: [
        { key: "SHIP-39", title: "OAuth2 Token v3 Schema", status: "In Progress" },
      ],
      blocks: [
        { key: "SHIP-45", title: "Mobile SDK Retry", status: "To Do" },
        { key: "SHIP-46", title: "Webhook Consumer", status: "To Do" },
      ],
      children: [],
      linked: [],
      goals: [{ id: "ari:cloud:townsquare:demo:goal/1" }],
      devArtifacts: [{ id: "pr-1", type: "PullRequest", title: "PR #1" }],
    },
    decisions: [
      {
        id: "ADR-1",
        decision: "Use Redis + Postgres outbox",
        rollbackPlan: "Toggle feature-flag checkout.v2=false",
        status: "approved",
      },
    ],
    assigneeWorkload: { activeCount: 3, teams: [{ id: "t1", name: "Payments" }] },
  });

  assert.equal(result.verdict, "HOLD_RELEASE");
  assert.equal(result.counts.unresolvedBlockers, 1);
  assert.ok(result.blastRadiusIndex >= 60);
  assert.ok(result.findings.some((f) => f.id === "UNRESOLVED_BLOCKERS"));
});

test("approves release with high score when blockers are Done and ADR + rollback exist", () => {
  const result = evaluateShipReadiness({
    issue: {
      key: "SHIP-101",
      summary: "Idempotent Webhook Dispatcher",
      descriptionText:
        "Acceptance Criteria: Given duplicate webhook event IDs, emit once. Controlled by canary feature-flag webhook.v2.",
      status: "In Review",
      priority: "High",
      assigneeName: "Priya Nair",
    },
    graph: {
      blockedBy: [
        { key: "SHIP-99", title: "Outbox Table Migration", status: "Done", statusCategory: "done" },
      ],
      blocks: [{ key: "SHIP-105", title: "Ledger Sync", status: "To Do" }],
      children: [{ key: "SHIP-102", title: "Replay unit tests", status: "Done" }],
      linked: [],
      goals: [{ id: "ari:cloud:townsquare:demo:goal/2" }],
      devArtifacts: [
        { id: "pr-88", type: "PullRequest", title: "feat: webhook dispatcher" },
      ],
    },
    decisions: [
      {
        id: "ADR-2",
        decision: "Enforce idempotency key constraint",
        rollbackPlan: "Disable feature-flag webhook.v2 for instant fallback",
        status: "approved",
      },
    ],
    assigneeWorkload: { activeCount: 2, teams: [{ id: "t1", name: "Core" }] },
  });

  assert.equal(result.verdict, "SHIP_WITH_CONFIDENCE");
  assert.ok(result.score >= 90, `Expected score >= 90, got ${result.score}`);
  assert.equal(result.counts.unresolvedBlockers, 0);
});

test("extractCloudId resolves cloudId from Rovo action payload, installContext, and issue self fallback", () => {
  assert.equal(
    extractCloudId({}, { context: { cloudId: "11111111-2222-3333-4444-555555555555" } }),
    "11111111-2222-3333-4444-555555555555"
  );
  assert.equal(
    extractCloudId({
      installContext: "ari:cloud:jira::site/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
    }),
    "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"
  );
  assert.equal(
    extractCloudId({
      installContext: "ari:cloud:jira:aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee:activation/123",
    }),
    "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"
  );
  assert.equal(
    extractCloudId({}, {}, "99999999-8888-7777-6666-555555555555"),
    "99999999-8888-7777-6666-555555555555"
  );
});

test("extractPlainTextFromAdf extracts multi-paragraph text cleanly", () => {
  const adf = {
    type: "doc",
    version: 1,
    content: [
      { type: "paragraph", content: [{ type: "text", text: "Acceptance Criteria: <40ms" }] },
      { type: "paragraph", content: [{ type: "text", text: "Rollback via feature-flag" }] },
    ],
  };
  assert.equal(
    extractPlainTextFromAdf(adf),
    "Acceptance Criteria: <40ms\nRollback via feature-flag"
  );
});
