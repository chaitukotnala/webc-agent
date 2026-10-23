# Current state

Checkpoint: H014 — 2026-10-23 (Asia/Calcutta)
Agent: Antigravity
Active task: H014 security remediation DONE; M2-06 live acceptance BLOCKED pending owner configuration/approval.
Repository: C:\my apps\AIwebC\webc-agent
Branch: m2-instagram-oauth
HEAD: ab21227 (feat: M2-06 isolated staging preparation and callback observation mode H013)

## Verified starting tree and preservation

Initial git status showed branch `m2-instagram-oauth` at HEAD `ab21227`, with an uncommitted owner edit to
`.gitignore` adding `/infra/cloudflare/staging.secrets.json`. This uncommitted change was preserved.
UI (`apps/web`), lockfile (`package-lock.json`), and shared agent instruction files (`AGENTS.md` and
`.github/copilot-instructions.md`) were checked and confirmed byte-for-byte unchanged and identical.
The instruction-drift assertion in `scripts/check-boundaries.mjs` remains intact.
No deployment, push, commit, remote D1, DNS, or real-secret operation was run.

## Implemented and verified (H014)

- Windows NTFS permissions on `infra/cloudflare/staging.secrets.json`:
  - Inherited permissions previously allowed `BUILTIN\Users:(RX)` and `NT AUTHORITY\Authenticated Users:(M)`.
  - Backed up initial ACL to `work/staging.secrets.acl.bak` (icacls format) and `work/staging.secrets.acl.xml` (.NET FileSecurity).
  - Disabled inheritance (`/inheritance:r`) and explicitly granted Full Control `(F)` strictly to the intended file owner (`CHAITU\ctany`), `NT AUTHORITY\SYSTEM`, and `BUILTIN\Administrators`.
  - Verified ACL restricts read and write strictly to the intended user and system administrators.
  - Credentials and file contents were never displayed, printed, or exposed in console, logs, or reports.
- Staging-only Content-Security-Policy-Report-Only header:
  - Implemented `buildClerkReportOnlyCsp` and updated `stagingHeaders` in `apps/mcp-server/src/staging.ts` and `apps/mcp-server/src/index.ts`.
  - Directives accommodate Clerk dev instances (`https://*.clerk.accounts.dev`), Cloudflare Turnstile bot checks (`https://challenges.cloudflare.com`), Clerk abuse/fraud protection (`https://*.protect.clerk.com` and `https://*.protect.clerk.com:*`), avatar assets (`https://img.clerk.com`), runtime inline styles/scripts, and worker blob URLs. Supports custom `CLERK_ISSUER` origin if configured.
  - Verified that `content-security-policy-report-only` is attached to all staging responses while non-staging environments (`APP_ENV: 'local'`, `'test'`) never receive it. Baseline enforced CSP is preserved.
- Automated regression tests:
  - Added test coverage in `tests/staging.test.ts` verifying all Report-Only CSP directives and asserting exclusion in local environments.

## Actual checks (H014)

| Command/check | Result |
| --- | --- |
| Starting boundary check | PASS boundary assertions, private packages, instruction parity, staging template |
| Starting typecheck | PASS tsc --noEmit |
| Unit tests (Miniflare D1/transports) | PASS 49/49, zero failed/skipped/cancelled |
| npm run check | PASS 49/49; boundaries, typecheck, Worker dry-run (804.52 KiB), Vite build |
| node scripts/ui-test.mjs | PASS 13/13 (branding/theme, editor, mobile/tablet, OAuth mocks, dialogs) |
| node scripts/smoke-synthetic.mjs | PASS real local Worker, synthetic keys/D1, modern + legacy MCP discovery/filter/preview |
| npm run staging:prepare | PASS synthetic Vite build & Worker+ASSETS dry-run, no upload |
| npm run staging:migrations | PASS 0001–0006 locally; no pending migrations |
| icacls verification | PASS `CHAITU\ctany:(F)`, `NT AUTHORITY\SYSTEM:(F)`, `BUILTIN\Administrators:(F)` |
| UI/lockfile/shared instruction preservation | PASS git diff --quiet HEAD for apps/web, package-lock.json, AGENTS.md, .github/copilot-instructions.md |

## Changed files

Updated:
- `apps/mcp-server/src/staging.ts` (added `CLERK_ISSUER` to `StagingEnv`, `buildClerkReportOnlyCsp`, updated `stagingHeaders`)
- `apps/mcp-server/src/index.ts` (passed `env` into `stagingHeaders`)
- `tests/staging.test.ts` (added CSP-Report-Only and local exclusion tests)
- `docs/agent-handoff/CURRENT_STATE.md` (H014 checkpoint)
- `docs/agent-handoff/TASK_TRACKER.md` (H014 checkpoint history and M2-06 evidence update)
- `docs/agent-handoff/DECISIONS.md` (appended D011)
- `.gitignore` (uncommitted owner addition `/infra/cloudflare/staging.secrets.json` preserved)

## Readiness and remaining risks

- All changes are local and uncommitted on branch `m2-instagram-oauth`.
- Staging credentials file (`infra/cloudflare/staging.secrets.json`) is restricted to the local owner and ignored by git. Do not commit or push secrets.
- Content-Security-Policy-Report-Only will allow observing any Clerk script or connection violations in staging DevTools prior to locking down the enforced policy.
- Remote deployment and live Instagram OAuth remain completely blocked awaiting owner review, hostname/account selection, and manual setup.

## Exact next step

Owner reviews the uncommitted changes and security remediation results. No cloud changes, deployments, or Instagram OAuth enablement will proceed without explicit owner approval.
