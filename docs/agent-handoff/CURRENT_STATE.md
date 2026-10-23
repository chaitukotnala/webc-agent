# Current state

Checkpoint: H017 — 2026-10-23 (Asia/Calcutta)
Agent: GitHub Copilot
Active task: Local H017 OAuth 502 fix and verification complete. Staging deployment and controlled live retest remain BLOCKED pending separate owner approval.
Repository: C:\my apps\AIwebC\webc-agent
Branch: m2-instagram-oauth
HEAD: c716497 (fix: H016 Instagram Business Login token exchange)

## Starting state and preservation

The current branch was at H016 commit c716497. The only pre-existing worktree change was the owner's
`.gitignore` entry for `infra/cloudflare/.staging.env`; it remains intact. No commits, pushes,
deployments, Cloudflare changes, local secret files or staging logs were accessed. No values from the
attached screenshots were copied into source, docs or logs.
The approved UI, `package-lock.json`, `AGENTS.md`, `.github/copilot-instructions.md` and the instruction
parity assertion remain unchanged.

## H017 finding and fix

- Current official Meta Business Login documentation specifies multipart form fields (`curl -F`) for
  the authorization-code POST to `api.instagram.com/oauth/access_token`. Its documented success shape
  is a `data` array containing `access_token`, string `user_id`, and granted `permissions`. The current
  Get Started guide documents `/me` as a `data` array with `user_id` and `username`. Long-lived/refresh
  responses remain flat `{access_token, token_type, expires_in}` objects.
- H016 changed the code-exchange body from `FormData` to URL-encoded data, contrary to the official
  request example. The source mismatch is confirmed; provider rejection at this stage can produce the
  reported generic 502. No deployed Worker diagnostic was available in this session, so the remote
  incident's sole cause is not independently proven.
- Restored multipart `FormData`, letting Fetch supply its boundary. The adapter continues to accept the
  documented `data` envelope, validates any supplied permission list, tolerates the previously observed
  missing-permissions shape, and parses documented wrapped `/me` results plus legacy direct responses.
  Unsafe numeric account IDs are rejected instead of silently rounded.
- Added fixed operation/stage labels in Worker diagnostics. Provider logs contain only operation,
  HTTP status and validated type/code/subcode; OAuth completion logs only a fixed stage/category.
  Raw provider response text, URLs, tokens, authorization codes, cookies and exception messages are
  not logged. Browser errors remain generic.
- Existing OAuth transaction consumption and browser-proof binding stay single-use. Long-lived token
  exchange still precedes tenant/connection-bound encryption and D1 persistence. Failed exchange
  stores no credential; the user must start a new flow.

## Actual checks (H017)

| Command/check | Result |
| --- | --- |
| Focused Instagram/staging tests | PASS 29/29: `node --experimental-strip-types --test tests/instagram.test.ts tests/instagram-routes.test.ts tests/staging.test.ts` |
| `npm run check` | PASS boundaries, typecheck, 58/58 tests (0 failed/skipped), Worker/Vite builds |
| `node scripts/ui-test.mjs` | PASS 13/13, including theme, responsive layout, branding and OAuth UI regressions |
| `node scripts/smoke-synthetic.mjs` | PASS synthetic local Worker and modern/legacy MCP smoke |
| `npm run staging:prepare` | PASS isolated synthetic assets build and Wrangler dry-run only; no upload |
| Preservation/whitespace | PASS UI, lockfile and instruction files unchanged; `git diff --check` clean |

Interim failures were corrected and rerun: initial mock transports did not materialize Fetch's
multipart boundary, then the missing package type export and one legacy test expectation were fixed.
The final full check is green. No migrations changed, so staging migration rehearsal was not rerun.

## Changed files

- `packages/integrations/src/instagram.ts`
- `apps/mcp-server/src/instagram-service.ts`
- `apps/mcp-server/src/instagram-routes.ts`
- `tests/instagram.test.ts`
- `tests/instagram-routes.test.ts`
- `tests/staging.test.ts`
- `docs/M2_06_OWNER_SETUP.md`
- `docs/agent-handoff/CURRENT_STATE.md`
- `docs/agent-handoff/TASK_TRACKER.md`
- `docs/agent-handoff/DECISIONS.md`

The existing `.gitignore` change is not H017 work and was preserved.

## Readiness and next step

H017 is locally verified, not deployed or live-accepted. Keep Meta deauthorize/data-deletion callbacks
disabled. Do not retry the same authorization code. After owner approval for a staging-only Worker
deployment, follow the H017 controlled connection retest in `docs/M2_06_OWNER_SETUP.md`: perform one
fresh owner/test-account flow, inspect only safe stage diagnostics in the approved staging log view
(never use `wrangler tail` during real OAuth), verify the genuine read-only profile and metadata-only
D1 evidence, then disconnect and revoke the test account. If the attempt still fails, stop and provide
only the fixed safe diagnostic stage/status category—never request or share raw logs, URLs, payloads,
codes, tokens, or cookies.
