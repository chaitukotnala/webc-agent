# M3 local Studio integration fixes

Checkpoint: M3-LOCAL-INTEGRATION-FIX. Implemented 2026-10-25; final handoff 2026-10-26 (Asia/Calcutta). Developer: Codex. Baseline: `m3-ai-content-studio`, `28b3c42d7757a31c9ee6ea5cf5cb30deaf46f729`. Authority: owner's implementation attachment and M3 master review. This is developer verification, not independent QA.

On continuation, actual HEAD was `6918515ffe1e6c2414a1e1672789917513fcb000` (`feat: M3 AI drafting and local mock publishing integration`). That commit was created outside this run and is preserved. Before these final documentation updates, only the owner's `.gitignore` and untracked `.vscode/settings.json` remained dirty. No commit or push was executed by this developer.

## Changes and resolution matrix

| Finding | Correction | Evidence |
| --- | --- | --- |
| G1 live authorization | Conditional quota INSERT/UPSERT includes active organization, user and owner/admin membership. Post-await quota reads and write responses reauthorize. Generation API authorizes before running the deterministic adapter | Regression races revoke membership, role, user and organization immediately before the D1 batch; no usage/audit row survives |
| G2 quota audit accuracy | Audit INSERT uses the preceding reservation statement's `changes()=1`, in the same batch | Fifteen concurrent requests yield exactly ten successful reservations and ten events; failed batch rolls back; rejected attempts are not success events |
| G3 completion markers | Generation and B3 readiness require the version-1 marker row, not just the table | Empty generation marker is denied; existing missing-schema tests retained |
| G4 generation/editing | All three languages respond to length, tone and objective. Structured output strips duplicate hook/CTA from caption; dialog composes each once. Regeneration preserves edited title/body; selecting another variant requires explicit replacement | Adapter control tests plus real-browser regeneration, edit, keep-edits and save journey |
| S1 submission recovery | Actor/organization-scoped session recovery stores original digest, approval selection/ID, idempotency key and recovered job ID before dependent effects. Lost approval responses can repeat identical approval; lost enqueue responses repeat only the original enqueue. A distinct new publishing review is an explicit action after a known job | Integrated browser deliberately loses a successful enqueue response, reloads, recovers one original approval/job; completed approval cannot be silently submitted again |
| S2 private thumbnails | Shared AuthenticatedImage fetches JPEG through the bearer/API-origin abstraction, displays a blob URL, aborts stale fetches and revokes object URLs. Both MediaLibrary and PublishingModal use it | Real JPEG browser upload to local R2; decoded thumbnail has expected width; unauthenticated file GET returns 401 |
| S3 capability accuracy | PublishingModal reads positive B1 capability and displays blocked reasons; basic connection is labeled connected, not publish-authorized. Synthetic connection availability is distinct from live OAuth availability | Real synthetic verified-grant path; existing backend scope/key/generation/expiry tests preserved. Live OAuth upgrade UX remains outside this task |
| S4 cancellation/status | Local synthetic cancellation composes B3 cancel/status while ordinary B2 paths remain intact. Studio shows execution state, cancellation-request uncertainty and durable attempt history | Published result after restart, safe undispatched cancellation, publish_unknown cancellation with retained job pin/held quota |
| S5 schedule/context | Wall-time resolution enumerates matching UTC minutes; DST folds require an explicit occurrence and gaps are rejected. Deadline label describes current approval/dispatch expiry. Actor/org-keyed dialogs unmount on context switch and ignore late response state changes | New gap/fold/Asia-Kolkata tests; existing browser context-switch checks retained; no B2/B3 expiry extension |

## Existing contracts reused

The implementation reuses Clerk-compatible signed-session verification, Store membership gates, B1 purpose-encrypted grants/capability proof, B2 preview/approval/enqueue/cancel, H026 private R2 and integrity checks, and the accepted `MockPhotoDispatcher`/`MetaInstagramPhotoAdapter`. No new provider adapter, publishing authority model, migration, public media route or decoder was introduced. Existing migrations 0001–0015 remain unchanged. Media stays `publishEligible:false`; dispatch status remains `dispatchEnabled:false` for real publishing.

`local-studio.ts` is composition and an in-process fixture transport, not a live provider implementation. It requires all of: `APP_ENV=local`, `LOCAL_STUDIO_MOCK=true`, the dedicated synthetic Clerk issuer, an exact loopback API origin, and real OAuth disabled. A separately generated synthetic encryption key is required. Request input cannot enable these gates. OAuth start/upgrade/callback/refresh operations are denied in this environment; fixture data is seeded by the isolated harness, never an unauthenticated seed API. Staging and production cannot use this path.

New local-only job operations use the existing authenticated API boundary:

- `GET .../instagram/publishing/jobs/:id/execution`
- `GET .../instagram/publishing/jobs/:id/history`
- `POST .../instagram/publishing/jobs/:id/step` with `{}`

Every operation still checks current owner authorization and tenant scope. B3 additionally binds the initiating owner and exact approved manifest before effects. One step preserves existing delays/budgets; no accelerated or automatic publishing loop is added. Uncertain results are never blindly retried. The same existing cancel endpoint returns execution status when this isolated synthetic mode is active.

## Owner-run local demonstration

From the repository, run:

```powershell
node scripts/wrangler.mjs build
node scripts/local-studio.mjs
```

Open `http://127.0.0.1:5173`. Port 5173 must be free. The runner starts an isolated loopback Miniflare Worker/D1/R2 and Vite Studio with an ephemeral signed synthetic owner session. It does not read `.env`, `.dev.vars`, staging secrets or the working Instagram connection. Authentication is verified by the real Worker; only the Clerk UI/session supplier is a harness fixture. The session lasts one hour. Ctrl+C stops the demo; each invocation creates a fresh isolated workspace under ignored `work/local-studio/`.

1. Use AI Assistant, generate suggestions, edit the caption and save a draft.
2. Open Media and upload a permitted image; browser transformation and server private-media validation remain in force.
3. Return to Workspace → Preview & Schedule. Select the synthetic connection/image; inspect the exact caption, media and schedule.
4. Generate the canonical preview, check owner consent, and Approve & Enqueue Job.
5. Use Run mock step. After container creation, wait at least one minute; step again to check readiness, then publish the mock container, then verify its mock media identity.
6. Refresh execution/history. Reloading the browser recovers the known job. Scheduled jobs cannot execute before their due time; approval expiry is unchanged.

No image is delivered to Meta. The synthetic transport returns fixture numeric IDs, never real publication evidence or a fabricated live permalink. The isolated runtime blocks and counts any attempted provider network access. R2/D1 durability across Worker restarts is tested inside a harness session; a new demo invocation intentionally creates new synthetic credentials/data rather than reopening owner resources.

Automated integrated demonstration:

```powershell
node scripts/local-studio-test.mjs
```

This uses the same Studio and built Worker, real signed JWT validation, actual local D1/R2, and private JPEG retrieval. It intercepts only one response for fault injection **after** the actual enqueue successfully commits. It does not fulfill application API responses with frontend fixtures. Its fake clock is an environment-only synthetic test setting; restart changes Worker bindings to force a new runtime while preserving D1/R2.

## Files changed in this checkpoint

- `packages/data/src/content-generation-store.ts` — atomic authorization/audit/readiness.
- `packages/integrations/src/content-generation.ts` — meaningful deterministic controls and structured composition.
- `apps/mcp-server/src/api.ts`, `index.ts`, new `local-studio.ts` — gated synthetic composition and API operations.
- `apps/mcp-server/src/photo-dispatcher.ts` — actual schema marker validation only; accepted execution state machine unchanged.
- `apps/web/src/App.tsx`, `AIDraftingDialog.tsx`, `PublishingModal.tsx`, `MediaLibrary.tsx`; new `AuthenticatedImage.tsx`, `publishing-workflow.ts` — frontend fixes and local execution/status UI.
- New `tests/local-integration-fixes.test.ts`; `scripts/ui-test.mjs` capability fixture updated without dropping existing checks.
- New `scripts/local-studio-harness.mjs`, `local-studio.mjs`, `local-studio-test.mjs` — isolated owner demo and integrated acceptance.
- This report and CURRENT_STATE/TASK_TRACKER. Existing owner `.gitignore`, `.vscode/settings.json`, H030/H031/master-review documents, DECISIONS and migration files are preserved.

## Verification

Completed results follow. Logs for the repository check, browser suite and smoke are under ignored `work/m3-local-integration/`; focused/integrated results were returned directly by the executed commands in this conversation.

- Focused generation/Studio/fix regressions: **16/16 PASS**, zero failures/skips. Command: `node --experimental-strip-types --test tests/local-integration-fixes.test.ts tests/content-generation.test.ts tests/studio-publishing-workflow.test.ts`.
- Integrated real local Studio: **9/9 PASS**, including authenticated UI/draft/media flow, response-loss recovery, one mock publish, durable history/restart, stale approval, tenant/role revocation, safe versus uncertain cancellation, zero provider network and zero browser exceptions.
- Standard browser regression: **21/21 PASS**. This separate suite uses synthetic intercepted API fixtures and is not substituted for the integrated test.
- Typecheck: PASS after correcting the submission union annotation.
- `npm run check`: **PASS — 214/214 tests**, zero failures/skips; boundary checks, TypeScript, Worker dry-run and Vite build all completed. Test duration 193.15s. Verified from the completed `check.log` after the execution session expired during the pause; no unfinished run is counted as a pass.
- `node scripts/smoke-synthetic.mjs`: **PASS**, modern and legacy local Worker discovery, tenant filtering and preview, ephemeral credentials/database only.
- `git diff --check`: **PASS** at final handoff. No additional staging dry-run was required by this corrective task; no deployment occurred.

Development-only failures corrected before acceptance: Windows absolute module import in the Miniflare shim; reusing a poisoned D1 stub after setOptions; synthetic HTTP origin incorrectly passed as an additional HTTPS authorized party; synthetic service redirect validation; React StrictMode mounted-flag reset; TypeScript submission union inference. None required weakening production authorization, changing prior security tests or enabling real OAuth.

## Remaining limits and independent QA targets

This is developer verification only. Independent QA must review M3-02A/03A and the corrections in `28b3c42..6918515`, plus the final handoff changes, preserving owner files. Review atomic generation predicates and audit coupling, session-storage recovery across response loss/expiry/tab contexts, explicit consent for a distinct repeat publication, authenticated blob lifecycle, capability labeling, DST folds/gaps, synthetic gates and negative network assertions. Re-run integrated Worker/browser tests, mutation/revocation/restart suites and required repository checks. Confirm all historical migrations and ciphertext remain unchanged.

Session recovery is browser-session scoped. If the browser's storage is cleared, the tenant job history remains authoritative; do not infer that an uncertain submission never happened. Stale/expired pending approvals can fail recovery safely and require investigation/owner maintenance; the UI does not silently extend consent. Existing B3 operator reconciliation for unknown publication references, unattended scheduling, 15-minute effect authorization, trusted JPEG/sRGB eligibility and H031 capability delivery remain unchanged limitations. General paid generation, live OAuth upgrade UI, carousels/Reels and live publishing are not implemented by this task.

This developer performed no commit/push, cloud deployment, remote migration, real Meta operation, paid activation or owner credential change. The externally created commit observed on continuation is recorded above. Developer implementation is complete; recommendation: **GO to independent QA only**. Stop here; H031-B and live activation remain outside this checkpoint.
