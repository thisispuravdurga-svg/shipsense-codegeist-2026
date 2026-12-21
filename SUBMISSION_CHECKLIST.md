# ShipSense: Codegeist 2026 submission checklist

Deadline: **Dec 22, 2026 3:00pm EST = Dec 23, 1:30am IST** (Devpost page, GMT+5:30).
Aim to submit by Dec 22, 6:00pm IST so there is slack for upload problems.

## 1. Deploy (needs your Atlassian account)
1. Create a free dev site: https://go.atlassian.com/cloud-dev
2. Create a Forge-scoped API token: https://go.atlassian.com/forge-cli-api-token ("Create API token with scopes" -> select **Forge** -> Copy)
3. In PowerShell, from this folder: `powershell -ExecutionPolicy Bypass -File .\deploy-shipsense.ps1`
   (detects your copied token from Clipboard on Enter or lets you paste it, verifies `forge whoami`, builds UI, runs tests, `forge register --accept-terms`, `forge lint`, `forge deploy -e production`, and `forge install --confirm-scopes`)
4. Open https://developer.atlassian.com/console/myapps/ > ShipSense > Distribution > enable sharing (Production). Copy the install link.

## 2. Smoke test on your site (do all of these before recording)
- [ ] Project sidebar shows "ShipSense Release Radar"
- [ ] Issue panel "ShipSense Release Confidence" loads
- [ ] "Seed Demo Graph" creates 4 linked issues
- [ ] Score and blockers appear; Teamwork Graph calls return data (if they error, note what the panel shows and fix before recording)
- [ ] "Create Guardrail Task" creates a Jira issue
- [ ] Recording an ADR recalculates the score and adds a Jira comment
- [ ] Rovo Chat: "ShipSense Release Guardian" answers a conversation starter using the actions
- [ ] Atlassian MCP route (optional): only claim it if you actually tested it

## 3. Video (under 5 min, public on YouTube)
Suggested flow: problem (20s) > seed graph (20s) > issue panel score + blockers (60s) > guardrail task (30s) > ADR raises the score (40s) > Rovo agent (60s) > bonus categories + wrap (30s).

## 4. Devpost form
- Category: Apps for Software Teams
- Bonus prizes: Best Agents (Rovo), Best app with Atlassian MCP, Best apps with Teamwork Graph integration
- Fields: install link, YouTube link, description (adapt README.md), how it meets the Forge requirement (modules: jira:issuePanel, jira:projectPage, rovo:agent, rovo:mcp, 5 action modules, Teamwork Graph queries, KVS)
- Only list a bonus category if you demonstrate it in the video.

## Known unverified items
- Manifest passes the Forge CLI's offline validator (v13.10.0 schema), but `forge lint` and a deploy have not been run.
- Teamwork Graph queries and the 4-issue seeder have not been run against a real site.
