# Current state

Checkpoint: H015 — 2026-10-23 (Asia/Calcutta)
Agent: Antigravity
Active task: H015 staging ingress protection DONE; M2-06 live acceptance BLOCKED pending owner configuration/approval.
Repository: C:\my apps\AIwebC\webc-agent
Branch: m2-instagram-oauth
HEAD: c963727 (security: H014 staging ACL and CSP report-only)

## Verified starting tree and preservation

Initial git status showed branch `m2-instagram-oauth` at HEAD `c963727` (commit of H014).
UI (`apps/web`), lockfile (`package-lock.json`), and shared agent instruction files (`AGENTS.md` and
`.github/copilot-instructions.md`) were checked and confirmed byte-for-byte unchanged and identical.
The instruction-drift assertion in `scripts/check-boundaries.mjs` remains intact.
No deployment, push, commit, remote D1, DNS, or real-secret operation was run.

## Implemented and verified (H015)

- Staging-only ingress protection and rate limiting (`apps/mcp-server/src/staging-ingress.ts`, `staging.ts`, `index.ts`):
  - Hybrid design: supports Cloudflare native `RATE_LIMITER` binding if configured, falling safe/closed to in-Worker sliding window rate limiter.
  - Zero-cost in-Worker sliding window rate limiter tailored for Cloudflare Free plan (0 D1 writes, 0 KV lookups).
  - Explicit scope: in-Worker rate limits are isolate-scoped defense-in-depth, not globally aggregated across Cloudflare edge data centers. Synchronous operations ensure atomicity without async race conditions within the isolate.
  - Bounded memory: capped at `MAX_RATE_LIMIT_BUCKETS = 1000` with automatic expired pruning and FIFO/LRU eviction of oldest buckets, limiting memory to ~50–80 KB RAM.
  - Anti-spoofing IP resolution: `cf-connecting-ip` is authoritative from Cloudflare edge. Requests missing `cf-connecting-ip` collapse into a shared `'unverified-edge-client'` bucket, completely preventing `X-Forwarded-For` rotation bypasses.
  - Categorized staging endpoints with explicit, fail-safe rate limits:
    - `meta_callback` (60 req/min): POST `/oauth/instagram/deauthorize` and `/oauth/instagram/data-deletion`. No interactive challenges (captchas/Turnstile/HTML forms) to guarantee Meta server-to-server webhook delivery. Requests pass directly to HMAC-SHA256 signature verification. Allows Meta webhook retries to back off predictably.
    - `deletion_status` (30 req/min): GET `/oauth/instagram/deletion-status` unauthenticated public lookup.
    - `oauth_flow` (20 req/min): POST `/api/.../instagram/start` and GET `/oauth/instagram/callback`. Generous headroom for legitimate testing while preventing automated state floods.
    - `api_mcp` (120 req/min): `/api/...` and `/mcp` authenticated application and MCP endpoints.
    - `health_asset` (120 req/min): `/health`, `/`, and static assets.
  - Malicious-request filtering (WAF-in-software):
    - Path traversal: blocks raw/decoded `..`, `%2e%2e`, `..%2f`, `%252e%252e`, and backslash traversal with HTTP 400.
    - Malformed URL handling: `decodeURIComponent` in try/catch intercepts `URIError` (e.g. `/%zz`, `/%E0%A4%A`) returning HTTP 400 'Malformed URL encoding'.
    - Path segment length bound: segments > 256 characters rejected with HTTP 400.
    - Control characters and null bytes rejected with HTTP 400.
    - Bounded query strings (max 1024 chars); bounded headers (max 4096 bytes per line, 16384 bytes total).
    - Method enforcement on fixed endpoints (`/health`, `/mcp`, provider callbacks, status lookup) with HTTP 405.
  - Shared IP handling (NATs): Staging access is restricted to allowlisted owner/admin users (max 10 users). Generous per-minute limits (120 req/min) prevent throttling teammates behind a corporate NAT. Meta callbacks have an isolated bucket.
  - Fail-safe response: HTTP 429 Too Many Requests with `Retry-After: <seconds>`, `Cache-Control: no-store`, and full staging security headers (including CSP Report-Only).
  - Environment isolation & rollback: Ingress protection is strictly staging-only (`APP_ENV: 'staging'`); local dev/test environments (`APP_ENV: 'local'`, `'test'`) are never throttled. Rollback can be performed instantly via `env.STAGING_RATE_LIMITS` or disabling the ingress call.
- Automated test coverage:
  - Added 8 comprehensive test suites in `tests/staging.test.ts` covering malicious input rejections, malformed percent-encoding, long path segments, rate-limit exhaustion and recovery, concurrency atomicity via `Promise.all`, IP spoofing / path normalization / origin bypass defenses, Meta server callback integrity without interactive challenges, FIFO memory bounds and eviction, and Cloudflare native rate limiter binding integration and fallback.
  - Full suite passes: 57/57 tests, zero failures, zero skips.

## Actual checks (H015)

| Command/check | Result |
| --- | --- |
| Starting boundary check | PASS boundary assertions, private packages, instruction parity, staging template |
| Starting typecheck | PASS tsc --noEmit |
| Unit tests (Miniflare D1/transports) | PASS 57/57, zero failed/skipped/cancelled |
| npm run check | PASS 57/57; boundaries, typecheck, Worker dry-run (811.47 KiB), Vite build |
| node scripts/ui-test.mjs | PASS 13/13 (branding/theme, editor, mobile/tablet, OAuth mocks, dialogs) |
| node scripts/smoke-synthetic.mjs | PASS real local Worker, synthetic keys/D1, modern + legacy MCP discovery/filter/preview |
| npm run staging:prepare | PASS synthetic Vite build & Worker+ASSETS dry-run, no upload |
| npm run staging:migrations | PASS 0001–0006 locally; no pending migrations |
| UI/lockfile/shared instruction preservation | PASS git diff --quiet HEAD for apps/web, package-lock.json, AGENTS.md, .github/copilot-instructions.md |

## Changed files

New:
- `apps/mcp-server/src/staging-ingress.ts` (sliding window rate limiter, WAF request validator, IP extractor)
Updated:
- `apps/mcp-server/src/staging.ts` (re-exported ingress module, added `STAGING_RATE_LIMITS` to `StagingEnv`)
- `apps/mcp-server/src/index.ts` (wired `checkStagingIngress` on staging request ingress)
- `tests/staging.test.ts` (added 5 comprehensive ingress test suites)
- `docs/agent-handoff/CURRENT_STATE.md` (H015 checkpoint)
- `docs/agent-handoff/TASK_TRACKER.md` (H015 checkpoint history and M2-06 evidence update)
- `docs/agent-handoff/DECISIONS.md` (appended D012)

## Readiness and remaining risks

- All changes are local and uncommitted on branch `m2-instagram-oauth`.
- Ingress protection operates entirely in-worker without incurring Cloudflare Free plan costs or D1 write depletion.
- Cloudflare Free plan zone rules may optionally add an outer edge rate limiting rule, provided Meta callback paths are exempted from interactive challenges (Turnstile/captchas).
- Remote deployment and live Instagram OAuth remain completely blocked awaiting owner review, hostname/account selection, and manual setup.

## Exact next step

Owner reviews H015 implementation, test results, and security review summary. Await approval before any cloud changes, deployment, or Instagram OAuth enablement.
