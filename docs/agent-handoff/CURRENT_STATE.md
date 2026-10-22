# Current state

Checkpoint: H010 — 2026-10-22 (Asia/Calcutta)
Agent: GitHub Copilot
Active task: none claimed. M2-04R Meta deauthorize/data-deletion callbacks DONE (synthetic, design D009);
key rotation and scheduled refresh remain open under M2-04R.
Repository: C:\my apps\AIwebC\webc-agent
Branch: m2-instagram-oauth
Git:
- HEAD is local commit 37cd949 (H008 research/D008, parent a4322cd). Not pushed or merged.
- H009/H010 changes are UNCOMMITTED in the working tree (owner approval required to commit).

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
- M2-04R callbacks (DONE, synthetic, D009):
  - Exchange now requires the app-scoped user_id; only SHA-256("webc-instagram-asid-v1:" + id) and
    connected_at are stored (migration 0005). Raw provider IDs are never persisted, logged or returned.
  - POST /oauth/instagram/deauthorize and POST /oauth/instagram/data-deletion verify Meta's HMAC-SHA256
    signed_request (non-extractable verify-only key from the app secret) before decoding the payload;
    form body with exactly one signed_request (other unsigned fields ignored, as in Meta's reference parser),
    algorithm, user_id as digit string or exact safe integer, issued_at within -7 d/+5 min.
  - InstagramProviderStore (no user Identity) audits then deletes, in one D1 batch, only credentials whose
    connected_at <= issued_at + 5 min, across every tenant that connected the account. Each request first
    claims its payload hash atomically; replays, including cross-path replays, never purge (fixes from H010 code review).
  - Data deletion returns {url, confirmation_code}; the code is idempotent per signed payload and stored
    without any user identifier. GET /oauth/instagram/deletion-status?id=<32 hex> is a static HTML page.
  - Routes exist only when Instagram config is ready and on the configured HTTPS origin; generic errors,
    no-store, CSP default-src 'none', no-referrer, nosniff.

## Changed in this increment (H009-H010)

Added:
- migrations/0005_instagram_provider_callbacks.sql: provider_user_hash + connected_at columns and index,
  instagram_deletion_requests, instagram_deauthorize_requests (replay claims), audit table rebuild (row copy) adding provider.deauthorized/provider.data_deleted.
- packages/security/src/meta-signed-request.ts: verifyMetaSignedRequest, importMetaSignedRequestKey,
  hashInstagramUserId.
- tests/instagram-provider-callbacks.test.ts: 4 tests (verifier rejection matrix, exchange user_id
  validation, path-collision config, end-to-end Worker callbacks with cross-tenant/replay/reconnect/leak checks).
Modified:
- packages/integrations/src/instagram.ts: InstagramGrant.userId, validated in exchange (fail closed).
- packages/data/src/instagram.ts: save() stores provider user hash + connected_at; new InstagramProviderStore.
- apps/mcp-server/src/instagram-service.ts: complete() hashes grant.userId before any storage.
- apps/mcp-server/src/instagram-config.ts: signedRequestKey in runtime; fixed provider paths; redirect path
  collisions are misconfigured.
- apps/mcp-server/src/instagram-routes.ts: handleInstagramProviderRequest; apps/mcp-server/src/index.ts routes
  it before Origin/JSON checks with the 16 KB body cap.
- tests/instagram*.test.ts and scripts/smoke-synthetic.mjs: fake adapters return userId; migration 0005 applied.
- docs/m2-instagram.md (M2-04R section), DECISIONS D009, TASK_TRACKER H009/H010.
apps/web was not touched; approved UI preserved.

## Actual verification

| Check | Result |
| --- | --- |
| npm run check at H010 | PASSED: boundaries, strict typecheck, 43 tests 0 failed/skipped, Worker dry-run, Vite build. |
| node scripts/smoke-synthetic.mjs at H010 | PASSED: modern + legacy MCP discovery, tenant filtering, preview against live local Worker. |
| node scripts/ui-test.mjs at H010 | PASSED: 13/13 checks (sticky header, light/dark logo inversion, responsive, OAuth return, refresh, disconnect). |
| Mutation checks (tests/instagram-provider-callbacks.test.ts) | Each caught: removing HMAC verify; removing the connected_at replay guard; removing issued_at freshness; matching any provider user; removing the replay-claim guard; removing the cross-path claim exclusion; accepting duplicated signed_request. |

## Known limitations (M2-04R / M2-06)

- Callback user_id is assumed equal to the exchange user_id (both documented as the app-scoped Instagram user ID);
  must be confirmed live at M2-06 before relying on it. Connections created before migration 0005 have no
  provider hash and cannot be matched by callbacks (owner disconnect still works).
- Meta's issued_at is used for replay/reconnect ordering with a 5-minute skew allowance; expires is ignored.
- The status page and callbacks have no edge rate limiting yet (needs Cloudflare rule at staging).
- Credential key rotation and scheduled refresh remain open (M2-04R remainder).
- No provider token revocation endpoint exists for Instagram Login (D008).
- Real provider connect/disconnect requires approved Meta app, HTTPS origin, and owner authorization (M2-06).

## Blockers and restrictions

The following remain blocked without owner approval:
- Committing H009/H010, live Meta app setup, public HTTPS staging or tunnel, and real credentials.
- Push, merge or deploy.

## Exact next step

1. Owner review and approval to commit H010 (suggested: "feat: M2-04R Meta deauthorize and data-deletion callbacks H010").
2. M2-06 (owner-gated): Meta app with Instagram Login, register redirect/deauthorize/data-deletion URLs on the
   HTTPS staging origin, test account, Clerk audience/authorized party for that origin, wrangler secrets, then a
   live connect, refresh, disconnect, deauthorize and data-deletion run.
