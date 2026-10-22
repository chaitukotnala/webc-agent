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
