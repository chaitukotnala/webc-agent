# Current state

Checkpoint: H008 — 2026-10-22 (Asia/Calcutta)
Agent: Antigravity
Active task: none claimed. M2-05 Instagram connection UI and API routes DONE (synthetic, design D007).
Repository: C:\my apps\AIwebC\webc-agent
Branch: m2-instagram-oauth
Git:
- Switched to branch `m2-instagram-oauth` from `m1-identity-tenant-isolation`.
- HEAD is local commit a4322cd ("feat: M2-04 token lifecycle and M2-05 Instagram connection UI and API routes H008", parent d4837e2). Not pushed or merged.
- Working tree is clean following approved reviewed commit of M2-04 and M2-05 increments.

## Verified working-tree evidence

- M1: Clerk Bearer verification (jti-based Identity, 5 s skew), D1 membership predicates, draft version
  checks and MCP mock behavior are present and covered by tests.
- Copilot's approved UI is preserved: theme.tsx, light/dark tokens, sticky header, inverted logo,
  ThemeToggle, EditorDialog, responsive mobile/tablet layout.
- M2-02 (DONE): per-attempt __Host- browser proof, migration 0003, browser-bound atomic D1 consumption.
- M2-03 (DONE, synthetic): config-gated HTTPS start, GET callback and POST completion (D005).
- M2-04 (DONE, synthetic, D006): migration 0004 additive token_kind/issued_at/version/lease; strict long-lived
  exchange and single-flight refresh leases in D1 and InstagramService.
- M2-05 (DONE, synthetic, D007):
  - Authorized owner/admin HTTP routes in apps/mcp-server/src/api.ts and instagram-routes.ts:
    - GET /api/organizations/:org/instagram/connections (list connection lifecycles)
    - GET /api/organizations/:org/instagram/connections/:id/status (single connection lifecycle)
    - POST /api/organizations/:org/instagram/connections/:id/refresh (single-flight token refresh)
    - POST /api/organizations/:org/instagram/connections/:id/profile (read basic profile via Meta Graph API)
    - DELETE /api/organizations/:org/instagram/connections/:id (disconnect connection, cancel pending grants)
  - Security gates on all Instagram routes:
    - Verified server-side identity and owner/admin role gate (members and cross-tenant callers get 404).
    - Requires configured HTTPS app origin via requireAppOrigin; loopback returns 409.
    - Emits sensitiveHeaders (cache-control: no-store, CSP default-src 'none', no-referrer).
    - Zero secret leakage: no access tokens, app secrets, or encryption keys in responses or audits.
    - Routes stay 503 unless INSTAGRAM_OAUTH_ENABLED is 'true' and server configuration is complete.
  - Studio SPA integration (apps/web/src/App.tsx):
    - When live OAuth is disabled (default): retains disabled "Connect Instagram — coming next" button.
    - When live OAuth is ready: enables "Connect Instagram" for owner/admin. POST start saves state in sessionStorage and navigates to authorizationUrl.
    - Return handler: checks /?instagram=return, reads saved state, POSTs to /callback with Bearer token, cleans address bar with history.replaceState, and refreshes workspace.
    - Genuine connection display: clearly separated from mock connections, displays linked account (@username), token status, expiration date, and lifecycle badges (Connected/Refresh due/Refreshing/Expired).
    - Refresh & Disconnect: refresh triggers token renewal; disconnect confirms via native accessible EditorDialog (kind: 'delete') before removing credentials.

## Changed in this increment (H007-H008)

Modified:
- packages/data/src/instagram.ts: added connections(org, now) to InstagramStore with owner/admin gate.
- apps/mcp-server/src/instagram-service.ts: added connections(org) to InstagramService.
- apps/mcp-server/src/instagram-routes.ts: added listInstagramConnections, getInstagramConnectionStatus,
  refreshInstagramConnection, getInstagramProfile, disconnectInstagramConnection.
- apps/mcp-server/src/api.ts: routed connections listing, status, refresh, profile and disconnect under
  authorized owner/admin checks and ready-config gate.
- apps/web/src/App.tsx: wired Instagram status query, OAuth return handler, genuine profile display,
  refresh action, and disconnect confirmation dialog.
- tests/instagram-routes.test.ts: tested connections listing, status, refresh eligibility, profile read,
  disconnect, tenant/role isolation, and secret leakage.
- scripts/ui-test.mjs: added end-to-end checks for button enablement, OAuth return, genuine profile display,
  refresh, and disconnect confirmation dialog.
- handoff files: D007 in DECISIONS, M2-05 DONE in TASK_TRACKER, CURRENT_STATE updated.

## Actual verification

| Check | Result |
| --- | --- |
| npm run check at H008 | PASSED: boundaries, strict typecheck, 39 tests 0 failed/skipped, Worker dry-run 786.95 KiB, Vite build (86 modules). |
| node scripts/ui-test.mjs at H008 | PASSED: 13/13 checks, including dark mode, responsive layout, OAuth return, genuine profile display, refresh, and disconnect. |
| node scripts/smoke-synthetic.mjs at H008 | PASSED: modern + legacy MCP discovery, tenant filtering, preview against live local Worker. |
| Focused Instagram route tests | PASSED: 3/3 tests covering all M2-02, M2-03, M2-04, and M2-05 route flows. |
| Secret scan | No tokens, passwords, app secrets or keys in logs, source, or test fixtures. |

## Known limitations (M2-04R / M2-06)

- Staging security review: Meta redirects via top-level GET to the registered callback URI, so the authorization code briefly appears in the browser callback URL before the Worker issues an HTTP 303 redirect with no-store/no-referrer to the clean path /?instagram=return. Mitigated by single-use 1h code validity, client secret binding, and the mandatory per-attempt browser proof cookie (__Host-webc-instagram-<state>).
- Provider-side revocation: official research (D008) confirms graph.instagram.com provides no programmatic token revocation endpoint for Instagram Login; platform disconnection occurs via user Instagram settings (triggering deauthorize webhook) or local credential purge.
- Deauthorize and data-deletion signed_request callbacks: specification verified (HMAC-SHA256 signed_request, D008); webhook implementation pending (M2-04R).
- Scheduled refresh: none without verified user principal.
- Real provider connect/disconnect requires approved Meta app, HTTPS origin, and owner authorization (M2-06).

## Blockers and restrictions

The following remain blocked without owner approval:
- Live Meta app setup, public HTTPS staging or tunnel, and real credentials.
- Push, merge or deploy.

## Exact next step

1. Review M2-04R webhook design (HMAC-SHA256 signed_request parser and deauthorize/data-deletion endpoints per D008).
2. Await owner configuration for M2-06 (Meta Developer App, test account, and HTTPS staging setup).
