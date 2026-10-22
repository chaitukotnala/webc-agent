# M2: Instagram read-only foundation and WebC studio

Status on 2026-10-22 (Asia/Calcutta): **M2 started, not live-ready**. The current uncommitted M1 working
tree was preserved. Its 16 automated tests and builds passed before changes. Prior documentation
records outstanding manual Clerk acceptance; that manual flow was not repeated in this task.

## Delivered in this increment

- Existing AIWebC robot logo copied, without modification, from the adjacent site's
  public/images/logo-96.png to apps/web/public/aiwebc-logo.png. The website was not edited.
- Responsive studio UI retaining the existing system-font stack. Desktop, tablet and mobile layouts;
  clearer workspace, mock connection and draft states; no fabricated engagement metrics or AI claims.
- Native accessible dialog for create/edit/delete/preview, workspace creation and membership actions.
  Labels, inline errors, keyboard focus containment/restoration, Escape, Unicode text, caption limits,
  busy controls, and versioned draft updates. All browser prompt/confirm/alert calls removed.
- D1 migration 0002 adds tenant-bound OAuth transactions, encrypted credentials, budgets and separate
  redacted Instagram audit events. It is additive; migration 0001 and M1 authorization are unchanged.
- Typed official Instagram adapter plus server-side service, exercised with synthetic provider
  responses. Only code exchange and GET profile are implemented. No media, insights, AI or publishing.
- Authenticated owner/admin readiness endpoint: GET /api/organizations/:id/instagram. Start and
  callback routes exist since M2-03 but stay 503 unless the complete server-side Instagram config is
  present (see "Authenticated callback controller" below); profile/disconnect routes remain 503.
  No provider credentials are configured in this repository.
- Reproducible synthetic browser and live local Worker smoke harnesses. Existing authenticated smoke
  assertion corrected from M0's demo-linkedin to M1's sample-linkedin. Default port/origin stays unchanged.

## Official Meta verification

Checked on 2026-10-22 using Context7's indexed **Meta-authored documentation**. Direct requests to
Meta's docs returned HTTP 429 / inaccessible. These are source checks, not approval of our app,
successful live OAuth, or proof that every account supports the flow. Recheck the app dashboard and
live responses before activation.

| Decision | Verified requirement / source |
| --- | --- |
| Provider route | Instagram API with Instagram Login; eligible accounts are Professional (Business/Creator). Do not substitute deprecated Basic Display or private APIs. [Overview](https://developers.facebook.com/documentation/instagram-platform/overview) |
| Initial scope | Request only instagram_business_basic. Do not mix Facebook Login's instagram_basic/pages scopes with this route. [Business Login](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login/business-login) |
| Authorization | Official business-login example uses https://www.instagram.com/oauth/authorize, response_type=code, Instagram app ID, exact registered redirect and state. [Business Login](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login/business-login) |
| Exchange | POST https://api.instagram.com/oauth/access_token with server-only app secret, code, authorization_code and the identical redirect. Indexed response includes data with access_token, user_id and permissions; fail closed if required permission is missing. [Business Login](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login/business-login) |
| First read | GET https://graph.instagram.com/v25.0/me?fields=user_id,username. v25.0 is pinned to the retrieved official example, not claimed to be the newest version. The adapter uses a Bearer header to keep tokens out of URLs; verify this transport in approved live acceptance. [Get Started](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login/get-started) |
| Access level | Standard Access is limited to appropriate owned/managed and app-role test accounts. Serving customer businesses requires Advanced Access, App Review and Business Verification. [Access levels](https://developers.facebook.com/documentation/instagram-platform/overview) and [App Review](https://developers.facebook.com/documentation/instagram-platform/app-review) |
| PKCE | Retrieved Business Login parameters do not document code_challenge/code_verifier. No PKCE parameters or claims of support were invented. Confirm provider support and review the confidential-client exception before enabling callbacks. |
| Other capabilities | Publishing requires separately approved instagram_business_content_publish. Comment, messaging and insight permissions must be verified for their exact future endpoints; none are requested or implemented here. [Publishing](https://developers.facebook.com/documentation/instagram-platform/content-publishing) |

No Meta app was registered or changed. There is no claim that App Review, Business Verification,
redirect registration, policy URLs, tester roles or customer permissions are approved.

## Current security boundary

The service requires an InstagramStore constructed using the verified server identity. Browser inputs
only select an organization/resource to check; they never grant access. Every sensitive D1 query
repeats active user, organization, membership and owner/admin role checks. M1 members retain their
existing draft-read/preview behavior but cannot connect accounts or decrypt provider credentials.

State is 32 random bytes, stored only as SHA-256, expires after ten minutes, and is bound to user,
tenant, fixed provider, exact redirect and profile-v1 consent. Consumption is a conditional UPDATE
RETURNING inside a D1 batch; concurrent callbacks produce one winner. Denial and failed exchanges
consume the transaction. Five pending transactions per tenant limit accumulation.

AES-256-GCM uses a fresh 96-bit IV and AAD binding key ID, tenant, provider and connection. Plaintext
tokens stay in the internal service/adapter boundary and never appear in API/MCP results or audits.
This is a local encryption foundation, **not an integrated KMS or envelope-encryption system**.
Unknown key versions, wrong tenants/connections/keys and tampering fail closed. Since M2-04 only the
long-lived token is stored, with tracked provider expiry and a single-flight refresh (see the M2-04 section).

Before each outbound operation, reserve a durable budget (20 attempts per tenant/minute, errors
counted). Profile reads require stored consent and an unexpired owned connection, and recheck
membership/connection after the provider responds before returning data. Endpoints are fixed;
redirects fail, responses are bounded to 32 KiB, fetch has a ten-second deadline, no automatic retry
and provider errors are generic. These small local budgets are not complete abuse/ingress controls.

State/credential mutations and their audit rows are batched. Profile-request intent is recorded
before egress. OAuth outcome/failure telemetry, retention cleanup and operational alerting still need
implementation. Instagram audits are separate from the existing M1 draft/member audit view.

Disconnect deletes the local token and cancels pending grants in the tenant, preventing a pending
exchange from recreating a connection. It does **not** claim provider-side revocation. Already-sent
requests cannot be recalled; revoked in-flight profile results are discarded.

## Remaining M2 increments and activation gates

1. Review exact HTTPS callback/origin architecture without weakening M1's loopback-only policy.
   Bind browser initiation with a single-use HttpOnly/Secure/SameSite browser nonce as well as
   authenticated user/tenant state. Require a verified same-user session on completion, with a
   reauthentication path for expiry. Do not rely on a token supplied in an OAuth URL, model argument,
   Referer or unverified tenant header.
2. Implement the minimal callback page/handler: no third-party scripts, no-referrer, no-store, strict
   CSP, promptly remove query codes/state, no raw callback/request logging; reject duplicate,
   unsolicited and mixed-provider parameters. Test consent denial, different user/browser, expiry,
   replay and concurrent completion end to end. No browser cookie/password extraction or login automation.
3. Provision an approved test app, exact redirect and reviewed permission settings only after explicit
   authorization. Configure server secrets and a reviewed key vault outside Vite/browser variables.
   Confirm granted scope, response shape, graph version, account eligibility and Bearer-header behavior.
4. Add long-lived exchange/refresh where officially supported, expiry/refresh race protection,
   revocation/deauthorization, signed callback/webhook validation, disconnect reconciliation,
   consent withdrawal/deletion, retention/cleanup, key rotation/re-encryption and recovery tests.
5. Wire the reviewed service to routes and opt-in UI. Link profile consent to the exact workspace and
   explain the limited read before redirect. Allow no silent scope expansion. Record approved
   live acceptance evidence separately from synthetic fixtures.
6. Only then assess M2 completion. Public pilot/deployment is a later approval; no push or deploy is
   part of this increment.

## Later analysis and multilingual milestones

No published posts are fetched or analyzed, no language is inferred by AI, no model critique or
generation runs, and no model provider is configured. Unicode input/display is not multilingual AI.

Before any optional analysis, present a separate **off-by-default** consent choice covering:
selected account and posts, exact fields and date range, purpose, model/data recipients, retention,
deletion, cost and cancellation. Fetch only selected data after current membership, connection and
endpoint-specific provider permissions are checked. Profile consent does not imply analysis consent.

Preview the data selection before sending anything to a model. Treat captions, comments and images
as untrusted data; they cannot change instructions or authorize tools. Evaluate language detection,
Telugu and other requested-language quality, unsupported-language behavior and prompt-injection
resistance before claiming support. Allow correction of detected language. Generation produces drafts
for human review; publishing remains a separate exact-content approval and scoped-permission milestone.

## Reproduce without real credentials

- npm run check — existing boundary checks, strict TypeScript, Node/Miniflare tests, local Worker/Vite builds.
- node scripts/ui-test.mjs — Chromium with synthetic Clerk and API fixtures, localhost only; screenshots
  and results under ignored work/ui-test. It does not test live Clerk or end-to-end D1 browser persistence.
- node scripts/smoke-synthetic.mjs — after build, runs npm run smoke against a temporary workerd/D1
  listener with ephemeral generated signing keys. A test-only transport shim preserves the application's
  fixed origin while using an unused port. Existing port 8788 is untouched. Keys are never written.
- npm run smoke — unchanged default local target; operator's authorized session/org still required
  when used outside the synthetic harness.

No new dependencies, external assets, CDN fonts or generated logos were introduced.

## Browser-bound callback increment — 2026-10-22

M2-02 now adds a separate random browser proof to each pending OAuth attempt. Migration 0003 adds
only a nullable browser_nonce_hash column; legacy pending rows cannot complete, while existing
credentials remain unchanged. Migrations 0001/0002 and the user's existing D1 database are untouched.

InstagramService.begin returns an authorization URL plus server response headers. The per-attempt
cookie is __Host- prefixed, Secure, HttpOnly, SameSite=Lax, Path=/, has no Domain, and expires after ten
minutes. Only its hash is stored. Do not serialize the internal headers/nonce into JSON, MCP or logs.
Different attempts have different cookies; their OAuth state never includes the browser nonce.

Completion requires the browser cookie and the existing verified-user/tenant/redirect/expiry checks
in the same conditional D1 update. Missing, duplicate, malformed or mismatched cookies fail before
exchange. A valid denial consumes state; invalid/ambiguous callbacks do not consume a legitimate
attempt. Browser proof does not replace a verified Clerk identity, membership or consent.

parseInstagramCallback accepts a bounded GET on the configured HTTPS callback path, one state and
one code or supported denial. It rejects duplicate/unexpected fields, mixed outcomes, wrong endpoints,
malformed values and spoofed Host; provider error descriptions are discarded. The parser is not an
HTTP handler and does not authenticate a browser. A cookie-clearing helper is supplied for M2-03.

Next: authenticated same-origin HTTPS initiation/callback handling, initiation CSRF protection,
reauthentication-safe completion, clean no-store/no-referrer/CSP responses and cookie cleanup.
No routes are enabled in this increment; browser transport, code-injection/PKCE review, credential
lifecycle and genuine Meta acceptance remain open. Copilot's current theme/layout was not edited.

Evidence and sources: docs/agent-handoff/CURRENT_STATE.md, TASK_TRACKER.md and decision D004.

## Authenticated callback controller increment (M2-03) — 2026-10-22

Decision D005. The provider return is a top-level GET without a Bearer token, so it cannot prove the
verified user. The flow is therefore split:

1. POST /api/organizations/:id/instagram/start with a Clerk Bearer token, owner/admin role and body
   exactly {"consent":"profile-v1"}. The response is {authorizationUrl} plus the D004 browser-proof
   Set-Cookie, no-store, no-referrer and CSP default-src 'none'.
2. GET on the configured redirect path (unauthenticated by design). It parses the callback strictly
   and requires the initiating browser's proof cookie. It seals {code or denial, 120 s expiry} with
   AES-GCM (AAD: callback context, key ID, state, browser nonce) into a __Host-webc-igcb-<state>
   cookie (Secure, HttpOnly, SameSite=Strict, Max-Age=120). It performs no D1 write, provider call or
   logging. It always returns 303 to /?instagram=return, or /?instagram=failed with no cookie.
3. POST /api/organizations/:id/instagram/callback with a Bearer token and body exactly {"state"}. It
   opens the sealed result together with the proof cookie, then InstagramService.complete re-checks
   user, tenant, redirect, expiry, browser binding and single use in D1 before exchanging the code.
   Both cookies are cleared on every outcome. The response is only {connection:{id,status}} or a
   generic error.

Security review note: In step 2, Meta's top-level GET navigation brings the authorization code in the query
parameters of the callback URL before the Worker issues the HTTP 303 redirect to the clean URL.
While the authorization code briefly appears in the browser's address bar and incoming network request,
it is promptly removed by the redirect with no-store and no-referrer headers, sealed in the result cookie,
and requires the per-attempt __Host- browser proof cookie during consumption to prevent cross-browser injection.

The controller is enabled only when INSTAGRAM_OAUTH_ENABLED is exactly "true" and all of the following
are present and valid (server secrets, never VITE_* values):
- INSTAGRAM_APP_ID
- INSTAGRAM_APP_SECRET
- INSTAGRAM_REDIRECT_URI: HTTPS, no port, query or fragment, and not /, /api, /mcp or /health
- INSTAGRAM_CREDENTIAL_KEY: base64 of 32 bytes
- INSTAGRAM_CREDENTIAL_KEY_ID

Anything partial reports "misconfigured" and every connect route stays 503.

When the configuration is ready, the redirect origin becomes the single additional Worker origin and
Clerk authorized party. The loopback, host, CORS and authentication rules are otherwise unchanged.
Start and completion return 409 on any other origin, because __Host- cookies need that HTTPS origin.

Not done:
- SPA connect button and /?instagram=return handler (M2-05).
- Long-lived exchange and refresh: done in M2-04 below. Provider-side revocation is still open.
- Profile and disconnect routes.
- A same-origin HTTPS deployment, Clerk audience for that origin, and an approved Meta app (M2-06,
  needs owner approval).

Evidence: tests/instagram-routes.test.ts drives the full Worker flow over a synthetic HTTPS origin,
using Miniflare D1 and a stubbed provider transport. No live Meta call was made.

## Token lifecycle increment (M2-04) — 2026-10-22

Design D006. Synthetic only; live OAuth stays disabled.

- Long-lived exchange. After the code exchange, complete() reserves budget again and calls
  GET https://graph.instagram.com/access_token with grant_type=ig_exchange_token and client_secret
  (server-side only). Only the long-lived token is encrypted and stored; the short-lived token never
  reaches D1. A failed or malformed upgrade stores nothing, and the OAuth state stays consumed.
- Validation. The access token is at most 8192 characters, token_type must be bearer, and expires_in
  must be an integer from 3600 s to 61 days. Error, redirect, oversized and malformed responses become
  generic errors. Tokens travel in the query by Meta's design, so these URLs are never logged or
  returned.
- Expiry tracking. Migration 0004 adds token_kind, issued_at, version, refresh_lease and
  refresh_lease_until. expires_at is local receipt time + expires_in - 10 minutes. Legacy rows stay
  'short': usable until they expire, never refreshable.
- Refresh. InstagramService.refresh(org, id) runs only for a verified owner/admin. It needs a long-lived,
  unexpired token at least 24 hours old (Meta's rule) and calls GET
  https://graph.instagram.com/refresh_access_token with grant_type=ig_refresh_token.
  - Single-flight: a conditional D1 UPDATE claims a 60 s lease per connection.
  - The commit matches lease ID and version, re-seals the token, advances expiry, issued_at and
    version, and audits credential.refreshed.
  - Disconnect, membership revocation or lease takeover during the provider call discards the new
    token.
  - Provider, budget or decryption failure keeps the old credential, releases only our own lease and
    audits credential.refresh_failed.
- Status. InstagramService.lifecycle(org, id) returns only kind, expiresAt, expired, refreshableAt,
  refreshDue (refreshable and within 10 days of expiry) and refreshing. It never includes token,
  ciphertext or lease ID.
- Audit table rebuilt in 0004, with all existing rows copied, to allow the two new actions.

Status of M2-04 follow-ups:
- HTTP and UI routes for refresh, profile and lifecycle: completed in M2-05 (D007).
- Scheduled refresh: deferred; cron jobs lack a verified user principal.
- Key rotation and re-encryption: deferred to post-M2 security maintenance.
- Provider-side revocation: verified at H008 (D008) that Meta provides no programmatic revocation endpoint for Instagram Login (DELETE /{user-id}/permissions returns unsupported); disconnection occurs via user Instagram settings or local credential purge.
- Deauthorize and data-deletion callbacks: specifications verified at H008 (D008; HMAC-SHA256 signed_request); webhook endpoints deferred to M2-04R.

Evidence: tests/instagram-lifecycle.test.ts covers
- the adapter endpoints and validation
- fail-closed upgrade
- the 24 h eligibility window
- tenant and role gates
- concurrent single-flight refresh
- lease takeover with a stale commit rejected
- disconnect or revocation during refresh
- provider, budget and ciphertext failures
- that no secrets appear in D1 or audits

tests/instagram.test.ts covers migration preservation of legacy rows and audits. Mutation checks
confirm that removing the lease guard, the version/lease commit check or the 24 h age check makes
these tests fail.

## Instagram Connection UI and API routes (M2-05) — 2026-10-22

Design D007. Synthetic only; live OAuth stays disabled.

- Authorized routes:
  - `GET /api/organizations/:id/instagram/connections`: returns list of non-secret connection lifecycles for owner/admin.
  - `GET /api/organizations/:id/instagram/connections/:id/status`: returns individual connection lifecycle.
  - `POST /api/organizations/:id/instagram/connections/:id/refresh`: executes single-flight token refresh when token >= 24h old and unexpired.
  - `POST /api/organizations/:id/instagram/connections/:id/profile`: reads `{ userId, username }` from Meta Graph API under budget and audits `profile.requested`.
  - `DELETE /api/organizations/:id/instagram/connections/:id`: local credential deletion and pending OAuth grant cancellation in D1.
- Authorization and boundaries:
  - Enforces verified server-side Clerk Identity and D1 active owner/admin membership. Non-owners and cross-tenant callers receive 404 (unavailable).
  - Enforces configured HTTPS app origin via `requireAppOrigin`; loopback attempts return 409.
  - Returns `sensitiveHeaders` (`cache-control: no-store`, `CSP default-src 'none'`, `no-referrer`).
  - Stays 503 unless `INSTAGRAM_OAUTH_ENABLED` is `true` and all server secrets/keys are configured.
- Studio SPA UI (`apps/web/src/App.tsx`):
  - Preserves approved light/dark theme, responsive layout, skip links, and native dialogs.
  - Shows disabled "Connect Instagram — coming next" button when live OAuth is disabled.
  - When live OAuth is enabled and caller is owner/admin: enables "Connect Instagram", saving state in sessionStorage and redirecting to `authorizationUrl`.
  - Return handler: checks `/?instagram=return` (or `/?instagram=failed`), cleans address bar via `history.replaceState`, and completes authorization via `POST .../callback`.
  - Genuine connection display: clearly separated from mock connections, displays linked account (`@username`), token status, expiration date, and lifecycle badges (`Connected`, `Refresh due`, `Refreshing`, `Expired`).
  - Refresh and disconnect: refresh triggers token renewal; disconnect confirms via native accessible `EditorDialog` (`kind: 'delete'`) before removing credentials.
- Evidence:
  - `tests/instagram-routes.test.ts` covers connection listing, status, refresh eligibility, profile read, disconnect, role/tenant isolation, and zero secret leakage.
  - `scripts/ui-test.mjs` covers 13 end-to-end browser checks in Chromium including dark mode, responsive layout, OAuth return flow, genuine profile display, refresh, and confirmation dialog disconnect.
  - `npm run check` passes all 39 tests, strict typecheck, and Worker/Vite builds.

## Meta deauthorize and data-deletion callbacks (M2-04R) — 2026-10-22

Design D009. Synthetic payloads only; live OAuth stays disabled. Key rotation and scheduled refresh are
still open.

- Identity mapping: the token exchange must return the app-scoped `user_id` (digit string, or a safe
  integer). Otherwise nothing is stored. Only `SHA-256("webc-instagram-asid-v1:" + user_id)` and
  `connected_at` are kept, added by migration `0005_instagram_provider_callbacks.sql`.
- Verification (`packages/security/src/meta-signed-request.ts`):
  - The body must be `application/x-www-form-urlencoded` and contain exactly one `signed_request` field.
    Other fields are ignored, as in Meta's reference parser; they are not covered by the signature.
  - The value must be two base64url segments, with a 32-byte signature.
  - The HMAC-SHA256 over the encoded payload is checked with a non-extractable, verify-only key derived from
    the app secret. This happens before the payload is decoded.
  - The payload must then have algorithm `HMAC-SHA256`, a `user_id` that is a digit string (or an exact
    safe integer, the same rule as the exchange), and an `issued_at` that is
    no more than 7 days old and no more than 5 minutes in the future.
- Routes, served only when the config is ready and only on the configured HTTPS origin (the OAuth redirect
  path may not reuse them):
  - `POST /oauth/instagram/deauthorize` returns `200 {}`.
  - `POST /oauth/instagram/data-deletion` returns `200 {url, confirmation_code}`. The code is idempotent
    per signed payload.
  - `GET /oauth/instagram/deletion-status?id=<32 hex>` returns static HTML. Unknown or invalid codes get a
    generic 404.
  - Errors are generic (400/405/503). Every response sends `no-store`, CSP `default-src 'none'`,
    `no-referrer` and `nosniff`.
- Deletion (`InstagramProviderStore`, which has no user Identity):
  - A single D1 batch writes `provider.deauthorized` / `provider.data_deleted` audits, then deletes the
    matching credentials.
  - This applies in every tenant that connected the account, but only to credentials with
    `connected_at <= issued_at + 5 min`. A replayed or delayed request cannot remove a newer reconnection.
  - Every callback first atomically claims its payload hash (with `instagram_deletion_requests` or
    `instagram_deauthorize_requests`). Only the first claimant across both paths purges, so replays (including cross-path) never delete anything,
    even a reconnection made within the grace window.
  - Deletion records store only the code, a payload hash and a timestamp. No user ID or hash is kept.
- Evidence:
  - `tests/instagram-provider-callbacks.test.ts` covers the verifier rejection matrix, exchange `user_id`
    validation, path collisions, and an end-to-end Worker run. The Worker run checks cross-tenant deletion
    with audits, replay/reconnect safety, the response shape, idempotent codes, the status page, and
    disabled/misconfigured/loopback gating. It also confirms that no secrets or identifiers leak.
  - Mutation checks fail the tests when any of these is removed: the HMAC check, the `connected_at` guard,
    the freshness check, or the user-hash match.
- M2-06 must confirm live that the callback `user_id` equals the exchange `user_id`, and register these
  URLs in the Meta app on the HTTPS staging origin.


## M2-06 preparation — 2026-10-23 (current)

See [the owner setup guide](M2_06_OWNER_SETUP.md) and handoff decision D010. This section supersedes
older statements above that H010's callback namespace equality is documented: equality has NOT been
established for this app. Instagram OAuth requires its Business Login Instagram App ID/Secret; the
callback signing secret is now explicitly configured separately. No fallback to /me.user_id exists.
Callbacks default to unavailable; when enabled they require observe or verified-exchange-id mode.
Observation records only a timestamp/path/match boolean and returns 503 without destructive work.
Callbacks can stay enabled when OAuth is disabled; normal Instagram management APIs still depend on
OAuth config, so perform normal local disconnect before shutdown (see emergency procedure in the guide).
A separate staging manifest, build and local migration rehearsal are prepared. No real credentials,
public deployment, DNS edits or live test have been performed by this assignment. M2 is not complete.
