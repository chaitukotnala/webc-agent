# H029 Independent Security, Regression and Recovery QA Report

**Date:** 2026-10-25 (Asia/Calcutta)  
**Reviewer:** Independent Security and Regression Reviewer (H029 QA)  
**Repository:** `C:\my apps\AIwebC\webc-agent`  
**Branch:** `m3-ai-content-studio`  
**Baseline HEAD:** `5b92ccf` (`feat: H028-B2 immutable approvals and durable publishing jobs`)  
**Milestone Under Review:** H028-B3 — Official Instagram Photo Publishing Adapter, Durable Dispatch and Recovery  
**Recommendation:** **GO** for local H028-B3 implementation acceptance; remote cloud deployment, live credentials, and live Instagram publishing remain strictly blocked.

---

## 1. Actual Repository State and Files Reviewed

### Git State Inspection
- **Branch:** `m3-ai-content-studio` (up to date with `origin/m3-ai-content-studio`).
- **HEAD:** `5b92ccf` (unmodified during this review pass).
- **Working Tree:**
  - Owner's preserved uncommitted `.gitignore` modification: `/infra/cloudflare/.staging.env`.
  - Byte-for-byte instruction parity verified between `AGENTS.md` and `.github/copilot-instructions.md`.
  - Zero git worktrees outside main workspace.

### Files Reviewed
1. **Provider Wire Adapter:** [`packages/integrations/src/instagram-photo.ts`](file:///c:/my%20apps/AIwebC/webc-agent/packages/integrations/src/instagram-photo.ts) (and exports in [`packages/integrations/src/index.ts`](file:///c:/my%20apps/AIwebC/webc-agent/packages/integrations/src/index.ts)).
2. **Durable Mock Dispatcher:** [`apps/mcp-server/src/photo-dispatcher.ts`](file:///c:/my%20apps/AIwebC/webc-agent/apps/mcp-server/src/photo-dispatcher.ts).
3. **Database Migration:** [`migrations/0014_photo_dispatch.sql`](file:///c:/my%20apps/AIwebC/webc-agent/migrations/0014_photo_dispatch.sql).
4. **Data Broker & Proof:** [`packages/data/src/photo-publishing.ts`](file:///c:/my%20apps/AIwebC/webc-agent/packages/data/src/photo-publishing.ts).
5. **Developer Test Suite:** [`tests/photo-dispatcher.test.ts`](file:///c:/my%20apps/AIwebC/webc-agent/tests/photo-dispatcher.test.ts).
6. **Independent Review Test Suite:** [`tests/photo-dispatcher-review.test.ts`](file:///c:/my%20apps/AIwebC/webc-agent/tests/photo-dispatcher-review.test.ts) (15 adversarial scenarios added by this review).
7. **Architectural & Context Documents:**
   - [`docs/ENGINEERING_PLAYBOOK.md`](file:///c:/my%20apps/AIwebC/webc-agent/docs/ENGINEERING_PLAYBOOK.md)
   - [`docs/H025_B_INSTAGRAM_PUBLISHING_ARCHITECTURE.md`](file:///c:/my%20apps/AIwebC/webc-agent/docs/H025_B_INSTAGRAM_PUBLISHING_ARCHITECTURE.md)
   - [`docs/H028_B3_IMPLEMENTATION.md`](file:///c:/my%20apps/AIwebC/webc-agent/docs/H028_B3_IMPLEMENTATION.md)
   - [`docs/agent-handoff/CURRENT_STATE.md`](file:///c:/my%20apps/AIwebC/webc-agent/docs/agent-handoff/CURRENT_STATE.md)
   - [`docs/agent-handoff/TASK_TRACKER.md`](file:///c:/my%20apps/AIwebC/webc-agent/docs/agent-handoff/TASK_TRACKER.md)
   - [`docs/agent-handoff/DECISIONS.md`](file:///c:/my%20apps/AIwebC/webc-agent/docs/agent-handoff/DECISIONS.md)

---

## 2. Severity-Ranked Findings and Observations

No critical, high, or medium security vulnerabilities were found in the implementation. Three low-severity operational observations were identified and documented:

### F1 — LOW: Unresolved Media ID on Container Reconciled Publication
- **Location:** [`apps/mcp-server/src/photo-dispatcher.ts:148`](file:///c:/my%20apps/AIwebC/webc-agent/apps/mcp-server/src/photo-dispatcher.ts#L148)
- **Description:** When an ambiguous publish mutation (e.g. gateway timeout or transport drop during `publish()`) is reconciled via container status returning `PUBLISHED`, the execution transitions to `published_reference_pending` with `media_id = null`. Because Meta's container status endpoint does not return the published media ID, the execution remains in `published_reference_pending` and safely retains the media pin and budget reservation indefinitely.
- **Risk:** Zero risk of double-posting or unauthorized media release. Operational impact is that automated verification cannot complete without an explicit operator-assisted reconciliation tool or future API lookup.
- **Remediation / Future Recommendation:** In live publishing milestone, implement a dedicated reconciliation command or operator endpoint to attach the verified media ID to reconciled publications.

### F2 — LOW: 15-Minute Dispatch Horizon During Container Processing
- **Location:** [`packages/data/src/photo-publishing.ts:120`](file:///c:/my%20apps/AIwebC/webc-agent/packages/data/src/photo-publishing.ts#L120) and [`apps/mcp-server/src/photo-dispatcher.ts:68`](file:///c:/my%20apps/AIwebC/webc-agent/apps/mcp-server/src/photo-dispatcher.ts#L68)
- **Description:** `photo_jobs.expires_at` is set to `(dueAt ?? now) + 900_000` (15 minutes). Both `dispatchProof` and `eligible()` enforce `j.expires_at > this.now()` on every subsequent step. If container processing takes longer than 15 minutes, `dispatchProof` fails closed, transitioning the job from `processing` to `blocked: authorization_or_media`.
- **Risk:** Fail-closed design protects against stale jobs; however, if Meta experiences severe processing delays exceeding 15 minutes, in-flight processing jobs would be marked blocked and their media references released prematurely.
- **Remediation / Future Recommendation:** In live publishing milestone, distinguish the initial claim dispatch grace (15 minutes) from the active in-progress execution lease horizon (e.g. 24 hours matching Meta's container lifespan).

### F3 — LOW: Local Mock Dispatcher Harness Only (No Worker Route)
- **Location:** [`apps/mcp-server/src/photo-dispatcher.ts:30`](file:///c:/my%20apps/AIwebC/webc-agent/apps/mcp-server/src/photo-dispatcher.ts#L30)
- **Description:** `MockPhotoDispatcher` is implemented as an internal library class without HTTP Worker endpoints, MCP tools, or Cloudflare Worker scheduled triggers.
- **Risk:** Zero remote attack surface. It is impossible for internet callers or AI prompts to trigger publishing. Live publishing requires a future owner-authorized service worker integration.

---

## 3. Adversarial Scenarios and Verified Protections

The 15 critical adversarial scenarios were independently tested via [`tests/photo-dispatcher-review.test.ts`](file:///c:/my%20apps/AIwebC/webc-agent/tests/photo-dispatcher-review.test.ts):

| Scenario | Test Identifier | Demonstrated Behavior | Status |
| --- | --- | --- | --- |
| **Cross-Tenant Isolation** | Review 1 | Cross-tenant access to `status`, `history`, `cancel`, or `step` fails closed with HTTP 404 (`Resource unavailable`). | **VERIFIED** |
| **Role Authorization** | Review 2 | Non-owner members (admin or member) are rejected with HTTP 404; only verified `owner` can dispatch. | **VERIFIED** |
| **Initiating Actor Binding** | Review 3 | A co-owner of the same organization cannot dispatch or claim a job enqueued by another owner. | **VERIFIED** |
| **Missing Migration Marker** | Review 4 | Dropping `photo_dispatch_schema` causes all dispatcher methods to fail closed with HTTP 503. | **VERIFIED** |
| **Malformed Quota Responses** | Review 5 | Empty data, negative usage, zero total, invalid duration, and non-record responses fail closed (`quota_unknown`) without mutating provider. | **VERIFIED** |
| **Unexpected Container Status** | Review 6 | Non-whitelisted container status strings return `unknown` without corrupting state or releasing pins. | **VERIFIED** |
| **Concurrent Dispatcher Races** | Review 7 | Two workers racing on step: winning worker reclaims lease; losing worker is locked out without executing duplicate provider calls. | **VERIFIED** |
| **Lost Publish Reconciliation** | Review 8 | Lost publish response transitions to `publish_unknown`; subsequent container check seeing `PUBLISHED` transitions to `published_reference_pending` without replaying `publish()`. | **VERIFIED** |
| **Uncertain Outcome Retention** | Review 9 | Uncertain states (`publish_unknown`, `published_reference_pending`) NEVER release media references or budget reservations on cancel, read budget (20 reads), or disconnect. | **VERIFIED** |
| **HTTP 429 Rate Limiting** | Review 10 | Provider HTTP 429 with `Retry-After: 180` sets `next_at` to `now + 180_000` ms and halts mutation. | **VERIFIED** |
| **Post-Disconnect Lockout** | Review 11 | Trigger `photo_invalidated_job_no_claim` from migration 0013 blocks fresh lease claims on disconnected credentials. | **VERIFIED** |
| **64-bit Integer Precision** | Review 12 | Wire numeric IDs > $2^{53}-1$ (e.g. `9007199254740993`) are preserved as exact wire strings via custom JSON reviver. | **VERIFIED** |
| **Payload Bounding** | Review 13 | Response bodies > 64 KiB (65,536 bytes) are rejected with automatic stream cancellation. | **VERIFIED** |
| **Manual Redirect Rejection** | Review 14 | 301, 302, 307, 308, and `opaqueredirect` responses are rejected as `unknown` to comply with Workers runtime. | **VERIFIED** |
| **Migration 0014 Preservation** | Review 15 | Applying migration 0014 over populated 0001–0013 database preserves all 29 historical tables byte-for-byte; 0 FK violations. | **VERIFIED** |

---

## 4. Full Verification Results

All checks were executed independently and passed completely:

| Check | Command | Result | Notes |
| --- | --- | --- | --- |
| **Boundaries & Parity** | `npm run check:boundaries` | **PASS** (exit 0) | Byte-for-byte parity between `AGENTS.md` and `.github/copilot-instructions.md` verified. |
| **TypeScript** | `npm run typecheck` | **PASS** (exit 0) | `tsc --noEmit` clean across all workspaces. |
| **Full Repository Tests** | `npm test` | **PASS** (exit 0) | **198 / 198 tests passed**, 0 failed, 0 skipped (161.8s). |
| **Combined Focused B3** | `node --experimental-strip-types --test tests/photo-dispatcher.test.ts tests/photo-dispatcher-review.test.ts` | **PASS** (exit 0) | **33 / 33 focused tests passed** (18 developer + 15 review tests, 86.9s). |
| **Package Builds** | `npm run build` | **PASS** (exit 0) | Wrangler dry-run (922.48 KiB) & Vite production bundle (390.06 KiB). |
| **UI Regressions** | `node scripts/ui-test.mjs` | **PASS** (exit 0) | **19 / 19 Playwright checks passed**. |
| **Synthetic Smoke** | `node scripts/smoke-synthetic.mjs` | **PASS** (exit 0) | Modern & legacy Workers MCP discovery and preview passed. |
| **Staging Dry-Run** | `npm run staging:prepare` | **PASS** (exit 0) | Inert staging template and placeholder D1 verified. |
| **Whitespace / Diff** | `git diff --check` | **PASS** (exit 0) | Zero whitespace or line-ending errors. |

---

## 5. Migration Preservation Evidence

Migration `migrations/0014_photo_dispatch.sql` was evaluated against an isolated Miniflare SQLite/D1 instance seeded with all preceding migrations (`0001` through `0013`) and populated with representative data across all domains:
- M1 users, organizations, and memberships.
- M2 Instagram credentials and audit logs.
- H022 mock approvals, mock jobs, and mock audit events.
- H026 media intents, media assets, object operations, and media references.
- H028-B1 publishing grants and fences.
- H028-B2 photo approvals, photo jobs, budget reservations, and invalidation journals.

**Results:**
1. All 29 pre-existing application table snapshots were byte-for-byte identical before and after applying `0014_photo_dispatch.sql`.
2. `PRAGMA foreign_key_check` returned **0** violations.
3. Binary media bytes in storage and SHA-256 asset hashes remained intact.
4. Schema marker table `photo_dispatch_schema` installed cleanly with `version = 1`.

---

## 6. Remaining Limitations & Boundaries

1. **No Live Publishing Surface**: `publishEligible: false` remains hardcoded in all previews and manifest structures. Delivery to real Meta endpoints is strictly disabled.
2. **Synthetic Mock URLs Only**: The photo publishing adapter only accepts URLs matching `https://media.invalid/photo/:id`. Any public internet URL is rejected.
3. **No Unattended Background Daemon**: Mock dispatch is executed synchronously via local library calls; no automatic cron, Worker queue, or background daemon is installed.
4. **Owner Authorization Only**: No API route exposes dispatch execution to browser clients or AI agents.

---

## 7. Recommendation

**GO.**  
The H028-B3 implementation adheres strictly to the approved architecture in `docs/H025_B_INSTAGRAM_PUBLISHING_ARCHITECTURE.md`, satisfies all data integrity and authorization contracts, handles failure recovery conservatively without repeating side effects, and preserves all historical data and migrations.

The working tree is ready for the project owner's review. No commits, pushes, cloud deployments, or live publishing activations have been performed.

