import { invoke, router } from "@forge/bridge";

const state = {
  loading: true,
  busyAction: "",
  banner: null,
  bannerType: "info",
  activeTab: "topology", // topology | findings | adr
  data: null,
};

function esc(val) {
  return String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function getDemoFallback() {
  return {
    mode: "issue",
    issue: {
      key: "SHIP-42",
      projectKey: "SHIP",
      projectName: "Core Checkout Platform",
      summary: "Checkout Idempotency & Multi-Region Retry Coordinator",
      status: "In Review",
      priority: "High",
      assigneeName: "Aarav Mehta",
    },
    telemetry: {
      teamworkGraphConnected: true,
      workItemAri: "ari:cloud:jira:demo-tenant:issue/10042",
      queriesExecuted: ["shipsense_workItemContext", "shipsense_ownerContext"],
    },
    graph: {
      blockedBy: [
        {
          key: "SHIP-39",
          title: "OAuth2 Session Token v3 Schema Migration",
          status: "In Progress",
          source: "teamwork-graph",
        },
      ],
      blocks: [
        {
          key: "SHIP-45",
          title: "Mobile SDK Payment Retry Handler",
          status: "To Do",
          source: "teamwork-graph",
        },
        {
          key: "SHIP-46",
          title: "Finance Reconciliation Webhook Pipeline",
          status: "To Do",
          source: "teamwork-graph",
        },
      ],
      children: [
        {
          key: "SHIP-43",
          title: "Add Redis outbox TTL & replay stress test",
          status: "Done",
          source: "teamwork-graph",
        },
      ],
      linked: [],
      goals: [{ id: "ari:cloud:townsquare:demo:goal/Q4-99-999-UPTIME", type: "AtlassianGoal" }],
      devArtifacts: [
        { id: "pr-418", type: "PullRequest", title: "feat(checkout): deterministic SHA-256 idempotency envelope" },
      ],
    },
    decisions: [
      {
        id: "ADR-K9X2M1",
        issueKey: "SHIP-42",
        title: "Dual-Read Idempotency Key Envelope & Kill-Switch",
        decision: "Enforce deterministic SHA-256 idempotency keys in Redis + Postgres outbox before enabling Mobile SDK retries.",
        rollbackPlan: "Toggle feature-flag checkout.idempotency.v2=false (<15s propagation).",
        blastRadiusNotes: "Impacts SHIP-45 and SHIP-46; gated on SHIP-39.",
        authorName: "ShipSense Architecture Guard",
        createdAt: new Date().toISOString(),
      },
    ],
    assessment: {
      score: 74,
      verdict: "HOLD_RELEASE",
      verdictLabel: "Hold — Blockers / High Risk",
      blastRadiusIndex: 86,
      breakdown: {
        dependencyTopology: { score: 17, max: 30 },
        decisionReadiness: { score: 25, max: 25 },
        deliveryArtifacts: { score: 20, max: 20 },
        ownershipAndLoad: { score: 12, max: 15 },
        specificationClarity: { score: 10, max: 10 },
      },
      counts: {
        unresolvedBlockers: 1,
        downstreamDependents: 2,
        openChildren: 0,
        decisions: 1,
        pullRequests: 1,
        deployments: 0,
        linkedGoals: 1,
        assigneeActiveWip: 4,
      },
      findings: [
        {
          id: "UNRESOLVED_BLOCKERS",
          severity: "critical",
          dimension: "Dependency Topology",
          title: "1 unresolved upstream blocker in Teamwork Graph",
          detail: "Blocked by SHIP-39 (In Progress). Shipping before upstream token migration risks broken claims.",
        },
        {
          id: "HIGH_BLAST_RADIUS",
          severity: "warning",
          dimension: "Blast Radius",
          title: "High downstream blast radius (2 dependent work items)",
          detail: "Changes directly impact SHIP-45 (Mobile SDK) and SHIP-46 (Finance Webhook).",
        },
      ],
      mitigations: [
        {
          action: "RESOLVE_OR_DECOUPLE_BLOCKERS",
          title: "Decouple or resolve SHIP-39 behind a feature flag",
          suggestedSubtaskSummary: "[ShipSense Mitigation] Gate SHIP-42 dependency on SHIP-39 behind dual-token validator",
          priority: "High",
        },
      ],
    },
  };
}

async function safeInvoke(fnName, payload = {}) {
  try {
    return await invoke(fnName, payload);
  } catch (err) {
    // Allow standalone preview outside Atlassian iframe
    if (
      String(err?.message || "").includes("Unable to establish") ||
      window.parent === window
    ) {
      return getDemoFallback();
    }
    throw err;
  }
}

async function loadInitial(forceProjectView = false) {
  state.loading = true;
  state.banner = null;
  render();
  try {
    state.data = await safeInvoke("getContextData", { forceProjectView });
  } catch (err) {
    state.bannerType = "error";
    state.banner = err.message || "Failed to load Teamwork Graph context.";
  } finally {
    state.loading = false;
    render();
  }
}

function verdictPillClass(verdict) {
  if (verdict === "SHIP_WITH_CONFIDENCE") return "ss-pill ss-pill-ok";
  if (verdict === "SHIP_WITH_GUARDRAILS") return "ss-pill ss-pill-warn";
  return "ss-pill ss-pill-crit";
}

function ringColor(verdict) {
  if (verdict === "SHIP_WITH_CONFIDENCE") return "#1f845a";
  if (verdict === "SHIP_WITH_GUARDRAILS") return "#b65c02";
  return "#c9372c";
}

function renderIssueView(d) {
  const a = d.assessment;
  const color = ringColor(a.verdict);
  const deg = Math.round((a.score / 100) * 360);

  const dims = [
    ["Dependency & Blocker Topology", a.breakdown.dependencyTopology],
    ["Architectural Decision & Rollback", a.breakdown.decisionReadiness],
    ["PR, Build & Deployment Artifacts", a.breakdown.deliveryArtifacts],
    ["Owner WIP & Team Coverage", a.breakdown.ownershipAndLoad],
    ["Specification & Goal Alignment", a.breakdown.specificationClarity],
  ];

  const renderNodeList = (items, emptyMsg) => {
    if (!items || items.length === 0) {
      return `<div style="font-size:12px;color:var(--text-muted);padding:6px 2px;">${esc(emptyMsg)}</div>`;
    }
    return items
      .map(
        (n) => `
      <div class="ss-node" data-open-issue="${esc(n.key || "")}">
        <div class="ss-node-top">
          <span style="color:var(--brand);">${esc(n.key || n.type || "NODE")}</span>
          <span class="ss-pill ss-pill-neutral">${esc(n.status || n.source || "Graph")}</span>
        </div>
        <div>${esc(n.title || n.id || "")}</div>
      </div>`
      )
      .join("");
  };

  let tabContent = "";
  if (state.activeTab === "topology") {
    tabContent = `
      <div class="ss-topology">
        <div class="ss-lane">
          <div class="ss-lane-title">Upstream Blockers (${d.graph.blockedBy.length})</div>
          ${renderNodeList(d.graph.blockedBy, "No upstream blockers in Teamwork Graph")}
          <div class="ss-lane-title" style="margin-top:6px;">Linked Goals (${d.graph.goals.length})</div>
          ${renderNodeList(
            d.graph.goals.map((g) => ({
              key: "GOAL",
              title: String(g.id).split("/").pop(),
              status: "TWG",
            })),
            "No linked Townsquare goals"
          )}
        </div>

        <div class="ss-lane ss-lane-center">
          <div class="ss-lane-title">Evaluated Work Item</div>
          <div class="ss-node" style="cursor:default;border-color:#0c66e4;">
            <div class="ss-node-top">
              <span style="color:var(--brand);font-size:13px;">${esc(d.issue.key)}</span>
              <span class="ss-pill ss-pill-neutral">${esc(d.issue.status)}</span>
            </div>
            <div style="font-weight:600;margin-bottom:4px;">${esc(d.issue.summary)}</div>
            <div style="font-size:11.5px;color:var(--text-secondary);">
              Owner: <strong>${esc(d.issue.assigneeName || "Unassigned")}</strong> (${a.counts.assigneeActiveWip} active WIP) · Priority: <strong>${esc(d.issue.priority)}</strong>
            </div>
          </div>

          <div class="ss-lane-title" style="margin-top:6px;">Child Subtasks (${d.graph.children.length}) &amp; Dev Artifacts (${d.graph.devArtifacts.length})</div>
          ${renderNodeList(
            [
              ...d.graph.children,
              ...d.graph.devArtifacts.map((art) => ({
                key: art.type.toUpperCase(),
                title: art.title,
                status: "Artifact",
              })),
            ],
            "No subtasks or linked PR/Deploy artifacts yet"
          )}
        </div>

        <div class="ss-lane">
          <div class="ss-lane-title">Downstream Blast Radius (${d.graph.blocks.length})</div>
          ${renderNodeList(d.graph.blocks, "No downstream dependent work items")}
          <div class="ss-lane-title" style="margin-top:6px;">Related Context (${d.graph.linked.length})</div>
          ${renderNodeList(d.graph.linked, "No additional cross-linked items")}
        </div>
      </div>
    `;
  } else if (state.activeTab === "findings") {
    tabContent = `
      <div>
        ${
          a.findings.length === 0
            ? `<div class="ss-finding">All Teamwork Graph dependencies, ADRs, and rollback guardrails passed inspection.</div>`
            : a.findings
                .map(
                  (f) => `
            <div class="ss-finding ss-finding-${esc(f.severity)}">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:2px;">
                <strong>${esc(f.title)}</strong>
                <span class="ss-pill ss-pill-neutral">${esc(f.dimension)}</span>
              </div>
              <div style="font-size:12.5px;color:var(--text-secondary);">${esc(f.detail)}</div>
            </div>`
                )
                .join("")
        }

        ${
          a.mitigations.length > 0
            ? `
          <div style="margin-top:12px;">
            <div class="ss-lane-title" style="margin-bottom:8px;">1-Click Automated Guardrail Actions</div>
            ${a.mitigations
              .map(
                (m, idx) => `
              <div class="ss-card" style="display:flex;justify-content:space-between;align-items:center;gap:10px;padding:10px 12px;margin-bottom:8px;">
                <div>
                  <div style="font-weight:600;">${esc(m.title)}</div>
                  <div style="font-size:12px;color:var(--text-muted);">${esc(m.suggestedSubtaskSummary)}</div>
                </div>
                <button class="ss-btn ss-btn-primary" data-create-mitigation="${idx}" ${
                  state.busyAction ? "disabled" : ""
                }>
                  Create Guardrail Task
                </button>
              </div>`
              )
              .join("")}
          </div>`
            : ""
        }
      </div>
    `;
  } else {
    tabContent = `
      <div>
        <form id="adr-form" class="ss-card" style="background:var(--bg-subtle);margin-bottom:12px;">
          <div style="font-weight:700;margin-bottom:8px;">Record Architectural Decision &amp; Rollback Plan (Synced to Forge KVS + Jira)</div>
          <div class="ss-form-grid">
            <input class="ss-input" name="title" placeholder="Decision title (e.g., Dual-read schema contract & feature-flag gate)" required />
            <textarea class="ss-textarea" name="decision" rows="2" placeholder="Architectural invariant / trade-off decided by the team..." required></textarea>
            <input class="ss-input" name="rollbackPlan" placeholder="Rollback / kill-switch (e.g., Toggle feature-flag checkout.v2=false)" required />
            <input class="ss-input" name="blastRadiusNotes" placeholder="Downstream teams or services affected (optional)" />
          </div>
          <button type="submit" class="ss-btn ss-btn-primary" ${
            state.busyAction ? "disabled" : ""
          }>Save ADR &amp; Recalculate Ship Score</button>
        </form>

        <div class="ss-lane-title" style="margin-bottom:8px;">Recorded Decisions for ${esc(d.issue.key)} (${d.decisions.length})</div>
        ${
          d.decisions.length === 0
            ? `<div style="font-size:12.5px;color:var(--text-muted);">No ADRs logged yet. Recording an ADR with a rollback strategy increases Ship-Confidence by up to +25 pts.</div>`
            : d.decisions
                .map(
                  (adr) => `
            <div class="ss-card" style="margin-bottom:8px;padding:10px 12px;">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">
                <strong>${esc(adr.id)} · ${esc(adr.title)}</strong>
                <span class="ss-pill ss-pill-ok">Approved</span>
              </div>
              <div style="font-size:12.5px;margin-bottom:4px;">${esc(adr.decision)}</div>
              ${
                adr.rollbackPlan
                  ? `<div style="font-size:12px;color:var(--ok);"><strong>Rollback Switch:</strong> ${esc(adr.rollbackPlan)}</div>`
                  : ""
              }
              <div style="font-size:11px;color:var(--text-muted);margin-top:4px;">
                Logged by ${esc(adr.authorName)} · ${esc(String(adr.createdAt || "").slice(0, 19).replace("T", " "))} UTC
              </div>
            </div>`
                )
                .join("")
        }
      </div>
    `;
  }

  return `
    <div class="ss-hero-grid">
      <div class="ss-card ss-gauge-card">
        <div class="ss-ring" style="background:conic-gradient(${color} ${deg}deg, #e4e6ea ${deg}deg);">
          <div class="ss-ring-inner">
            <div class="ss-score-num" style="color:${color};">${a.score}</div>
            <div class="ss-score-cap">Confidence</div>
          </div>
        </div>
        <span class="${verdictPillClass(a.verdict)}">${esc(a.verdictLabel)}</span>
        <div style="font-size:12px;color:var(--text-secondary);margin-top:8px;">
          Blast-Radius Index: <strong>${a.blastRadiusIndex}/100</strong>
        </div>
        <div style="font-size:11px;color:var(--text-muted);margin-top:4px;">
          ${
            d.telemetry?.teamworkGraphConnected
              ? "● Teamwork Graph API Connected"
              : "● Jira Live Context Hydrated"
          }
        </div>
      </div>

      <div class="ss-card">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;flex-wrap:wrap;gap:6px;">
          <div>
            <div style="font-weight:700;font-size:14px;">5-Dimension Connected Context Breakdown</div>
            <div style="font-size:11.5px;color:var(--text-muted);">
              ARI: ${esc(d.telemetry?.workItemAri || d.issue.key)} · Accessible via Rovo Agent &amp; Atlassian MCP
            </div>
          </div>
          <button class="ss-btn" id="btn-post-brief" ${state.busyAction ? "disabled" : ""}>
            Post Brief to Issue
          </button>
        </div>

        ${dims
          .map(([label, item]) => {
            const pct = Math.round((item.score / item.max) * 100);
            return `
            <div class="ss-dim-row">
              <div class="ss-dim-head">
                <span>${esc(label)}</span>
                <strong>${item.score} / ${item.max}</strong>
              </div>
              <div class="ss-bar-track">
                <div class="ss-bar-fill" style="width:${pct}%;"></div>
              </div>
            </div>`;
          })
          .join("")}
      </div>
    </div>

    <div class="ss-card">
      <div class="ss-tabs">
        <button class="ss-tab ${state.activeTab === "topology" ? "active" : ""}" data-tab="topology">
          Teamwork Graph Blast Radius
        </button>
        <button class="ss-tab ${state.activeTab === "findings" ? "active" : ""}" data-tab="findings">
          Risk Findings &amp; Guardrails (${a.findings.length})
        </button>
        <button class="ss-tab ${state.activeTab === "adr" ? "active" : ""}" data-tab="adr">
          Decision Ledger / ADRs (${d.decisions.length})
        </button>
      </div>
      <div style="margin-top:12px;">
        ${tabContent}
      </div>
    </div>
  `;
}

function renderProjectView(d) {
  const m = d.summaryMetrics || {};
  return `
    <div class="ss-kpi-grid">
      <div class="ss-kpi">
        <div style="font-size:11.5px;color:var(--text-muted);">Avg Ship Confidence</div>
        <div class="ss-kpi-val" style="color:var(--brand);">${m.averageConfidence ?? 100}/100</div>
      </div>
      <div class="ss-kpi">
        <div style="font-size:11.5px;color:var(--text-muted);">Hold / Blocked Items</div>
        <div class="ss-kpi-val" style="color:var(--crit);">${m.holdCount ?? 0}</div>
      </div>
      <div class="ss-kpi">
        <div style="font-size:11.5px;color:var(--text-muted);">Guardrail Warnings</div>
        <div class="ss-kpi-val" style="color:var(--warn);">${m.cautionCount ?? 0}</div>
      </div>
      <div class="ss-kpi">
        <div style="font-size:11.5px;color:var(--text-muted);">Architectural Decisions</div>
        <div class="ss-kpi-val" style="color:var(--ok);">${m.totalDecisionsLogged ?? 0}</div>
      </div>
    </div>

    <div class="ss-card">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;flex-wrap:wrap;gap:8px;">
        <div>
          <div style="font-weight:700;font-size:14px;">Project Release Confidence Radar (${esc(d.projectKey)})</div>
          <div style="font-size:12px;color:var(--text-muted);">Click Inspect on any work item to traverse its Teamwork Graph blast radius &amp; record ADRs.</div>
        </div>
      </div>

      ${
        !d.items || d.items.length === 0
          ? `<div style="padding:16px;text-align:center;color:var(--text-secondary);">
              No issues found in this project yet. Click <strong>Seed Demo Graph</strong> in the top bar to generate a live 4-issue linked dependency topology!
            </div>`
          : `
        <div style="overflow-x:auto;">
          <table class="ss-table">
            <thead>
              <tr>
                <th>Work Item</th>
                <th>Verdict</th>
                <th>Score</th>
                <th>Blockers / Blast</th>
                <th>Primary Context Signal</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              ${d.items
                .map(
                  (item) => `
                <tr>
                  <td>
                    <strong>${esc(item.key)}</strong>
                    <div style="font-size:12px;color:var(--text-secondary);">${esc(item.summary)}</div>
                  </td>
                  <td><span class="${verdictPillClass(item.verdict)}">${esc(item.verdictLabel)}</span></td>
                  <td><strong>${item.score}/100</strong></td>
                  <td>${item.unresolvedBlockers} blk · ${item.downstreamDependents} dep</td>
                  <td style="font-size:12px;color:var(--text-secondary);">${esc(item.topFinding)}</td>
                  <td>
                    <button class="ss-btn" data-inspect-key="${esc(item.key)}" ${
                    state.busyAction ? "disabled" : ""
                  }>Inspect</button>
                  </td>
                </tr>`
                )
                .join("")}
            </tbody>
          </table>
        </div>`
      }
    </div>
  `;
}

function render() {
  const root = document.getElementById("app");
  if (!root) return;

  const isIssueMode = state.data?.mode === "issue";

  root.innerHTML = `
    <div class="ss-topbar">
      <div class="ss-brand">
        <div>
          <div class="ss-brand-title">ShipSense · Teamwork Graph Release Guardian</div>
          <div class="ss-brand-sub">Connected Blast-Radius, ADR Ledger &amp; Rovo / Atlassian MCP Tools</div>
        </div>
      </div>
      <div class="ss-actions">
        ${
          isIssueMode
            ? `<button class="ss-btn ss-btn-ghost" id="btn-project-radar" ${
                state.busyAction ? "disabled" : ""
              }>Project Radar</button>`
            : ""
        }
        <button class="ss-btn ss-btn-ghost" id="btn-seed-demo" ${
          state.busyAction ? "disabled" : ""
        }>
          ${state.busyAction === "seed" ? "Seeding Graph…" : "Seed Demo Graph"}
        </button>
        <button class="ss-btn ss-btn-ghost" id="btn-refresh" ${
          state.busyAction ? "disabled" : ""
        }>Refresh</button>
      </div>
    </div>

    ${
      state.banner
        ? `<div class="ss-banner ${
            state.bannerType === "error" ? "ss-banner-error" : "ss-banner-info"
          }">
            <span>${esc(state.banner)}</span>
          </div>`
        : ""
    }

    ${
      state.loading
        ? `<div class="ss-card">Traversing Atlassian Teamwork Graph &amp; evaluating release readiness…</div>`
        : state.data
        ? isIssueMode
          ? renderIssueView(state.data)
          : renderProjectView(state.data)
        : `<div class="ss-card">Unable to load context. Click Refresh to retry.</div>`
    }
  `;

  attachHandlers();
}

function attachHandlers() {
  document.getElementById("btn-refresh")?.addEventListener("click", () => {
    loadInitial(state.data?.mode === "project");
  });

  document.getElementById("btn-project-radar")?.addEventListener("click", () => {
    loadInitial(true);
  });

  document.getElementById("btn-seed-demo")?.addEventListener("click", async () => {
    state.busyAction = "seed";
    state.bannerType = "info";
    state.banner = "Creating linked multi-issue demo topology & ADR in Jira…";
    render();
    try {
      const res = await safeInvoke("seedDemoScenario", {
        issueKey: state.data?.issue?.key || null,
        projectKey: state.data?.issue?.projectKey || state.data?.projectKey || null,
      });
      state.data = res;
      state.banner = `Demo graph seeded (${
        res.seeded?.centerKey || "4 linked issues + ADR"
      }). Teamwork Graph & Rovo/MCP tools are ready to test!`;
    } catch (err) {
      state.bannerType = "error";
      state.banner = err.message;
    } finally {
      state.busyAction = "";
      render();
    }
  });

  document.getElementById("btn-post-brief")?.addEventListener("click", async () => {
    if (!state.data?.issue?.key) return;
    state.busyAction = "brief";
    render();
    try {
      await safeInvoke("postReadinessBrief", { issueKey: state.data.issue.key });
      state.bannerType = "info";
      state.banner = `Posted structured ShipSense Release Confidence Brief to ${state.data.issue.key} comments.`;
    } catch (err) {
      state.bannerType = "error";
      state.banner = err.message;
    } finally {
      state.busyAction = "";
      render();
    }
  });

  document.querySelectorAll("[data-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.activeTab = btn.getAttribute("data-tab");
      render();
    });
  });

  document.querySelectorAll("[data-open-issue]").forEach((el) => {
    el.addEventListener("click", () => {
      const key = el.getAttribute("data-open-issue");
      if (key && /^[A-Z][A-Z0-9_]*-\d+$/.test(key)) {
        router.open(`/browse/${key}`).catch(() => {});
      }
    });
  });

  document.querySelectorAll("[data-inspect-key]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const issueKey = btn.getAttribute("data-inspect-key");
      if (!issueKey) return;
      state.busyAction = "inspect";
      render();
      try {
        state.data = await safeInvoke("inspectIssue", { issueKey });
        state.activeTab = "topology";
      } catch (err) {
        state.bannerType = "error";
        state.banner = err.message;
      } finally {
        state.busyAction = "";
        render();
      }
    });
  });

  document.querySelectorAll("[data-create-mitigation]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const idx = Number(btn.getAttribute("data-create-mitigation"));
      const m = state.data?.assessment?.mitigations?.[idx];
      if (!m || !state.data?.issue?.key) return;
      state.busyAction = "mitigate";
      render();
      try {
        const res = await safeInvoke("createMitigation", {
          issueKey: state.data.issue.key,
          projectKey: state.data.issue.projectKey,
          summary: m.suggestedSubtaskSummary,
          detail: m.title,
        });
        if (res.intel) state.data = { mode: "issue", ...res.intel };
        state.bannerType = "info";
        state.banner = `Created guardrail work item ${res.created?.key || "in Jira"} and updated graph assessment.`;
      } catch (err) {
        state.bannerType = "error";
        state.banner = err.message;
      } finally {
        state.busyAction = "";
        render();
      }
    });
  });

  document.getElementById("adr-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!state.data?.issue?.key) return;
    const fd = new FormData(e.target);
    state.busyAction = "adr";
    render();
    try {
      const res = await safeInvoke("recordDecision", {
        issueKey: state.data.issue.key,
        projectKey: state.data.issue.projectKey,
        title: fd.get("title"),
        decision: fd.get("decision"),
        rollbackPlan: fd.get("rollbackPlan"),
        blastRadiusNotes: fd.get("blastRadiusNotes"),
      });
      if (res.intel) state.data = { mode: "issue", ...res.intel };
      state.bannerType = "info";
      state.banner = `Recorded ${res.savedDecision?.id || "ADR"} and recalculated Ship-Confidence Score!`;
    } catch (err) {
      state.bannerType = "error";
      state.banner = err.message;
    } finally {
      state.busyAction = "";
      render();
    }
  });
}

loadInitial(false);
