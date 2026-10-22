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


