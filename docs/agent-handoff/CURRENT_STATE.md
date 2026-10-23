# Current state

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
