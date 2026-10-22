# Current state

Checkpoint: H005 — 2026-10-22 (Asia/Calcutta)
Agent: GitHub Copilot
Active task: none claimed. M2-03 server controller DONE (synthetic). Next: M2-04 (see Exact next step).
Repository: C:\my apps\AIwebC\webc-agent
Branch: m1-identity-tenant-isolation
Git: everything below is captured in the local H005 checkpoint commit on this branch (parent 3efdbdd).
It has not been pushed or merged; run git log -1 for the hash.

## Verified working-tree evidence

- M1: Clerk Bearer verification (jti-based Identity, 5 s skew), D1 membership predicates, draft version
  checks and MCP mock behavior are present and covered by tests.
- Copilot's approved UI is unchanged in M2: theme.tsx, light/dark tokens, sticky header, inverted logo,
  ThemeToggle, EditorDialog. At H005, all 10 tracked UI/lockfile hashes match
  work/handoff-baseline-hashes.json. Only scripts/check-boundaries.mjs differs (Codex's handoff check).
- M2-02 (DONE): per-attempt __Host- browser proof, migration 0003, strict callback parser, and
  browser-bound atomic D1 consumption.
- M2-03 (DONE, synthetic only), decision D005:
  - apps/mcp-server/src/instagram-config.ts: loadInstagramSetup returns disabled, misconfigured or
    ready. It is ready only when INSTAGRAM_OAUTH_ENABLED is exactly "true" and all server secrets are
    valid.
  - apps/mcp-server/src/instagram-routes.ts:
    - Unauthenticated GET callback: seals the result into __Host-webc-igcb-<state> (SameSite=Strict,
      120 s), then 303 to /?instagram=return, or /?instagram=failed.
    - Authenticated POST start and POST callback: cookies cleared on every outcome; returns {connection}
      only.
  - CredentialCipher.sealCallback/openCallback: domain-separated AAD (state + browser nonce).
  - api.ts: readiness reports configured, misconfigured or not-configured. Connect routes run only when
    ready; profile/disconnect stay 503.
  - index.ts: when ready, the configured HTTPS redirect origin is the one extra allowed origin and the
    one extra Clerk authorized party. authenticate() accepts extra parties only as server config,
    HTTPS-only. Disabled behavior is the unchanged loopback-only M1 policy.
- No live Meta call, no real credentials, no SPA connect button yet, no profile UI.

## Changed in this increment (H004-H005)

New:
- apps/mcp-server/src/instagram-config.ts
- apps/mcp-server/src/instagram-routes.ts
- tests/instagram-routes.test.ts

Modified:
- apps/mcp-server/src/index.ts, api.ts, instagram-service.ts (comment only)
- packages/identity/src/index.ts (extraParties)
- packages/security/src/credentials.ts, instagram-callback.ts, index.ts
- tests/identity.test.ts (extra-party test)
- tests/instagram.test.ts (title only)
- apps/mcp-server/.dev.vars.example (commented, disabled Instagram placeholders)
- docs/m2-instagram.md
- handoff files

The official Meta Business Login page was retrieved directly at H004; its facts are recorded under
M2-01 in TASK_TRACKER.

## Actual verification

| Check | Result |
| --- | --- |
| npm run check at H004 (before M2-03) | PASSED: boundaries, typecheck, 30 tests 0 failed/skipped, Worker dry-run, Vite build. |
| node scripts/smoke-synthetic.mjs at H004 | PASSED (modern + legacy MCP discovery, tenant filtering, preview). |
| Focused M2-03 tests (instagram-routes, instagram, instagram-callback, identity, http) | PASSED at H005: 25 tests, 0 failed/skipped. |
| npm run check at H005 | PASSED: boundaries, strict typecheck, 34 tests 0 failed/skipped, Worker dry-run 775.41 KiB, Vite build (86 modules). |
| node scripts/smoke-synthetic.mjs at H005 | PASSED. |
| UI/lockfile hash comparison at H005 | 10/11 unchanged; only scripts/check-boundaries.mjs differs (expected). |
| Independent code-review agent on M2-03 files | No significant issues reported. |
| npm run ui-test | Not re-run at H005; no apps/web files changed. |

## Blockers and restrictions

The following are not authorized:
- Live Meta app setup, public HTTPS staging or tunnel, and real credentials.
- Commit, push, merge or deploy.

A real flow additionally needs a same-origin HTTPS deployment (SPA + Worker), the Clerk audience and
authorized party for that origin, and an approved Meta app (M2-06). None of this blocks synthetic M2-04
or M2-05 work.

## Exact next step

Claim M2-04 (credential lifecycle) and implement it synthetically:
1. Add adapter methods for the documented long-lived exchange (GET graph.instagram.com/access_token,
   grant_type=ig_exchange_token, client_secret, token sent server-side only) and refresh
   (GET graph.instagram.com/refresh_access_token, grant_type=ig_refresh_token; token at least 24 h old
   and unexpired). Both carry the token in the query by Meta's design, so never log URLs. Validate
   token_type and expires_in.
2. In complete(): exchange the short-lived token for a long-lived one before sealing. Store the real
   expiry instead of the fixed 30 minutes, adding a migration for refreshed_at/expires_at only if
   needed.
3. Make refresh single-flight per connection (conditional UPDATE on the version or refreshed_at) with
   budget, audit and race tests.
4. Keep provider-side revocation unclaimed until Meta documents a revoke or deauthorize endpoint
   (M2-01).
Then M2-05: SPA connect button and /?instagram=return handler (POST {state}, then
history.replaceState), connection list/profile API and UI panel. Preserve the theme and layout, and
extend scripts/ui-test.mjs.
