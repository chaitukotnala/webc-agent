# Current state

Checkpoint: H016 — 2026-10-23 (Asia/Calcutta)
Agent: Antigravity
Active task: H016 real Instagram OAuth 502 investigation & fix complete (uncommitted); staging deployment and live controlled retest BLOCKED pending owner review & approval.
Repository: C:\my apps\AIwebC\webc-agent
Branch: m2-instagram-oauth
HEAD: f7ab8d5 (security: H015 staging ingress protection)

## Verified starting tree and preservation

Initial git status showed branch `m2-instagram-oauth` at HEAD `f7ab8d5` (commit of H015).
UI (`apps/web`), lockfile (`package-lock.json`), and shared agent instruction files (`AGENTS.md` and
`.github/copilot-instructions.md`) were checked and confirmed byte-for-byte unchanged and identical.
Owner's uncommitted `.gitignore` rule (`/infra/cloudflare/.staging.env`) was preserved untouched.
The instruction-drift assertion in `scripts/check-boundaries.mjs` remains intact.
No deployment, push, commit, remote D1, DNS, or real-secret operation was run.

## Implemented and verified (H016)

- Root cause investigation of real staging 502 Bad Gateway:
  - During the first real Instagram Business Login attempt on `https://webc-staging.aiwebc.in`, after user authorization, the frontend POSTed to `/api/organizations/:org/instagram/callback` and received HTTP 502 Bad Gateway `{"error":"Instagram connection failed"}` with `Cache-Control: no-store`.
  - Underlying cause 1: Meta token exchange endpoint (`POST https://api.instagram.com/oauth/access_token`) returns only `{ "access_token": "...", "user_id": "..." }` without a `permissions` property (permissions are confirmed by Meta during user consent prior to authorization code issuance). `MetaInstagramAdapter.exchange` previously assumed `grant.permissions` was present, falling back to an empty array and throwing `Error('Required Instagram permission was not granted')`.
  - Underlying cause 2: In `completeInstagramConnection` (`apps/mcp-server/src/instagram-routes.ts`), non-`HttpError` errors were caught and converted to `[502, 'Instagram connection failed']` with zero `console.error` logging, explaining why `wrangler tail` showed no underlying exception.
  - Underlying cause 3: Token exchange sent `FormData` (`multipart/form-data`) instead of standard OAuth 2.0 `application/x-www-form-urlencoded` (`URLSearchParams`).
  - Underlying cause 4: Profile endpoint (`/me?fields=user_id,username`) can return identifiers under `id` as well as `user_id`.
- Implemented targeted, fail-safe fix (D013):
  - In `packages/integrations/src/instagram.ts`:
    - Updated `exchange()` to use `new URLSearchParams(...)` with `'Content-Type': 'application/x-www-form-urlencoded'`.
    - Made `permissions` check optional: strictly validates `instagram_business_basic` when `grant.permissions` is present (string or array); does not reject when absent.
    - Updated `#request()`: on `!response.ok`, extracts sanitized error category (`HTTP <status> (<type>:<code:subcode>)`) and logs via `console.error('[Instagram Provider] request failed: ...')` without leaking tokens, codes, or secrets. Throws standard `Error('Provider request failed')`.
    - Updated `profile()`: supports `result.user_id ?? result.id` with string/safe integer/bigint normalization.
  - In `apps/mcp-server/src/instagram-routes.ts`:
    - Added sanitized diagnostic logging (`console.error('[Instagram OAuth] completion failed: <diagnostic>')` and in `toErrorResponse`) so `wrangler tail` immediately displays error causes without leaking secrets. Client responses remain generic 502.
  - In `tests/instagram.test.ts`:
    - Added comprehensive regression test `H016 regression: adapter accepts real Meta Business Login token response without permissions field and with 17-digit user_id`, verifying form-urlencoded payload, missing permissions handling, 17-digit user IDs, explicit wrong permission rejection, and sanitized error logging.
- Automated test coverage:
  - Full test suite passes: 58/58 tests, zero failures, zero skips.
  - UI regression tests pass: 13/13.
  - Synthetic MCP smoke test passes.

## Actual checks (H016)

| Command/check | Result |
| --- | --- |
| Starting boundary check | PASS boundary assertions, private packages, instruction parity, staging template |
| Starting typecheck | PASS tsc --noEmit |
| Unit tests (Miniflare D1/transports) | PASS 58/58, zero failed/skipped/cancelled |
| npm run check | PASS 58/58; boundaries, typecheck, Worker dry-run (813.89 KiB), Vite build |
| node scripts/ui-test.mjs | PASS 13/13 (branding/theme, editor, mobile/tablet, OAuth mocks, dialogs) |
| node scripts/smoke-synthetic.mjs | PASS real local Worker, synthetic keys/D1, modern + legacy MCP discovery/filter/preview |
| npm run staging:prepare | PASS synthetic Vite build & Worker+ASSETS dry-run, no upload |
| npm run staging:migrations | PASS 0001–0006 locally; no pending migrations |
| UI/lockfile/shared instruction preservation | PASS git diff --quiet HEAD for apps/web, package-lock.json, AGENTS.md, .github/copilot-instructions.md |

## Changed files

Modified:
- `packages/integrations/src/instagram.ts` (urlencoded exchange, optional permissions, sanitized error logging, profile id fallback)
- `apps/mcp-server/src/instagram-routes.ts` (sanitized diagnostic error logging to console.error)
- `tests/instagram.test.ts` (added H016 regression test suite)
- `docs/agent-handoff/CURRENT_STATE.md` (H016 checkpoint)
- `docs/agent-handoff/TASK_TRACKER.md` (H016 checkpoint header and M2-06 update)
- `docs/agent-handoff/DECISIONS.md` (appended D013)

## Readiness and remaining risks

- All changes are local and uncommitted on branch `m2-instagram-oauth`.
- No sensitive credentials, tokens, or codes are logged or exposed.
- Fix addresses the exact root cause of the 502 error observed during real staging OAuth.
- Live controlled retest requires deploying the updated Worker bundle to staging `webc-agent-staging`.

## Exact next step

Owner reviews H016 investigation and fix, approves staging deployment (`npm run staging:deploy`), and initiates one controlled Instagram Business Login retest.
