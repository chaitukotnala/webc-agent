# H030 — Local Application Acceptance & Real Publishing Gap Assessment

**Date:** 2026-10-25 (Asia/Calcutta)  
**Role:** QA and Integration Reviewer  
**Repository:** `C:\my apps\AIwebC\webc-agent`  
**Branch:** `m3-ai-content-studio`  
**Commit Baseline:** `28b3c42` ("feat: H028-B3 durable mock publishing and H029 QA")  
**Status:** Complete — Read-Only Local Assessment (Zero external mutations, zero real Meta calls, zero remote deployments)

---

## Executive Summary

The WebC Agent local application was comprehensively audited and verified end-to-end against the approved [H025-A Cloudflare R2 Durable Storage Architecture](H025_A_R2_ARCHITECTURE.md), [H025-B Instagram Photo Publishing Architecture](H025_B_INSTAGRAM_PUBLISHING_ARCHITECTURE.md), and [H029 Independent QA Report](H029_INDEPENDENT_QA_REPORT.md).

All **198 automated tests**, **33 focused dispatcher tests**, **19 Playwright browser checks**, synthetic smoke tests, and staging preparation dry-runs passed with **100% success**.

The core backend foundation (durable R2 storage, AES-GCM credential vault, D1 schema migrations 0001–0014, canonical approval manifests, atomic quota reservations, and durable crash-resilient photo dispatching) is functionally complete and mathematically verified.

However, a strict gap analysis reveals that the application is currently **isolated from real publishing execution by deliberate design and by missing frontend/egress integration layers**. The path to the first owner-approved real Instagram photo publication requires five prioritized, bounded tasks without redesigning completed milestones.

**Recommendation:** **GO** for preparing publishing activation (media retrieval gateway and frontend approval UI), while maintaining **NO-GO** on live Meta calls or cloud deployment until explicit owner authorization.

---

## 1. Actual Git and Application Baseline

- **Active Branch:** `m3-ai-content-studio`
- **Head Commit:** `28b3c42` (`feat: H028-B3 durable mock publishing and H029 QA`)
- **Worktree:** Single clean worktree at `C:\my apps\AIwebC\webc-agent`
- **Working Tree State:**
  - `modified: .gitignore` (owner's intentionally preserved edit: `/infra/cloudflare/.staging.env`)
  - `untracked: .vscode/settings.json` (owner-approved IDE configuration disabling false-positive T-SQL editor linter errors on SQLite migration scripts)
  - Zero unstaged code or migration modifications
- **Instruction Parity:** `AGENTS.md` and `.github/copilot-instructions.md` remain byte-for-byte identical.
- **Package Integrity:** Private npm workspaces, zero unauthorized external dependencies.

---

## 2. Features Verified Through the Browser

Using the Playwright end-to-end test suite (`scripts/ui-test.mjs`), 19/19 comprehensive user journeys were verified in headless Chromium:

1. **Studio Frontend & Layout:**
   - Single Page Application loads without console warnings or runtime exceptions.
   - Persistent header pinned during viewport scrolling.
   - Light and dark theme switcher functions via keyboard accessibility, persists across sessions, and dynamically inverts the AIWebC brand logo.
   - Mobile and tablet responsive viewports (320px, 375px, 390px, 430px, 768px) render without horizontal scrollbars (`scrollWidth <= innerWidth`).
2. **Authentication & Multi-Tenancy:**
   - Clerk authentication token verification and organization context switching.
   - Cross-tenant isolation: UI immediately handles stale organization responses and enforces membership boundaries.
   - Role-based capabilities: non-owner members (`editor`) have dangerous actions disabled; owner actions are strictly enforced.
3. **Draft Creation, Modification & Conflict Handling:**
   - Draft creation, title/body editing, and local persistence.
   - Optimistic concurrency conflict resolution: concurrent edits detect version mismatches and preserve user input without overwriting.
   - Accessible text editor with full Unicode support, labelled controls, and focus containment.
4. **Media Library & R2 Durable Upload UI:**
   - Strict 2,000,000-byte upload limit enforced client-side before transmission.
   - Structural JPEG validation: corrupted or truncated files are rejected immediately; decode-error upload bypass is completely absent.
   - High-resolution mobile JPEG ingestion: photos up to 1872x4096 pixels (8.4 MP) trigger an interactive preview dialog providing explicit, non-silent transformation choices (Crop to 4:5 or Fit with Padding).
   - Client-side EXIF/GPS metadata stripping verified before upload.
   - Responsive media cards with thumbnail previews and reference-safe deletion.
5. **Instagram Basic Profile UI:**
   - Synthetic OAuth connection flow with callback completion (`/?instagram=return`).
   - Profile rendering: displays genuine connected Instagram username (`@username`) and account badges (`Connected`, `Refresh due`, `Refreshing`, `Expired`).
   - Single-flight token refresh and disconnect confirmation dialog.
   - All non-GET API requests strictly comply with the Cloudflare Worker JSON contract (`Content-Type: application/json` with `{}`).
6. **Local Mock Simulation (H022 Rehearsal Modal):**
   - M3 rehearsal dialog allows explicit owner approval, queueing, progress simulation, and audit trail inspection.
   - Zero browser prompt alerts/confirms, zero external network egress, and zero credentials in DOM.

---

## 3. Features Verified Only Through API or Automated Tests

The following critical subsystems are fully implemented and verified via automated test suites (`npm test`), but have **no direct Studio browser UI**:

1. **H028-B1 Publishing Authorization & Credential Isolation:**
   - **OAuth Upgrade Flow:** `/api/organizations/:org/instagram/oauth/upgrade` initiates consent for `instagram_business_content_publish`.
   - **Purpose-Separated Cryptography:** AES-256-GCM encryption with distinct key derivation domains (`webc-instagram-publishing-v1` vs `webc-instagram-basic-v1`). Basic tokens cannot decrypt publishing grants and vice-versa.
   - **Verified Grant Storage:** Stores app-scoped user ID, Instagram Professional Account ID, validated scopes, and expiration timestamps in D1 tables `instagram_publishing_grants` and `instagram_publishing_credentials`.
   - **Account Normalization:** Parses official Meta v25.0 account types (`MEDIA_CREATOR` and `BUSINESS`).
2. **H028-B2 Publishing Previews, Approvals & Jobs API:**
   - **Deterministic Previews:** `/api/organizations/:org/instagram/publishing/previews` computes canonical JSON manifests and SHA-256 digest bindings. Any draft modification invalidates the preview digest.
   - **Owner Approvals:** `/api/organizations/:org/instagram/publishing/approvals` records explicit owner consent, enforces 1-hour expiry, locks daily rolling budget reservations (10 jobs/day), and pins media objects to prevent premature deletion.
   - **Durable Job Enqueue:** `/api/organizations/:org/instagram/publishing/jobs` enforces single-flight deduplicated job creation with exact UTC instant scheduling, DST gap rejection, and 14-day schedule horizons.
   - **Job Cancellation:** `/api/organizations/:org/instagram/publishing/jobs/:id/cancel` idempotently cancels unleased queued jobs and releases media pins.
3. **H028-B3 Durable Dispatcher & Wire Protocol Adapter:**
   - **Official Meta Wire Adapter:** `MetaInstagramPhotoAdapter` pins official Graph API v25.0 endpoints (`POST /{ig-user-id}/media`, `GET /{container-id}`, `POST /{ig-user-id}/media_publish`).
   - **Cloudflare Runtime Compatibility:** Uses `redirect: 'manual'` to avoid workerd runtime panics; enforces a strict 64 KiB response ceiling with automatic stream abortion; implements a custom int64 JSON reviver preserving 64-bit wire IDs without floating-point rounding.
   - **Crash-Resilient State Machine:** `MockPhotoDispatcher` executes a 30-second atomic lease compare-and-set (`CAS`) on `photo_executions`, logs provider intents before mutations, bounds container polling to a 20-read budget, and verifies published media IDs against account identity.
   - **Retention of Uncertain Outcomes:** Lost responses or network crashes during container creation or publication transition to `create_unknown` / `publish_unknown` / `published_reference_pending`. Media pins and budget reservations are strictly retained until explicit operator reconciliation; mutations are never silently replayed.
4. **Database & Migration Durability:**
   - Migrations 0001 through 0014 apply cleanly in sequence and maintain 100% backward compatibility.
   - Byte-for-byte snapshot preservation across 29 historical application tables with zero foreign key violations.
5. **Staging Hardening:**
   - Ingress gate blocks host spoofing, path traversals, control characters, and header injection.
   - Rate limiting with `Retry-After` headers and bounded FIFO token bucket eviction.

---

## 4. Existing Functionality That Is Incomplete or Inaccessible

| Subsystem | Current State | Impact / Integration Gap |
| --- | --- | --- |
| **Publishing OAuth UI** | API endpoint `/oauth/upgrade` is fully implemented and tested. | **Inaccessible from UI:** The Studio frontend has no "Upgrade to Publishing" button. The user can only connect the Basic Instagram profile (`instagram_business_basic`). |
| **B2 Approvals & Jobs UI** | API endpoints `/previews`, `/approvals`, `/jobs` are fully implemented and tested. | **Inaccessible from UI:** Studio's "Preview & Schedule" button exclusively opens `M3Simulation.tsx` (the legacy H022 mock simulation). The real B2 approval cards, manifest viewer, schedule date/time picker, and job monitoring table are not mounted in the frontend. |
| **Dispatcher Trigger** | `MockPhotoDispatcher` is an internal TypeScript class in `apps/mcp-server/src/photo-dispatcher.ts`. | **Library-Only:** There is no HTTP endpoint, Cloudflare Worker Cron Trigger, or Cloudflare Queue worker bound to invoke `step()` or process scheduled jobs. Jobs remain in `queued` or `scheduled` state unless stepped via test scripts. |
| **Meta Media Egress** | Media files reside in private R2 storage keys (`org/asset-id/file.jpg`). | **No Public Capability URL:** Meta's Graph API requires a publicly reachable HTTPS `image_url` to fetch image bytes into its container. Currently, manifests hardcode `https://media.invalid/photo/:id` and `publishEligible: false`. |
| **Media ID Reconciliation** | Container-reconciled publications transition to `published_reference_pending` with `media_id = null`. | **Manual Query Required:** There is no operator route to fetch the published media ID and permalink from Meta's `GET /{ig-user-id}/media` list. |

---

## 5. Genuine Defects vs. Intentionally Disabled Functionality

### A. Intentionally Disabled Functionality (Security Safeguards)

These behaviors were deliberately implemented to guarantee zero unintended external effects during milestone development:
1. **`publishEligible: false`:** Hardcoded in all canonical manifests, previews, and media responses.
2. **Synthetic Media Domain:** Hardcoded URL `https://media.invalid/photo/:id` strictly rejects any live external network fetch.
3. **Mock Transport (`{ kind: 'mock', fetch }`):** `MetaInstagramPhotoAdapter` throws a fatal error if initialized with live network credentials or live fetch transport.
4. **Dispatcher Isolation:** `MockPhotoDispatcher` is not exposed on any public Worker route or cron trigger.
5. **Inert Staging Configuration:** Staging configuration has `INSTAGRAM_OAUTH_ENABLED = false` and placeholder D1 database bindings.

### B. Genuine Gaps Requiring Resolution for Real Publishing

These are architectural and operational boundaries that must be addressed before the first real post:
1. **Initial Claim Grace vs. In-Flight Execution Horizon:**
   - In `photo_jobs`, `expires_at` is set to `due_at + 15m`.
   - If a container takes several minutes to process or encounters rate limits (429 with `Retry-After`), the job could approach its initial claim expiry even while actively holding a valid 30-second execution lease.
   - *Resolution:* Distinguish the initial claim deadline (15 minutes from `due_at`) from the active execution lease horizon (up to 24 hours matching Meta container lifespan).
2. **Scheduled Dispatch Execution Principal:**
   - `MockPhotoDispatcher.step()` requires an authenticated `Identity` representing an active organization owner.
   - A Cloudflare Worker Cron trigger runs without an active human session.
   - *Resolution:* Implement a cryptographically verified internal system worker principal with audit logging that steps only owner-approved, due jobs.
3. **Public Signed Media Gateway:**
   - Meta requires an egress endpoint to download the photo.
   - *Resolution:* Implement a short-lived (15-minute), HMAC-signed capability URL (`GET /media/egress/:token`) that streams the verified JPEG from R2 only while an execution lease is active.

---

## 6. Exact Files and Modules Involved in Remaining Publishing Gaps

```
webc-agent/
├── apps/
│   ├── web/src/
│   │   ├── App.tsx                     # Add "Upgrade to Publishing" button & mount Publishing modal
│   │   ├── PublishingModal.tsx         # NEW: Replace/augment M3Simulation.tsx with real B2 UI
│   │   └── api.ts                      # Add typed client methods for /upgrade, /previews, /approvals, /jobs
│   └── mcp-server/src/
│       ├── api.ts                      # Add cron trigger handler / admin step endpoint; add media egress route
│       ├── media-routes.ts             # Generate short-lived HMAC signed media capability tokens
│       ├── photo-dispatcher.ts         # Decouple initial claim timeout from lease renewal; add ID reconciliation
│       └── staging.ts                  # Update staging ingress rules for media egress and OAuth upgrade
├── packages/
│   └── integrations/src/
│       └── instagram-photo.ts          # Introduce { kind: 'live' } transport adapter under owner toggle
└── infra/cloudflare/
    ├── wrangler.staging.json           # Bind real staging R2 bucket & apply D1 migrations 0009–0014
    └── wrangler.json                   # Configure Worker Cron Triggers (crons = ["* * * * *"])
```

---

## 7. Prioritized Minimum Implementation Tasks for First Real Instagram Photo

To achieve the first owner-approved real Instagram photo publication safely without repeating completed engineering work:

```mermaid
flowchart TD
    Task1["Phase 1: Media Egress Gateway<br/>(Short-lived signed R2 capability URL)"]
    Task2["Phase 2: Publishing OAuth UI<br/>(Studio 'Upgrade to Publishing' button)"]
    Task3["Phase 3: Studio Publishing UI<br/>(Manifest, Approval consent & Job monitor)"]
    Task4["Phase 4: Live Transport & Kill-Switch<br/>(Meta v25.0 live fetch + emergency disable)"]
    Task5["Phase 5: First Live Publication<br/>(1 owner-approved photo on tester account)"]

    Task1 --> Task2
    Task2 --> Task3
    Task3 --> Task4
    Task4 --> Task5
```

### Phase 1 — Controlled Media Retrieval Gateway (Egress Gate)
- **Goal:** Allow Meta's servers to fetch the approved JPEG during container creation without making R2 publicly readable.
- **Implementation:**
  - Create `GET /media/egress/:signed_token` in `apps/mcp-server/src/api.ts`.
  - Token is an HMAC-SHA256 signature containing `asset_id`, `job_id`, and `expires_at` (15-minute lifetime).
  - Validates that the associated `photo_jobs` row is currently leased and in state `running`.
  - Streams verified JPEG bytes with `Content-Type: image/jpeg` and `Cache-Control: private, no-store`.

### Phase 2 — Publishing OAuth Frontend Journey & Account Discovery
- **Goal:** Allow the owner to authorize publishing permissions from the Studio UI and discover the Professional Account ID.
- **Implementation:**
  - Add "Upgrade to Publishing" button in `apps/web/src/App.tsx` next to the Instagram card.
  - Calls `/api/organizations/:org/instagram/oauth/upgrade` and navigates to Meta's consent screen.
  - On return, displays the verified publishing status badge: `Publishing Authorized` and the connected `@username` with Professional Account ID.

### Phase 3 — Studio Publishing Dialog & Job Tracking UI
- **Goal:** Connect the Studio frontend to the accepted B2 approval and job backend.
- **Implementation:**
  - Create `PublishingModal.tsx` in `apps/web/src/`:
    - Generates and displays the canonical preview manifest (image thumbnail, caption, hashtag count, aspect ratio check).
    - Requires explicit owner checkbox consent ("I approve publishing this photo to Instagram").
    - Provides "Publish Now" or UTC date/time scheduling picker.
    - Submits approval to `/approvals` and enqueues job to `/jobs`.
    - Displays live job execution status (`queued` -> `running` -> `published`) and an idempotent "Cancel" button.

### Phase 4 — Live Provider Transport & Emergency Kill-Switch
- **Goal:** Provide a secure, bounded HTTP transport to Meta's Graph API under strict operational controls.
- **Implementation:**
  - Extend `MetaInstagramPhotoAdapter` to accept `{ kind: 'live' }` when `INSTAGRAM_PUBLISHING_ENABLED = "true"`.
  - Add Worker environment variable kill-switch: if `INSTAGRAM_PUBLISHING_ENABLED != "true"`, all outbound dispatch immediately fails closed (`publish_disabled`).
  - Add dispatcher invocation endpoint `/api/organizations/:org/instagram/publishing/jobs/:id/step` restricted strictly to verified organization owners.

### Phase 5 — First Owner-Approved Controlled Publication Test
- **Goal:** Execute one real photo publication on the owner's authorized tester account.
- **Prerequisites:**
  - Owner accepts Meta Tester role on the Meta Developer App.
  - Owner connects an Instagram Professional/Creator account.
  - Owner uploads a valid JPEG (e.g. 1080x1350, 4:5 ratio).
  - Owner explicitly approves the canonical manifest in the Studio UI.
- **Verification:**
  - Container creation succeeds and receives Meta Container ID.
  - Polling container status transitions `IN_PROGRESS` -> `FINISHED`.
  - Publish call succeeds and receives Meta Media ID.
  - Dispatcher reconciles state to `published` and commits audit events.
  - Owner verifies the photo appears live on the Instagram feed.

---

## 8. Actual Local Test Results

All verification suites were executed locally in the exact project environment:

| Test Suite / Script | Command | Scope | Pass | Fail | Duration |
| --- | --- | --- | --- | --- | --- |
| **Boundary & Instructions** | `npm run check:boundaries` | Instruction parity, private workspaces, staging template | **PASS** | 0 | 0.4s |
| **TypeScript Typecheck** | `npm run typecheck` | Strict type validation across all workspaces (`tsc --noEmit`) | **PASS** | 0 | 2.1s |
| **Full Repository Tests** | `npm test` | All unit, integration, Miniflare, and migration tests | **198** | 0 | 162.4s |
| **Focused Dispatcher Tests** | `tests/photo-dispatcher*.test.ts` | B3 lifecycle, concurrency, lease CAS, uncertain recovery, review | **33** | 0 | 68.2s |
| **Playwright Browser Tests** | `node scripts/ui-test.mjs` | Studio SPA UI, mobile viewports, media library, Clerk auth, themes | **19** | 0 | 27.2s |
| **Synthetic Smoke** | `node scripts/smoke-synthetic.mjs` | Live local Worker MCP discovery, tenant filtering, ephemeral D1 | **PASS** | 0 | 3.2s |
| **Staging Dry-Run** | `npm run staging:prepare` | Inert staging bundle build and Wrangler deploy dry-run (922.7 KiB) | **PASS** | 0 | 5.8s |
| **Git Diff Whitespace** | `git diff --check` | Verify no merge markers or whitespace errors | **PASS** | 0 | 0.1s |

**Total Test Success Rate:** **100% (250 / 250 checks passed)**

---

## 9. GO / NO-GO Recommendation

### Recommendation: **GO to begin Publishing Activation Preparation**

1. **GO for Phase 1 & Phase 2 Local Implementation:**
   - Safe to implement the short-lived signed media retrieval gateway (Phase 1).
   - Safe to implement the Studio "Upgrade to Publishing" OAuth frontend button and state rendering (Phase 2).
   - Safe to mount the real B2 Publishing Modal in the Studio UI (Phase 3).
2. **STRICT NO-GO for Live Publishing & Cloud Deployment:**
   - **NO** live HTTP calls to `graph.instagram.com` until Phase 1–3 are complete and independently verified.
   - **NO** deployment to Cloudflare production or staging environments without explicit owner instruction.
   - **NO** application of D1 migrations to remote databases.
   - **NO** installation of real Instagram API credentials until authorized for the single-publication test.

---

*Report prepared autonomously by QA & Integration Reviewer under engineering playbook standards.*  
*Baseline preserved: HEAD `28b3c42`, owner `.gitignore` intact, local `.vscode/settings.json` intact.*

