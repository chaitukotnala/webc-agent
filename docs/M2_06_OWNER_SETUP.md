# M2-06 owner setup and acceptance

Status: local preparation only; no public resources, DNS, secrets or live OAuth configured by Codex.
The owner reports WebC Agent exists in Meta Development mode with the Instagram content-management
use case. This is not evidence that credentials, redirects, access levels or account roles are ready.
This guide implements the existing M2_IMPLEMENTATION_BRIEF; it does not mark M2 complete.

## 1. Review the local preparation

Starting branch m2-instagram-oauth, HEAD 9791998, parent f26adac. The two H010 documentation edits are
already committed in 9791998; the initial working tree was clean. All work from this assignment remains
uncommitted. UI/theme/logo, local configuration, lockfile and agent instructions are preserved.

Run from the repository root (all commands in this section are local and synthetic):

```powershell
npm run check
npm run staging:prepare
npm run staging:migrations
node scripts/smoke-synthetic.mjs
node scripts/ui-test.mjs
```

The staging build uses isolated public inputs, not apps/web/.env. It creates work/staging/web and
work/staging/worker, then performs a Wrangler dry-run. This does not upload anything. The migration
rehearsal uses work/staging/d1, separate from the M1 local database. No network provider tests run.
Do not serve the synthetic Clerk build as a usable login service.

## 2. Confirm the Meta credential family and permitted scope

In WebC Agent, open the Instagram use case's API setup **with Instagram Login**, then Business Login
settings. Dashboard navigation labels can vary. Copy the fields explicitly labeled Instagram App ID
and Instagram App Secret into the server configuration only after approval. Do not substitute the App
ID/Secret from general Meta Settings > Basic merely because the product belongs to that parent app.
Do not paste any secret, token, code or signed_request into chat, screenshots, reports or source control.

Current official indexed Business Login documentation explicitly selects these Instagram-specific
credentials for authorization and token exchange. WebC requests only instagram_business_basic and
performs a versioned v25.0 /me read of user_id and username. Long-lived token exchange/refresh use the
unversioned Instagram endpoints. Do not add publish, messages, comments or Facebook Pages scopes to
make a configuration error disappear. The content-management use case itself does not grant permissions.

Use an eligible Instagram Business or Creator test account owned/managed by you. Add the appropriate
app/tester role in the dashboard and accept any Instagram tester invitation in that account's settings.
Verify the dashboard's actual role/access requirements before authorizing. Standard Access is for
owned/managed or role-based testing; unrelated customers require Advanced Access, App Review and the
applicable business verification. Keep the app in Development mode for this assignment.

Sources checked 2026-10-23: official indexed pages
[Business Login](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login/business-login),
[Get started](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login/get-started),
[Overview](https://developers.facebook.com/documentation/instagram-platform/overview),
[App review](https://developers.facebook.com/documentation/instagram-platform/app-review).
Direct Meta access was unavailable/429. No dashboard values were inspected. Confirm current settings
and version availability in your app before activation; this is not a claim that v25.0 is the latest version.

## 3. Approve and select isolated staging resources

Before any remote action, approve the exact Cloudflare account, a new staging D1 database, and a new
HTTPS hostname. Never reuse the production Worker, website, database, DNS record or aiwebc.in root.
A hostname on a separate staging domain is preferable; no hostname or account has been selected here.
There is no public tunnel. Do not use the local Wrangler configuration for remote deployment.

Copy infra/cloudflare/wrangler.staging.json to the ignored sibling wrangler.staging.owner.json.
In that owner copy, after resource approval:

- Set account_id to the approved Cloudflare account ID.
- Replace the sole D1 database_id with the ID of the new webc-agent-staging database.
- Set APP_ORIGIN to the exact HTTPS origin, without trailing slash or port.
- Set CLERK_AUDIENCE to exactly that same origin.
- Set INSTAGRAM_REDIRECT_URI to that origin plus /oauth/instagram/callback.
- Set CLERK_ISSUER to the chosen Clerk development instance issuer.
- Set STAGING_ALLOWED_USER_IDS to 1–10 comma-separated Clerk user IDs, without spaces. Include only
  your approved testers. This is an additional gate; it grants no organization membership or role.
- Keep workers_dev=false, preview_urls=false, observability.enabled=false, and assets.run_worker_first=true.
- Keep INSTAGRAM_OAUTH_ENABLED=false, INSTAGRAM_CALLBACKS_ENABLED=false and ID mode observe initially.
- Add one reviewed custom-domain route for the chosen staging hostname only when DNS/deployment is approved:
  routes: [{ pattern: "YOUR_APPROVED_STAGING_HOST", custom_domain: true }]. This setting creates/changes
  routing when deployed; editing the local file alone does not authorize that action.

One Worker serves the existing SPA, /api, /mcp and /oauth paths. Worker-first routing prevents the SPA
from swallowing callbacks/API requests. Host and browser Origin checks are exact; wrong origins and
loopback JWT authorized parties are rejected in staging. A minimal CSP, HSTS, no-referrer, no-store,
nosniff, frame denial and noindex headers apply. A full Clerk-specific script/connect CSP remains an
operational acceptance item; do not claim this minimal policy is a production CSP.

Cloudflare references: [Worker-first assets](https://developers.cloudflare.com/workers/static-assets/routing/worker-script/),
[D1 migrations](https://developers.cloudflare.com/d1/reference/migrations/).

## 4. Configure Clerk manually after approval

Use an isolated development instance if possible. Add the exact staging origin to the applicable
Clerk authorized origins/redirect configuration. Configure a JWT template named webc-api, with audience
exactly APP_ORIGIN; retain default sub, iss, azp, iat, nbf, exp and jti claims. Keep template tokens short-lived
(e.g. 60 seconds). The server checks signature, issuer, audience, party, times and live D1 membership.
No Clerk secret API key is needed. Do not change the existing local template in a shared instance without
considering its M1 users; use a separate development instance for staging to preserve their audience.

Provide the development publishable key only as the process variable STAGING_CLERK_PUBLISHABLE_KEY,
then run the build locally with the owner copy:

```powershell
npm run staging:prepare -- --owner-config infra/cloudflare/wrangler.staging.owner.json
```

This embeds only the public key and exact staging API origin in the SPA. It still only performs a dry-run.
The Worker CLERK_JWT_KEY is the instance's public PEM verification key (literal \n is accepted).
Enter it through the approved secret/configuration interface; never put a private signing key there.

## 5. Migrate and deploy only after explicit approval

Review all six SQL files, the owner manifest and dry-run before requesting approval. Fresh staging applies
0001–0006 in order. An existing approved H010 database applies only 0006; it adds a two-row observation
store and does not rewrite users, memberships, drafts, credentials or audits. Existing upgrade tests
also preserve earlier encrypted credentials/audit rows. Never import local customer or production data.

The following are OWNER-ONLY remote operations, NOT executed by this assignment:

```powershell
npx wrangler d1 migrations list webc-agent-staging --remote --config infra/cloudflare/wrangler.staging.owner.json
npx wrangler d1 migrations apply webc-agent-staging --remote --config infra/cloudflare/wrangler.staging.owner.json
npx wrangler deploy --config infra/cloudflare/wrangler.staging.owner.json
```

Create the approved empty staging database first through Cloudflare, record its resource ID privately,
and confirm the account/database before each remote command. For existing data, take an approved backup
and record its restore point before applying migrations. Do not drop tables or run down migrations to
roll back: roll back the Worker version, retaining the additive schema. Restoring an older backup may
resurrect deleted credentials; reconcile provider deletions before restoring or enabling access.

Before live OAuth, configure edge rate limits for OAuth start/API, both public provider callbacks and
status lookups. Callbacks must be reachable without Clerk/Access login or an interactive challenge;
HMAC authenticates them. Avoid broad firewall bypasses. Disable request-body/header/full-URL logging,
tracing and third-party analytics on these paths and provider egress. OAuth query codes and Meta's
GET token-exchange/refresh URLs can otherwise leak through platform logs. Worker logging is off in the
template; the owner must review zone/account-level logging separately. Never use wrangler tail with real
OAuth. Check TLS and security headers on the actual hostname before proceeding.

First deploy with both Instagram flags false. Verify the SPA/logo, desktop/mobile forms, Clerk login,
owner-only allowlist, workspace/drafts, member denial, tenant isolation and authenticated MCP. Readiness
must say liveOAuthEnabled=false. A bare readiness/health request is not proof of complete setup.

## 6. Configure the Instagram URLs and server values manually

In Instagram Business Login settings, register exactly (substitute only the approved origin):

| Purpose | URL |
| --- | --- |
| OAuth redirect | https://YOUR_APPROVED_STAGING_HOST/oauth/instagram/callback |
| Deauthorize callback | https://YOUR_APPROVED_STAGING_HOST/oauth/instagram/deauthorize |
| Data deletion callback | https://YOUR_APPROVED_STAGING_HOST/oauth/instagram/data-deletion |
| Deletion status returned by the server | https://YOUR_APPROVED_STAGING_HOST/oauth/instagram/deletion-status?id=SERVER_CODE |

Verify saved trailing slashes match exactly. Register the callback URL in the app context specified by
Meta; do not assume a callback configured in the parent app uses Instagram's secret. The deletion status
URL is returned for each request, not the configured deletion callback. Use owner-approved privacy policy,
terms and contact/data-deletion information where Meta asks for them; this assignment does not fabricate
legal pages or publish them.

| Server setting | Owner supplies |
| --- | --- |
| INSTAGRAM_APP_ID | Instagram Business Login's Instagram App ID (non-secret) |
| INSTAGRAM_APP_SECRET | Corresponding Instagram OAuth secret, via secret store |
| INSTAGRAM_CALLBACK_APP_SECRET | Explicit secret for the app context that signs the registered callbacks |
| INSTAGRAM_CREDENTIAL_KEY | Independently generated cryptographically random 32 bytes, standard Base64, via secret store |
| INSTAGRAM_CREDENTIAL_KEY_ID | Stable label staging-v1; retain the matching key securely |
| CLERK_JWT_KEY | Development instance PUBLIC PEM verification key |

Use Cloudflare's encrypted Worker secret interface (or interactive wrangler secret put NAME with the owner
config) only after approval. Never provide a secret as a command-line argument or VITE_ value. The callback
secret may equal the Instagram OAuth secret only if the verified app context says so; the code does not
try multiple secrets or default to the general Meta secret. A wrong secret results in a generic rejection.
Changing the encryption key/label without re-encrypting existing rows makes them unreadable; rotation and
scheduled refresh remain separate M2-04R work.

### H017 controlled connection retest

This procedure does not authorize deployment or change any feature flag. After a separately approved
staging-only Worker deployment, retain the current OAuth setting and keep both Meta callback settings
disabled. Use one allowlisted owner and one owned Instagram Professional test account.

1. Confirm the deployed Worker version and staging origin; verify no production route or resource is
   involved. Confirm request-body, authorization-header, cookie, full-URL, and provider-egress URL
   logging are disabled. Do not use `wrangler tail` during a real OAuth flow.
2. Sign in to the staging UI, select the isolated test workspace, start Instagram connection, review
   the basic-profile-only consent screen, and allow once. Do not copy, screenshot, or share callback
   URLs, authorization codes, request payloads, or cookies. If the UI reports failure, stop rather than
   retrying the same authorization.
3. In the approved staging Worker console view, inspect only the fixed safe diagnostic category, such
   as `authorization_code_exchange`, `long_lived_token_exchange`, `credential_encryption`, or
   `credential_storage`; provider HTTP diagnostics may include only status and validated type/code.
   Never share raw provider response text or request details. If no safe diagnostic is available, stop
   and review logging configuration before another attempt.
4. On success, verify the UI shows the genuine account and the read-only profile action succeeds.
   In the approved staging D1 console, verify there is one connected credential row, its scope is
   `instagram_business_basic`, its token kind is `long`, and its expiry is set. Inspect only metadata;
   never select, print, or export ciphertext or credentials. A 201 callback response and row count are
   acceptance evidence, not proof of production readiness.
5. Disconnect the account through the UI and verify the connection disappears. Revoke WebC access
   through Instagram's official account/app settings where applicable. Record only pass/fail and the
   deployed Worker version; do not record account IDs or provider data.

## 7. Controlled canary: confirm signatures and ID mapping before deletion

No official evidence retrieved in this session establishes equality between the callback user_id and
OAuth exchange user_id for this owner's app. The profile /me user_id is a different field and must not be
used as a fallback. The generic [Meta deletion callback documentation](https://developers.facebook.com/docs/development/create-an-app/app-dashboard/data-deletion-callback/)
was rate-limited, so callback signing context and equality remain live acceptance blockers.

After separate approval for a single owned test account, enable INSTAGRAM_CALLBACKS_ENABLED=true with
INSTAGRAM_CALLBACK_ID_MODE=observe and the explicitly selected signing secret. Then enable OAuth for the
short controlled session with INSTAGRAM_OAUTH_ENABLED=true. Ensure the deployed variables match the owner
manifest; later deployments can overwrite dashboard changes. The prepare script deliberately requires both
flags false, so rebuilding a normal candidate does not silently authorize activation.

1. Sign in as an allowlisted owner, create/select an isolated workspace, and connect the owned test account.
   Consent must request basic profile only. Verify real username with the Profile action; mocks stay separate.
2. Cancel an authorization and replay a completed callback; neither may create another connection. Try another
   workspace/user and verify denial. Do not copy callback URLs containing codes into reports.
3. Trigger the app removal/deauthorization through Instagram's official account settings. With the canary
   credential row still present, observe the callback result. In observe mode a verified signature records
   callback_kind, timestamp and matched=0/1 only in instagram_callback_checks; it returns 503 to permit retry.
   No deletion or replay claim occurs. No row means delivery/signature/config verification has not succeeded.
4. Separately exercise the configured data-deletion callback using Meta's official dashboard/test mechanism
   or owned-account removal flow available for that app. Reconnect the canary if needed. Do not forge a request
   and label that real Meta acceptance. If Meta offers no way to trigger this path, record it as blocked.
5. Inspect only this safe query in the approved staging D1 console:
   SELECT callback_kind, observed_at, matched FROM instagram_callback_checks ORDER BY callback_kind;
   Require a fresh matched=1 for BOTH paths from the controlled account, and correct HMAC context. This proves
   the current canary mapping, not a universal namespace guarantee. Never record raw IDs/signatures/hashes.
6. If either path has no fresh evidence or matched=0, stop the canary, locally disconnect it while OAuth config
   is available, revoke in Instagram settings, then disable new OAuth. Keep the callback mode observe; investigate
   through official Meta support/documentation. Do not scrape, guess ID arithmetic or match usernames.
7. After reviewing positive evidence for both paths and approving destructive callback activation, set mode
   verified-exchange-id. Trigger fresh callbacks (do not rely on indefinite retry). Verify only the matching
   account's credentials are removed across workspaces, unrelated accounts remain, repeated requests are harmless,
   and data deletion returns a confirmation URL/code with the completed status page.

Observation mode is a temporary operator-controlled diagnostic, NOT a completed data-deletion service.
Use only the owned canary, monitor it immediately, and do not onboard external customers in this mode.
There is no supported automatic conversion for mismatched ID namespaces. Restore a usable deletion process
or stop the canary; do not leave a genuine deletion request unresolved.

## 8. Finish live acceptance and stop safely

- Verify a real profile, local disconnect, reconnection, deauthorization, data deletion/status and replays.
  Disconnect purges WebC's local credential; it does not claim to revoke Instagram permission upstream.
- Refresh requires an unexpired long-lived token at least 24 hours old. Schedule an owner-run follow-up;
  do not backdate live rows to force eligibility. Test early refresh denial first. Record real refresh as pending
  until it can actually be exercised; expiry and failures are covered synthetically.
- Check owner/admin/member/removed-member and cross-tenant behavior, MCP mocks, responsive accessible UI,
  and no token/code leakage in client state, responses, assets, analytics or operational logs.
- On normal shutdown, disconnect test credentials before turning OAuth off. OAuth off also disables the current
  Instagram management UI/API routes; it is not a credential purge. Keep proven provider callbacks enabled
  independently so remote deletion continues working. In an incident, disable OAuth immediately, revoke upstream,
  and arrange an owner-approved tenant-scoped purge; do not re-enable a compromised app merely to use the UI.
- Keep a redacted acceptance record: timestamp, build/commit, environment name, PASS/FAIL for signature and
  each mapping path, connect/profile/disconnect/deletion/refresh, and safe audit references. No raw customer data.

M2-06 stays incomplete until those real owner-controlled steps succeed. M2-07/M2 completion also requires
all brief acceptance criteria. Key rotation, cron refresh, advanced operational hardening and broader
customer app review remain open. Published-post analysis, multilingual critique and AI generation are not
implemented: later work needs explicit opt-in, scoped data selection, retention/deletion rules, appropriate
permissions and quality evaluation. Publishing, messaging and generated-code execution remain disabled.
