# Current state

Checkpoint: H020 — 2026-10-23 (Asia/Calcutta)
Agent: GitHub Copilot
Active task: H020 frontend JSON-contract fix complete locally (uncommitted); staging deployment pending owner approval.
Repository: C:\my apps\AIwebC\webc-agent
Branch: m2-instagram-oauth
HEAD: 25a29d0 (H019 committed by owner; real Instagram OAuth connection now succeeds on staging per owner).

## H020 findings and fix

- Owner-reported: after a successful real connection, `POST /api/organizations/:org/instagram/connections/:id/profile`
  returned 415 `{"error":"JSON required"}`; the browser sent Authorization but no Content-Type.
- Cause: the Worker rejects every non-GET API request whose Content-Type is not `application/json`
  (`apps/mcp-server/src/index.ts`), but the web `api()` helper only set it when a body was supplied. Four bodyless
  calls were affected: Instagram profile POST, Instagram refresh POST, Instagram disconnect DELETE, member removal DELETE.
  None of those handlers read a body. Tests missed it because the UI mock ignored headers and the route-test helper
  always added JSON.
- Fix (`apps/web/src/App.tsx` `api()` only): non-GET/HEAD requests without a body send `{}` with
  `Content-Type: application/json`. No server, auth, tenant, OAuth, secret or D1 change; visual UI unchanged.
- Regressions: `scripts/ui-test.mjs` mock now enforces the Worker's JSON contract on every non-GET API call (returns
  415 otherwise) and asserts profile/refresh/disconnect satisfied it (failed before fix with profile never shown);
  `tests/instagram-routes.test.ts` proves the exact original bodyless profile POST gets 415 with no provider call and
  the fixed shape returns 200.

## Actual checks (H020)

| Command/check | Result |
| --- | --- |
| UI test with contract mock, before fix | FAIL as expected (profile `@thecreative.studio` never displayed) |
| `node --test tests/instagram-routes.test.ts` | PASS 3/3 |
| `npm run check` | PASS 61/61; boundaries, typecheck, builds (first run failed typecheck on `body: undefined`; fixed and rerun) |
| `node scripts/ui-test.mjs` | PASS 14/14 |
| `node scripts/smoke-synthetic.mjs` | PASS |
| `npm run staging:prepare` | PASS dry-run only |
| `git diff --check`; server/packages/migrations/lockfile/instructions unchanged | PASS |

Next: owner review; if approved, deploy to staging and reload the workspace — the profile should load without
reconnecting. Do not disconnect or re-authorize for this check.

## Previous H019 checkpoint (historical)

Checkpoint: H019 — 2026-10-23 (Asia/Calcutta)
Agent: GitHub Copilot
Active task: H019 exchange-validation fix complete locally (uncommitted); staging deployment and one controlled retest BLOCKED pending owner approval.
Repository: C:\my apps\AIwebC\webc-agent
Branch: m2-instagram-oauth
HEAD: 717122e (H018 committed and deployed to staging by owner).

## H019 evidence and findings

- Live diagnostic from the active H018 Worker (owner-supplied, fixed categories only):
  `[Instagram OAuth] completion failed: authorization_code_exchange` and
  `[Instagram Provider] authorization_code_exchange failed: invalid_response`. H018 redirect fix not revisited.
- Exact emitters of that line in H018 `exchange()`: only (a) `access_token` absent/non-string/empty/>8192 chars, or
  (b) `user_id` not a positive safe-integer number or `^\d{1,32}$` string. `#request()` parse/size/body failures logged
  `transport_or_invalid_response`; permission failures logged `permission_mismatch`; an empty/non-object `data[0]`
  threw without a provider log line. So the failure was the token-field or user-ID check after a 2xx JSON object.
- Reproduced in workerd (Miniflare): a flat response with a numeric 17-digit `user_id` (Instagram IDs are ~1.78e16,
  above 2^53) is rounded by `JSON.parse`, fails `Number.isSafeInteger`, and emits exactly the live line. Meta's current
  docs show a string ID in a `data` envelope; numeric `user_id` on the real endpoint is widely reported but was not
  observed directly here. Probable cause; the token-field branch is not excluded by the H018 log alone.
- Verified workerd and Node 24 expose `JSON.parse` reviver `context.source` (exact source digits).

## Implemented H019 fix (D016)

- `#request()` parses with a reviver that replaces a numeric `user_id`/`id` with its exact source text only when that
  text is `^\d{1,32}$`. Exponent/fraction/negative literals stay numbers and fail closed. No accepted-permission change.
- Fixed non-sensitive categories replace generic ones: `response_body_missing`, `response_too_large`,
  `response_not_json`, `response_not_object`, `grant_envelope_invalid`, `access_token_missing`,
  `access_token_too_long`, `user_id_missing`, `user_id_unsafe_number`, `user_id_invalid_format`;
  profile: `profile_envelope_invalid`, `username_invalid`, plus the user-ID categories. `transport_or_invalid_response`
  now means transport errors only. Lifecycle (`long_lived_token_exchange`/`token_refresh`) messages unchanged.
- Tests: workerd H019 suite with 16 raw-wire fixtures (4 valid shapes incl. numeric 17-digit ID, 12 rejection
  categories, no token/secret/body leakage); Node tests updated so exact wire digits are preserved and exponent IDs fail.

## Actual checks (H019)

| Command/check | Result |
| --- | --- |
| H019 workerd test before fix | FAIL as expected: `authorization_code_exchange failed: invalid_response` (reproduction) |
| Targeted Instagram/staging suites | PASS 41/41 |
| `npm run check` | PASS 61/61; boundaries, typecheck, Worker dry-run (818.13 KiB), Vite build |
| `node scripts/ui-test.mjs` | PASS 13/13 |
| `node scripts/smoke-synthetic.mjs` | PASS modern + legacy MCP |
| `npm run staging:prepare` | PASS dry-run only, no upload |
| `git diff --check`; UI/lockfile/instructions/migrations unchanged | PASS |

## Changed files (H019)

- `packages/integrations/src/instagram.ts`
- `tests/instagram-worker-runtime.test.ts`, `tests/instagram.test.ts`, `tests/instagram-provider-callbacks.test.ts`
- `docs/agent-handoff/CURRENT_STATE.md`, `TASK_TRACKER.md`, `DECISIONS.md`
- Owner `.gitignore` change preserved untouched.

## Known follow-up and next step

- `packages/security/src/meta-signed-request.ts` still rejects (fails closed) an unsafe numeric `user_id` in a signed
  request. Callbacks are disabled; if Meta sends numeric IDs there, deletion matching would be refused, not mismatched.
  Address with the same source-text rule before enabling callbacks (M2-04R live activation).
- Next: owner review; if approved, deploy to the isolated staging Worker only and run one fresh authorization. A
  failure now reports one fixed category; share only that category.

## Previous H018 checkpoint (historical)

Checkpoint: H018 — 2026-10-23 (Asia/Calcutta)
Agent: Codex & Antigravity
Active task: H018 runtime incompatibility fix complete (uncommitted); staging deployment and single controlled retest BLOCKED pending owner review & deployment.
Repository: C:\my apps\AIwebC\webc-agent
Branch: m2-instagram-oauth
HEAD: fb10c43 (H017 compatibility fix already committed by owner/previous agent).

## H018 verified evidence and findings

- Only pre-existing change: owner `.gitignore` entry; preserved intact.
- Live staging diagnostic identified:
  `[Instagram Provider] authorization_code_exchange failed: transport_or_invalid_response`
- Root cause identified & reproduced:
  The Instagram adapter in `packages/integrations/src/instagram.ts` configured `this.#fetch(url, { redirect: 'error' })`.
  The Cloudflare Workers runtime (`workerd`) does not support `redirect: 'error'` in its Fetch implementation and throws a `TypeError`. This caused the first provider call (`authorization_code_exchange`) to immediately fail with `transport_or_invalid_response`, returning HTTP 502 Bad Gateway to the client.

## Implemented and verified fix (H018, D015)

- Replaced unsupported `redirect: 'error'` with `redirect: 'manual'` in `MetaInstagramAdapter.#request()`.
- Explicitly check and reject HTTP 3xx status codes (`(response.status >= 300 && response.status < 400) || response.type === 'opaqueredirect'`).
- Immediately cancel response body stream on redirect, log sanitized diagnostic `[Instagram Provider] ${operation} failed: redirect_rejected`, and fail closed without following the redirect.
- Verified that credentials (client secret, authorization codes, tokens) are never forwarded to redirect destinations.
- Added Miniflare / workerd runtime integration test (`tests/instagram-worker-runtime.test.ts`) that runs the actual adapter code inside the real Workers runtime, verifying:
  - Successful adapter sequence (exchange -> longLived -> refresh -> profile) against synthetic endpoints.
  - Strict rejection of HTTP 301, 302, 303, 307, 308 redirects across all 4 adapter operations with exactly one request (zero redirect follows, zero credential forwarding, zero payload leakage).
- Updated existing test assertions in `tests/instagram-lifecycle.test.ts` and `tests/instagram.test.ts` from `redirect === 'error'` to `redirect === 'manual'`.

## Actual checks (H018)

| Command/check | Result |
| --- | --- |
| Starting boundary check | PASS boundary assertions, private packages, instruction parity, staging template |
| Starting typecheck | PASS `tsc --noEmit` |
| Unit tests (Miniflare D1/transports/workerd runtime) | PASS 60/60, zero failed/skipped/cancelled |
| `npm run check` | PASS 60/60; boundaries, typecheck, Worker dry-run (816.63 KiB), Vite build |
| `node scripts/ui-test.mjs` | PASS 13/13 (branding/theme, editor, mobile/tablet, OAuth mocks, dialogs) |
| `node scripts/smoke-synthetic.mjs` | PASS real local Worker, synthetic keys/D1, modern + legacy MCP discovery/filter/preview |
| UI/lockfile/shared instruction preservation | PASS `git diff --quiet HEAD -- apps/web package-lock.json AGENTS.md .github/copilot-instructions.md` |
| Whitespace & git check | PASS `git diff --check` clean |

## Changed files

- `packages/integrations/src/instagram.ts` (replaced `redirect: 'error'` with `'manual'`, 3xx rejection)
- `tests/instagram-worker-runtime.test.ts` (new runtime test running actual adapter inside workerd)
- `tests/instagram-lifecycle.test.ts` (updated expectation to `redirect === 'manual'`)
- `tests/instagram.test.ts` (updated expectation to `redirect === 'manual'`)
- `docs/agent-handoff/CURRENT_STATE.md` (updated H018 checkpoint and evidence)
- `docs/agent-handoff/TASK_TRACKER.md` (updated M2-502 status and appended H018 history)
- `docs/agent-handoff/DECISIONS.md` (appended D015)
- Preserved owner's uncommitted `.gitignore` addition (`/infra/cloudflare/.staging.env`)

## Readiness and next step

H018 is fully implemented and locally verified. No credentials or secrets were accessed or logged.
Ready for owner review, staging deployment (`npm run staging:deploy`), and a single controlled staging retest.

## Previous H017 checkpoint (historical, not current deployment status)

Checkpoint: H017 — 2026-10-23 (Asia/Calcutta)
Agent: GitHub Copilot
Active task: Local H017 OAuth 502 fix and verification complete. Staging deployment and controlled live retest remain BLOCKED pending separate owner approval.
Repository: C:\my apps\AIwebC\webc-agent
Branch: m2-instagram-oauth
HEAD: c716497 (fix: H016 Instagram Business Login token exchange)

## Starting state and preservation (H017)

The current branch was at H016 commit c716497. The only pre-existing worktree change was the owner's
`.gitignore` entry for `infra/cloudflare/.staging.env`; it remains intact. No commits, pushes,
deployments, Cloudflare changes, local secret files or staging logs were accessed. No values from the
attached screenshots were copied into source, docs or logs.
The approved UI, `package-lock.json`, `AGENTS.md`, `.github/copilot-instructions.md` and the instruction
parity assertion remain unchanged.
