# Current state — H027 Independent Verification & Audit of H026 (H025-A)

Date: 2026-10-24 (Asia/Calcutta). Agent: Antigravity (Independent QA, Security & Regression Reviewer).
Status: H027 audit and independent verification DONE; H026 approved for local commit. Remote actions/H025-B remain BLOCKED.
Repository: C:\my apps\AIwebC\webc-agent
Verified branch: m3-ai-content-studio
HEAD: 0eb130813e400b87cad8c63afd256bcc459a9901
Remote tracking: up to date with origin/m3-ai-content-studio.

## Independent verification findings & audit

- **Task 1: Durable R2 Storage & Recovery Verified:**
  - Valid JPEG upload, retrieval, and deletion verified end-to-end with checksum matching.
  - Strict 2,000,000-byte upload limit verified at browser, streaming ingress reader, intent allocator, validator, and DB triggers.
  - Full application restart tested in Miniflare: D1 journal states (`reserved`, `writing`, `uncertain`, `ready`) and private R2 bytes persist across isolate recycles.
  - Fault injection confirmed: D1 batch failure before write prevents physical R2 PUT (zero orphaned objects); D1 commit failure after R2 PUT leaves recoverable `uncertain` intent; restart and cleanup reconciles existing object without re-uploading.
  - Lost response and retry handling verified: same actor + intent + sanitized bytes + filename returns stable asset idempotently.
  - Late delayed PUT arrivals after deletion are swept by durable tombstones and 7-day held quota reservations.
  - Corrupted or missing objects are automatically quarantined and omitted from ready lists.
  - Concurrent uploads atomically reserve quota (50 assets, 100 MB, 5 intents/actor, 10/org); reference pins prevent deletion with 409.
- **Task 2: Security & Boundary Audit:**
  - Cross-tenant access strictly denied at all query gates; foreign draft pins rejected.
  - Post-await TOCTOU authorization re-checked: live membership revocation during async storage reads immediately suppresses bytes.
  - Storage keys and internal identifiers are stripped from client DTOs (`publicAsset()`); owner operations diagnostics omit storage keys and lease tokens.
  - Clarified object-key hashing: tenant key is an **unsalted SHA-256** digest (`computeMediaHash(encode(org))`) used for path pseudonymization without a secret salt.
  - Recovery route `POST /media/recover` is strictly restricted to authenticated owners on loopback hosts (`127.0.0.1`/`localhost`) in local/test modes.
  - Staging gate fails closed (`503`) when durable storage or schema marker is unavailable; `publishEligible: false` and zero capability URLs protect unvalidated public retrieval.
- **Task 3: Migration 0009 Review:**
  - Migration `0009_durable_media_operations.sql` cleanly applies over `0001–0008` without foreign key violations (`PRAGMA foreign_key_check` = 0).
  - Preserves M1 users/organizations, M2 Instagram credentials, H022 mock jobs/approvals, and H023 media records.
  - Safely backfills legacy `ready` rows to `quarantined` to prevent unverified legacy in-memory bytes from being treated as durable R2 objects without data loss.
- **Task 4: Browser & UI Regression:**
  - Verified owner's supported high-resolution mobile JPEG (1872 × 4096 px = 7.67 MP) ingestion in Playwright.
  - Verified interactive "Adapt photo for Instagram" preview dialog (`.transform-dialog`), exercising Crop to 4:5, Fit with padding, alignment controls, live visual canvas preview, and explicit approval.
  - Verified clean card display, EXIF stripping badge ("Cleaned"), and explicit confirmation deletion.
  - Verified zero horizontal overflow across 320px, 375px, 390px, 430px, 768px, and 1440px viewports in both light and dark themes.
  - 19/19 Playwright browser checks passed.

## Actual checks and verification

| Command/check | Result |
| --- | --- |
| `npm run check:boundaries` | PASS: Private packages, local config, instruction parity byte-identical, inert staging template |
| `npm run typecheck` | PASS: `tsc --noEmit` clean across all workspaces |
| `node --test tests/media-durable.test.ts tests/media.test.ts` | PASS: 29/29 tests (Miniflare R2 persistence, restarts, fault injection, 0009 migration, 2 MB bounds) |
| `npm test` | PASS: 97/97 tests (0 failures, 0 skipped, duration 53.5s) |
| `npm run build` | PASS: Wrangler dry-run (873.10 KiB), Vite web build (24.44 KiB CSS / 390.06 KiB JS) |
| `node scripts/ui-test.mjs` | PASS: 19/19 browser checks (including 1872x4096 mobile photo, Crop/Fit preview dialog, corrupt JPEG rejection, responsive layouts) |
| `node scripts/smoke-synthetic.mjs` | PASS: Modern and legacy Workers MCP discovery, tenant filtering, preview |
| `npm run staging:prepare` | PASS: Inert staging template dry-run with documented private binding |
| `git diff --check` | PASS: Clean; no merge markers or whitespace defects |

## Blockers and approval gates

- **Separately gated live actions:** No Cloudflare deployment, no remote R2 bucket creation, no remote D1 migrations, and no live Instagram posting without explicit owner approval.
- **Public/Meta retrieval gate:** Remains closed (`publishEligible: false`); full bounded decoder and sRGB certification must precede any public/Meta capability URLs.

## Recommendation

- **GO**: H026 implementation is independently verified, resilient, and ready for local commit on `m3-ai-content-studio`.
- Next slice: H025-B / M3 Publishing architecture (publishing grant upgrade, photo publishing manifest, durable provider attempts).

---

## Historical H026 handoff (preserved)
# Current state — H026 Durable R2 Media Operations and Storage Architecture

Date: 2026-10-24 (Asia/Calcutta). Agent: Antigravity (completing Astra's H026 implementation).
Status: H026 implementation and verification DONE locally; H025-B/publishing NOT_STARTED, pending owner approval.
Repository: C:\my apps\AIwebC\webc-agent
Verified branch: m3-ai-content-studio
HEAD: 0eb130813e400b87cad8c63afd256bcc459a9901
Remote tracking: up to date with origin/m3-ai-content-studio.

## Active task and deliverables

- **Implemented durable media storage contract (`packages/data/src/media-storage.ts`, `r2-media-storage.ts`):**
  - Provider-neutral `DurableMediaStorage` interface (`createOnce`, `stat`, `readVerified`, `remove`).
  - `R2MediaStorageAdapter` targeting Cloudflare R2 via private Worker binding (`MEDIA_BUCKET`), with conditional writes (`etagDoesNotMatch: '*'`), timeout bounding, metadata checksum storage, and full-buffer SHA-256 verification on read.
  - `MemoryMediaStorageAdapter` implementing the identical recovery contract for local/test fixture compatibility.
- **Additive schema migration `0009_durable_media_operations.sql`:**
  - Added `media_object_operations` (journal state machine: `reserved`, `writing`, `uncertain`, `ready`, `missing`, `corrupt`, `delete_pending`, `deleted`), `media_quota_reservations`, `media_operation_events`, and `media_storage_schema` marker.
  - BEFORE INSERT and BEFORE UPDATE triggers strictly capping media byte sizes at 2,000,000 bytes.
  - Safe backfill: legacy ready rows safely quarantined for unverified bytes without data loss.
- **Quota reservations and journal state machine (`packages/data/src/media-store.ts`):**
  - Atomic quota reservation at intent creation (50 assets, 100 MB max held bytes, 5 pending intents/actor, 10/org).
  - Idempotent retries (same actor + intent + sanitized bytes + filename), bounded exponential retry backoff, and surviving crash/restart.
  - Reference-safe deletion with 7-day held quota and durable tombstones sweeping late delayed PUT arrivals.
- **Fail-closed security and boundary hardening:**
  - Strict 2,000,000 byte enforcement across browser, streaming ingress reader, intent allocator, validator, and DB triggers.
  - Removed browser decode-error direct upload fallback (corrupt JPEGs cleanly rejected).
  - Media validation labeled `structural-private`, with `publishEligible: false` and zero public/capability URLs.
  - Owner-only loopback maintenance route (`/media/recover`) and non-disclosing operation status (`/media/operations`).

## Actual checks and verification

| Command/check | Result |
| --- | --- |
| `npm run check:boundaries` | PASS: Private packages, local config, instruction parity byte-identical, inert staging template |
| `npm run typecheck` | PASS: `tsc --noEmit` clean across all workspaces |
| `node --test tests/media-durable.test.ts tests/media.test.ts` | PASS: 29/29 tests (Miniflare R2 persistence, restarts, fault injection, 0009 migration, 2 MB bounds) |
| `npm test` | PASS: 97/97 tests (0 failures, 0 skipped, duration 56.9s) |
| `npm run build` | PASS: Wrangler dry-run (873.10 KiB), Vite web build (24.44 KiB CSS / 390.06 KiB JS) |
| `node scripts/ui-test.mjs` | PASS: 18/18 browser checks (corrupt JPEG rejection, responsive layouts 320–1440px, media upload/delete) |
| `node scripts/smoke-synthetic.mjs` | PASS: Modern and legacy Workers MCP discovery, tenant filtering, preview |
| `npm run staging:prepare` | PASS: Inert staging template dry-run with documented private binding |
| `git diff --check` | PASS: No merge markers or whitespace defects |

## Blockers and approval gates

- **Separately gated live actions:** No Cloudflare deployment, no remote R2 bucket creation, no remote D1 migrations, and no live Instagram posting without explicit owner approval.
- **Public/Meta retrieval gate:** Remains closed (`publishEligible: false`); full bounded decoder and sRGB certification must precede any public/Meta capability URLs.

## Next steps

1. Astra and owner review H026 durable R2 implementation.
2. Proceed to M3-PUBLISH / H025-B (publishing manifest, positive grant verification, durable Instagram dispatch).

---

## Historical H025 handoff (preserved)
# Current state — H025 governance and architecture review

Date: 2026-10-24 (Asia/Calcutta). Agent: Codex. Architecture owner/reviewer: Astra.
Status: documentation checkpoint DONE; H025-A/B implementation NOT_STARTED, pending owner design approval.
Repository: C:\my apps\AIwebC\webc-agent
Verified branch: m3-ai-content-studio
HEAD: 0eb130813e400b87cad8c63afd256bcc459a9901
Read-only remote check: both m3-ai-content-studio and m2-instagram-oauth at this same SHA.

## Deliverables and findings

- Completed owner-provided ENGINEERING_PLAYBOOK.md and synchronized AGENTS/Copilot instructions. Preserved owner governance text; normalized extra EOF blank lines only.
- Added H025_ARCHITECTURE_REVIEW.md, H025_A_R2_ARCHITECTURE.md and H025_B_INSTAGRAM_PUBLISHING_ARCHITECTURE.md with contracts, failure recovery, tests, tasks, official references, budgets and acceptance gates.
- Added proposed D024–D026 and M3/task/architecture pointers. These are design proposals, not approved implementation.
- Code findings: final JPEG validator enforces 2 MB but ingress/intents/schema still permit 8 MiB; storage/D1 failures lack durable reconciliation; reference/quota races and JPEG validation/decoding limitations remain. H022 uses synthetic identities. Current basic-only OAuth credential does not prove publishing permission.
- Owner-reported R2 bucket/tester setup was not remotely inspected. Direct Meta pages were rate-limited; indexed official Meta documentation supplied contract evidence. Quota documentation conflicts (100 vs 50); runtime account configuration is required.

## Current-run checks

- Initial npm run check FAILED on instruction parity (work/h025-baseline.log).
- After synchronizing: npm run check PASS: boundaries, TypeScript, 80/80 tests, local Worker dry-run and Vite build (work/h025-check.log).
- node scripts/ui-test.mjs PASS: 17 browser checks; external services mocked (work/h025-ui.log).
- node scripts/smoke-synthetic.mjs PASS: local modern/legacy MCP discovery, tenant filtering and preview with ephemeral keys/database (work/h025-smoke.log). This smoke uses older foundation migrations and does not certify H025 media/publishing schema.
- npm run staging:prepare PASS: placeholder configuration build/dry-run only, no deployment (work/h025-staging.log).
- Protected tracked-source snapshot: 66 files verified unchanged, including original dirty .gitignore and api.ts. No implementation, migration, dependency or infra changes.
- Final instruction parity/whitespace check recorded in work/h025-final.log. Initial EOF whitespace warnings were resolved without altering instruction text.

## Exact task changes

AGENTS.md (EOF normalization of preserved owner instructions); .github/copilot-instructions.md (byte-for-byte sync); docs/ENGINEERING_PLAYBOOK.md (extend owner draft); docs/H025_ARCHITECTURE_REVIEW.md; docs/H025_A_R2_ARCHITECTURE.md; docs/H025_B_INSTAGRAM_PUBLISHING_ARCHITECTURE.md; docs/M3_IMPLEMENTATION_BRIEF.md (dated pointer); docs/architecture.md (dated pointer); docs/agent-handoff/CURRENT_STATE.md; docs/agent-handoff/TASK_TRACKER.md; docs/agent-handoff/DECISIONS.md. Ignored work/ logs and review copies under the chat's outputs/ are local artifacts.

Initial unrelated changes in .gitignore and apps/mcp-server/src/api.ts are preserved. No commits, pushes, deployments, remote migrations, bucket changes, paid AI calls, real posts, disconnects or reauthorization.

## Next step

H025-REVIEW: owner/Astra reviews the completed proposals. The supplied H025 instruction explicitly requires architecture approval before H025-A/B implementation. Once approved, begin H025-PRE then H025-A1; live actions remain separately gated. No owner configuration repair is needed for this documentation checkpoint.

---

## Historical H024 handoff (preserved; current branch/status/findings above supersede it)
# Current state

Checkpoint: H024 — 2026-10-24 (Asia/Calcutta)
Agent: Antigravity
Active task: H024 High-Resolution Mobile Photo Ingestion, 2 MB Upload Limit, and Safe Transformation (supports 1872x4096 px mobile photos, 8.4 MP source decompression limit, non-silent transformation preview with crop-to-4:5 and fit-with-padding options, dual-tier input/derivative validation, and fail-closed staging gate).
Repository: C:\my apps\AIwebC\webc-agent
Branch: m2-instagram-oauth
Verified HEAD: 41a8963

## H024 deliverable and evidence

- **High-Resolution Mobile Photo Ingestion & Bounded Limits:**
  - `packages/security/src/media-validation.ts`: Implemented dual-tier validation:
    - `validateSourceJpeg`: Validates raw incoming mobile JPEG photos up to 4096 × 4096 px and 8,388,608 pixels (~8.4 MP, bounding memory to 32 MB), strictly bounded to 2,000,000 bytes (2 MB). Confirmed safe ingestion of mobile photos including 1872 × 4096 px (7,667,712 pixels) while strictly rejecting true decompression bombs (> 8,388,608 pixels or > 4096 px).
    - `validateInstagramDerivative` / `validateJpeg`: Validates Instagram publishing constraints for stored derivatives (width 320–1440 px, height 160–1800 px, aspect ratio 4:5 [0.80] to 1.91:1 [0.79 to 1.92 tolerance], total pixels <= 2,592,000, max 2,000,000 bytes, EXIF metadata stripped).
    - `calculateInstagramTransformation`: Pure mathematical transformation engine computing exact crop slices and letterbox/pillarbox destination placement.
  - `packages/security/src/index.ts`: Exported `validateSourceJpeg`, `validateInstagramDerivative`, `calculateInstagramTransformation`, `MAX_UPLOAD_BYTES`, `MAX_SOURCE_PIXELS`, `MAX_DERIVATIVE_PIXELS`.
  - `apps/mcp-server/src/index.ts`: Bounded streaming body limit `maxMediaBytes = 2_000_000`.
  - `apps/mcp-server/src/media-routes.ts`: Intent default size bounded to `2_000_000`.
  - `packages/data/src/media-store.ts`: `createIntent` strictly validates `maxBytes <= 2_000_000`.

- **Explicit Non-Silent Transformation & Visual Preview Dialog:**
  - `apps/web/src/MediaLibrary.tsx`:
    - When a mobile photo with unsupported aspect ratio (such as 1872 × 4096 px with ratio 0.46) is selected, the UI opens the interactive Transformation & Visual Preview Dialog (`.transform-dialog`).
    - Provides two clear, explicit options:
      1. **Crop to 4:5 (Full-bleed Portrait)** with alignment controls (Top, Center, Bottom).
      2. **Fit with padding (No Crop)** with clean white padding on sides.
    - Never crops silently: requires user inspection of the live visual canvas preview and explicit confirmation ("Approve & Upload Derivative") before storing.
    - Exports to compliant JPEG derivative ($1080 \times 1350$ px, $\le 2$ MB, EXIF stripped) and uploads via single-use intent pipeline.
    - Accessible upload progress card displaying stages, percentages, before/after byte sizes, and dimensions.
  - `apps/web/src/styles.css`: Added styles for `.transform-overlay`, `.transform-dialog`, `.transform-options`, `.transform-option-card`, `.crop-align-selector`, `.transform-preview-box`, `.transform-canvas-container`, and `.upload-progress-card` with mobile responsive adjustments (320px, 360px, 760px, 1440px).

- **Fail-Closed Staging Gate Preserved:**
  - In staging without durable Cloudflare R2 storage, `/media/intent`, `/media/upload`, `/media/:id`, and `/media/:id/file` fail closed with HTTP 503.
  - Media Library UI displays storage warning banner and disables upload button ("Uploads unavailable").

- **Verification:**
  - `tests/media.test.ts`: 12/12 unit and Miniflare tests pass, including:
    - Synthetic 1872 × 4096 mobile photo ingestion: verified 7,667,712 pixels, ratio 0.457, requiresTransformation true, recommendedMode 'crop-to-4:5'.
    - Decompression-bomb rejection: 4000 × 3000 (12 MP) rejected with `DECOMPRESSION_BOMB`.
    - Dimension boundaries: > 4096 px rejected with `INVALID_WIDTH` / `INVALID_HEIGHT`.
    - File size boundaries: 2,000,000 bytes accepted; 2,000,001 bytes rejected with `OVERSIZED`.
    - Transformation geometry: verified exact crop and padding coordinates for 1872 × 4096.
    - Derivative verification: 1080 × 1350 derivatives pass Instagram publishing container constraints.
    - Cryptographic approval invalidation: transformation change produces distinct SHA-256 hash.
    - Single-use intent concurrency and staging fail-closed gate.
  - Full check: `npm run check` PASS 80/80 tests; boundaries, strict TypeScript, Worker dry-run build (852.43 KiB), Vite web build (24.44 KiB CSS, 390.05 KiB JS).
  - UI regression: `node scripts/ui-test.mjs` PASS 17/17 checks across multi-viewports.
  - Synthetic smoke: `node scripts/smoke-synthetic.mjs` PASS.
  - Whitespace check: `git diff --check` PASS.
  - Instruction parity: `check-boundaries.mjs` verified byte-identical instructions.

## Actual checks (H024)

| Command/check | Result |
| --- | --- |
| `npm run check` | PASS 80/80 tests; boundaries, typecheck, dry-run build (852.43 KiB / 175.30 KiB gzip), Vite build (24.44 KiB CSS / 390.05 KiB JS) |
| `node scripts/ui-test.mjs` | PASS 17/17 checks (including multi-viewport assertions at 320, 375, 390, 430, 768, 1440px) |
| `node scripts/smoke-synthetic.mjs` | PASS modern and legacy Workers MCP discovery, tenant filtering, preview |
| `git diff --check` | PASS no whitespace errors |
| Instruction parity | PASS `check-boundaries.mjs` verified byte-identical instructions |

## Modified and untracked files (local uncommitted)

- Untracked:
  - `apps/mcp-server/src/media-routes.ts`
  - `apps/web/src/MediaLibrary.tsx`
  - `migrations/0008_m3_media_foundation.sql`
  - `packages/data/src/media-store.ts`
  - `packages/security/src/media-validation.ts`
  - `tests/media.test.ts`
- Modified:
  - `apps/mcp-server/src/api.ts`
  - `apps/mcp-server/src/index.ts`
  - `apps/web/src/App.tsx`
  - `apps/web/src/styles.css`
  - `packages/data/src/index.ts`
  - `packages/security/src/index.ts`
  - `scripts/ui-test.mjs`
  - `docs/agent-handoff/CURRENT_STATE.md`, `TASK_TRACKER.md`, `DECISIONS.md`
  - `.gitignore` (owner's addition preserved untouched)

Next: Owner review of M3-01 Media Foundation. Next planned implementation slice: M3-02 AI Drafting (bounded mock model interface, ideas/captions/hashtags generation, language selection, generation consent, and cost ledger).

## Previous H022 checkpoint (historical)

Checkpoint: H022 — 2026-10-23 (Asia/Calcutta)
Agent: Antigravity (recovering Codex's interrupted M3-FOUNDATION increment)
Active task: M3-FOUNDATION local mock approval and publishing-job foundation complete locally; ready for owner review.
Repository: C:\my apps\AIwebC\webc-agent
Branch: m2-instagram-oauth
Verified HEAD: 190b335

## H022 deliverable and evidence

- **M3 Foundation Recovered and Completed:**
  - `migrations/0007_m3_mock_jobs.sql`: Additive tables `m3_mock_approvals`, `m3_mock_jobs`, `m3_mock_audit` with strict foreign keys to `organization_memberships`.
  - `packages/data/src/m3-mock.ts`: `M3MockStore` implements versioned content preview, exact SHA-256 manifest approval (`organizationId`, `draftId`, `version`, `caption`, `media: 'synthetic-photo-v1'`, `account: 'synthetic-account-v1'`, `dueAt`), atomic deduplicated job enqueueing, simulated dispatch, and cancellation. Exported via `@aiwebc/data`.
  - Security gates: All operations strictly require owner membership (`role='owner'`, `status='active'`), failing closed for admins/members. Approval consumption is single-use (`consumed=1`); edits to the draft or expiry after 15 min mark the job `blocked`.
  - Simulation isolation: Zero network calls, zero Meta requests, zero credential decryption or access to `instagram_credentials`. All simulated jobs remain synthetic (`fixture = 'synthetic-photo-v1'`, `account = 'synthetic-account-v1'`). Daily rolling quota limit of 10 simulation jobs enforced atomically in D1.
  - `apps/mcp-server/src/api.ts` & `m3-routes.ts`: Routes `/api/organizations/:org/m3/:action` guarded by `['local','test'].includes(env.APP_ENV)` and loopback hostname. Remote requests return 403.
  - `apps/web/src/M3Simulation.tsx`: Owner-only local rehearsal panel for draft preview, approval digest confirmation, job enqueueing, simulated dispatch, and audit inspection.
  - Responsive styling: Added `.m3-rehearsal` CSS and responsive padding in `apps/web/src/styles.css` ensuring zero horizontal overflow on 320px, 375px, 390px, 430px, 768px, and 1440px viewports.
  - Tests: `tests/m3-mock.test.ts` expanded to 7 tests, validating exact approval binding, duplicate-safe concurrency, schedule persistence, cancellation precedence, draft-edit invalidation, expiry invalidation, owner role gating, cross-tenant isolation, atomic audit rollback, rolling daily budget (10 jobs), zero Instagram credential access, zero fetch calls, and safe audit scrubbing.
  - UI regression: `scripts/ui-test.mjs` verifies the complete end-to-end rehearsal lifecycle in Chromium without external requests or dialogs.

## Actual checks (H022)

| Command/check | Result |
| --- | --- |
| `npm run check` | PASS 68/68 tests; boundaries, typecheck, dry-run build (828.30 KiB / 170.38 KiB gzip), Vite build (18.99 KiB CSS / 377.41 KiB JS) |
| `node scripts/ui-test.mjs` | PASS 16/16 checks (including M3 rehearsal and responsive assertions at 320, 375, 390, 430, 768, 1440px) |
| `node scripts/smoke-synthetic.mjs` | PASS modern and legacy Workers MCP discovery, tenant filtering, preview |
| `npm run staging:prepare` | PASS dry-run only; staging assets and Worker build verified |
| `git diff --check` | PASS no whitespace errors |
| Instruction parity | PASS `check-boundaries.mjs` verified byte-identical instructions |

## Modified and untracked files (local uncommitted)

- Untracked:
  - `apps/mcp-server/src/m3-routes.ts`
  - `apps/web/src/M3Simulation.tsx`
  - `docs/M3_IMPLEMENTATION_BRIEF.md`
  - `migrations/0007_m3_mock_jobs.sql`
  - `packages/data/src/m3-mock.ts`
  - `tests/m3-mock.test.ts`
- Modified:
  - `apps/mcp-server/src/api.ts`
  - `apps/web/src/App.tsx`
  - `apps/web/src/styles.css`
  - `packages/data/src/index.ts`
  - `scripts/ui-test.mjs`
  - `docs/agent-handoff/CURRENT_STATE.md`, `TASK_TRACKER.md`, `DECISIONS.md`
  - `.gitignore` (owner's addition preserved untouched)

Next: Owner review of M3-FOUNDATION local increment. Next recommended implementation slice: M3-01 / MediaStore (JPEG image upload pipeline, quarantine, signature sniffing, aspect ratio validation, EXIF stripping, and immutable content-addressable storage).

## Previous H021 checkpoint (historical)

Checkpoint: H020 — 2026-10-23 (Asia/Calcutta)
Agent: Antigravity & GitHub Copilot
Active task: H020 mobile UI responsiveness and JSON API mutations complete locally (uncommitted); ready for combined staging deployment.
Repository: C:\my apps\AIwebC\webc-agent
Branch: m2-instagram-oauth
HEAD: 4230d0b (fix: send JSON for authenticated API mutations committed & pushed; mobile responsiveness verified locally).

## H020 findings and implementation

1. **Frontend JSON-contract fix (committed in 4230d0b):**
   - The Worker requires `Content-Type: application/json` on all non-GET API requests.
   - Bodyless calls (Instagram profile POST, refresh POST, disconnect DELETE, member removal DELETE) previously omitted headers, returning HTTP 415.
   - Fix in `apps/web/src/App.tsx`: `api()` helper sends `{}` with `application/json` for non-GET/HEAD calls when body is absent.

2. **Mobile UI Responsiveness (uncommitted):**
   - Resolved overlapping layout on narrow screens (320px, 375px, 390px, 430px):
     - Restructured `.connection-card.provider-instagram` into `.connection-header` (mark, copy, status pill) and `.connection-actions` (Refresh, Disconnect action row).
     - Connected status pill aligns to `flex-start` without colliding with account info or action buttons.
     - Long usernames and token expiry dates wrap naturally (`overflow-wrap: anywhere; word-break: break-word`).
     - Refresh and Disconnect placed in a full-width responsive action row with accessible touch targets (42px height on mobile).
     - Refined spacing across organization controls, workspace overview hero (`.studio-intro`), connection cards, drafts, and dialogs.
     - Added media query rules for `<= 760px` and `<= 360px` (ultra-narrow 320px). Zero horizontal overflow (`scrollWidth <= innerWidth`) across all viewports.
     - Preserved brand identity, dark/light themes, and desktop layout.
   - Playwright responsive regression checks added to `scripts/ui-test.mjs` testing 320px, 375px, 390px, and 430px in both light and dark modes, asserting non-overlapping bounding boxes and accessible touch targets.

## Actual checks (H020)

| Command/check | Result |
| --- | --- |
| `npm run check` | PASS 61/61; boundaries, typecheck, dry-run build (818.13 KiB / 168.40 KiB gzip), Vite build |
| `node scripts/ui-test.mjs` | PASS 15/15; all functional and responsive regression checks pass (320/375/390/430px in dark & light) |
| `node scripts/smoke-synthetic.mjs` | PASS modern and legacy Workers MCP discovery, tenant filtering, preview |
| `npm run staging:prepare` | PASS dry-run only; staging assets and Worker build verified |
| `git diff --check` | PASS no whitespace errors; server/packages/migrations/instructions unchanged |
| Instruction parity | PASS `check-boundaries.mjs` verified byte-identical instructions |

## Modified files (local uncommitted)

- `apps/web/src/App.tsx`
- `apps/web/src/styles.css`
- `scripts/ui-test.mjs`
- `docs/agent-handoff/CURRENT_STATE.md`, `TASK_TRACKER.md`, `DECISIONS.md`
- Owner's `.gitignore` addition (`/infra/cloudflare/.staging.env`) preserved untouched.

Next: owner review; if approved, deploy both the JSON API fix and the mobile UI responsiveness to staging. Reload the staging workspace on mobile or desktop — profile loads without 415 and renders responsively. Do not disconnect or re-authorize the real account.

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
