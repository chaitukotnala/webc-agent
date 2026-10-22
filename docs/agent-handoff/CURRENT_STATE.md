# Current state

Checkpoint: H013 — 2026-10-23 (Asia/Calcutta)
Agent: Codex
Active task: M2-06 local preparation DONE; live acceptance BLOCKED pending owner configuration/approval.
Repository: C:\my apps\AIwebC\webc-agent
Branch: m2-instagram-oauth
HEAD: 9791998 (docs: record H010 commit checkpoint), parent f26adac (reviewed H010).

## Verified starting tree and preservation

Initial git status was clean. The two expected post-H010 documentation edits were already committed in
9791998 (CURRENT_STATE and TASK_TRACKER). No existing uncommitted changes were discarded.
The owner reports Meta WebC Agent created in Development mode with Instagram content-management use
case. Codex did not inspect the app dashboard, read real credentials or change account settings.
All H011–H013 changes are UNCOMMITTED. No push, merge, deployment, DNS or real-secret operation ran.
Final git diff against HEAD confirms apps/web, package-lock.json, AGENTS.md and
.github/copilot-instructions.md are unchanged. The original instruction-drift assertion is intact.

## Implemented and verified

- Explicit staging origin independent of OAuth. Worker-first assets share HTTPS origin with API/MCP.
  Strict host/Origin, exact Clerk staging audience/party, owner tester allowlist before D1, no remote test
  principal. Local M0/M1 behavior and all existing tenant/role guards remain.
- HSTS/no-referrer/no-store/nosniff/frame denial/noindex headers. Protected routes never fall into SPA;
  asset binding receives no authorization, cookies or query string. CSP is minimal, not production complete.
- Separate inert staging manifest: .invalid host, synthetic D1 ID, no account/routes, OAuth/callbacks false,
  workers.dev/previews/logging false. Isolated synthetic SPA build and Worker dry-run commands.
- Explicit callback signing secret (no fallback to OAuth/general Meta secret), independent callback switch.
  observe mode verifies signature and records only path/timestamp/matched boolean, returns 503, makes no
  deletion/replay claim. verified-exchange-id mode preserves H010 atomic matching/audit/replay guards.
  Callbacks can delete with OAuth off. No assumption that /me user_id equals exchange/callback user_id.
- Additive migration 0006: at most two non-identifying callback observations. All six migrations rehearsed
  on isolated local D1, not the existing local or any remote database. Legacy credential/audit preservation
  regression now includes 0006.
- Exact owner procedure: docs/M2_06_OWNER_SETUP.md. Covers Instagram-vs-Meta credentials, isolated
  staging/Clerk, manual configuration, migrations, log/rate-limit controls, callback canary, shutdown/rollback.

## Actual checks (H013, synthetic only)

| Command/check | Result |
| --- | --- |
| Starting npm run check | PASS 43/43, zero failed/skipped; boundaries, typecheck, Worker/Vite builds |
| Focused staging + callbacks at H012 | PASS 9/9 |
| Final staging tests, including complete synthetic OAuth | PASS 6/6 |
| Final npm run check | PASS 49/49, zero failed/skipped/cancelled; boundaries, typecheck, Worker dry-run, Vite |
| npm run staging:prepare | PASS synthetic Vite/Worker+ASSETS dry-run, no upload |
| npm run staging:migrations | PASS 0001–0006 locally; subsequent list reports no pending migrations |
| node scripts/smoke-synthetic.mjs | PASS real local Worker, synthetic keys/D1, modern + legacy MCP discovery/filter/preview |
| node scripts/ui-test.mjs | PASS 13/13, including branding/theme, accessible modal, mobile/tablet, OAuth/refresh/disconnect mocks |
| UI/lockfile/shared instruction preservation | PASS git diff --quiet HEAD for those paths |

Logs are ignored in work/m2-06-*.log. The browser test wording about a genuine profile refers to its
mock provider fixture, not real Instagram. No real Meta/Clerk/browser acceptance was run.
Intermediate failures retained honestly: SQL-comment splitter, nonexistent SDK subpath in new test,
incorrect readiness path/response expectation and expected 200 instead of existing 201 in new flow test.
The intermediate full run was 48/49 due to that new test's expected status; corrected final run is 49/49.
No tests were skipped or existing assertions weakened to obtain the final pass.

## Changed files

New: apps/mcp-server/src/staging.ts; infra/cloudflare/wrangler.staging.json;
migrations/0006_instagram_callback_checks.sql; scripts/staging.mjs; scripts/staging-migrations.mjs;
tests/staging.test.ts; docs/M2_06_OWNER_SETUP.md.
Updated: Worker index/Instagram config/routes and .dev.vars.example; identity authorized-party selection;
provider-store observe method; package scripts/.gitignore/boundary checker; synthetic smoke migrations;
provider-callback tests and migration preservation test; README/architecture/security/auth/milestones/M2
and infrastructure docs; all three handoff files. No UI or lockfile change.

## Readiness and remaining risks

Local synthetic preparation is complete, NOT a deployed or production-ready service.
Official indexed Meta docs specify Instagram Business Login App ID/Secret and confirm v25.0 profile
example/basic scope/access-level distinctions. Direct Meta fetches were unavailable/429. Callback signing
context and exchange/callback ID equality are not proven for this app. D010 supersedes D009's equality
claim and narrows D008's unverified absolute revoke claim; no programmatic upstream revoke is claimed.

Blocking manual acceptance: approved hostname/account/new D1, actual TLS, Clerk development setup and
owner user allowlist, Meta URLs/tester roles, approved secrets, log redaction/rate limits, then real
connect/profile/disconnect and BOTH callback signature/ID checks. Observation mode cannot fulfill deletion;
use only an owned monitored canary, stop if either mapping is absent/mismatched. Real refresh also needs
an unexpired token >=24h old. Guide gives exact steps and safe evidence without raw IDs/requests.
Known limits: minimal CSP needs Clerk-specific review; callbacks freshness/skew and hashless pre-0005 rows
retain H010 limits; key rotation, scheduled refresh, retention/backup/recovery and external review remain.
OAuth off disables normal Instagram management APIs too; disconnect before normal shutdown, keep proven
callbacks on, and use owner-approved cleanup for an emergency. No customer analysis/AI generation exists.

## Exact next step

Owner reviews the uncommitted diff and docs/M2_06_OWNER_SETUP.md, selects the isolated HTTPS hostname,
Cloudflare account/new database and Clerk development instance, and approves any desired remote setup.
No approval for commit/push/deploy/DNS/secrets/live OAuth is inferred. Next agent should inspect git/status,
read this handoff/D010/guide, and execute only the specific approved owner steps. Keep M2-06/M2-07 blocked
until actual live evidence exists; do not replace it with synthetic tests or backdate tokens for refresh.

Final H013 packaging checks: npm run check:boundaries PASS; git diff --check PASS;
UI/lockfile/instruction preservation PASS. Staging prepare re-run PASS after adding a public-variable
allowlist so owner-manifest secrets are rejected before Wrangler can print bindings. A narrow source
scan found no private-key blocks or selected live-token markers (not a comprehensive secret audit).
