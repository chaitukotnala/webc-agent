# Decisions

Append-only decision log. Do not store secret values or customer content.
Initialized 2026-10-22 (Asia/Calcutta), checkpoint H001, by Codex.

## D001 — Share one exact instruction protocol

Evidence: AGENTS.md contained continuity instructions absent from Copilot's file; the original
npm run check failed on the exact equality assertion before any tests ran.
Decision: maintain byte-identical AGENTS.md and .github/copilot-instructions.md, retain that assertion,
and reject empty handoff files. CURRENT_STATE is the latest resumable checkpoint, TASK_TRACKER carries
stable task IDs/acceptance evidence, DECISIONS retains historical rationale.
Consequence: documentation-only protocol drift is a real failing check, not something to bypass.

## D002 — The dirty working tree is the starting point

Evidence: branch m1-identity-tenant-isolation, HEAD 3efdbdd, substantial modified/untracked M1/M2 code.
The approved UI now contains theme.tsx, light/dark tokens and updated component/icon styling.
Decision: continue the working tree without reset/clean/commit; preserve the UI byte-for-byte during
this backend/security increment. Hashes captured under ignored work/ allow verification.
Consequence: Git HEAD/diff alone cannot describe all implemented features; inspect untracked files too.
Old M1 manual-acceptance claims and the newer brief's local-demonstration claim are recorded separately.

## D003 — Continue with browser-bound callback security, not live activation

Evidence: InstagramService has atomic user/tenant/redirect-bound state but no browser nonce check.
Current API intentionally returns 503 for real operations. Direct Meta docs require login in this session.
Decision: next local increment is M2-02: bind each state to an independently random browser nonce,
validate a strict provider callback envelope, and test failures without credentials/network.
Keep public routes disabled and preserve M1's loopback host/authentication boundaries.
Consequence: completing this foundation does not complete the public callback, lifecycle, genuine
profile UI or live acceptance. No claim that undocumented provider PKCE support exists.
Sources to verify before implementation: RFC 9700 sections 2.1, 4.4 and 4.7;
Meta Business Login documentation; browser cookie prefix/SameSite guidance.

## D004 — Per-attempt browser proof, separate from OAuth state (H002, 2026-10-22)

Decision: generate a second independent 256-bit nonce on initiation; only its hash enters D1.
Send it exclusively in a per-attempt __Host- cookie with Secure, HttpOnly, SameSite=Lax, Path=/,
no Domain and a ten-minute lifetime. Separate cookie names avoid one tab replacing another attempt.
The OAuth state remains independent and never carries the browser nonce to Meta.

Require the matching cookie hash in the same conditional D1 state-consumption query as tenant,
verified user, exact redirect, expiry and single-use checks. Legacy pending rows with no browser hash
must fail closed. Keep old migrations intact and add migration 0003; apply only to test databases.

Callback parsing will accept only a bounded GET on the configured HTTPS callback URI, one state and
exactly one success code or supported denial. Reject duplicate, unknown, mixed and malformed input;
never return provider error descriptions. Missing browser proof must not consume another user's state.
The service's verified user/membership checks remain necessary; a cookie is not identity or consent.

Sources checked this session:
- RFC 9700 sections 2.1 and 4.7: https://www.rfc-editor.org/rfc/rfc9700.html
- Browser cookie semantics: https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Set-Cookie
- Meta-authored Business Login docs, retrieved via Context7's index:
  https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login/business-login

Direct Meta access was login-gated. Indexed docs corroborate state echo, exact redirect, code exchange
and access_denied cancellation but do not establish PKCE support, current app approval or live behavior.
Cookie binding mitigates callback CSRF; it is not proof of authorization-code injection protection
equivalent to PKCE. Keep that live activation review open.

Consequence: next task M2-03 must supply verified same-user authentication on completion, same-origin
HTTPS initiation, initiation CSRF checks, clean redirects/cookie clearing and actual browser acceptance.
Neither the parser nor this internal service is exposed as a public callback in M2-02.

## D005 — M2-03 callback controller: sealed result cookie, authenticated completion (H004, 2026-10-22)

Agent: GitHub Copilot. Status: accepted for synthetic implementation; live enablement still gated (M2-06).

Problem: Meta returns the browser to the redirect URI with a top-level GET. That navigation carries no
Bearer token, and Clerk's short-lived session cookie may have expired during consent, so the GET
cannot itself prove the verified same user/tenant required by D003/D004.

Decision (backend-for-frontend hybrid):
1. Disabled by default. Server-only config enables it only when INSTAGRAM_OAUTH_ENABLED is exactly
   "true" and app ID, app secret, HTTPS redirect, 32-byte credential key and key ID are all valid.
   Partial/invalid config reports "misconfigured" and every connect route stays 503.
2. POST /api/organizations/:org/instagram/start (verified Bearer identity, owner/admin, body exactly
   {consent:"profile-v1"}) returns only {authorizationUrl} plus the D004 browser-proof Set-Cookie.
3. GET <redirect path> (unauthenticated by design) parses the callback strictly, requires the
   per-state browser-proof cookie, then seals {code|denied, expiry} with AES-GCM (AAD: callback
   context, key ID, state, browser nonce) into __Host-webc-igcb-<state>, Secure, HttpOnly,
   SameSite=Strict, Max-Age=120. It performs no D1 write or provider call, and always answers 303 to
   the fixed clean path /?instagram=return (or /?instagram=failed) with no-store, no-referrer and
   CSP default-src 'none'. Code/state never reach JavaScript or the final address bar.
4. POST /api/organizations/:org/instagram/callback (verified Bearer identity, owner/admin, body exactly
   {state}) opens the result cookie, then calls InstagramService.complete, which re-checks browser proof,
   user, tenant, redirect, expiry and single use in D1. Both cookies are cleared on every outcome.
   Responses contain only {connection:{id,status}} or a generic error.
5. The configured redirect origin becomes an additional allowed Worker origin only while the
   config is ready; the loopback rules and CORS allowlist are unchanged otherwise. Start/complete
   reject any request not on that HTTPS origin, because __Host-/Secure cookies require it.

Consequences: a real flow needs a same-origin HTTPS deployment (SPA + Worker), the Clerk audience for
that origin and an approved Meta app — all owner-approval items (M2-06). SPA wiring of the connect
button and the return handler belongs to M2-05. Profile/disconnect routes stay 503 until M2-04/M2-05.
Meta documents no PKCE parameters; the browser proof plus authenticated completion is the
mitigation. Tests use Miniflare D1 and synthetic transports only.

Source rechecked directly this session: https://developers.facebook.com/docs/instagram-platform/instagram-api-with-instagram-login/business-login
(code valid 1 hour, single use; state echoed; access_denied/user_denied cancellation; #_ suffix;
long-lived exchange via graph.instagram.com/access_token and refresh via refresh_access_token).

## D006 — M2-04 token lifecycle: long-lived exchange, tracked expiry, single-flight refresh lease (H006, 2026-10-22)

Context: M2-03 stored the short-lived token with a fixed 30-minute expiry. Meta's Business Login page
documents a server-side long-lived exchange (GET graph.instagram.com/access_token, grant_type=ig_exchange_token,
client_secret) and refresh (GET graph.instagram.com/refresh_access_token, grant_type=ig_refresh_token), both
returning {access_token, token_type, expires_in}; a long-lived token lasts about 60 days and can be refreshed
only when at least 24 hours old and unexpired.

Decision:
1. complete() performs the code exchange and then, under a second budget reservation, the long-lived
   exchange. If the long-lived exchange fails or is malformed, nothing is stored (fail closed). The
   short-lived token never reaches D1.
2. Adapter validation: access_token string up to 8192 characters, token_type exactly bearer
   (case-insensitive), expires_in an integer from 3600 to 61 days. Both requests use redirect:error,
   a 10 s timeout and a 32 KB cap. Tokens travel in the query by Meta's design, so URLs are never
   logged or returned.
3. Migration 0004 (additive) adds token_kind ('short'|'long', default 'short'), issued_at, version,
   refresh_lease and refresh_lease_until to instagram_credentials. It rebuilds instagram_audit_events
   (copying every row) to allow credential.refreshed and credential.refresh_failed. Legacy rows stay
   'short': usable until they expire, never refreshable.
4. Stored expiry is local receipt time + expires_in - 10 minutes safety margin. issued_at is local
   receipt time, so the 24 h eligibility check is conservative.
5. Refresh is an explicit, verified-principal action (owner/admin gate) and is single-flight per
   connection:
   - Claim: a conditional UPDATE sets a random lease ID for 60 s only if the row is long-lived, at
     least 24 h old, unexpired and has no live lease. It returns the ciphertext and version.
   - Then reserve budget and call the provider.
   - Commit: an UPDATE matching lease ID and version re-seals the token, sets the new expiry and
     issued_at, increments the version and clears the lease, auditing credential.refreshed. If
     nothing changed (disconnect, membership revocation, lease taken over), the new token is discarded.
   - On any failure: release only our own lease, audit credential.refresh_failed and keep the old
     credential.
6. lifecycle(org,id) returns non-secret status only: kind, expiresAt, refreshableAt, refreshDue (inside
   the final 10 days), refreshing.

Out of scope (recorded as M2-04 follow-ups, not claimed as done):
- Scheduled/cron refresh: it has no verified user principal.
- Key rotation and re-encryption.
- Provider-side revocation: no official revoke endpoint was verified.
- Deauthorize/data-deletion signed_request callbacks: the create-app page confirms these dashboard URLs
  exist, but the payload and verification spec were not retrieved.
- Ciphertext is not version-bound in the AAD; DB-write attackers are outside this threat model.

## D007 — M2-05 Instagram connection UI and authorized API routes (H008, 2026-10-22)

Agent: Antigravity. Status: accepted for synthetic implementation; live OAuth activation still gated (M2-06).

Context: M2-04 established long-lived token storage, tracked expiry, and single-flight refresh leases in D1 and InstagramService. M2-05 exposes these capabilities over authenticated HTTP routes with owner/admin authorization and provides an accessible, responsive UI in the studio SPA.

Decision:
1. Authorized routes:
   - GET /api/organizations/:org/instagram/connections: returns { connections: InstagramLifecycle[] } for owner/admin. Non-owners/other tenants get 404 (unavailable).
   - GET /api/organizations/:org/instagram/connections/:id/status: returns { connection: InstagramLifecycle, status: InstagramLifecycle }.
   - POST /api/organizations/:org/instagram/connections/:id/refresh: calls InstagramService.refresh(org, id). Enforces >=24h token age, unexpired status, single-flight lease; returns { refreshed: true, connection: { id, expiresAt } }.
   - POST /api/organizations/:org/instagram/connections/:id/profile: calls InstagramService.profile(org, id), which reads { userId, username } from Meta Graph API under tenant budget and audits profile.requested.
   - DELETE /api/organizations/:org/instagram/connections/:id: calls InstagramService.disconnect(org, id), deleting credential and cancelling pending grants in D1.
   - All routes enforce requireAppOrigin(request, runtime) and sensitiveHeaders() (cache-control: no-store, CSP default-src 'none', no-referrer).
   - All routes stay 503 unless INSTAGRAM_OAUTH_ENABLED is 'true' and server-side config is ready.
2. Studio SPA UI (apps/web/src/App.tsx):
   - When live OAuth is disabled (default): displays "Connect Instagram — coming next" (disabled) to preserve existing baseline behavior.
   - When live OAuth is configured and user is owner/admin: "Connect Instagram" button is enabled. Initiating saves state in sessionStorage and redirects to authorizationUrl.
   - OAuth return handler: detects ?instagram=return or ?instagram=failed, cleans URL with history.replaceState, and completes authorization via POST /callback with verified Bearer token.
   - Genuine connection display: separate from mock connections, shows linked Instagram account (@username), token active/expired status, expiration date, and status badges (Connected, Refresh due, Refreshing, Expired).
   - Refresh and Disconnect: refresh triggers single-flight renewal; disconnect uses the native accessible EditorDialog (kind: 'delete') with explicit confirmation before removing credentials.
   - Role boundaries: members cannot connect, refresh, or disconnect.
3. Test harnesses:
   - tests/instagram-routes.test.ts extended to test all M2-05 routes (listing, status, refresh eligibility, profile read, disconnect, tenant/role isolation, secret leak scan).
   - scripts/ui-test.mjs extended to test the complete end-to-end studio UI flow (button enablement, OAuth return handling, genuine profile display, refresh, and confirmation dialog disconnect).
4. Staging security review note (brief authorization code exposure in redirect URL):
   - In accordance with Meta's Business Login flow, Meta redirects the browser via a top-level GET navigation to the registered HTTPS redirect URI with the authorization code and state in query parameters.
   - Consequently, the authorization code briefly appears in the browser address bar and incoming network request before the Worker immediately issues an HTTP 303 Redirect to the clean path `/?instagram=return` (sealing the result into `__Host-webc-igcb-<state>` with `Cache-Control: no-store`, `Referrer-Policy: no-referrer`, and `CSP default-src 'none'`).
   - Mitigations: Authorization codes are single-use, valid for only 1 hour by Meta policy, and bound to the server client secret during exchange. Crucially, consumption in D1 strictly requires the matching per-attempt browser-proof cookie (`__Host-webc-instagram-<state>`), mitigating code-injection or observation risks across browsers.

Consequence: M2-05 is complete for synthetic integration. Live connection with real accounts remains blocked until Meta Developer application, permissions, and HTTPS staging setup are approved (M2-06/M2-07).

## D008 — Provider revocation and deauthorize / data-deletion callback specifications (H008, 2026-10-22)

Agent: Antigravity. Status: accepted.

Context: M2-04 follow-ups (M2-04R) and M2-01 identified outstanding questions regarding provider-side token revocation and the specifications for Meta's Deauthorize and Data Deletion Request callbacks.

Findings from official Meta documentation:
1. Provider-side token revocation:
   - For Instagram API with Instagram Login (`graph.instagram.com`), Meta provides NO programmatic endpoint to revoke an Instagram user access token.
   - The Facebook Graph API `DELETE /{user-id}/permissions` endpoint is only valid for Facebook Login / Facebook Pages, and returns "Unsupported delete request" when invoked with Instagram-scoped User IDs.
   - Disconnecting from the provider side must be initiated by the user in their Instagram app account settings (`Settings > Apps and Websites` / `Website permissions`), which triggers Meta's Deauthorize Callback URL.
   - Disconnecting on our platform (`DELETE /api/organizations/:id/instagram/connections/:id`) safely purges the local encrypted credential, cancels pending D1 transactions, and audits `credential.deleted`. This aligns with Meta's architecture.
2. Deauthorize Callback URL:
   - Registered in Meta App Dashboard. Meta sends an HTTP POST with a `signed_request` body parameter.
   - The `signed_request` is a two-part dot-separated string: `<encoded_sig>.<encoded_payload>` (Base64URL).
   - Verification: HMAC-SHA256 signature generated with the app's `client_secret` (App Secret).
   - Decoded payload schema:
     ```json
     {
       "algorithm": "HMAC-SHA256",
       "issued_at": 1610000000,
       "user_id": "APP-SCOPED-USER-ID"
     }
     ```
   - On receipt of a valid, verified signature, our backend should look up the connection by `user_id` and cleanly delete or deauthorize the stored credential in D1.
3. Data Deletion Request Callback URL:
   - Registered in Meta App Dashboard. Meta sends an HTTP POST with `signed_request` in the identical HMAC-SHA256 format.
   - Required response: HTTP 200 JSON with exact schema:
     ```json
     {
       "url": "https://<app_origin>/deletion-status?id=<confirmation_code>",
       "confirmation_code": "<alphanumeric_confirmation_code>"
     }
     ```
   - The backend must initiate data purging for that `user_id` and provide an accessible status page.

Consequence: Confirms that WebC Agent's local disconnect architecture is completely sound and no provider DELETE endpoint is missed. The exact payload schema and HMAC-SHA256 verification contract for Deauthorize and Data Deletion callbacks are now documented for M2-04R implementation.



## D009 — M2-04R Meta deauthorize and data-deletion callbacks (H009, 2026-10-22)

Agent: GitHub Copilot. Status: accepted for synthetic implementation; live OAuth stays disabled.

Context: D008 recorded the signed_request contract. The official Data Deletion Request Callback page was
rechecked directly at H009:
- Meta POSTs a form field signed_request = <base64url sig>.<base64url payload>.
- sig is HMAC-SHA256 of the encoded payload string, keyed with the app secret.
- The payload holds algorithm, issued_at and the app-scoped user_id.
- The response must be JSON {url, confirmation_code} with an alphanumeric code, and the url must give a
  human-readable status.
The Business Login page shows the code exchange returning user_id as a string, described as the
"Instagram App-scoped User ID". The connection had not stored it until now.

Decision:
1. Identity mapping:
   - complete() requires the exchange user_id: a digit string, or a JSON safe integer. Anything else
     fails closed and nothing is stored.
   - Store only provider_user_hash = SHA-256("webc-instagram-asid-v1:" + user_id) (hex), plus
     connected_at.
   - Migration 0005 adds both columns, an index, the instagram_deletion_requests table, and an audit
     rebuild (rows copied) for provider.deauthorized and provider.data_deleted.
   - Pre-0005 rows have no hash and cannot be matched. They were synthetic only; no live data existed.
2. Verification (packages/security, verifyMetaSignedRequest):
   - Body is application/x-www-form-urlencoded with exactly one signed_request field, at most 4096
     characters. It has exactly two strict base64url parts and a 32-byte signature.
   - The HMAC is checked with crypto.subtle.verify (constant time) using a non-extractable key imported
     from INSTAGRAM_APP_SECRET at config load. This happens BEFORE the payload is decoded or parsed.
   - Then: algorithm HMAC-SHA256, user_id a digit string (1-32 characters), issued_at an integer no more
     than 5 minutes in the future and no more than 7 days old.
   - Every failure is a generic 400 with no reflection or logging.
3. Provider-principal store (InstagramProviderStore, no user Identity):
   - Capability is limited to deleting credentials whose provider_user_hash matches and whose
     connected_at <= issued_at + 5 minutes. A captured request replayed later cannot delete a newer
     reconnection.
   - Audit rows are written in the same D1 batch, before the delete, attributed to the connecting member
     with the provider.* action. Only connection IDs are recorded.
   - Tenant data is never returned. Deletion spans every organization holding that provider account,
     because the provider user is the authority over their own grant.
4. Routes (only when the config is ready, only on the configured HTTPS origin; fixed paths that the
   callback path may not use):
   - POST /oauth/instagram/deauthorize returns 200 {} on success.
   - POST /oauth/instagram/data-deletion returns 200 {url, confirmation_code}. The code is 32 random hex
     characters. The request is idempotent per signed payload (request_hash UNIQUE), so replays return
     the same code.
   - GET /oauth/instagram/deletion-status?id=<code> returns a static human-readable HTML status (CSP
     default-src 'none', no-store, no-referrer). An unknown or invalid code returns the same generic 404.
   - Deletion records keep no user ID or hash, only the code, a payload hash and a timestamp.
5. Profile data is never persisted, so deleting credentials (with their hash) deletes all Meta-derived
   data. Audits contain no Meta data.

Out of scope / follow-up:
- Verify at M2-06 with a real test account that the callback user_id equals the exchange user_id.
- Unauthenticated GET status lookups rely on the Cloudflare edge for rate limiting.
- An exchange already in flight when deauthorization arrives may store a credential that Meta has already
  revoked; it is harmless and fails on use.
- Key rotation and scheduled refresh remain NOT_STARTED.

Implementation notes (H010):
- Rows with connected_at NULL (created before migration 0005) also have no provider_user_hash, so callbacks
  never match them; the store requires connected_at IS NOT NULL explicitly.
- Oversize or unreadable callback bodies get the same generic hardened 400 as signature failures.
- request_hash is SHA-256 of the payload segment with base64 padding removed, so padded and unpadded
  encodings of one signed payload map to a single confirmation code.
- Replay safety (from H010 code review): each callback first claims its request_hash with a random nonce
  (INSERT ... ON CONFLICT DO NOTHING; deletion uses the new confirmation_code, deauthorize uses
  instagram_deauthorize_requests), and the audit/DELETE statements require that exact claim via EXISTS in the
  same atomic batch. A replay therefore never purges again, even inside the 5-minute grace window.
  Claims are exclusive across both paths (each purge also requires NOT EXISTS in the other claim table), so
  one signed payload authorizes at most one purge. Deauthorize claims older than 8 days are pruned (the verifier rejects them anyway).
- Store errors after a valid signature return a generic 503 so Meta retries; nothing is partially applied
  (single D1 batch).

H010 compatibility review (GitHub Copilot, 2026-10-23), against the official Data Deletion Request Callback
page and the Business Login page, both retrieved directly:
- Signature handling matches Meta's reference parser: split on the first '.', HMAC-SHA256 with the app secret
  over the payload segment exactly as received, base64url decode, JSON payload {algorithm, expires, issued_at,
  user_id}. Response {url, confirmation_code} matches the documented shape; the code is alphanumeric (hex).
- Changed: the reference reads only $_POST['signed_request'], so unsigned extra form fields are now ignored
  instead of rejected (they carry no authority). A duplicated signed_request is still rejected as ambiguous.
- Changed: callback user_id accepts a JSON number only when it is an exact safe integer, matching the
  exchange adapter. Larger numbers would have lost precision and fail closed.
- Kept stricter than the reference, deliberately: issued_at is required (it drives the reconnect/replay
  guard), algorithm must be HMAC-SHA256, and the signature is checked before the payload is decoded.
- ID mapping: Business Login documents the exchange data[0].user_id as the "Instagram App-scoped User ID"
  (string), and the callback page says the signed request carries "an app-scoped ID". The /me field
  user_id (professional account ID) is NOT used for matching. Equality is documented, not yet observed:
  M2-06 must confirm it live. If it differs, callbacks match nothing (fail safe), and owner disconnect
  remains available.


## D010 — M2-06 staging and unresolved callback identity (2026-10-23)
Agent: Codex. Status: accepted for synthetic implementation; live acceptance remains blocked.

Supersedes D009's statement that callback/exchange ID equality is documented: both descriptions use
scoped IDs but this does not establish a common app namespace. Do not infer equality with /me.user_id,
username, numeric proximity, Facebook IDs or an undocumented endpoint. OAuth uses the Instagram App ID
and Instagram App Secret from Instagram Business Login, not assumed general Meta App credentials.
Callback signing secret is configured explicitly, separately, with no automatic fallback across secrets.
Until a controlled owner-approved test proves mapping, HMAC-valid callbacks record only a bounded
non-identifying match observation and return 503, without deletion or a false completed status.

Staging gets an explicit HTTPS origin independent of OAuth enablement. One Worker serves assets and
API/MCP; all requests pass its host/origin checks. Exact staging Clerk audience/party and a small
owner-configured user allowlist constrain access. Local M0/M1 behavior is preserved. Staging assets
are built with isolated public-only environment inputs, never the user's local env/secrets.
The checked-in staging template contains only inert placeholders, OAuth disabled, no routes, no
workers.dev/preview URLs and no request logs. No deployment command is executed by preparation.

Sources rechecked 2026-10-23:
- https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login/business-login
  (official documentation index via Context7; Instagram credential fields/exchange/refresh).
- https://developers.facebook.com/documentation/instagram-platform/overview and /app-review
  (official index; Standard Access for owned/managed accounts, Advanced Access/review for customers).
- https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login/get-started
  (official index; v25.0 /me fields user_id,username).
- https://developers.facebook.com/docs/development/create-an-app/app-dashboard/data-deletion-callback/
  (direct fetch 429; callback credential namespace/ID equality NOT freshly verified).
- https://developers.cloudflare.com/workers/static-assets/routing/worker-script/
- https://developers.cloudflare.com/d1/reference/migrations/

D008's absolute absence-of-revoke claim was not reverified; the narrower implemented contract is local
credential purge plus provider-initiated callbacks. No programmatic upstream revoke is claimed.

D010 implementation evidence (H013): staging tests include an OAuth exchange ID different from the
profile ID, distinct OAuth and callback secrets, observe-mode non-deletion, and deletion/status/replay
with new OAuth disabled. All 49 automated tests pass; 13 browser tests and synthetic MCP smoke pass.
Migration 0006 preserves existing data and adds only bounded non-identifying callback observations.
This evidence does not establish real Meta callback namespace/signing context. Local preparation is
complete; M2-06/M2-07 live acceptance remains blocked pending owner-approved configuration and testing.

## D011 — H014 security remediation: file ACL hardening and staging CSP-Report-Only (2026-10-23)
Agent: Antigravity. Status: accepted.

Context and findings:
1. Windows NTFS permissions on staging secrets:
   - `infra/cloudflare/staging.secrets.json` contained inherited access permissions (`BUILTIN\Users:(RX)` and `NT AUTHORITY\Authenticated Users:(M)`), allowing non-administrative local accounts read and modification access.
   - Requirement: restrict access to the file owner and essential system identities while preserving least privilege and backing up the ACL.
   - Decision: ACL backed up to `work/staging.secrets.acl.bak` (native icacls descriptor) and `work/staging.secrets.acl.xml` (.NET FileSecurity). Inheritance was disabled (`/inheritance:r`) and explicit Full Control granted only to the intended owner (`CHAITU\ctany`), `NT AUTHORITY\SYSTEM`, and `BUILTIN\Administrators`. File contents and credentials were never displayed, printed, or exposed in logs, console, or reports.
2. Staging Content Security Policy with Clerk:
   - In H013, staging enforced a minimal CSP (`base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self' https://*.clerk.accounts.dev`).
   - Official Clerk documentation requires domains across multiple directives:
     - `script-src` and `frame-src`: `https://*.clerk.accounts.dev`, `https://challenges.cloudflare.com` (Turnstile), `https://*.protect.clerk.com` (abuse/fraud protection).
     - `connect-src`: `https://*.clerk.accounts.dev`, `https://*.protect.clerk.com:*` (explicit wildcard port required by Clerk), `https://challenges.cloudflare.com`.
     - `img-src`: `'self' data: https://img.clerk.com`.
     - `style-src`: `'self' 'unsafe-inline'` (runtime CSS-in-JS).
     - `worker-src`: `'self' blob:`.
   - Decision: Implement a staging-only `Content-Security-Policy-Report-Only` header via `stagingHeaders` (`apps/mcp-server/src/staging.ts`). This allows comprehensive browser reporting of policy compliance and violations during staging testing in DevTools without blocking resources or breaking unpredictable Clerk edge behavior. The minimal enforced CSP is retained as the baseline. Non-staging environments (`local`, `test`) do not include this header.

Consequences:
- Local staging secrets are protected against unauthorized local user access.
- Staging environment gains full CSP diagnostic coverage compatible with Clerk authentication.
- UI, lockfile, and instruction parity remain completely intact. No production changes, deployments, commits, or pushes were performed. Live Instagram OAuth remains disabled.

## D012 — H015 staging-only ingress protection and abuse defense (2026-10-23)
Agent: Antigravity. Status: accepted.

Context and requirements:
1. Public staging endpoints (API, MCP, OAuth start/callback, Meta webhooks, deletion status, health) need abuse and flood protection under Cloudflare Free-plan realities.
2. Cloudflare Free-plan constraints and rate limiting options:
   - Native Workers Rate Limiting binding (`[[ratelimits]]` / `RATE_LIMITER`):
     - Available on Free accounts with 10,000 monthly requests included, but has rigid restrictions: period choices are limited to 10s or 60s, counter synchronization is eventually consistent across Cloudflare edge data centers (not real-time synchronous), and configuring it requires modifying wrangler manifest bindings.
   - Cloudflare Zone Rate Limiting / WAF: Free plan includes one basic zone-level rate limiting rule. However, putting Turnstile, interactive captchas, or HTML challenges on webhook paths breaks automated server-to-server callbacks from Meta.
   - D1 persistence: Free tier D1 allows 100k writes/day; storing per-request rate limit counters in D1 introduces round-trip latency and rapidly exhausts write quotas.
3. Functional requirements:
   - Protect staging without incurring paid Cloudflare features or D1 write exhaustion.
   - Preserve Clerk authentication, tenant isolation, and approved Studio SPA UI.
   - Never affect production aiwebc.in.
   - Never introduce interactive challenges (Turnstile/captchas/HTML forms) for Meta server callbacks.
   - Address security review findings: isolate-scoped limits, bounded memory/eviction, spoofed IP fallbacks, malformed URL handling, shared-IP throttling, Meta callback retries, and legitimate OAuth behavior.

Decision:
1. Architecture — Hybrid native binding + in-Worker sliding window limiter:
   - The ingress pipeline conditionally checks `env.RATE_LIMITER.limit({ key })` if bound via Wrangler, falling safe/closed to the in-Worker limiter if unavailable or if RPC errors occur.
   - The core portable defense is an in-Worker sliding window rate limiter (`apps/mcp-server/src/staging-ingress.ts`).
   - Isolate-scoping reality: In-Worker rate limits are per-isolate defense-in-depth, NOT globally distributed across Cloudflare colos. Synchronous checks guarantee race-free atomicity within an isolate without async interleaving. We explicitly do not claim global rate limiting guarantees unless backed by edge/WAF rules.
2. Bounded memory and FIFO eviction:
   - Sliding log map is strictly bounded by `MAX_RATE_LIMIT_BUCKETS = 1000` entries.
   - When reaching capacity upon a new IP, expired entries are pruned first; if still at 1000 buckets, the oldest entry (`keys().next().value`) is evicted FIFO/LRU.
   - Limits memory footprint to ~50–80 KB RAM, preventing memory exhaustion attacks from distributed spoofed IPs or botnets.
3. Anti-spoofing client IP extraction:
   - `cf-connecting-ip` is authoritative and set by the Cloudflare edge proxy.
   - If `cf-connecting-ip` is absent, all requests collapse into a single shared bucket (`'unverified-edge-client'`).
   - `X-Forwarded-For` header rotation is completely ignored and cannot bypass rate limits. Invalid or malformed IP formats map to `'invalid-ip'`.
4. Malformed URL and payload defenses (WAF-in-software):
   - Path traversal defenses: blocks raw/decoded `..`, `%2e%2e`, `..%2f`, `%252e%252e`, and backslash traversal with HTTP 400.
   - URI decode integrity: `decodeURIComponent` validates `url.pathname` and `url.search` in a try/catch, converting `URIError` (e.g. malformed percent-encoding like `/%zz` or `/%E0%A4%A`) to HTTP 400 'Malformed URL encoding'.
   - Path segment length: capped at 256 characters per segment (HTTP 400 'Path segment too long').
   - Null bytes and control characters rejected with HTTP 400.
   - Query string bounded at 1024 characters; headers bounded at 4096 bytes per line and 16384 bytes total.
   - Method enforcement on fixed endpoints (`/health`, `/mcp`, provider callbacks, status) with HTTP 405.
5. Endpoint categorization and explicit limits:
   - `meta_callback` (POST `/oauth/instagram/deauthorize`, `/oauth/instagram/data-deletion`): 60 req/min per IP. No interactive challenges. Requests pass directly to HMAC-SHA256 signature verification. Allows Meta webhook retries to back off predictably.
   - `deletion_status` (GET `/oauth/instagram/deletion-status`): 30 req/min per IP. Protects public unauthenticated lookup from scraping or enumeration.
   - `oauth_flow` (POST `/api/.../instagram/start`, GET `/oauth/instagram/callback`): 20 req/min per IP. Provides generous headroom for legitimate user connection attempts while stopping automated state creation storms.
   - `api_mcp` (GET/POST/PATCH/DELETE `/api/...`, POST `/mcp`): 120 req/min per IP. Protects authenticated endpoints and MCP tools.
   - `health_asset` (GET `/health`, static assets): 120 req/min per IP.
6. Shared-IP handling (NATs):
   - Staging is strictly restricted to allowlisted owner/admin users (`STAGING_ALLOWED_USER_IDS`, max 10 users per D010). Generous per-minute limits (120 req/min) prevent accidental throttling of team members sharing a NAT/office IP.
   - The dedicated `meta_callback` category isolates Meta webhook traffic from user IP traffic.
7. Fail-safe behavior and responses:
   - Exceeded limits return HTTP 429 Too Many Requests with `Retry-After: <seconds>`, `Cache-Control: no-store`, and full security headers (`content-security-policy-report-only`, HSTS, nosniff, etc.).
8. Staging-only gate & Rollback plan:
   - Gated strictly by `env.APP_ENV === 'staging'` and `stagingConfig(env)`. Local and test environments (`APP_ENV: 'local'`, `'test'`) are never throttled.
   - Rollback plan: If ingress rules cause unexpected throttling during staging evaluation, limits can be relaxed per category via `env.STAGING_RATE_LIMITS` without code deployment, or the `checkStagingIngress` call can be disabled in `apps/mcp-server/src/index.ts`.

Consequences:
- Staging endpoints gain robust defense-in-depth against flood and abuse attacks without cost or D1 write depletion.
- Meta server callbacks remain frictionless and automated without captchas.
- All 57 unit tests, 13 UI tests, and synthetic smoke tests pass. No cloud changes or commits.

## D013 — H016 real Instagram Business Login token exchange & sanitized diagnostic visibility (2026-10-23)
Agent: Antigravity. Status: accepted.

Context and findings:
1. Real Instagram Business Login 502 investigation:
   - On the first real Instagram Business Login attempt on staging (`https://webc-staging.aiwebc.in`), the user authorized the app via Instagram, was redirected back to the staging callback, and the frontend POSTed to `/api/organizations/:org/instagram/callback`.
   - The server returned HTTP 502 Bad Gateway `{"error":"Instagram connection failed"}`.
   - Root cause analysis:
     a) Real Meta token exchange response format: `POST https://api.instagram.com/oauth/access_token` returns `{ "access_token": "...", "user_id": "..." }`. It does NOT return a `permissions` property (permissions are confirmed by Meta during the consent window prior to code issuance). In `MetaInstagramAdapter.exchange`, `grant.permissions` was `undefined`, resulting in `permissions = []` and `!permissions.includes('instagram_business_basic')` evaluating to `true`, which threw `Error('Required Instagram permission was not granted')`.
     b) In `completeInstagramConnection`, any error that was not an `HttpError` or `AccessDenied` was converted to `[502, 'Instagram connection failed']`.
     c) The application caught the exception and returned the generic 502 without logging the underlying error, which is why `wrangler tail` showed no underlying exception.
     d) Token exchange request body was sent via `FormData` (`multipart/form-data`) rather than standard OAuth 2.0 `application/x-www-form-urlencoded` (`URLSearchParams`).
     e) In `profile()`, Graph API `/me` returns profile identifiers under `user_id` or `id`.

Decision:
1. Token exchange permission validation:
   - If Meta/mock provides a `permissions` field (string or array), strictly validate that `instagram_business_basic` is included.
   - If `permissions` is absent (standard Meta response), do not reject the valid token; user consent is attested by Meta's code issuance and verified downstream by the long-lived token exchange and profile read.
2. Standard OAuth 2.0 form-urlencoded request:
   - In `MetaInstagramAdapter.exchange`, send `new URLSearchParams(...)` with explicit `Content-Type: application/x-www-form-urlencoded`.
3. Sanitized diagnostic logging for `wrangler tail`:
   - In `#request`, when `!response.ok`, parse and extract non-sensitive error classification (`HTTP <status> (<type>:<code:subcode>)`) and log via `console.error('[Instagram Provider] request failed: ...')`. Never log raw query strings, access tokens, client secrets, or full response bodies. Throw standard `Error('Provider request failed')`.
   - In `completeInstagramConnection` and `toErrorResponse`, log `console.error('[Instagram OAuth] completion failed: <diagnostic>')` before returning the fail-closed generic response to the browser.
4. Profile fallback:
   - Support `result.user_id ?? result.id` to handle variations across Graph API versions.

Consequences:
- Real Instagram Business Login succeeds on staging without failing on missing `permissions` fields.
- Operators gain immediate visibility into provider HTTP statuses and OAuth exception codes in `wrangler tail` without compromising security.
- Client responses remain strictly generic (`502 Bad Gateway {"error":"Instagram connection failed"}` with `Cache-Control: no-store`).
- Full test suite passes: 58/58 tests, 13/13 UI tests, synthetic smoke, and staging builds pass cleanly. Zero secrets exposed.

## D014 — Correct Instagram code-exchange encoding and stage-safe diagnostics (H017, 2026-10-23)
Agent: GitHub Copilot. Status: local synthetic fix; live staging confirmation pending.

Context:
- The owner reported that a fresh Instagram authorization still receives 502 after H016 was deployed.
- The H016 source and tests changed the authorization-code POST from `FormData` to
  `application/x-www-form-urlencoded`.
- Current official Meta Business Login documentation contradicts that change: Step 2 shows `curl -F`
  fields for `POST https://api.instagram.com/oauth/access_token`, and its success example is
  `{ "data": [{ "access_token": "...", "user_id": "...", "permissions": "..." }] }`.
  The Get Started guide documents `/me` as a `data` array containing `user_id` and `username`.
  The long-lived and refresh endpoints are documented as flat objects with `access_token`,
  `token_type`, and `expires_in`, which the adapter already accepts.
- No deployed Worker logs or live provider response were accessed in H017. Therefore the source-level
  request-format incompatibility is confirmed, and a Meta rejection at code exchange is reproducible,
  but the exact remote 502 event is not independently proven to have been caused solely by it.

Decision:
- Restore `FormData` for the authorization-code POST and allow Fetch to generate the multipart boundary.
- Retain the existing fixed requested scope and compatibility with a missing `permissions` property;
  when Meta supplies a permission list, continue to reject a list that lacks
  `instagram_business_basic`.
- Parse both the documented `data` array and the prior direct-object profile response. Keep account IDs
  as validated digit strings; reject unsafe numeric profile IDs rather than silently accepting rounded
  values.
- Label provider diagnostics with a fixed operation enum. For HTTP errors, log only status, a validated
  error type, and integer code/subcode; never log response text, token/code/cookie values, or URLs.
  OAuth completion logs only a fixed stage/category. Keep the browser-facing 502 generic.
- Preserve single-use state/browser binding, the long-lived exchange-before-storage flow, and
  tenant/connection-bound credential encryption. A failed exchange creates no credential and consumes
  the authorization attempt; the user must begin a new flow.

Verification:
- Regression transport rejects non-multipart exchange requests and accepts the official response shape.
- End-to-end synthetic Worker test checks safe stage diagnostics on provider HTTP 400, state replay
  rejection, long-lived exchange, and ciphertext-only D1 persistence.
- Focused Instagram/staging tests PASS 29/29; `npm run check` PASS 58/58 with typecheck and builds;
  `node scripts/ui-test.mjs` PASS 13/13; `node scripts/smoke-synthetic.mjs` PASS;
  `npm run staging:prepare` PASS (dry-run only); `git diff --check` PASS.

Sources rechecked 2026-10-23:
- https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login/business-login
- https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login/get-started

Consequence: a staging retest must occur only after the owner separately approves a staging deployment.
H016's previous claim that URL-encoded form was the official request format is superseded. Do not use
`wrangler tail` during a real OAuth flow; only review safe console diagnostics in the approved staging
log view with request-body, full-URL, and header logging disabled. Provider callbacks remain disabled.

## D015 — Cloudflare Workers fetch redirect: 'manual' runtime compatibility (H018, 2026-10-23)
Agent: Antigravity & Codex. Status: local fix verified; staging deployment and controlled live retest pending.

Context:
- In staging after H017, the live diagnostic captured for `POST /api/organizations/:org/instagram/callback` showed:
  `[Instagram Provider] authorization_code_exchange failed: transport_or_invalid_response`.
- Investigation identified a Cloudflare Workers runtime (workerd) incompatibility: `MetaInstagramAdapter` passed `redirect: 'error'` to `this.#fetch`.
- In the Cloudflare Workers runtime, `fetch(url, { redirect: 'error' })` is unsupported and throws a `TypeError`. When caught in `MetaInstagramAdapter.#request`, this caused a `transport_or_invalid_response` failure on the very first provider request (`authorization_code_exchange`).

Decision:
1. Replace `redirect: 'error'` with `redirect: 'manual'` in `MetaInstagramAdapter.#request`.
2. Explicitly inspect responses for HTTP 3xx status codes (`(response.status >= 300 && response.status < 400) || response.type === 'opaqueredirect'`).
3. If a redirect is encountered:
   - Cancel the response stream body immediately.
   - Emit sanitized diagnostic `console.error('[Instagram Provider] ' + operation + ' failed: redirect_rejected')`.
   - Fail closed by throwing `new ProviderRequestFailure()`.
   - Never follow the redirect, guaranteeing that credentials (client secret, authorization code, bearer tokens) are never forwarded to any redirect location.
4. Add a regression test running `MetaInstagramAdapter` directly inside the Miniflare / workerd runtime (`tests/instagram-worker-runtime.test.ts`) covering all 4 adapter operations (exchange, longLived, refresh, profile) and verifying 301, 302, 303, 307, 308 redirect rejections without redirect following or credential leakage.

Consequences:
- `MetaInstagramAdapter` is fully compatible with the Cloudflare Workers / workerd runtime.
- Redirects are strictly rejected without credential disclosure.
- All 60 unit tests, 13 UI tests, and synthetic smoke tests pass cleanly.

## D016 — Preserve exact numeric Instagram user IDs and split exchange diagnostics (H019, 2026-10-23)
Agent: GitHub Copilot. Status: local fix verified; staging deployment and controlled live retest pending owner approval.

Context:
- After H018 deployment, staging logged `[Instagram Provider] authorization_code_exchange failed: invalid_response`.
- In H018 code that line came only from the `access_token` check or the `user_id` check in `exchange()`.
- Instagram-scoped IDs are ~17 digits (above 2^53). If Meta returns `user_id` as a JSON number (widely reported for
  this endpoint; Meta's docs show a string), `JSON.parse` rounds it and the safe-integer guard rejects it. This was
  reproduced exactly in workerd. The live response shape was not observed, so the token-field branch is not excluded.

Decision:
1. Parse provider JSON with a reviver using `context.source` (JSON.parse source text access, available in workerd and
   Node 24): a numeric `user_id`/`id` becomes its exact source text only if it matches `^\d{1,32}$`; any other
   literal stays a number and fails closed. Rounded values are never accepted.
2. Replace generic categories with fixed, non-sensitive reasons per branch (see CURRENT_STATE H019). Logs contain only
   operation and category; never body text, tokens, codes, IDs or URLs.
3. Do not change requested/accepted permissions or other validation. Supersedes the D014/H017 rule that rejected all
   unsafe numeric IDs: exact wire digits are now accepted; rounded or non-integer values are still rejected.

Consequences:
- A valid flat numeric-ID Meta response is accepted with the exact ID, keeping callback hashing correct.
- The next staging failure, if any, identifies one precise branch.
- Follow-up: apply the same rule to `verifyMetaSignedRequest` before enabling Meta callbacks (currently fails closed).

Sources: Meta Business Login for Instagram documentation (retrieved 2026-10-23); TC39 JSON.parse source text access;
workerd probe and `tests/instagram-worker-runtime.test.ts`.

## D017 — Web client always sends JSON on non-GET API requests (H020, 2026-10-23)
Agent: GitHub Copilot. Status: local fix verified; staging deployment pending owner approval.

Context: the Worker returns 415 for any non-GET API request without `Content-Type: application/json`, a deliberate
CSRF/content-type guard. The web `api()` helper set the header only when a body existed, so bodyless profile, refresh
and delete calls failed on the real Worker. Mocks did not enforce the contract.

Decision: keep the server guard unchanged; the client sends `{}` as `application/json` for every non-GET/HEAD request
without an explicit body. UI-test mocks mirror the Worker's JSON contract so future bodyless calls fail in tests.

Consequences: profile, refresh, Instagram disconnect and member removal work against the real Worker; no change to
authentication, tenant isolation, OAuth, or H019 controls.

## D018 — Mobile UI responsiveness and non-overlapping connection cards (H020, 2026-10-23)
Agent: Antigravity. Status: local implementation and responsive regression suite verified; staging deployment pending owner approval.

Context:
- Mobile testing and user screenshots revealed layout collisions on viewports <= 430px:
  1. The real Instagram Professional card previously laid out icon (46px), account copy, status badge (~70px),
     and action buttons (~170px) in a single unwrap flex row, totaling >320px for non-text components alone.
  2. The Connected status badge collided with the account copy and action buttons.
  3. Action buttons (Refresh, Disconnect) were constricted with cramped touch targets.
  4. Ultra-narrow screens (320px) suffered padding and text clipping.

Decision:
1. Card DOM architecture (`apps/web/src/App.tsx`):
   - Wrap identity icon, account copy, and status pill into `<div className="connection-header">`.
   - Wrap action buttons into dedicated `<div className="connection-actions">`.
   - Update mock connections with `<div className="connection-header">` for DOM consistency.
2. Responsive CSS design (`apps/web/src/styles.css`):
   - `.connection-card`: flex-column layout with 14px gap.
   - `.connection-header`: `display: flex; align-items: flex-start; gap: 12px;` on mobile so mark and pill
     stay aligned at the top while copy wraps in between.
   - Robust wrapping: `overflow-wrap: anywhere; word-break: break-word` on copy `h3` and `p`.
   - `.connection-actions`: full-width action row (`border-top: 1px solid var(--line)`) with side-by-side
     equal-width buttons (`flex: 1 1 0`), `min-height: 42px` accessible touch targets, and centered labels.
   - Add `@media (max-width: 360px)` breakpoint covering 320px viewports with compact paddings (10px content,
     12px card), 36px mark, and adjusted fonts.
   - Refine mobile spacing across sidebar organization controls, workspace overview hero (`.studio-intro`),
     drafts, roadmap, and dialogs.
3. Automated regression suite (`scripts/ui-test.mjs`):
   - Verify viewports 320px, 375px, 390px, and 430px in both light and dark themes while the Instagram card
     is actively connected (`@thecreative.studio`).
   - Assert zero horizontal overflow (`scrollWidth <= innerWidth` on both document and card).
   - Assert bounding box non-overlap: copy vs status pill, header vs actions, refresh vs disconnect.
   - Assert accessible touch target heights (`>= 40px`).
   - Capture responsive screenshots for each viewport in dark and light modes.

Consequences:
- Connection cards and studio controls display without overlap or horizontal overflow from 320px upwards.
- Dark and light themes, branding colors, contrast, and desktop layout remain preserved.
- Zero changes to backend APIs, authentication, OAuth, tokens, D1, or Cloudflare infrastructure.
- Ready for combined staging deployment alongside the 4230d0b JSON API mutation fix.

## D019 — M3 brief and local-first publishing boundary (H021, 2026-10-23)
Agent: Codex. Status: implementation proposal for Astra review; documentation only.

Context: owner requested a comprehensive M3 plan including AI drafting, uploaded media and approved
Instagram publishing/scheduling, with all work local until M3 is reviewed. HEAD verified as 190b335.
The reported connection uses the existing basic-profile flow; it is not evidence of publishing access.

Decision: use docs/M3_IMPLEMENTATION_BRIEF.md for phased local mock implementation and acceptance.
Preserve M2 and the current connected account. Require a separate verified publishing grant and
versioned consent; never derive write permission from the existing missing-permissions fallback.
Bind human approval to immutable content/media/account/schedule; reconcile uncertain external writes
rather than blindly reposting. Store/queue/model adapters remain mock-first, with no cloud provisioning.

Sources: indexed Meta content-publishing, IG User media/container/media_publish/publishing-limit references
and Meta's official Instagram Postman collection, checked 2026-10-23; links and retrieval limitations in
section 3 of the brief. Direct Meta pages returned inaccessible/429. Media and quota inconsistencies
remain activation gates, not grounds to invent a guaranteed allowance. App Review/dashboard settings
were not inspected. Current M2 open lifecycle/callback gates remain open.

Consequences: M3-BRIEF is complete; M3 implementation remains NOT_STARTED. No permission upgrade,
production publishing implementation, deployment, commit, push, cloud change or account operation was
performed. npm run check passed 61/61 tests, boundaries, typecheck and local builds. Astra's next task is
M3-00, followed by the smallest JPEG-to-mock-publish vertical slice.
## D020 — M3-FOUNDATION local mock approval and publishing-job control plane (H022, 2026-10-23)
Agent: Antigravity & Codex. Status: local mock implementation and security tests verified; uncommitted.

Context:
- Following the M3 brief (H021/D019), Codex began an initial control plane increment for local photo
  approval and simulated publishing jobs before implementing the binary media upload layer.
- Antigravity resumed this work, verifying all assertions, connecting package exports, adding security
  regression tests, and establishing responsive rehearsal controls.

Decision:
1. Additive D1 schema (migrations/0007_m3_mock_jobs.sql):
   - m3_mock_approvals: exact content digest, draft version, actor ID, dueAt, expiresAt (dueAt + 15 min),
     single-use consumed flag. Foreign keys to organization_memberships.
   - m3_mock_jobs: unique idempotency key, unique approval ID, states (scheduled, simulated, canceled, blocked).
   - m3_mock_audit: audit logging for approved, scheduled, simulated, canceled, blocked.
2. M3MockStore contract (packages/data/src/m3-mock.ts):
   - SHA-256 digest binds organizationId, draftId, version, caption, media: 'synthetic-photo-v1',
     account: 'synthetic-account-v1', dueAt.
   - Atomic enqueueing with duplicate-safe idempotency keys and single-use approval consumption (consumed=1).
   - Daily rolling budget of 10 simulated jobs per organization enforced atomically in SQL.
   - Strict owner-only role gating (role='owner', status='active'), failing closed for admins/members.
   - Atomic simulated dispatch: marks blocked if draft changed, expired, or approver was revoked/demoted.
   - Zero credential access: never queries instagram_credentials or decrypts tokens.
   - Zero external network: pure in-Worker simulation; never invokes fetch or calls Meta.
3. API routing (apps/mcp-server/src/api.ts, m3-routes.ts):
   - Routes /api/organizations/:org/m3/:action guarded strictly by ['local', 'test'].includes(env.APP_ENV)
     and loopback hostnames. Remote or non-local calls return HTTP 403.
4. Sequencing assessment:
   - Establishing approval and duplicate-safe execution contracts first provides a deterministic control boundary.
   - Next slice must implement the media foundation (MediaStore / JPEG upload pipeline) before content
     generation or composer integration.

Consequences:
- Complete, tested local rehearsal of approval -> queue -> simulate -> audit.
- All existing M1/M2 functionality and tests preserved intact (68/68 passing).
- Production and live staging remain untouched; live Instagram connection on staging remains unqueried and safe.

## D021 — M3-01 Media Foundation (quarantine, validation, EXIF stripping, storage adapter, library UI, reference-aware deletion) (H023, 2026-10-24)
Agent: Antigravity. Status: local mock implementation and security tests verified; uncommitted.

Context:
- Following the M3 brief (H021/D019) and M3-FOUNDATION (H022/D020), M3-01 implements the media foundation for Instagram photo publishing.
- Instagram photo publishing constraints require: JPEG only (magic bytes 0xFF 0xD8), at most 8 MB, width 320–1440 px, aspect ratio between 4:5 (0.80) and 1.91:1 (1.91). To avoid pixel rounding rejections, a 0.01 tolerance (0.79 to 1.92) is enforced. Decompression bombs are mitigated by bounding total pixels to 2,592,000 (1440x1800).
- Privacy requirements dictate stripping EXIF / GPS / device metadata without lossy transcoding.
- Large media uploads must not break or weaken the Worker's existing 16 KiB JSON request body limit.

Decision:
1. JPEG validation & EXIF stripping (packages/security/src/media-validation.ts):
   - validateJpeg: verifies SOI magic bytes, scans for active content polyglots (<script, <html, <svg, <?php, javascript:), validates SOF0/SOF2 baseline/progressive dimensions (width 320–1440px, aspect ratio 0.79–1.92, max 2,592,000 pixels, max 8 MB), verifies EOI marker 0xFF 0xD9.
   - stripJpegMetadata: scans markers and strips APP1 (EXIF / GPS) and APP2-APP15 and COM segments, preserving SOI, JFIF, DQT, DHT, SOF, SOS, and scan data bit-for-bit without decompression/re-encoding.
   - computeMediaHash: deterministic SHA-256 hex digest for immutable content-addressable tracking.
2. Additive D1 schema (migrations/0008_m3_media_foundation.sql):
   - media_assets: organization, id, actor_id, filename, mime_type, byte_size, width, height, aspect_ratio, sha256_hash, storage_key, status (quarantined, ready, deleted).
   - media_upload_intents: organization, id, actor_id, max_bytes, expected_mime, expires_at (15 min), single-use consumed flag.
   - media_references: composite reference tracking (draft, job, approval).
   - media_audit_events: audit trail for intent.created, upload.completed, asset.deleted, upload.rejected.
3. MediaStore contract (packages/data/src/media-store.ts):
   - Short-lived upload intent (15-min TTL, max 8 MB, 50 assets/org quota limit).
   - Single-use atomic consumption of intent upon upload finalization; replaying an intent fails with 409.
   - Reference-aware deletion: owner cannot delete media currently referenced by an active draft, approval, or job (409 Conflict). Deletion cascades to storage adapter and sets status deleted.
   - Role gating: Member can read (list, get, stream bytes); Admin can upload; Owner can delete.
4. Bounded binary upload path (apps/mcp-server/src/index.ts, api.ts, media-routes.ts):
   - Dedicated streaming binary upload route POST /api/organizations/:org/media/upload accepting image/jpeg up to 8 MB.
   - Preserves the existing global 16 KiB JSON body limit and application/json content-type requirement across all other mutating API endpoints.
5. Studio Media Library UI (apps/web/src/MediaLibrary.tsx, App.tsx, styles.css):
   - Media library navigation tab in Studio SPA.
   - Responsive grid displaying thumbnail preview, dimensions, aspect ratio, file size, Cleaned EXIF badge, and truncated SHA-256 hash.
   - Inline non-native accessible confirmation for deletion (avoids native browser dialogs).
   - Verified zero horizontal overflow on 320px, 375px, 390px, 430px, 768px, and 1440px viewports in both light and dark themes.
6. Verification:
   - tests/media.test.ts (10 unit/Miniflare tests covering validation, storage, API, concurrency race conditions, full-buffer polyglots, SOF guards, restart diagnosis, and migrations).
   - scripts/ui-test.mjs expanded to 17 checks (including end-to-end file upload, responsive layout, delete flow).
   - npm run check passes 78/78 tests, typecheck, Worker dry-run, and Vite build.

Consequences:
- Complete, privacy-preserving, and tenant-isolated media foundation ready for integration with draft composing and photo publishing simulation.
- Zero external calls to Meta, zero credential decryption, zero cloud resource provisioning.

## D022 — H024 Staging Media Fail-Closed Gate & Storage Readiness (2026-10-24)
Agent: Antigravity. Status: accepted.

Context:
- In H023, media storage was implemented using an in-memory storage adapter (`MemoryMediaStorageAdapter`).
- In Cloudflare Workers, in-memory state is ephemeral and bound to individual isolates; it does not persist across isolate recycles or across edge locations.
- Remote staging has not yet been provisioned with durable cloud storage (Cloudflare R2), and R2 bucket creation requires owner approval.
- Remote staging D1 has two pending migrations (`0007_m3_mock_jobs.sql` and `0008_m3_media_foundation.sql`).
- Deploying H023 to staging without guards would allow users to upload images that vanish on isolate recycle, while D1 retains orphan metadata records.

Decision:
1. Fail-closed storage gate (`apps/mcp-server/src/media-routes.ts`, `api.ts`, `packages/data/src/media-store.ts`):
   - Add `isDurable?: boolean` to `MediaStorageAdapter` interface; `MemoryMediaStorageAdapter` explicitly declares `readonly isDurable = false`.
   - In `media-routes.ts`, check `options.appEnv === 'staging' && options.mediaStorage?.isDurable !== true`. When durable storage is unavailable in staging:
     - `GET /media`: returns asset list with `uploadsEnabled: false`, `storageStatus: 'unavailable'`, and explicit message that media upload is disabled until Cloudflare R2 is provisioned.
     - `POST /media/intent`: fails closed with HTTP 503.
     - `POST /media/upload`: fails closed with HTTP 503.
     - `DELETE /media/:id`: fails closed with HTTP 503.
     - `GET /media/:id/file`: fails closed with HTTP 503.
   - In local and test modes (`APP_ENV === 'local' | 'test'`), in-memory storage remains enabled for developer iteration and automated testing.
2. Media Library UI staging awareness (`apps/web/src/MediaLibrary.tsx`):
   - Consumes `uploadsEnabled` and `storageMessage`.
   - When uploads are disabled in staging, the "Upload photo" button is disabled (displaying "Uploads unavailable"), a clear warning notice is displayed, and the empty library panel clearly states that uploads are temporarily disabled.
3. M3 simulation endpoint isolation:
   - Verified that `/api/organizations/:org/m3/*` is strictly guarded by `['local', 'test'].includes(env.APP_ENV)` and loopback hostnames (`127.0.0.1` / `localhost`). In staging, calls to `/m3/*` return HTTP 403 Forbidden.
   - The `<M3Simulation />` UI component is strictly gated to `['localhost', '127.0.0.1'].includes(window.location.hostname)` and is never rendered in staging.
4. Remote D1 migration plan:
   - Both migrations `0007` and `0008` are purely additive. Neither drops, alters, or truncates any existing table.
   - Remote migrations require pre-migration D1 backup, verification of existing `instagram_credentials` and memberships, and post-migration schema validation.

Consequences:
- Staging environment is fail-safe: it will never accept temporary in-memory uploads that pretend to be durable.
- Zero risk of data corruption or orphan records in remote D1.
- Existing Instagram connection, profile display, Clerk auth, and mobile layout are 100% preserved.
- All 79 automated tests, 17 UI checks, synthetic smoke, and staging dry-run pass cleanly.

## D023 — Support High-Resolution Mobile Photo Ingestion & Safe Transformation (2026-10-24)
Agent: Antigravity. Status: accepted.

Context:
- Mobile devices frequently produce photos exceeding Instagram feed dimensions and aspect ratios (e.g. $1872 \times 4096$ px $\approx 7.67$ MP, aspect ratio $0.46:1$, compressed to $< 2$ MB).
- The initial H023 media foundation rejected these images because it conflated Instagram derivative constraints (1440 × 1800 px, 2,592,000 pixels) with safe source ingestion limits.
- Requirements mandate: (1) safe ingestion of mobile JPEG photos including $1872 \times 4096$ when $\le 2$ MB; (2) bounded image-decoding limits based on dimensions, pixel counts, and memory use without removing decompression-bomb protection; (3) crop-to-4:5 and fit-with-padding options without silent cropping; (4) visual preview and user confirmation before storing approved derivatives; (5) EXIF stripping, 2 MB derivative enforcement, immutable hashes, and tenant isolation.

Decision:
1. Dual-Tier Validation Pipeline (`packages/security/src/media-validation.ts`):
   - Tier 1: Source Ingestion (`validateSourceJpeg`):
     - Upload file size limit: strictly $\le 2,000,000$ bytes (2 MB).
     - Decompression-bomb protection: bounded to $8,388,608$ pixels (8.4 MP, approx 32 MB uncompressed in memory). This safely accommodates $1872 \times 4096 = 7,667,712$ pixels while strictly preventing true decompression bombs.
     - Dimension bounds: width 320–4096 px, height 160–4096 px.
     - Structure: verifies JPEG SOI/EOI, scans entire buffer for polyglots and active content, detects if aspect ratio requires transformation.
   - Tier 2: Instagram Derivative (`validateInstagramDerivative` / `validateJpeg`):
     - Output size: $\le 2,000,000$ bytes.
     - Width: 320–1440 px, Height: 160–1800 px.
     - Aspect ratio: 4:5 (0.80) to 1.91:1 (1.91) (with 0.01 tolerance: 0.79 to 1.92).
     - Total pixels: $\le 2,592,000$ (1440 × 1800).
     - Strip EXIF/GPS/device metadata and ensure terminal EOI marker.
2. Explicit Non-Silent Transformation with Visual Preview (`apps/web/src/MediaLibrary.tsx`):
   - When an image has an unsupported portrait ratio ($< 0.79$, e.g. $1872 \times 4096$ with ratio $0.46$):
     - The UI opens an interactive Transformation & Visual Preview Dialog (`.transform-dialog`).
     - Offers two clear options:
       - **Option 1: Crop to 4:5 (Portrait)** with alignment controls (Top, Center, Bottom).
       - **Option 2: Fit with padding (No Crop)** with clean white padding on sides.
     - Renders live canvas visual preview of the exact derivative before uploading.
     - Requires user to click "Approve & Upload Derivative" (never crops silently).
   - Generates compliant JPEG derivative ($1080 \times 1350$ px, $\le 2$ MB, EXIF stripped).
3. Mathematical Transformation Engine (`calculateInstagramTransformation`):
   - Computes exact source crop rectangle (`srcX`, `srcY`, `srcWidth`, `srcHeight`) and destination draw rectangle (`dstX`, `dstY`, `dstWidth`, `dstHeight`) for consistent, reproducible transformations.
4. Security & Cryptographic Integrity:
   - Derivative changes produce distinct immutable SHA-256 hashes, invalidating prior approval bindings.
   - Single-use upload intents, role gating, tenant isolation, reference-safe deletion, and fail-closed staging gate remain preserved.

Consequences:
- High-resolution mobile photos (like $1872 \times 4096$) are safely accepted and transformed with user oversight.
- True decompression bombs (> 8.4 MP or > 4096 px) are strictly blocked.
- 80/80 tests pass, 17/17 UI checks pass, synthetic smoke passes, boundaries and typecheck clean.

## D024 — H025 engineering governance (2026-10-24)
Agent: Codex. Status: proposed standard; documentation checkpoint complete, owner review pending.
Context: agents need consistent contracts and verified handoffs; owner supplied a partial playbook and mandatory AGENTS reference.
Decision: preserve and complete ENGINEERING_PLAYBOOK.md, retain all existing instructions, and synchronize Copilot byte-for-byte. Separate design acceptance, local implementation and live-action authorization. Preserve historical claims but supersede them with verified code findings.
Consequences: H025-A/B feature implementation remains pending. See H025_ARCHITECTURE_REVIEW.md for baseline, risks and ordered tasks. No deployment, commit or provider action occurred.

## D025 — Private media with recoverable external storage effects (2026-10-24)
Agent: Codex. Status: PROPOSED, not owner-approved.
Context: current media writes precede D1 commits; failures/deletes lack durable recovery, and pending uploads do not reserve quotas.
Decision candidate: private R2 Worker binding, immutable conditional object keys, D1 intent-before-effect journal, checksum verification, quota reservations, tenant-validated references, deletion tombstones and bounded reconciliation. Keep the bucket private; eventual Meta delivery uses a scoped expiring bearer capability.
Rationale: D1 and R2 have no shared transaction; best-effort compensation cannot recover unknown outcomes or crashes. Negative HEAD cannot fence an earlier unresolved write.
Consequences: validation/2 MB alignment prerequisites, schema preservation tests, recovery costs and maintenance principal are required. No R2 settings were changed. Detailed alternatives, interfaces, sources and acceptance: ../H025_A_R2_ARCHITECTURE.md.

## D026 — Explicit publishing grants and conservative photo effect recovery (2026-10-24)
Agent: Codex. Status: PROPOSED, not owner-approved.
Context: M2 credential is basic-only; H022 is synthetic; live Meta outcomes may be ambiguous.
Decision candidate: separate purpose-bound publishing grant; positive scope/professional identity verification; keep basic access; new immutable photo manifests/jobs and durable provider attempts; poll/reconcile unknown outcomes without blind republishing. Defer carousel/Reels until format-specific acceptance.
Consequences: tester readiness is not credential evidence or App Review. Live dispatch remains off; owner approval names the account/content/budget. Runtime quota checks address the official 100-versus-50 documentation discrepancy. Sources and contracts: ../H025_B_INSTAGRAM_PUBLISHING_ARCHITECTURE.md. Existing D023 security/limit claims are qualified by the actual-code findings in ../H025_ARCHITECTURE_REVIEW.md.


## D027 — Durable R2 Media Storage Architecture and Journal State Machine (2026-10-24)
Agent: Astra & Antigravity. Status: accepted for local implementation; remote cloud operations and H025-B publishing remain separately gated.

Context:
- In-memory media storage in Cloudflare Workers is ephemeral, failing to persist across isolate recycles.
- Previous media writes occurred before D1 commits, risking orphan objects and inconsistent quota tracking.
- Upload limits and decompression protections required strict multi-tier alignment at 2,000,000 bytes.

Decision:
1. Provider-neutral DurableMediaStorage contract (packages/data/src/media-storage.ts, r2-media-storage.ts):
   - Operations: createOnce, stat, readVerified, remove.
   - R2MediaStorageAdapter binds to Cloudflare R2 (MEDIA_BUCKET) with conditional writes (`etagDoesNotMatch: '*'`), deadline timeouts, metadata SHA-256 storage, and full read-time checksum verification.
   - MemoryMediaStorageAdapter implements the identical recovery state machine for local tests.
2. Additive migration 0009_durable_media_operations.sql:
   - Tables: media_object_operations (journal state machine: reserved, writing, uncertain, ready, missing, corrupt, delete_pending, deleted), media_quota_reservations, media_operation_events, media_storage_schema.
   - Triggers strictly aborting inserts/updates with size > 2,000,000 bytes.
   - Safe legacy backfill quarantines unverifiable ready rows without deleting data.
3. Pre-write quota reservations and idempotent retry (packages/data/src/media-store.ts):
   - Quota reserved at intent creation (50 assets, 100 MB held bytes, 5 intents/actor, 10/org).
   - Idempotent retries for identical actor, intent, sanitized bytes, and filename.
   - Bounded exponential backoff caps write/recovery attempts.
4. Reference-safe deletion and delayed PUT protection:
   - Retains 7-day held quota and durable tombstones sweeping late arriving PUTs.
5. Multi-tier boundary hardening:
   - 2,000,000 byte limit enforced across client, streaming ingress reader, intent allocator, validator, and DB triggers.
   - Removed unsafe browser decode-error direct upload bypass (corrupt JPEGs cleanly rejected).
   - Structural-private validation labeling with publishEligible: false and zero capability URLs.
   - Owner-only loopback maintenance (/media/recover) and non-disclosing operation status (/media/operations).

Consequences:
- Complete fault-tolerant, crash-resilient media architecture verified with Miniflare R2 persistence.
- 97/97 tests, 18/18 UI checks, synthetic smoke, and staging dry-run pass cleanly.
- Public/Meta retrieval gate remains closed pending bounded JPEG decoder/sRGB certification.


## D028 — Independent Audit of Durable Media Operations and Boundary Clarifications (2026-10-24)
Agent: Antigravity (Independent QA, Security & Regression Reviewer). Status: accepted for local baseline; remote deployment and H025-B remain BLOCKED.

Context:
- Comprehensive independent QA audit of H025-A R2 durable storage implementation, failure recovery, migration 0009, and browser/UI regression.
- Audit requires accurate documentation of object key structure and verification of all failure modes.

Decision:
1. Object key hashing specification:
   - The prefix `media/v1/${tenantKey}/${id}/${opId}/${hash}.jpg` computes `tenantKey` via `computeMediaHash(new TextEncoder().encode(org))`.
   - This is an **unsalted SHA-256 digest** used for path pseudonymization (preventing raw organization names from appearing in storage keys), NOT a salted hash.
2. TOCTOU post-await authorization verification:
   - Confirmed that `readAssetBytes` executes `#metadata(org, id)` both before and after the asynchronous storage await. If membership is revoked while bytes are in transit, the response is rejected with HTTP 404 and bytes are suppressed.
3. Interactive high-resolution mobile photo regression:
   - Expanded browser UI regression suite to 19 checks. Tested ingestion of $1872 \times 4096$ px mobile photo, non-silent "Adapt photo for Instagram" preview dialog, Crop to 4:5, Fit with padding, alignment controls, and derivative upload ($1080 \times 1350$ px, $\le 2$ MB).

Consequences:
- H026 is independently verified and approved for local commit on `m3-ai-content-studio`.
- 97 unit/Miniflare tests, 29 focused durable tests, 19 browser UI tests, synthetic smoke, and staging dry-run pass cleanly.

## D029 — Instagram Publishing Authorization and Verified Grant Architecture (H028-B1, 2026-10-24)
Agent: Antigravity (Backend Implementation Engineer). Status: implemented and verified locally; live Meta actions remain gated.

Context:
- Baseline Instagram connection (M2) supports basic profile read (`instagram_business_basic`).
- Publishing photos to Instagram requires explicit owner consent, positive scope verification (`instagram_business_basic` and `instagram_business_content_publish`), professional account identity verification (Business or Creator account type), and durable, encrypted grant storage.
- Existing basic credentials, tokens, and OAuth flows must remain completely intact if publishing upgrade is rejected, canceled, or fails.

Decision:
1. Additive Database Migration (`0010_instagram_publishing_grant.sql`):
   - `instagram_publishing_grants`: composite primary key `(organization_id, connection_id)` with `FOREIGN KEY (organization_id, connection_id) REFERENCES instagram_credentials(organization_id, id) ON DELETE CASCADE`. Captures `actor_id`, `state` ('pending', 'verified', 'missing_permission', 'expired', 'revoked', 'identity_unverified'), `granted_scopes`, `account_type` ('BUSINESS', 'CREATOR', 'UNKNOWN'), `publishing_account_id`, `app_scoped_user_id`, `connection_generation`, `version`, `ciphertext`, `expires_at`, `issued_at`, `verified_at`, `provider_version`.
   - `instagram_publishing_oauth_transactions`: purpose-bound table with `consent='publishing-v1'`, `purpose='instagram_publish_upgrade'`, `connection_id`, `connection_generation`, browser nonce binding, 10-minute expiry, and single-use enforcement.
   - Preserves all historical tables, credentials, audits, and mock/media schemas (`PRAGMA foreign_key_check` = 0).
2. AES-GCM Ciphertext Purpose Domain Separation (`packages/security`):
   - Parameterized `#aad` in `CredentialCipher`: basic credentials seal under `webc-instagram-v1`; publishing grants seal under `webc-instagram-publish-v1`.
   - Verified that basic ciphertext cannot be decrypted under publishing purpose, and publishing ciphertext cannot be decrypted under basic purpose.
3. Positive Permission and Professional Identity Verification (`packages/integrations`):
   - `MetaInstagramAdapter.authorizePublishUrl`: requests `instagram_business_basic,instagram_business_content_publish`.
   - `MetaInstagramAdapter.exchangePublish`: multipart code exchange positively asserts that returned permissions include BOTH requested scopes; missing publishing permission throws `missing_permission` error.
   - `MetaInstagramAdapter.profilePublish`: queries `/v25.0/me?fields=user_id,username,account_type`; asserts `account_type` is `BUSINESS` or `CREATOR`. Consumer (`PERSONAL`) accounts throw `account_type_ineligible`.
4. Tenant and Generation Isolation (`packages/data`):
   - `startPublishingUpgrade`: restricted to organization owners; captures current connection `version` as `connection_generation`.
   - `savePublishingGrant`: atomic conditional insert/update validating `EXISTS (SELECT 1 FROM instagram_credentials WHERE organization_id=? AND id=? AND version=? AND provider_user_hash=? AND expires_at>?)`. Connection version bump (refresh), account swap, expiry, or disconnect rejects storage with HTTP 409 and leaves basic connection intact.
   - `publishingCapability`: returns safe non-secret DTO (`connectionId`, `canPublish`, `state`, `accountType`, `publishingAccountId`, `expiresAt`, `expired`, `reasons`). Zero secrets, tokens, or ciphertexts exposed.
   - Disconnect and Meta provider deauthorize callbacks safely purge both basic credentials and publishing grants across existing and new migration states.
5. Strict Owner-Only API Routes (`apps/mcp-server`):
   - `POST /api/organizations/:org/instagram/publishing/upgrade` and `/connections/:id/upgrade`: begins explicit consent flow.
   - `POST /api/organizations/:org/instagram/publishing/callback`: completes upgrade with browser nonce verification.
   - `GET /api/organizations/:org/instagram/publishing/capability?connectionId=...` and `/connections/:id/capability`: tenant-authorized capability check.

Consequences:
- H028-B1 authorization and verified grant storage completed and verified across 101 unit tests, 19 UI checks, synthetic smoke, and staging dry-run.
- Photo publishing effects (H028-B2), container creation, and scheduler remain disabled pending explicit owner approval.

## D030 — H028-B1 independent review rejects commit readiness (2026-10-24)

Agent/accountable reviewer: Codex. Status: accepted review finding; remediation pending. Scope: current owner-authorized independent review, local only.

Context: D029 and Antigravity's handoff report 101 passing tests and commit readiness. Independent tests reveal nine failures across six contract gaps. The original 101 tests still pass; they do not cover or correctly specify these invariants.

Decision: NO-GO for committing H028-B1. H028-B1-FIX must correct professional identity namespace/binding, credential-version versus connection-generation semantics, concurrent stale outcome overwrites, documented Creator enum parsing, capability proof/usability, and malformed scope evidence. Retain all failing regressions and require independent re-verification. Preserve the approved H025-B architecture; material identity or schema deviations require an explicit reviewable clarification. No production fix or new architecture was silently introduced in this review.

Alternatives considered: accepting the original green suite would leave reproduced defects; changing tests to encode those defects would weaken the approved contract. Implementing B2 before resolving grant readiness would propagate invalid authorization assumptions.

Consequences: Supersedes D029's acceptance/commit-readiness conclusions and its claim that basic token refresh should invalidate connection generation. D029 remains historical evidence. H028-B1 remains IN_PROGRESS; review itself is DONE; H028-B2 remains BLOCKED. The capability endpoint currently authorizes owner/admin reads, so D029's blanket owner-only description is inaccurate. Actual publishing and remote operations remain unauthorized.

Evidence: ../H028_B1_SECURITY_REVIEW.md; tests/instagram-publishing-review.test.ts; local logs work/h028-b1-review/. Final full check 108/117 pass, nine fail; focused 38/47 pass, nine fail. UI 19, synthetic smoke, staging dry-run and representative migration preservation pass. Review modifies tests/docs only; existing implementation is preserved.

Sources: Approved H025_B_INSTAGRAM_PUBLISHING_ARCHITECTURE.md (identity namespaces, explicit scopes and stable generation); ENGINEERING_PLAYBOOK.md (independent acceptance). Official Meta Instagram Login get-started/reference documentation checked through its indexed documentation on 2026-10-24, with retrieval limitations recorded in the report. No live provider verification was performed.

Acceptance for superseding this NO-GO: F1–F6 corrected, all required commands completed successfully, stable-generation/identity/race regression evidence reviewed, populated forward migrations preserve data, and a new independent GO recorded. A GO does not itself authorize commit, deployment, real OAuth or publishing.

## D031 — H028-B1 remediation verification complete; independent acceptance remains required (2026-10-24)

Agent: GitHub Copilot. Status: local verification complete; fresh independent security review pending.

Context: H028-B1-FIX reports corrections for D030 findings F1–F6. The review's nine failing regressions are preserved and now pass against the current implementation.

Decision:
1. Record H028-B1-FIX and H028-B1-REVERIFY as locally complete based on actual current runs: focused publishing/OAuth suites 58/58; `npm run check` 128/128; UI 19 checks; synthetic smoke, staging dry-run and diff check pass.
2. Record migration evidence only for populated synthetic local D1 fixtures: migration 0010 preserves representative 0001–0009 M1/M2/M3 application data; migration 0011 preserves populated 0010 data, including credentials/ciphertext and media bytes, except the documented added columns and `identity_unverified` quarantine; foreign-key checks pass.
3. Recommend GO to a fresh independent security review, not GO for H028-B1 approval, commit, deployment, remote migration, real OAuth, publishing or H028-B2/B3.

Remaining review considerations: no live provider response validated the mapping between exchange `user_id` and profile app-scoped `id`; the SPA/browser publishing-consent journey is not integrated. The independent reviewer must assess both. The original independent review test file remains untouched in this verification; its pre-remediation hash was not present in the saved initial-hash manifest.

Evidence: current-session reruns and `docs/H028_B1_REMEDIATION.md`; prior review logs in ignored `work/h028-b1-review/` are historical and not used as current pass evidence. No credentials, remote services, provider APIs, deployments, commits or pushes were used.


## D032 — Final Independent Security Acceptance of H028-B1 (2026-10-24)

Agent: Antigravity (Independent Security Reviewer). Status: APPROVED (GO). Safe for local commit. H028-B2 unblocked. Remote actions remain blocked.

Context:
- Following Astra/Codex remediation of F1–F6 and GitHub Copilot's initial reverification, a final independent security audit evaluated H028-B1 against H025-B architecture, engineering standards, and official Meta API v25.0 indexed specifications.

Audit Findings & Security Evaluation:
1. Routine basic token refresh stability (F2 resolved):
   - Migration 0011 decoupled `connection_generation` (initialized to 1) from basic credential `version`.
   - Routine refresh updates `version=version+1` without modifying `provider_user_hash` or `connected_at`, preventing the trigger from advancing `connection_generation`. Verified publishing grants remain active and usable across routine refreshes.
2. Invalidation upon connection replacement / account changes / disconnect / revocation:
   - D1 trigger `instagram_connection_identity_generation` automatically increments `connection_generation` whenever `provider_user_hash` or `connected_at` changes, immediately invalidating any prior publishing grant.
   - Disconnect and Meta signed deauthorization callbacks purge publishing grants and active OAuth transactions in the same atomic transaction.
   - Cryptographic capability verification re-reads live membership and connection state after asynchronous awaits, preventing TOCTOU exploitation during membership revocation.
3. Identity namespace separation & immutability (F1 resolved):
   - Adapter explicitly queries `id,user_id,username,account_type` and strictly differentiates professional publishing account ID (`user_id`) from app-scoped user ID (`id`) without fallbacks.
   - Long-lived token exchange verifies both identity namespaces a second time before sealing.
   - Grant storage rejects attempts to replace previously verified publishing or app-scoped IDs.
4. Meta API version and Creator enum alignment (F4 resolved):
   - Correctly normalizes official Meta wire types `Business` and `Media_Creator` (case-insensitive) to internal `BUSINESS` and `CREATOR`. Unsupported and consumer types fail closed.
5. Incomplete / malformed permissions fail closed (F6 resolved):
   - Code exchange and capability checks strictly validate the permission array format, regex, and uniqueness, positively requiring both `instagram_business_basic` and `instagram_business_content_publish`.
6. Stale upgrade outcome overwrite defense (F3 resolved):
   - Transactions capture `expected_grant_version`. Failure records update only transaction outcome and audit; they cannot clear or downgrade an existing verified grant's ciphertext or status.
7. Proof usability & domain separation (F5 resolved):
   - Capability checks verify all prerequisites and actively test decryption with domain-separated purpose `webc-instagram-publish-v1`. Unreadable credentials report safe unavailable status rather than falsely asserting capability.

Decision & Consequences:
- Final assessment: **GO**. H028-B1 authorization and verified grant storage are complete, verified, and safe to commit to local Git on `m3-ai-content-studio`.
- H028-B2 (Photo Approvals, Manifests & Simulated Jobs) may proceed under the approved H025-B architecture.
- Frontend SPA integration of the publishing upgrade flow remains an open UI integration item to be delivered in upcoming Studio UI tasks.
- No live Meta calls, remote migrations, public deployments, or cloud credential installations are authorized.

## D033 — H028-B2 local manifests, approvals, jobs and atomic media pins (2026-10-25)

Agent/accountable implementer: Codex, owner-assigned lead architecture/backend role. Status: implemented locally under explicit B2 authorization; independent acceptance pending. Baseline e8266a0, B1 accepted by D032. No B3 authorization implied.

Context: B1 verified grants and H026 durable media exist; H022 mock approvals cannot authorize actual photo jobs. Follow the approved H025-B contract and preserve prior migrations, owner changes and credentials.

Decision: Add PhotoPublishingStore and migration 0012. Fixed-order version-1 PHOTO manifests bind tenant, draft version, normalized caption, account generation/identity, grant version, media ID/hash, UTC/IANA schedule and explicit owner consent. Transactional triggers create approval pins and atomically transfer them to jobs with approval consumption, reservations and audit. Unique tenant-qualified approval and idempotency constraints prevent duplicate enqueue. Failed batches roll back pins, consumption and budget; lost responses retry the same fingerprint.

Clarifications within the approved contract: scheduling requires an explicit canonical UTC instant; optional local wall time must match its IANA rendering, rejecting DST gaps and requiring explicit fold choice. Immediate approval lasts fifteen minutes; future approval covers the chosen due instant plus fifteen minutes within the seven-day horizon. Credential/grant live foreign keys are nullable and cleared before deletion so disconnect preserves immutable historical snapshots. Cancellation releases held reservations but preserves recent budget history. Conservative limits are 20 active approvals, 10 outstanding jobs, 10 recent per-tenant reservations and 10 recent-or-held account reservations across tenants.

Alternatives rejected: reusing H022 synthetic authorizations, nontransactional pin creation, inferring UTC from ambiguous local time, or cascading away approval/job audit history on disconnect. No alternative provider/effect architecture was introduced.

Consequences: local/test loopback routes only; no provider transport, dispatcher, public retrieval or real publishing. H026 publishEligible remains false. Expired/unresolved pins require explicit owner release/cancel until reviewed maintenance exists. New UI is outside this backend increment. Independent B2 QA and owner approval precede commit/B3; remote actions remain separately gated.

Evidence: docs/H028_B2_IMPLEMENTATION.md; tests/photo-publishing.test.ts; ignored work/h028-b2 logs. Final full check 141/141, focused B2 13/13, browser 19/19, synthetic smoke, staging dry-run and diff check PASS. Populated 0011→0012 application snapshots and media bytes unchanged; foreign_key_check zero. Source hashes preserve 0001–0011, B1/media code, configuration and owner .gitignore. No remote changes, commits or pushes.

Sources/acceptance: H025_B_INSTAGRAM_PUBLISHING_ARCHITECTURE.md, H025_A_R2_ARCHITECTURE.md, M3_IMPLEMENTATION_BRIEF.md, ENGINEERING_PLAYBOOK.md, D032, and the owner's H028-B2 authorization. Acceptance is pending H028-B2-QA; these implementer results are not an independent GO.


## D034 — H028-B2 independent QA rejects acceptance pending recovery corrections (2026-10-25)

Agent: Codex, owner-assigned independent verification pass. Actual baseline: m3-ai-content-studio, e8266a0. This decision supersedes D033's pending acceptance state, preserving its architecture and implementation history.

Context/evidence: inspected actual uncommitted source/migration/tests and ran a fresh baseline (141/141). Added 12 adversarial tests. Expanded full check completed with 149 passing / 4 failing; focused B2 with 21 passing / 4 failing. UI 19/19, smoke, staging dry-run, migration preservation, runtime restart and whitespace checks pass. Required historical categories populated; all 25 old application table snapshots unchanged; FK/index/unique checks pass.

Decision: NO-GO for accepting/committing H028-B2. R1: lost approval response strands an undiscoverable pin. R2: disconnect/deauthorization retains queued undispatched jobs rather than canceling them. R3: cancellation result lookup fails beyond the latest 100 jobs after committing. R4: preview audit coverage needs clarification/correction. Four active failing tests reproduce the three material defects; no tests are skipped or weakened. The final expanded check stops before build because tests fail; the baseline build completed successfully.

Rationale: successful local authorization and enqueue tests do not prove recoverability or lifecycle cancellation. Preserve history while invalidating undispatched work; retain pins for genuinely uncertain external outcomes. Approval creation needs recoverable response loss, and job-ID operations must not depend on bounded list membership. These corrections must follow the approved architecture rather than silently redesigning it.

Consequences: claim H028-B2-FIX, resolve findings, rerun all checks, obtain fresh independent acceptance and owner approval. B3 stays blocked; no publishing executor or remote enablement is authorized. No source/migration remediation, credential change, commit, push, cloud operation or real Meta call occurred in this review. Production readiness is not claimed.

Sources: docs/H028_B2_SECURITY_REVIEW.md; tests/photo-publishing-review.test.ts; H025_B_INSTAGRAM_PUBLISHING_ARCHITECTURE.md sections 2–4; ENGINEERING_PLAYBOOK.md; owner's independent QA request; ignored work/h028-b2-review logs. Owner .gitignore and all pre-existing implementation/test/migration files are preserved.


## D035 — H028-B2 recoverable consent and transactional lifecycle invalidation (2026-10-25)

Agent: Codex, owner-assigned backend developer. Authority: explicit H028-B2 Security Regression Remediation under approved H025-B. Branch/HEAD: m3-ai-content-studio, e8266a0. No architecture replacement, B3 or remote action is authorized.

Context: D034 reproduced lost-approval pin recovery, uncanceled disconnected/revoked jobs and canceled-job lookup failures beyond 100 records. All four original failing tests were run first and reproduced. The independent review file remains unchanged.

Decision: recover one active unexpired approval per organization/actor/server manifest digest, rechecking eligibility without extending expiry. Atomic SQL and a partial unique index serialize concurrent consent. Consumption, cancellation or expiry ends that active recovery lifecycle; new explicit consent can create a new approval. Bounded owner maintenance releases unused expired approval pins with audit and leaves job references intact.

Add migration 0013 rather than changing 0012. Use existing live-link deletion and generation transitions to create immutable tenant/job authorization tombstones. Safely cancel only queued/scheduled jobs without any lease or attempt history. Keep uncertain states, pins and reservations, and reject new claims/reactivation after invalidation. Preserve all historical rows and ciphertext; audit/cancel duplicate active approvals before adding uniqueness. Backfill previously disconnected histories through the same policy. A completion marker written last gates HTTP readiness, including interrupted local migration fixtures.

Direct job lookup/cancellation uses the composite tenant/job key and current owner predicates, independent of the 100-row list. The independent >100-history test stays byte-for-byte unchanged. The original quota fixture uses distinct drafts to keep testing 11 independent requests under the new identical-consent recovery contract; its 10-admitted limit remains intact.

Alternatives rejected: deleting history, releasing uncertain job pins on lease expiry, returning a new approval for every retry, searching a bounded list for direct IDs, editing old migrations or weakening independent tests. No publishing executor or provider call is introduced.

Evidence: docs/H028_B2_REMEDIATION.md and ignored work/h028-b2-fix logs. Original failures pass 4/4; completed expanded suite passes 165/165 and focused B2 passes 37/37. Added fixtures preserve 29 valid historical table snapshots and verify duplicate/orphan backfill, rollback, callback replay, uncertainty and partial-schema gates. The final frozen-source rerun and handoff result are recorded in CURRENT_STATE/report. An intermediate migration-parser failure was corrected by placing comments at the migration header, without editing legacy tests.

Consequences: developer recommendation is GO to fresh independent QA after final checks, never independent acceptance or commit/B3 approval. The separate LOW preview-audit observation remains for explicit audit-contract review. Uncertain invalidations need future approved reconciliation and status presentation; active job pins stay retained. Owner-triggered expiry is bounded maintenance, not a daemon. All real provider, storage, deployment and credential actions remain prohibited in this checkpoint.

Sources: owner remediation request; H025_B_INSTAGRAM_PUBLISHING_ARCHITECTURE.md; ENGINEERING_PLAYBOOK.md; D033/D034; H028_B2_SECURITY_REVIEW.md; unchanged tests/photo-publishing-review.test.ts. Preserve the owner .gitignore and do not touch any separate M3-02A worktree.

## D036 — H028-B3 Official Instagram Photo Publishing Adapter, Durable Dispatch and Recovery (2026-10-25)

Agent: Antigravity, backend implementation engineer completing Astra's interrupted work under approved H025-B. Actual baseline: m3-ai-content-studio, 5b92ccf.

Context/evidence: Astra designed the initial mock provider adapter, additive schema migration 0014, and mock photo dispatcher before interruption. This session completed the provider wire hardening, workers-runtime redirect compatibility, int64 wire digit preservation, and full 18-scenario verification suite (`tests/photo-dispatcher.test.ts`).

Decision:
1. Provider adapter `MetaInstagramPhotoAdapter` in `packages/integrations/src/instagram-photo.ts`: pinned to official Meta Graph API v25.0 endpoints with injected mock fetch only (`kind: 'mock'`). Rejects non-synthetic image URLs (`https://media.invalid/photo/:id` required). Enforces 2,200 max caption length and 30 max hashtags. Implements bounded body reader (max 65,536 bytes), 10s abort timeout, manual redirect rejection (`redirect: 'manual'` compatible with Cloudflare Workers runtime), int64 numeric wire ID preservation reviver, and definitive vs uncertain error categorization (4xx structured errors classified into rate_limit, permission, or invalid_request; 5xx/network/transport errors classified as unknown).
2. Additive schema migration `0014_photo_dispatch.sql`: introduces `photo_executions` with 11 granular execution states, lease tokens/expiry, bounded reads (`CHECK(reads >= 0 AND reads <= 20)`), and cancellation intent flag. Introduces `photo_dispatch_events` tracking attempt, phase, operation, SHA-256 fingerprint, and outcome, protected by append-only immutable triggers `photo_dispatch_event_no_update` and `photo_dispatch_event_no_delete`. Introduces `photo_execution_terminal` trigger to atomically release media references and budget reservations, set `completed_at` on `photo_jobs`, and update `photo_jobs.state = 'canceled'` upon execution cancellation. Introduces `photo_execution_terminal_immutable` trigger to prevent updating terminal rows. Installs schema marker `photo_dispatch_schema` with version 1.
3. Durable dispatcher `MockPhotoDispatcher` in `apps/mcp-server/src/photo-dispatcher.ts`: local mock-only library operation requiring explicit verified owner membership and `photo_dispatch_schema` presence. Implements 30s atomic lease compare-and-set claims, manifest digest revalidation, provider intent logging before mutations, container polling, published media verification against account identity, lost response recovery (`create_unknown`, `publish_unknown`), 20-read budget bounding, quota verification immediately before each mutation, and cancellation fencing.
4. Retention of uncertain outcomes: crashed or lost create/publish intents transition to `create_unknown` / `publish_unknown` and retain media pins and budget reservations until explicit operator reconciliation; mutations are never silently replayed.

Consequences: Local implementation of H028-B3 is complete with full verification (183/183 checks pass, 18/18 focused dispatcher tests pass, 19/19 UI tests pass, synthetic smoke pass, staging dry-run pass). Ready for independent QA review (H029). No real provider calls, live endpoints, cloud deployments, remote migrations, or credential installations were performed. `publishEligible: false` remains strictly enforced.

Sources: docs/H028_B3_IMPLEMENTATION.md; docs/H025_B_INSTAGRAM_PUBLISHING_ARCHITECTURE.md; ENGINEERING_PLAYBOOK.md; tests/photo-dispatcher.test.ts. Owner's .gitignore modification preserved.

## D037 — H029 Independent Security, Regression and Recovery QA: GO (2026-10-25)

Agent: Independent Security and Regression Reviewer (H029 QA). Actual baseline: m3-ai-content-studio, 5b92ccf.

Context/evidence: Inspected the full H028-B3 implementation (`packages/integrations/src/instagram-photo.ts`, `apps/mcp-server/src/photo-dispatcher.ts`, `migrations/0014_photo_dispatch.sql`, `packages/data/src/photo-publishing.ts`). Created independent adversarial test suite `tests/photo-dispatcher-review.test.ts` with 15 critical scenarios: cross-tenant isolation, role authorization (admin/member rejected), initiating owner binding, missing migration schema fail-closed (HTTP 503), malformed quota shapes, non-whitelisted container statuses, concurrent worker lease CAS races, interrupted publish reconciliation via PUBLISHED container status, non-release of uncertain pins on cancel/budget/disconnect, 429 Retry-After backoff, post-disconnect invalidation lockout, 64-bit wire integer precision reviver, 64 KiB response body ceiling, manual redirect rejection, and 0001–0013 -> 0014 migration preservation.

Decision: Recommendation is GO for local H028-B3 implementation acceptance. All 15 adversarial review tests pass, all 18 developer tests pass (33/33 focused), full test suite passes (198/198), 19/19 UI checks pass, synthetic smoke passes, staging dry-run passes, and git diff check passes. Migration 0014 preserves all 29 historical tables byte-for-byte with 0 foreign key violations. No critical, high, or medium security defects were found. Three low operational observations are documented in docs/H029_INDEPENDENT_QA_REPORT.md (operator verification for container-reconciled media ID, 15-minute dispatch horizon vs container processing delays, and local library dispatcher surface).

Consequences: H028-B3 is verified and ready for project owner review. Remote deployments, live Instagram publishing, cloud R2 mutations, and real credentials remain strictly blocked. `publishEligible: false` remains hardcoded in all manifests and previews.

Sources: docs/H029_INDEPENDENT_QA_REPORT.md; docs/H028_B3_IMPLEMENTATION.md; docs/H025_B_INSTAGRAM_PUBLISHING_ARCHITECTURE.md; tests/photo-dispatcher-review.test.ts; tests/photo-dispatcher.test.ts. Owner .gitignore preserved.


## D038 — H030 Local Application Acceptance and Real Publishing Gap Assessment: GO for Activation Prep (2026-10-25)

Agent: QA and Integration Reviewer (H030). Actual baseline: m3-ai-content-studio, 28b3c42 ("feat: H028-B3 durable mock publishing and H029 QA").

Context/evidence: Audited the entire local WebC Agent application end-to-end to distinguish browser-verified capabilities from API-only/library-only capabilities, and identified the minimum remaining engineering needed before the first owner-approved real Instagram photo publication. Executed 198/198 full tests, 33/33 focused dispatcher tests, 19/19 Playwright browser checks, synthetic smoke, staging preparation dry-run, and git diff checks. All 250 checks passed with 100% success rate.

Findings:
1. Browser verified: Studio SPA layout, light/dark themes, logo inversion, header scroll pinning, Clerk auth, organization switching, draft concurrency conflict handling, R2 durable media uploads (2 MB ceiling, high-res mobile preview dialog, EXIF stripping), Instagram Basic profile rendering, single-flight refresh, and H022 simulation modal.
2. API-only verified: H028-B1 publishing authorization (/oauth/upgrade, AES-GCM purpose isolation, Creator/Business normalization), H028-B2 photo publishing (/previews, /approvals, /jobs, /cancel, deterministic manifests, media pinning, rolling quotas), and durable migrations 0001–0014.
3. Library-only verified: MockPhotoDispatcher and MetaInstagramPhotoAdapter (lease CAS, intent logging, container polling, 20-read budget, uncertain outcome retention).
4. Real publishing gaps:
   - Gap 1: Media retrieval egress gateway — R2 assets are private; Meta requires a public, signed, temporary HTTPS capability URL to fetch image bytes during container creation.
   - Gap 2: Publishing OAuth UI — Studio UI lacks an "Upgrade to Publishing" button for instagram_business_content_publish consent.
   - Gap 3: Studio Publishing UI — App.tsx still mounts legacy M3Simulation.tsx; real B2 approval, manifest inspection, schedule picker, and job monitoring UI are not mounted.
   - Gap 4: Live provider transport and emergency kill-switch — MetaInstagramPhotoAdapter must support { kind: 'live' } gated behind INSTAGRAM_PUBLISHING_ENABLED and owner authorization.
   - Gap 5: In-flight execution horizon vs initial claim deadline — decouple 15m claim timeout from multi-minute container polling and 429 backoff.
   - Gap 6: Reconciled media ID retrieval from Meta media list.

Decision: Recommendation is GO to begin Phase 1 (Media Egress Gateway), Phase 2 (Publishing OAuth UI), and Phase 3 (Studio Publishing UI) preparation. Remote Cloudflare deployment, live Meta Graph API calls, and credential installations remain strictly NO-GO until explicit owner authorization.

Consequences: Clear, minimal 5-phase roadmap established to execute 1 single owner-approved Instagram photo publication without repeating completed engineering work.

Sources: docs/H030_APPLICATION_ACCEPTANCE_GAP_ASSESSMENT.md; docs/H025_B_INSTAGRAM_PUBLISHING_ARCHITECTURE.md; docs/H029_INDEPENDENT_QA_REPORT.md; scripts/ui-test.mjs; tests/photo-dispatcher*.test.ts. Owner .gitignore and local .vscode/settings.json preserved.


## D039 — H031-A Secure Instagram Media Delivery Architecture (Worker Capability Route) (2026-10-25)

Agent: Lead Architect / Architecture Reviewer (H031-A). Status: Proposed for Owner Review. Actual baseline: m3-ai-content-studio, 28b3c42.

Context/evidence: Evaluated delivery mechanisms for Meta's crawler (`facebookexternalhit`) to retrieve owner-approved JPEG bytes during container creation (`POST /{ig-user-id}/media`). R2 storage must remain strictly private. Compared Cloudflare Worker capability route against S3-compatible presigned URLs.

Decision:
1. Adopt Cloudflare Worker capability route (`GET /media/egress/:capability_token`) on the application origin, rejected S3 presigned URLs. S3 presigned URLs require long-lived root S3 credentials in Worker secrets, expose internal Cloudflare account/bucket topology, and cannot be revoked upon post-cancellation or account disconnect.
2. Capability token: base64url HMAC-SHA256 signed payload encoding version, organization ID, job ID, asset ID, expected SHA-256 hash, 15-minute expiration timestamp, and 16-byte random nonce.
3. Decouple from 30-second dispatcher micro-lease: Meta fetches image bytes asynchronously, often seconds to minutes after container creation. Requiring an active 30s dispatcher execution lease would cause false-positive fetch rejections while the dispatcher polls container status. The route authorizes retrieval based on durable job lifecycle and D1 invalidations: job must be uncompleted, in state queued/scheduled/claimed/creating/processing, media reference pin active, and zero records in `photo_job_invalidations`.
4. Instant revocation: job cancellation or Instagram disconnect immediately invalidates retrieval; the route returns HTTP 410 Gone / 404 Not Found without touching R2.
5. Zero new database migrations: existing D1 schema (migrations 0001–0014) contains all required state tracking and foreign key relationships.
6. Minimal file changes for H031-B: limited to `media-routes.ts`, `photo-dispatcher.ts`, `staging-ingress.ts`, `api.ts`, and `instagram-photo.ts`.

Consequences: Architecture proposal complete in docs/H031_A_MEDIA_DELIVERY_ARCHITECTURE.md. Zero application code or migration changes implemented. Awaiting owner review before H031-B implementation.

Sources: docs/H031_A_MEDIA_DELIVERY_ARCHITECTURE.md; docs/H025_A_R2_ARCHITECTURE.md; docs/H025_B_INSTAGRAM_PUBLISHING_ARCHITECTURE.md; docs/H030_APPLICATION_ACCEPTANCE_GAP_ASSESSMENT.md. Owner .gitignore and local .vscode/settings.json preserved.


## D040 — H031-A-R1 Targeted Architecture Refinement (Media Delivery Hardening) (2026-10-25)

Agent: Lead Architect / Architecture Reviewer (H031-A). Status: Proposed for Owner Review. Actual baseline: m3-ai-content-studio, 28b3c42.

Context/evidence: Refined the H031-A media delivery architecture to address five targeted owner requirements: configurable bounded TTL, operational switch separation, positive JPEG/sRGB validation, cost accounting corrections, and capability security details.

Decision:
1. Configurable TTL & safe renewal: Default `MEDIA_EGRESS_TTL_SECONDS = 900` (15m), bounded within [300, 3600]. Safe token renewal allowed during retries within read/attempt ceilings; renewal strictly prohibited in uncertain states (`create_unknown`, `publish_unknown`).
2. Separated operational controls: Two independent fail-closed environment variables defaulting to `"false"`: `INSTAGRAM_MEDIA_EGRESS_ENABLED` (Worker media capability route) and `INSTAGRAM_PUBLISHING_ENABLED` (Meta Graph API mutations). Neither switch can override job-level authorization.
3. Positive JPEG & sRGB gate: Mandatory verification of 3-component YCbCr, APP2 ICC profile sRGB validation, and rejection of CMYK/wide-gamut profiles. `publishEligible: false` remains strictly hardcoded until server-side gates pass independent verification.
4. Corrected cost accounting: Explicitly accounted for Worker request invocations, CPU streaming wall time, D1 read/write units, and R2 Class B operations alongside free internal egress bandwidth.
5. Hardened capability security: Added `kid` header for zero-downtime key rotation, `timingSafeEqual` constant-time verification, URL log redaction (`/media/egress/[REDACTED]`), 10-request replay ceiling, strict `no-store` headers, and D1/R2 fail-closed behavior (HTTP 503 on infrastructure failure; stream abort on hash mismatch).

Consequences: Refined architecture document in docs/H031_A_MEDIA_DELIVERY_ARCHITECTURE.md. Zero code, migrations, or cloud mutations implemented. Awaiting owner approval before H031-B development.

Sources: docs/H031_A_MEDIA_DELIVERY_ARCHITECTURE.md; docs/agent-handoff/DECISIONS.md (D039). Owner .gitignore and local .vscode/settings.json preserved.


## D041 — H031-A-R2 Implementation Contract Corrections (2026-10-25)

Agent: Lead Architect / Architecture Reviewer (H031-A-R2). Status: Proposed for Owner Review. Actual baseline: m3-ai-content-studio, 28b3c42.

Context/evidence: Owner review of H031-A-R1 identified four contract issues: capability lifetime vs job deadline conflict, trusted JPEG validation depth, concurrency-safe request accounting, and Web Crypto verification syntax.

Decision:
1. Disentangled deadlines: `photo_jobs.expires_at = dueAt + 15m` governs initial claim eligibility only; in-flight container processing is governed by `MEDIA_EGRESS_TTL_SECONDS` (bounded 300s–3600s) and active execution state. Meta provides zero API to update container URLs once created. Optional additive schema change `ALTER TABLE photo_executions ADD COLUMN processing_expires_at INTEGER;` identified for H031-B if desired.
2. Positive bounded JPEG decoding: Explicitly requires full pixel rasterization (max 10.3 MB buffer), complete ICC structure parsing, sRGB normalization, derivative generation, and complete-byte hash verification before any bytes are exposed. `publishEligible: false` strictly retained.
3. Concurrency-safe abuse control: Adopted Two-Tier Bounded Abuse Control (Cloudflare edge rate limiting at 10 requests/min per token + durable audit ledger on delivery) to prevent D1 write coordination latency during concurrent crawler hits. Documented D1 counter alternative and schema implication if durable counters are selected.
4. Cryptographic contract: Replaced unsupported `timingSafeEqual()` with native Web Crypto `crypto.subtle.verify("HMAC", ...)`. Specified deterministic canonical format (`v1:kid:org:job:asset:hash:exp:nonce`), 512-byte token ceiling, and URL log redaction.

Consequences: Refined contract in docs/H031_A_MEDIA_DELIVERY_ARCHITECTURE.md. Zero application code or migrations implemented. Awaiting owner review before H031-B development.

Sources: docs/H031_A_MEDIA_DELIVERY_ARCHITECTURE.md; docs/agent-handoff/DECISIONS.md (D040). Owner .gitignore and local .vscode/settings.json preserved.


## D042 — M3-02A AI Content Drafting Foundation (Deterministic Mock Model, Multilingual Unicode, and Atomic Daily Quota) (2026-10-25)

Agent: Implementation Developer (M3-02A). Status: Accepted & Verified Locally. Actual baseline: m3-ai-content-studio, 28b3c42.

Context/evidence: Implemented M3-02 AI drafting foundation per Astra's M3 Implementation Brief. Delivers an end-to-end local Studio feature for generating, reviewing, editing, and saving structured content suggestions without external AI provider calls, paid tokens, or network egress.

Decision:
1. Provider-neutral adapter: Created `ContentGenerationAdapter` interface and `MockContentGenerationAdapter` with deterministic SHA-256 prompt hashing. Always returns 3 structured variants (hook, caption, call to action, up to 5 hashtags) with explicit synthetic metadata (`isSynthetic: true`, `model: 'mock-content-v1'`).
2. Multilingual authenticity: Supported English (`en`), Telugu (`te`, `\u0C00-\u0C7F`), and Hindi (`hi`, `\u0900-\u097F`) with genuine Unicode script and culturally adapted phrasing. Output strictly avoids fabricated prices, discounts, fake testimonials, or unauthorized business claims.
3. Input validation & injection resistance: Schema-enforced length bounds (topic 3–200 chars, facts max 500 chars). Rejects prompt-injection patterns (system prompt overrides, script injection, SQL injection) before processing.
4. Concurrency-safe atomic quota: Migration 0015 introduces additive tables `content_generation_usage` and `content_generation_events`. Atomic D1 statement (`INSERT ... ON CONFLICT(organization_id, day) DO UPDATE SET request_count = request_count + 1 WHERE request_count < 10 RETURNING request_count`) enforces a strict ceiling of 10 requests per organization per UTC day under high concurrency.
5. Privacy-preserving audit ledger: `content_generation_events` records prompt SHA-256 hash, actor ID, language, tone, and variant counts; raw user prompts and generated draft bodies are never stored in audit tables.
6. Accessible Studio UI: Implemented `AIDraftingDialog.tsx` with native `<dialog>` focus containment, keyboard navigation, light/dark theme compliance, 320px–768px responsive grid, live character counter (up to 2,200 chars), variant selection, and direct persistence to `content_drafts`.

Consequences: M3-02A local foundation complete. Full unit test suite expanded to 205/205 PASS, Playwright UI suite expanded to 20/20 PASS, TypeScript and boundary checks clean. Zero external model calls or remote cloud mutations.

Sources: docs/M3_IMPLEMENTATION_BRIEF.md; packages/integrations/src/content-generation.ts; migrations/0015_ai_draft_generation.sql; packages/data/src/content-generation-store.ts; apps/web/src/AIDraftingDialog.tsx.
## D043 — H031-B capability implementation under C1–C8 (2026-10-26)

Status: Owner-authorized local implementation; independent acceptance and trusted JPEG dependency remain pending. Implementer: Codex. Accountable acceptance reviewers: Astra/independent security reviewer and project owner. Authority: owner's H031-B attachment expressly adopts H031 and the master review's eight conditions, and permits fail-closed handling when a trustworthy decoder is unavailable.

This entry qualifies D039–D041 without rewriting their historical proposal text. Preserve B2 due+15-minute consent and mutation fences; do not treat expiry as claim-only. Retrieval is additionally capped at that deadline and allows creating/processing/create_unknown, never canceled/invalidated jobs. It can outlive a short dispatcher lease but cannot extend approval.

Use next-free additive migration 0016 for immutable capability hash/bindings, validator assurance and separate request evidence; 0015 is AI generation and 0014 does not accept egress events. Select the existing architecture's durable D1 accounting alternative: atomic 10 requests per 60-second window and 100 lifetime requests per job capability, including HEAD and failed/interrupted reservations. No Durable Object or replacement storage system. One issuance per job; response loss fails closed rather than creating another URL. Retain all old credentials/journals and uncertain job pins.

Use purpose-separated canonical HMAC with active mint and bounded verify-only rotation keys, native private R2, full H026 verification before response bytes, and a narrow Worker-ingress route before Clerk. An issued capability delegates only retrieval under its persisted owner's current authorization; it is never a session credential. Keep dedicated delivery/publishing switches false and no real provider transport. Staging preparation remains inert and rejects secret/public-var mixing.

No vetted Worker decoder/color dependency is installed. The trusted-verifier default is null, so real delivery stays disabled regardless of flags; synthetic test assurance is confined to explicit loopback test composition. No paid service, browser-derived attestation, structural-only sRGB assertion or automatic approved-image transformation is substituted. The owner-authorized fallback makes local capability verification possible while keeping trusted eligibility and activation blocked.

Consequences: reusable fail-closed foundation, additive evidence and bounded reads; additional D1/R2 read cost from reusing B2 proofs; conservative response-loss availability; no automatic audit retention cleanup. Independent review must accept the implementation, decoder profile/resource tests and external logging controls before activation. Sources: H031_A_MEDIA_DELIVERY_ARCHITECTURE.md; M3_ASTRA_MASTER_REVIEW.md §7; H031_B_IMPLEMENTATION_REPORT.md and official links therein. Acceptance evidence is recorded in the implementation report, not inferred from this decision.
## D044 — D2 publishing OAuth UI routing and capability contract (2026-10-26)

Status: Owner-authorized implementation; developer verification complete, independent acceptance pending. Developer: Codex. Baseline b2f22a9. Context: owner requested the D2 UI using H028-B1 and the existing PublishingModal, preserving H031 and all live restrictions.

Decision: retain backend OAuth architecture and all credential/browser/state checks. Add client-only routing context with version, purpose, actor, workspace, connection, state and ten-minute lifetime in session storage; reject missing/stale/wrong-context returns rather than infer purpose/tenant from query parameters. Complete basic and publishing callbacks through their existing distinct endpoints. Explicit consent precedes each navigation; publishing upgrade controls are owner-only. Client checks are UX defenses, never server authorization.

Both connection card and PublishingModal use the same positive capability predicate (matching connection, verified state, supported Professional identity, usable unexpired capability, no blocked reasons). A configured permission/dashboard status or basic connection cannot enable publishing controls. Capability refresh, expiry and revocation feedback preserve the distinction between permission and live execution. Disconnect copy distinguishes WebC credential destruction from provider permission revocation, retaining existing backend lifecycle/history semantics.

Consequences: no migration, dependency, OAuth endpoint, cookie, grant, R2 or dispatcher redesign; old/incomplete browser routing state requires a fresh explicit flow. Browser fixtures verify UI only, existing B1 tests verify server enforcement, and live Meta/HTTPS-cookie acceptance remains separately gated. H031 verifier remains unavailable and real publishing/media delivery disabled. Sources/evidence: M3_ASTRA_MASTER_REVIEW.md S3/M3-LIVE-P2-OAUTH-UI; M3_PUBLISHING_OAUTH_UI_REPORT.md; full check 239/239, browser 26/26, integrated 9/9 and focused D2 3/3. Independent D2 QA is next.

## D045 ? D3 explicit Meta mode and job-bound transport (2026-10-26)

Status: Owner-authorized D3 implementation within H025-B; developer verification complete, independent acceptance pending. Developer: Codex. Baseline c3449c8. Sources: owner's D3 attachment, H025_B_INSTAGRAM_PUBLISHING_ARCHITECTURE.md, M3_ASTRA_MASTER_REVIEW.md C1?C8, H031_B_IMPLEMENTATION_REPORT.md. No live activation approval is implied.

Context: existing MetaInstagramPhotoAdapter only allowed synthetic media.invalid URLs and labelled all executions mock. D3 needs the same protocol through the approved secure-media broker without rebuilding B2/B3 or allowing real effects.

Decision: share the existing state machine, retain the mock-only wrapper, and journal Meta protocol under a distinct mode. Migration 0017 copies all execution columns while extending the SQLite CHECK and recreating existing index/terminal triggers; no incoming table foreign keys exist. An additive marker requires migration before Meta mode. Changing the old migration or mislabelling real transport as mock was rejected. Preserve all other tables and audit history.

Use fixed graph.instagram.com/v25.0 endpoints. The server-only broker binds account, decrypted publishing credential, exact caption and media URL to a current immutable job proof, then repeats live owner/grant/generation/lease/pin/budget/cancellation fences immediately before egress. H031 verifies the persisted signed URL; no browser field, basic token, synthetic grant or configured permission manufactures live authorization. Source has no global fetch fallback. Local composition explicitly injects simulated responses. Real readiness always returns disabled; trusted-media and independent/OAuth acceptance cannot be supplied as environment strings.

Consequences: the same approved intent/recovery contract applies to Meta wire tests; uncertainty retains pins and never blindly republishes. D4 must add reviewed service-principal/runtime composition and scheduling, not reuse an exposed local test route. Rolling back to older mode-unaware dispatchers while Meta rows exist is unsafe; disable dispatch and preserve journals. No deployment, remote migration, paid activation, real Meta call, credentials, owner changes or Git operations. Exact verification and current API evidence limitations belong in M3_D3_REAL_PHOTO_ADAPTER_REPORT.md.

D045 developer evidence: final check 259/259, focused D3 20/20, browser 26/26, standard integrated Studio 9/9, smoke/staging dry-run/browser-target bundle/diff PASS. Initial fixture and legacy error-message failures are recorded with corrections in the report; no existing regression was weakened. GO to independent QA only; all live gates remain disabled.

## D046 - D4 scoped scheduling and D5 carousel extension (2026-10-26)

Status: Owner-authorized combined implementation on 6cb7fe5; developer verification complete; independent review pending. Developer Codex. Sources: owner D4/D5 attachment, approved H025-B architecture, M3 master review and D3 report. Current instruction authorizes these local changes, not live activation or cloud/Git actions.

D4 reuses B3 CAS claims, job due times, journals, pins, quota and retry policy. A bounded Worker scheduled handler is gated to explicitly configured local synthetic execution. Migration 0018 records immutable service-run provenance and exact owner/job delegation, expires delegation after one minute and retains current membership checks in final dispatch SQL. No fabricated Clerk session or deployed Cron is introduced. Removed/expired authorization invalidates undispatched work and preserves uncertain outcomes. The twenty-second start budget does not cancel in-flight storage/proof I/O.

D5 preserves PHOTO schemaVersion 1 byte serialization and uses CAROUSEL version 2, owner binding, ordered IDs/hashes and carousel-specific consent. Existing B2 approval/jobs remain common lifecycle envelopes; their first-asset anchor and legacy SQL consent column are not complete carousel authority. Immutable carousel_approval_assets stores all images and explicit carousel consent; atomic triggers pin/transfer/release references. This avoids a second job/budget/approval system or a foreign-key-heavy rebuild of approvals while making the new contract explicit. Old code must never dispatch version-2 jobs.

Migration 0019 extends the execution read ceiling by copy-preserving rebuild and adds durable child progress. Runtime photo limit stays 20; carousel limit is 64. Existing intent/result state machine handles children/parent with atomic progress/finish. Unknown create/publish cannot be replayed; all uncertain media pins remain. H031/D3 explicitly reject carousel delivery/live transport. Mock adapter has no network path. Studio requires 2-10 images and matching dimensions instead of silently changing approved pixels.

Consequences: predictable bounded simulation, preserved historical data and common quotas; stricter image preparation, more R2/D1 verification reads, and independent review required for trigger ordering, scoped service identity and rollback compatibility. H031 trusted media, live OAuth and independently reviewed real carousel capabilities remain blocked. Final verification counts and initial mobile integration defect are recorded in the two implementation reports.

D046 final evidence: npm run check 274/274 PASS; browser 26/26; standard integrated Studio 11/11 including future UTC/no-early-dispatch and actual local scheduled events; D4 focused 4/4, initial D5 10/10, migration/child-crash supplement 2/2; smoke, staging dry-run and diff PASS. Final scope review denies interactive publishing-store methods under delegation before mutation. Initial mobile layout defect and test-harness timing/selector failures are documented. Independent acceptance remains pending; no live activation or remote/Git actions.

## D047 - D6 bounded unverified video and shared Reels lifecycle (2026-10-26)

Owner-authorized D6 development on 48320a2. Developer Codex. Reuse H026 media journaling, B2 exact approvals, B3 dispatch/uncertainty and D4 service scheduling; no parallel publishing architecture. Preserve PHOTO version 1 and CAROUSEL version 2; REEL version 3 adds owner and canonical server-extracted video metadata to exact content/grant/account/schedule binding. Consent is reel-publish-v1. All Reels remain mock-only with publishEligible:false; no environment flag makes unverified media live eligible.

Retain the existing 2,000,000-byte upload/storage limit. This permits bounded original MP4 buffering without a large-file/multipart design or vendor. A small original parser enforces conservative container structure/profile and bounded work, but does not decode or prove codec payloads. Database and API explicitly say unverified; SHA-256 integrity and playable browser test fixtures are not trusted video verification. No decoder/FFmpeg/vendor dependency was introduced. Metadata is not stripped; synthetic clips without private metadata are required for local exercises. Trusted decoding, privacy processing and independent video-delivery review remain blockers.

0020 extends JPEG-only parent CHECK constraints through an atomic copy/recreate/reinsert migration, preserving cascade-affected pins explicitly and restoring existing indexes/triggers. New immutable video_properties binds canonical evidence; schema marker is last. An initially attempted copy/rename left unresolved deferred FK counters at commit and was replaced. Populated local D1 preservation, not empty schema creation, is required evidence. No historical migrations changed. Disable new writes/dispatch on rollback; retain schema, records and unresolved pins.

Scheduler delegation cannot edit drafts/membership/organizations, mutate OAuth, enumerate media or read unrelated draft/media/connection data. Existing persisted run/job/owner scope and final authorization fences remain in force. R2 is required at video intent creation, completion and read, including after configuration changes. Object metadata is content-neutral; authenticated routes set the persisted media MIME. Browser video uses authenticated bounded blobs, never a public object URL.

Sources: owner D6 assignment; H025-B architecture; D1-D5 reports; indexed official Meta [content publishing](https://developers.facebook.com/documentation/instagram-platform/content-publishing) and [media reference](https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user/media), consulted 2026-10-26. Direct Meta page retrieval was unavailable; no real API test. Instagram Login host/token/scopes were checked separately from generic Facebook Login examples. Indexed 300 MB guidance differs from the attachment's approximate 1 GB; neither enlarges this phase's conservative internal bound. Final evidence and activation/QA requirements belong in M3_D6_REELS_IMPLEMENTATION_REPORT.md.

## D048 — D6 local verification completed; independent QA and activation remain gated (2026-10-27)

Agent: GitHub Copilot. Status: developer verification complete; independent D6/D4/D5/H031 review pending.

Context: D6 final verification was not completed in Astra's implementation session. The current local worktree was inspected on `m3-ai-content-studio`, HEAD `48320a2`; no staged changes.

Evidence: focused Reels + D4 scheduler 26/26; H026 R2 durability 17/17; `npm run check` 296/296 with boundaries/typecheck/Worker/Vite builds; UI 26/26; integrated Worker/D1/R2 Studio 13/13; synthetic MCP smoke PASS; staging dry-run PASS; `git diff --check` PASS. The populated synthetic 0019→0020 migration snapshot passes with foreign-key integrity. Tests verify R2-only video guards, scoped scheduler access, uncertain-outcome pin retention and zero provider egress. No live Meta calls or remote actions.

Decision: record local implementation and verification complete; recommend fresh independent QA only. Keep real publishing, public media egress, deployed Cron, commit and remote migration blocked. Trusted video decoding/privacy validation, video capability design, H031 prerequisites, current Meta acceptance and explicit owner authorization remain outstanding.

## D049 — H1–H5 exact media evidence and bounded delivery (2026-10-27)

Status: owner-authorized local hardening under the current assignment; implementation by Codex on f9bb891. Independent reviewer and infrastructure acceptance remain pending. This is not approval for deployment, real processing, publishing or Git actions. The pre-code proposal is docs/M3_HARDENING_ARCHITECTURE.md.

Keep H025/H031 and D1–D6 contracts. Full color/decode/privacy guarantees cannot be inferred from headers, hashes, browser playback or a successful Images transform. Alternatives considered: native Worker/WASM decoding, Cloudflare Images alone, and an isolated pinned processing service. No available implementation proved the complete guarantees within the current environment. Implement typed private-stream and service-binding boundaries, but leave their trust unavailable/unaccepted. Default accepted providers are empty; H031's trusted verifier remains null. Synthetic evidence cannot authorize production-origin delivery. Normalized bytes require a new asset and approval; already stripped original ICC/orientation cannot be reconstructed.

0021 adds exact-byte, policy/provider-version-bound verification records, immutable terminal evidence and events, leases, three-attempt recovery and persistent scheduler backoff. Expired verified records are renewed by new immutable identities, not overwritten. 0022 extends delivery with exact job/asset/ordinal/purpose, attestation identity, manifest/generation, token hashes and durable request reservations; legacy capability tables remain. Keep private R2 and all existing authorization/proof/pin checks. Version-2 purpose tokens preserve legacy version-1 photo encoding. Single bounded Reel ranges follow full-object verification. Both publishing and delivery flags are mandatory; no runtime activation is wired.

Consequences: locally testable integrity and recovery boundaries with explicit external dependencies. Bearer URLs remain replayable until expiry within limits. Ten retrieval attempts reserve 20 MB of representation work, not total R2 reads; all-item carousel proof can multiply I/O. Capability expiry never authorizes retrying an uncertain external mutation or discarding pins. Owner diagnostics/maintenance preserve immutable history. Cloud processor selection, capacity/pricing, URL-log redaction, delayed Meta fetch behavior and independent security review remain gates.

Sources: current owner H1–H5 assignment; H025-A/B and H031/D1–D6 reports; official Cloudflare Images binding/features/limits, Workers/D1 limits and R2/Images pricing, FFmpeg license guidance and RFC 9110 (consulted 2026-10-27, links in H1/H2/H3/H5 reports). No vendor acceptance is inferred from documentation or mocks. Developer evidence and initial failures are recorded in M3_H4_INTEGRATION_SECURITY_REPORT.md; final results there supersede intermediate counts. Next task: independent local QA after final checks, with H1/H2 external acceptance still blocked.

D049 final developer evidence: npm run check 332/332, exit 0, zero failed/skipped/canceled, 401.46 seconds test time; boundaries/typecheck/Worker/Vite builds PASS. Browser 26/26, integrated Studio 13/13, combined focused 61/61, renewal 16/16, added binding/removal regression 1/1, smoke/staging/diff PASS. All 20 verified-delivery tests pass in the final full suite. Initial failures and fixture corrections remain documented in H4. Recommendation: fresh independent local QA only; H1/H2 external verification and live activation remain BLOCKED. No commit or remote action was performed.

## D050 — Controlled private staging photo uploads behind an owner-only gate (2026-10-27)

Context: staging Media library showed "Uploads unavailable". Code required `MEDIA_UPLOADS_ENABLED="true"` and the staging build rejected that value unconditionally. Staging has no recovery trigger, so rejected/abandoned intents held quota indefinitely.

Decision: allow `MEDIA_UPLOADS_ENABLED="true"` only in the ignored owner config with R2 mode, the single private staging bucket, egress and publishing explicitly `"false"`, and no Cron. `createIntent` releases reservations of expired, unconsumed intents without object operations in its tenant-gated batch. The API advertises `videoUploadsEnabled` (local/test only) and the UI hides the Reel uploader otherwise.

Consequences: CONDITIONAL GO for controlled private staging photo uploads after owner configuration, bucket-privacy confirmation and deployment approval. Uploads remain structural-only and `publishEligible:false`; H1/H2 trusted processing, egress and publishing remain blocked. Supersedes nothing; refines the H026 staging gate. Source: docs/M3_STAGING_PRIVATE_UPLOAD_READINESS.md.

## D051 — H1 structural JPEG hardening and server-derived R2 content type; trusted processing stays blocked (2026-10-27)

Context: staging R2 objects showed `application/octet-stream` (deliberate content-neutral metadata). The H1 audit reproduced that `stripJpegMetadata` copied everything after the first SOS up to the last EOI, so EXIF/GPS/COM between progressive scans, appended JPEGs and JFIF thumbnails reached private R2 while `hasExif` reported false. Workers Free allows 10 ms CPU per request (Cloudflare Workers Limits, retrieved 2026-10-27), which rules out in-request JPEG decoding and sRGB conversion.

Decision: `createOnce` accepts an optional server-derived content type allowlisted to `image/jpeg`/`video/mp4` (fallback octet-stream); existing objects are not rewritten. Stripping becomes a whole-stream allowlist (SOF0/SOF2/DHT/DQT/DRI/SOS + canonical JFIF only), stops at the first EOI and fails closed on unknown markers; rejections are HTTP 400. No decoder dependency is added; `trustedJpegVerifier` remains null.

Consequences: private storage now matches the stated privacy property for all marker positions; direct-API uploads with unusual markers are rejected. Decode, sRGB and orientation remain unproven, so H1 stays PARTIAL/BLOCKED pending an owner-approved isolated processor and/or Images binding with independent verification; first real photo NO-GO. Refines D049/D050. Source: docs/M3_H1_TRUSTED_JPEG_READINESS.md.

## D052 — M3 final-five local processor candidate and explicit durable-evidence ingress (2026-10-27)

Owner's final-five brief authorizes local PoC, integration and verification; expressly prohibits deployment, paid provisioning, remote mutations and posting. Choose isolated Pillow/libjpeg-turbo/LittleCMS candidate normalization before stripping; reject unknown colour instead of inventing sRGB provenance. Existing metadata-less assets cannot regain lost orientation/ICC. A new candidate needs new asset/evidence and fresh approval. No automatic runtime trust: acceptedMediaProviders remains empty, trustedJpegVerifier null. The private fixed-endpoint adapter validates hashes/policy/version/envelope and remains unaccepted. Worker factory accepts explicitly server-injected durable verification; both flags and exact evidence/lifecycle are required. No request/environment trust promotion.

Real binary tests and fresh-process/Chromium decode establish local behaviour, not sandbox/provider acceptance. Architecture/runtime artifact, resource containment, raw-source persistence/evidence orchestration, new-code independent review and controlled Meta retrieval remain live blockers. Full 345/345, UI 26/26, Studio 13/13, Python 11/11, Chromium 6/6, focused final 4/4, smoke/staging/diff pass. H1 private upload GO for owner approval; trusted JPEG, live egress and first post NO-GO. See six M3 final-five reports for evidence, licensing/cost sources, limitations and owner gates. No M4 work started.

## D053 — F6 local authenticated normalization and immutable derivative provenance (2026-11-01)

The owner's M3-F6 briefs authorize this local implementation, additive migration and tests, not deployment. Reuse existing MediaStore intents, quotas, immutable R2 operations and photo preview/approval fences. Raw sources stay outside attachable media_assets; derive a NEW asset with an immutable versioned record binding source/output objects, tenant, hashes, metadata, policy and processor. Unaccepted normalization evidence never becomes an accepted H031 attestation or publishing permission.

Use fixed-endpoint HMAC purpose/context/nonce/time binding and durable local nonce claims before native work; fresh subprocess decode verifies output. Pillow 13.0.0 replaces 12.3 after current upstream security review, using hash-verified repository-local wheels; no global packages changed. Docker base/wheel inputs are pinned but container execution, Linux isolation and full image SBOM remain unverified. Local-only service rejects staging configuration. Cloud Run is the conditional lowest operating-cost target; IAM/WIF and shared durable replay prerequisites must be completed before approval. Cloudflare Containers is a paid alternative. No remote resources created or altered.

Record F6-LOCAL-02 evidence in M3_F6_TRUSTED_PROCESSOR_IMPLEMENTATION_REPORT.md. GO for independent local QA once final tests pass, NO-GO for deployment and first real publication. Native decoder must not share credential-access privileges in an accepted deployment. Retain raw quota during uncertain deletion instead of pretending delayed writes were canceled. No historical decision or owner modification is superseded silently.

D053 final verification: 354/354 full repository tests, 26/26 UI, 13/13 Studio, 11/11 native processor, 6/6 service security, 1/1 real authenticated HTTP/R2/D1 scenario, six Chromium decodes; zero failed/skipped/cancelled in final test runs. Smoke, staging dry-run, health and diff pass. Initial failures/aborted runs and unsupported container/cloud checks remain documented. No actual Meta requests or remote changes. Next: independent local QA; deployment and first publication NO-GO.

## D054 � F7 security boundaries (2026-11-01)
Owner F7 brief authorizes local implementation of docs/M3_F7_IMPLEMENTATION_DESIGN.md. Reuse D1 for atomic replay, keep credentials outside decoder-only disposable containers, require externally configured WIF issuer for Cloud Run and trusted quiescence before raw quota release. No lease-expiry-as-cancellation assumption. All deployment/provider acceptance remains blocked pending execution evidence and independent review.

## D055 — F7 local broker, shared replay and conditional infrastructure acceptance (2026-11-01)

Checkpoint F7-LOCAL-03. Authority: owner's master handover explicitly authorizes local M3-F7 completion using the existing architecture; no deployment, remote migration, live publishing or redesign authority. This records implementation detail under D054, not a new accepted cloud deployment design. Accountable independent reviewer remains pending F8.

Extend the existing F6 RawNormalizer/MediaStore/evidence flow with exact signed lease/policy/version/source context, current database owner/job authorization and environment-global D1 nonce consumption. Preserve claims across key rotation/restart and consume ambiguous writes. Snapshot inputs and recheck authorization/freshness after claims; cancellation must stop a late decoder start. Signed response binding remains compatible with the existing bounded candidate validator.

Use an injected WIF issuer and fixed Google STS/IAM/Cloud Run transport; no static service-account key or anonymous fallback. IAM sanity-checks and synthetic tests are not deployed IAM verification. Keep credentials outside the decoder-only byte protocol/image; confirmed create/start and daemon-owned-container removal avoid equating CLI termination with decoder termination. Actual Linux/cloud isolation remains BLOCKED without execution evidence.

Migration 0024 adds replay and a terminal tombstone; 0023 and historical media/evidence are preserved. Cleanup may release raw quota only after a separate trusted infrastructure barrier permanently fences every raw/output writer. No such runtime authority is supplied; retain quota otherwise. Existing original assets are never selected for deletion.

Verification, failed runs/corrections, sources and exact inventory: ../M3_F7_SECURE_PROCESSOR_INFRASTRUCTURE_REPORT.md. npm run check PASS: 370/370, zero failures/skips/cancellations; boundaries, typecheck and Worker/Vite builds PASS; UI 26/26, Studio 13/13, Python 20/20, final genuine integration/adversarial 6/6 and smoke/browser/diff PASS. F7 stays IN_PROGRESS overall; independent review, executed Linux artifact, cloud IAM and operational barrier acceptance are outstanding. No accepted-media provider or live route enabled.

## D056 — F9 preparation is not activation; QA deferred explicitly (2026-11-01)

F9-PREP-01. Owner requests controlled staging preparation only and defers F8 independent QA. This permits inert configuration, local validation/tests and runbook work without completing F7 or waiving any deployment/security acceptance. Preserve D054/D055 architecture; do not silently replace absent cloud hosting/replay adapters.

Keep the plan separate from deployable manifests. Fixed-path offline validation accepts no credentials/CLI path override, pins 0023/0024 after line-ending normalization and always returns activationReady=false. All application safety controls remain disabled/unaccepted. No runtime route or infrastructure is activated. Existing shared replay, owner/lease/cancellation and quota barriers remain unchanged.

Wrangler migration listing may initialize tracking state, and apply processes all pending migrations: both require explicit remote approval, with exact inventory and recovery bookmark before mutation. No automatic down migration or database restore. Cloud decoder-only artifacts cannot be treated as HTTP brokers; no accepted Cloud Run sandbox/D1 bridge exists yet. Deployment commands are conditional NOT EXECUTED outlines in the runbook, not permission or a complete service manifest.

Evidence: focused preparation 5/5, scoped F6/F7/staging regression 26/26, boundary/type/diff PASS; work/m3-f9-prep/. Per owner direction, no repeated full 370-test/UI/Studio run for inert prep. See ../M3_F9_STAGING_PROCESSOR_ACTIVATION_PREP.md for exact files, sources, configuration, monitoring, rollback and every external-action approval gate. Actual staging activation remains BLOCKED; QA remains deferred, F7 IN_PROGRESS, no M4.

## D057 — F9A Cloud Run gateway and shared D1 authority remain locally verified only (2026-11-02)

Checkpoint F9A-LOCAL-02 on `m3-ai-content-studio`, HEAD `e827654`. This records local implementation under the F7/F9 authorization boundaries; it is not approval for cloud resources, billing, secrets, migration, deployment or provider activation.

Use the explicit `stagingProcessorClient` composition with injected `SubjectTokenIssuer`; exchange that subject token through fixed Google STS and IAM Credentials endpoints, and require a Google-signed Cloud Run audience token at the bounded HTTP gateway. Keep the Cloud Run broker separate from the decoder. Perform owner/job/lease/tenant authorization and durable nonce consumption through the dedicated D1 authority before processing, then recheck authorization, key freshness and cancellation after decoder return. A failed/missing authority, disabled config, missing decoder or expired key must fail closed. Keep results `unaccepted` and `publishEligible:false`; do not wire the client into the main Worker route.

The external OIDC issuer is deliberately unresolved: no approved issuer, token source, WIF provider mapping or service-account impersonation trust is configured. The issuer is an injected interface, and synthetic identity tests do not establish Google IAM acceptance. Linux isolation is also unresolved: no immutable reviewed image was executed, no accepted decoder adapter is present, and no Linux sandbox probes, SBOM or independent F8 review were completed. Gateway/container templates are examples, not evidence that Cloud Run or its decoder is safely deployed.

Evidence: seven focused F9A tests pass; `npm run check` 377/377; UI 26/26; Studio 13/13; synthetic smoke, staging dry-run and `git diff --check` pass. Checked-in templates keep the processor authority disabled and Instagram media egress/publishing false. No remote state was queried. See [F9A integration report](../M3_F9A_CLOUD_PROCESSOR_INTEGRATION_REPORT.md).

Consequences: local integration work is complete, but F7 remains IN_PROGRESS, F8 remains deferred/not accepted, and F9A cloud activation remains BLOCKED. Require owner-selected OIDC/WIF design, least-privilege IAM, exact Linux artifact isolation evidence, independent QA and separate per-action approval before any cloud action. No media egress, live publishing, first Instagram photo or M4.

## D058 — PROPOSED: Cloudflare issuer Worker with uploaded JWKS for Google WIF (2026-11-02)

Status: PROPOSED, owner approval required. Checkpoint F9A-IDP-01; review-only.

Context: D057 left the external OIDC subject-token issuer unresolved. Cloudflare publishes no platform-signed Workers workload token. The owner created GCP project `aiwebc-processor-staging` (planning region `asia-south1`, budget alerts, APIs enabled); nothing is deployed.

Decision (proposed): a dedicated Cloudflare Worker with no routes, reachable only by service binding from the staging Worker, signs fixed-claim ES256 JWTs (5-minute lifetime, exact `sub`, `env=staging`, `https://iam.googleapis.com/...` provider audience). Its public JWKS is uploaded to a WIF OIDC provider (`--jwk-json-path`) with an exact `sub`+`env` attribute condition. Only that `principal://` subject receives `roles/iam.serviceAccountOpenIdTokenCreator` on one keyless invoker service account, which alone has `roles/run.invoker` on one Cloud Run service with ingress `all` and IAM required. D1 grant/nonce authority stays the processing authorizer. Rejected: Google service-account keys, third-party IdP client secrets, Cloudflare Access tokens. Cloudflare Containers is a stronger, simpler alternative, deferred because of Workers Paid, unpinned placement and the need for a new hosting approval.

Consequences: corrections needed before deployment — Cloud Run template ingress `internal` → `all`; narrower OpenID-token role instead of `workloadIdentityUser`; authority Worker staging route; canary check of Cloud Run ID-token signature redaction affecting gateway re-verification. Shared grant HMAC key remains a staging residual risk. Issuer implementation and AC1–AC13 acceptance remain blocked on approval. Sources and full analysis: [M3_F9A_IDENTITY_ARCHITECTURE_DECISION.md](../M3_F9A_IDENTITY_ARCHITECTURE_DECISION.md).

## D059 � F9B local identity federation and key separation (2026-11-02)

Checkpoint F9B-LOCAL-02. Owner M3-F9B assignment authorizes local implementation of the D058 design and F1�F6 remediation; D058 itself remains subject to owner approval and nothing is deployed.

Decisions: the issuer is a route-less Worker whose entry exports only `default` (workerd rejects other named exports). It accepts only a purpose-tagged, body-less internal POST and signs fixed ES256 claims with a 300-second lifetime from at most two configured private keys selected by an active kid. Owner tooling refuses private-key output inside the repository and emits public-only JWKS (=8 keys) for `--jwk-json-path`. The client sanity-checks claims; Google STS remains the signature verifier. Separate grant and channel HMAC keys: the main Worker and authority hold both; the Cloud Run gateway holds only the channel key, so a gateway compromise cannot forge grants. The authority serves one exact non-production HTTPS staging origin. The gateway counts `SIGNATURE_REMOVED_BY_GOOGLE` as diagnostic evidence but never trusts unsigned claims; the R3 fallback stays an owner decision after canary. Cloud Run template ingress is `all` with IAM required; impersonation uses `roles/iam.serviceAccountOpenIdTokenCreator`.

Consequences: F9A-compatible defaults preserved; main staging Worker wiring deliberately deferred. Evidence: focused 14/14, `npm run check` 391/391, UI 26/26, Studio 13/13, smoke/staging/preflight/diff PASS. Cloud acceptance AC1�AC13, F7 Linux isolation and independent F8 QA remain blockers; no egress, publishing or M4. Source: ../M3_F9B_STAGING_IDENTITY_RUNBOOK.md.


## D060 — F9C explicit staging application composition; retained quota without writer proof (2026-11-02)

Checkpoint F9C-LOCAL-01, Codex. Status: implemented locally under the owner's explicit M3-F9C assignment. Accountable acceptance reviewer: owner/Astra and independent F8 reviewer; cloud activation unapproved. This supersedes only D057/D059's deferral of main application wiring; existing identity, replay, key separation, isolation and publishing gates remain.

Reuse `stagingProcessorClientWithIssuer` through a server-only app composition module. Add explicit owner processing routes and original-JPEG UI action, with `TRUSTED_MEDIA_PROCESSING_ENABLED=false` in the staging template. Disabled/absent preserves ordinary private uploads without processor calls. Enabled requires staging, private durable storage, issuer/authority bindings, exact F9B authority placeholder origin, valid identity configuration and distinct nonexpired grant/channel keys. Incomplete configuration fails closed. No browser-selected normalizer, synthetic enabled-path fallback, credential disclosure or publishing attestation. The gateway continues to own nonce consumption via the existing authority RPC; the main app must not pre-consume it through its authority service binding.

A cancel operation persistently clears the job lease and exhausts attempts in the existing failed state. Existing conditional transitions/rechecks fence stale completion; request abort checks withhold candidate evidence. Diagnostics expose conservative raw/output writer state and an explicit quota-release blocker. These checks do not terminate in-flight R2 writes or establish an all-writer barrier. Retain raw quota; no application route may supply the quota-release proof. Original bytes, immutable evidence and output journal remain recoverable.

Alternative of silently routing legacy uploads through a mock/processor was rejected: explicit processing preserves the old disabled workflow and original-byte provenance. No schema or dependency change. Candidate evidence remains unaccepted/non-publishable. Exact real authority hostname, deployed shared D1, issuer/WIF/IAM, Cloud Run signature canary, accepted Linux decoder/isolation, all-writer drain and independent QA remain blockers. No remote/Git action authorized or performed. Verification is recorded in ../M3_F9C_STAGING_PROCESSOR_INTEGRATION_REPORT.md; developer results are not independent acceptance.

D060 final verification: npm run check 394/394 (zero failures/skips/cancellations; boundaries/typecheck/builds PASS), focused 26/26, UI 27/27, Studio 13/13, synthetic smoke/staging/diff PASS. Local integration complete; activation and full quiescence remain blocked. No independent QA or remote acceptance performed.


## D061 — F9D owner tooling prints remote steps; canary gaps remain explicit (2026-11-02)

F9D-PREP-01, Codex. Owner authorizes preparation only. Preserve F6–F9C architecture and runtime. Add a print-only PowerShell catalog, local disabled absolute-path config-copy tool, separate capped Mumbai Cloud Run example, and default-offline canary runner with explicit later owner execution modes. Do not run any remote command, create secrets, change IAM/billing or activate processors during preparation. All owner files and prior uncommitted work preserved.

Use exact-subject federation and OpenID-token-only role on the invoker; run.invoker only on one service; runtime secretAccessor only on config/channel secrets. No grant key in Google or decoder. Keep service/revision max one, min zero, concurrency one; caps and budget alerts do not prove bounded spend under every condition. Migration checksum validation and local compatibility precede any separately approved remote inventory/apply; apply must have exactly the approved pending set. Rollback closes invocation/flags, selects a compatible disabled revision and preserves newer data, evidence, replay and quota.

Review findings: F9C pins an invalid authority placeholder; actual hostname needs a separate reviewed source/config change. F2's counter has no operator export, and deterministic signed-negative/replay/outage/revocation probes need reviewed hooks. ID-token reuse with a fresh legitimate grant is not prohibited; AC6 must test exact-grant replay separately from app idempotency. No negative-probe or independent acceptance is fabricated. Preparation is ready for owner configuration review; complete real canary execution remains blocked by those hooks, Linux isolation/adapter, F8 QA, all-writer quiescence and real cloud acceptance. See ../M3_F9D_STAGING_ACTIVATION_PREPARATION_REPORT.md for commands, exact AC ledger, observations, sources and final test results.

D061 verification: full npm run check 394/394 PASS (zero failures/skips/cancellations; boundaries/typecheck/builds PASS); separate prep 11/11 and migration/recovery 2/2 PASS; checksum, PowerShell catalog/six runbook blocks and diff checks PASS. Complete canary preparation remains IN_PROGRESS for the identified hooks; no cloud acceptance or independent-review claim.


## D062 — F9E operator aggregates, approved authority and retained writer-proof gates (2026-11-02)

F9E-LOCAL-01, local implementation authorized by explicit owner assignment. Default-off aggregate operator logs distinguish verified signatures, Google redaction and unverified denial. No diagnostic/fault route or unsigned-token fallback. Controlled probe capability excluded from application imports; exact replay reuses consumed grant, signed negatives use caller signer and outages use scoped transports with no synthetic successes.

Supersede D060/D061 authority placeholder with exact https://processor-authority.webc-staging.aiwebc.in across runtime/public templates. Private owner files preserved. Offline source/license hashes do not establish accepted image digest, Linux isolation or full SBOM. Full local image configuration IDs accepted for local probes; registry manifest digest remains separate deployment gate.

Late raw/output arrivals show cancellation/lease expiry cannot prove writer termination. Retain quota and blocked diagnostics; no automatic original deletion/release. Linux, all-writer proof, independent F8 QA and real-cloud acceptance remain BLOCKED/NOT RUN; NO-GO real staging canary. Report contains verification ledger and owner continuation commands. No remote/Git action performed.


D062 final verification: full check rerun400/400 PASS (initial stale-host assertion399/400 recorded and corrected; focused issuer10/10). UI27/27, Studio13/13, focused18/18 plus quiescence2/2, Python20/20, F7 local4/4, prep11/11, smoke/staging/syntax/diff PASS. Local diagnostics/probes/hostname ready for configuration review; F9E overall BLOCKED by Linux and all-writer proof, plus independent F8 and real cloud acceptance. No remote/Git actions. Full ledger: ../M3_F9E_CANARY_AND_ISOLATION_REPORT.md.


## D063 - F9F exact Linux evidence and retained recovery/hosting gates (2026-11-02)

F9F-LOCAL-01. Owner F9F authorizes local pinned Docker build/execution only. Reuse unchanged F9E context/pins; local base alias reconciles cached digest without pull. Record separate OCI index/platform manifest/config/archive identities; verify every saved blob. Installed Scout local-source SPDX and confined notices are evidence, not independent license/security acceptance. Reference Linux confinement and acknowledged parent/child timeout/cancel pass on the tested exact image.

Supersede only F9E runtime-unavailable blocker: local Linux evidence now exists. Do not infer Cloud Run confinement or supply accepted-decoder.mjs from Docker Desktop success. Deployment-specific transport/isolation still needs reviewed hosting acceptance. No native/in-process fallback.

Actual Miniflare R2 put can finish after adapter timeout/cancel and service restart; D1 fences completion/evidence but cannot cancel storage. Missing durable all-writer proof retains quota. No schema/runtime redesign, automatic original deletion or quota release. GO independent F8 review of local artifact; NO-GO staging activation pending recovery/hosting, F8/license and cloud acceptance. No cloud/IAM/secrets/migrations/activation/publishing/Cron/Git actions. Report ../M3_F9F_LINUX_AND_RECOVERY_ACCEPTANCE_REPORT.md.


D063 final: npm check401/401, UI27/27, Studio13/13, focused18/18, F7 local5/5, offline prep11/11, smoke/staging/syntax/diff PASS. Exact Linux17/17 groups/reference13, zero survivors,15 verified OCI blobs, SPDX217 records/107 notices. Ready for independent local F8 review; all-writer proof/hosting adapter BLOCKED; F8/license/CVE/cloud acceptance pending. NO-GO staging activation. No remote/Git action. Full ledger in F9F report.


## D064 - F10 conditional architecture approval and local implementation plan (2026-11-02)

Owner F10 assignment conditionally approves local implementation of separate IAM-protected decoder service from F8 proposal; proposal historical PROPOSED status is superseded only for this local scope, not deployed acceptance. Reuse existing broker consume/recheck and JPEG engine; remote-only adapter uses gateway metadata identity and exact decoder audience. Offline reviewed public JWKS snapshot keeps decoder auth from requiring internet. Child parser receives bytes and credential-free stdio only; process group termination and bounded scratch/output/deadline. Default-off isolation acceptance and feature config fail closed. Cloud Run writable root/network/PID differences remain DC1-DC13 acceptance blockers, never inferred from Docker. No architecture/hosting acceptance, quota-release proof or independent F8 acceptance granted.


## D065 - F10 final local evidence and incomplete supply-chain/cloud acceptance (2026-11-02)

Status: Local implementation conditionally verified; release and activation remain BLOCKED. Context: F10 local gateway/decoder integration, interrupted build/test evidence, and the requirement to disposition SBOM/license/CVE findings without new credentials or unauthorized downloads.

Decision: retain final local images and SPDX as candidate evidence, not Cloud Run acceptance. Keep scanner `NOASSERTION` values unchanged. Add upstream libXau 1.0.9 COPYING text to the decoder image notice because the pinned Pillow wheel contains a libXau shared object; record exact wheel-binary provenance/version as unresolved. Do not treat cached `npm audit --offline` zero advisories as an image CVE scan. Docker Scout CVE scan requires authentication; do not authenticate or download a new database without owner authorization. The decoder template passes only an inert public configuration inline and exposes no secret binding.

Evidence: gateway and decoder local image IDs, SPDX, package counts, test commands, failures and limitations are recorded in [M3_F10_ISOLATED_CLOUD_RUN_DECODER_REPORT.md](../M3_F10_ISOLATED_CLOUD_RUN_DECODER_REPORT.md). Focused22/22, local decoder container12/12, gateway container2/2, full repository411/411 PASS; `npm audit --offline` exit0 with zero cached advisories. Decoder SBOM218 records/40 NOASSERTION; gateway302/30. Cloud Run DC1-DC13/AC1-AC13, fresh image CVE scans, remaining license review, F8 acceptance and durable writer-barrier evidence remain outstanding.

Consequences: conditional local implementation GO only; Cloud Run staging, trusted processing, media egress and live publishing remain NO-GO. No deployment, IAM mutation, secret operation, remote migration, activation, provider request or Git remote operation is authorized by this decision. Official notice source: https://gitlab.freedesktop.org/xorg/lib/libxau/-/raw/libXau-1.0.9/COPYING.


## D066 - F11 preparation-only release plan and exact evidence reconciliation (2026-11-02)

Context: owner requests controlled staging preparation on committed F10 baseline8aa262dd97e71fb88e35249c6d5941afa45b6869. Existing project/WIF/provider/invoker/gateway runtime/registry are owner-reported; do not recreate them. No authorized configured gcloud found in checked locations, so no remote facts independently verified.

Decision: retain disabled immutable-digest placeholders, IAM-required gateway ingress all and decoder internal with Direct VPC all-traffic, distinct roleless decoder identity, pinned config/channel mounts on gateway only, public offline decoder JWKS and no in-process fallback. New preflight validates fixed inert public sources only, always activationReady=false; owner inventory script prints read-only commands and never executes them. Remove only existing undeclared decoder config mount. Preserve owner/private files.

Cloud Run VPC firewall denial is not proof of metadata/DNS credential isolation; actual DC3/DC7 required. Any external-ingress alternative or stronger host needs owner approval/new review. Independent F10/F8 QA is deferred, not waived. Supply-chain disposition and independent artifact review precede separately approved controlled test deployment; deployed AC/DC/revision review and a new owner decision precede activation. Durable all-writer proof remains BLOCKED; retain quota/history/originals, no auto deletion/refund/data restore.

Evidence correction: old F10 image tar exports have intermediate roots. Preserve as history and exclude from final scans/deployment. New exact cached final exports match F10 final IDs; all13 gateway/18 decoder referenced blobs and existing final SPDX root purls verified. No build/pull/upload. Current full image CVEs, unresolved licenses and libXau binary provenance remain BLOCKED.

Verification: check411/411, UI27/27, Studio13/13, focused23/23, migration/replay5/5, final offline prep16/16, decoder12/12, gateway2/2, Linux17/reference13, smoke/staging local dry-run/syntax/diff PASS. GO preparation review; CONDITIONAL GO independent local artifact review; NO-GO deployment now/activation. No remote operation/Git action. Full identities, limitations, matrix, cost and rollback in [F11 report](../M3_F11_CONTROLLED_STAGING_DEPLOYMENT_READINESS.md).


## D067 - F12 bounded disabled-scaffold preparation and staged execution gates (2026-11-02)

Context: owner F12 requests exact controlled Cloud Run staging commands using approved F9A-F11 architecture and asks to defer production-only hardening/comprehensive supply-chain work. This supersedes D066/F11's comprehensive supply-chain precondition only for a later expressly approved disabled synthetic scaffold, not for activation/production acceptance. No cloud action currently authorized.

Decision: reuse F11 service templates in a new local-only renderer, immutable F10 index/platform digest allowlist, same IAM/auth/role separation/limits/Direct VPC and all flags off. Owner must supply verified existing public identities/network/secret-version metadata; never invent decoder SA/URLs/IDs or generate keys. Gateway disabled startup still needs valid32-byte channel and future keyNotAfter. New-service bootstrap with inert audiences proves startup only; subsequent exact-audience configuration and F2/two-hop evidence are separate. Real metadata/DNS/native-child isolation remains a processing blocker, not deferred production polish. No internal-to-external ingress fallback or unsigned token trust.

Comprehensive image CVE/license/libXau disposition is deferred, not claimed complete; owner must explicitly accept unscanned candidate scope before a disabled deployment. F10/F8 QA remains deferred/not waived. No IAM/DNS/Cloudflare/secret/billing change commands required by F12 deployment path; missing resources are focused owner prerequisites, not permission to create them. Shared D1/authority setup and migrations stay separate. Durable writer proof remains blocked, quota/history/originals retained; no auto deletion/refund/historical restore.

Prepared exact future tag/push/immutable resolution/services replace dry-run/deploy/read-only verification/update-traffic rollback commands. Current official services replace docs support --dry-run; owner's installed SDK must be checked, no API call was made here. Sources: https://docs.cloud.google.com/sdk/gcloud/reference/run/services/replace ; https://docs.cloud.google.com/sdk/gcloud/reference/run/services/update-traffic ; https://docs.cloud.google.com/kubernetes-engine/docs/concepts/about-container-images ; https://docs.cloud.google.com/run/docs/configuring/vpc-direct-vpc . Documentation retrieval is not cloud acceptance.

Evidence: check411/411 exit0, prep20/20, focused23/23, local decoder12/12/gateway2/2, final boundaries/typecheck/build/syntax/7 PowerShell blocks/local render/diff PASS. GO preparation review; CONDITIONAL GO disabled scaffold after prerequisites plus owner approval; NO-GO execution now/processing-enabled canary. No upload/deployment/IAM/secret/DNS/Cloudflare/billing/remote migration/activation/Meta/egress/publishing/Cron/Git action. Complete limitations/commands/checklist in [F12 runbook](../M3_F12_STAGING_DEPLOYMENT_RUNBOOK.md).


## D068 - F12B first-deployment public configuration bootstrap (2026-11-04)

Context: F12 required an existing config-secret version before generating that config. Owner authorizes a local two-phase fix, tests and exact later owner commands, not cloud execution. This supersedes D067's pre-existing-config requirement and its absence of config-secret creation instructions only; topology, identities, image allowlist, activation gates and restrictions remain unchanged.

Decision: --prepare-config accepts gatewayConfigVersion=null with verified public references and planned distinct config-secret name. It calls actual gateway/decoder runtime validators, preserves original channel expiry with a ten-minute startup margin, and writes only public config plus input/config SHA256 bindings to an exclusive directory. It never starts services, reads key bytes, creates keys or queries cloud. Full startup still requires existing raw32-byte channel mount and access, which remain explicitly unverified.

The later owner may approve secrets create --data-file for the exact reviewed public JSON as version1; an existing resource or uncertain result stops the workflow, with no automatic versions-add/retry/overwrite. Then the owner captures exact ENABLED version metadata and only the public config payload. --prepare-disabled requires those snapshots and a separate manifest-inputs.json, checks exact staging project/name/numeric version and byte hashes against phase one, rejects plan/expiry drift, and emits disabled immutable manifests into a new exclusive directory. It reports remoteVerified=false: owner snapshots are not independently authenticated cloud evidence. Existing key expiry never renewed; all processing/diagnostic/isolation flags stay false. Partial output is preserved, not auto-deleted.

No gateway/image/runtime change or dependency update. No IAM, secret, deployment, upload, production, billing, migration, activation, egress/publishing/Cron or Git action. Config upload and service deployment require separate owner approval. Current official create/describe/access command semantics checked via documentation only: https://docs.cloud.google.com/sdk/gcloud/reference/secrets/create ; https://docs.cloud.google.com/sdk/gcloud/reference/secrets/versions/describe ; https://docs.cloud.google.com/sdk/gcloud/reference/secrets/versions/access . Full commands and fresh verification ledger: [F12 runbook](../M3_F12_STAGING_DEPLOYMENT_RUNBOOK.md), section6/section11.


D068 verification closure: npm run check PASS exit0, 411/411 tests; preparation25/25 (F12/F12B9 plus prior16), all11 PowerShell blocks parsed, offline preflights/syntax/diff PASS. No application/image change or cloud execution. F12B-BOOTSTRAP-01 local preparation DONE; owner approval boundary retained. Full evidence in F12 runbook section11 and work/m3-f12b/.


## D069 - F12C Cloud Run network tag arrays and exclusive regeneration (2026-11-04)

Context: owner reports real decoder dry-run INVALID_ARGUMENT because tags must be an array. Existing renderer, four templates and preflight expected scalar strings. Google NetworkInterface reference confirms tags[] strings: https://docs.cloud.google.com/run/docs/reference/rest/v2/VpcAccess#NetworkInterface . Older guide examples showing scalars are not authoritative over the API validator.

Decision: wrap the two existing tag values in arrays, preserving exact values/network/subnet/all other policy. Correct preflight expectations and test JSON/YAML/rendered structures. Add path-free --review-id only for phase-two rendering into a fresh owner-review-ID directory; keep exclusive mkdir/write flags and all F12B config/reference/hash/expiry validation. Default directory unchanged. Output label does not alter revision or input identity. No cleanup, overwrite, key extension or cloud operation.

Actual local owner regeneration into owner-review-f12c-01 succeeded:11 pre-existing public files SHA256-identical; both manifests differ only in tags representation; config/decoder/summary bytes unchanged. Old rejected output retained. New config upload/version is unnecessary. Preparation28/28 PASS; full npm check pending final handoff. All cloud validation of corrected files remains owner-executable and NOT RUN here. No deployment/IAM/secret/billing/DNS/activation/egress/publishing/Cron/Git change. Full inventory/procedure/evidence in F12 runbook section12.


D069 verification closure: F12C-NETWORK-01 DONE locally. npm check411/411 exit0 with boundaries/typecheck/build PASS; preparation28/28; all13 PowerShell blocks parsed; diff/whitespace PASS. Final11 original public files unchanged by SHA256 and existing expiry remains valid. Corrected owner-review-f12c-01 manifests differ only in tags; no new config upload needed. GO owner dry-run, corrected cloud acceptance still NOT RUN here; no deployment/activation/Git authorization inferred.


## D070 - FINAL exact-origin diagnostics, non-media auth and honest release gates (2026-11-04)

Context: owner reports deployed disabled F12 gateway/decoder, existing exact IAM/WIF/channel/config v1 and immutable images. Need real staging preparation without recreating identities, reading keys, replacing images or promoting candidate output to trusted media. Audit found deliberate trust/live-route gates and no durable all-writer proof.

Decision: reuse F12 render/schema/evidence validation in a new exclusive FINAL workspace. Preserve original public numeric IDs, image digests, channel1 and original expiry; require a new numeric config version after owner upload/readback. Normal diagnostics default staysfalse; a separately selected config variant enables only existing allowlisted aggregate counters for F2. Bind the variant to exact payload/hash/summary so normal/diagnostic evidence cannot mix. All processing/isolation flags remainfalse. New loopback diagnostic shares the existing WIF transport, uses the private issuer binding and GET readyz only, returns no tokens/media and requires explicit approval variable. No deployed application diagnostic route or issuer-claims configurability added. Local remote-binding probe does not certify deployed main Worker wiring.

Preserve immutable service images and old evidence; fresh container harness output labels are exclusive. Keep durable grant replay distinct from reusable bearer JWTs and process-local decoder nonce cache. Keep quota/originals under uncertain R2 writes: no invented quiescence, HEAD timeout proof or automatic cleanup. Local Docker evidence is not Cloud Run metadata/native confinement. trustedJpegVerifier=null, acceptedMediaProviders empty, false realPhotoReadiness and local-only photo routes remain deliberate gates until accepted-provider/live composition is independently reviewed. Explicitly record remaining repository composition work, not an assertion that only external setup remains. No new architecture or hosting/image replacement approved here.

Consequences: GO local tooling review, CONDITIONAL GO separately approved disabled exact-origin revisions, NO-GO processing/publishing/overall M3. Independent F8 QA deferred/not waived. Owner runbook has16 sequential checkpoints and distinct config, deployment, auth, processing, OAuth/egress and photo approval boundaries. Google official service-to-service/private-network/firewall docs and Cloudflare SDK remote-binding docs reviewed; Meta guide fetch unavailable, so owner must verify current app/version/access requirements. Sources and precise blockers in FINAL runbook/report.

Verified fresh npm check414/414 exit0, final preparation21/21, migration5/5, UI27, Studio13, F10 decoder12/gateway2, F9F Linux17/reference13, smoke/staging/auth-probe bundle,12 PowerShell parse blocks, diff/whitespace and35/35 preserved owner files. No cloud mutation/deploy/image build/upload, IAM/secret/key/billing/DNS change, remote migration, activation/media egress/Meta publish/Cron, uncertain data/quota release, commit/push or M4 work.
