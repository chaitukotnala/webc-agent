# Active checkpoint — F9D-PREP-01 — 2026-11-02 — Codex

| Task | Status | Evidence / remaining gate |
|---|---|---|
| M3-F9D-OWNER-TOOLING | DONE (local preparation) | Print-only setup/rollback catalog, disabled config copies, separate bounded Mumbai manifest, migration/cost/observability runbook. Ready for owner configuration review. |
| M3-F9D-CANARY | IN_PROGRESS | Offline AC1–AC13 ledger and disabled/positive app canaries ready; F2 export and signed-negative/replay/outage/revocation hooks still required. Full execution target not yet satisfied. |
| M3-F9D-VERIFY | DONE | Fresh full 394/394; prep 11/11; migration/recovery 2/2; checksum, PowerShell parse and diff PASS. |
| M3-F9D-LINUX | BLOCKED | Accepted exact decoder digest/adapter and isolation probes absent. |
| M3-F9D-F8 | BLOCKED | Independent QA deferred/not accepted. |
| M3-F9D-QUIESCENCE | BLOCKED | No all-writer proof; retain quota and newer data. |
| M3-F9D-CLOUD | BLOCKED | Actual hostname/source alignment, owner resource configuration and real AC1–AC13 evidence pending; no remote action authorized here. |

Report: ../M3_F9D_STAGING_ACTIVATION_PREPARATION_REPORT.md. D061. No activation, Git mutation or remote changes; previous work preserved. Next: local probe/hostname prerequisites and owner/independent review, then separately approved remote steps. Historical entries follow unchanged.

---

# Active checkpoint — F9C-LOCAL-01 — 2026-11-02 — Codex

| Task | Status | Evidence / next gate |
|---|---|---|
| M3-F9C-APP | DONE (local developer verification) | Existing F9B composition wired into staging app/API/UI behind false-by-default flag; fail-closed config, private originals/derivatives and unaccepted evidence. |
| M3-F9C-VERIFY | DONE | Full check 394/394, focused 26/26, UI 27/27, Studio 13/13, smoke/staging/diff PASS; zero final failures/skips/cancellations. Logs work/m3-f9c/. |
| M3-F9C-QUIESCENCE | BLOCKED (full proof) | Local cancellation/abort completion fences and conservative writer/recovery diagnostics DONE; quota retained without durable all-writer barrier. |
| M3-F9C-ACTIVATION | BLOCKED | Approved real authority hostname/shared D1/configuration, F9B cloud checklist/canary, Linux decoder isolation, all-writer proof and independent F8 review required. |
| M3-F8-INDEPENDENT-QA | NOT_STARTED — deferred/not accepted | Developer tests are not independent acceptance; include F9C in the review scope. |

Report: ../M3_F9C_STAGING_PROCESSOR_INTEGRATION_REPORT.md. Decision D060. Unchanged HEAD 34cb11a; no remote/Git mutations; flags disabled. Next: local review and resolution of explicit activation blockers; no activation or quota release implied. Historical records, including the original IN_PROGRESS claim, are preserved below.


---

# Active checkpoint — F9-PREP-01 — 2026-11-01

| Task | Status | Evidence / next gate |
|---|---|---|
| M3-F9-PREP | DONE (local preparation) | Inert plan, offline migration/config preflight, runbook, focused 5/5; scoped compatibility 26/26; boundaries/typecheck/diff PASS. |
| M3-F7 | IN_PROGRESS | Previous local 370/370 evidence retained; Linux/cloud/replay/recovery/hosting acceptance still pending. |
| M3-F8-INDEPENDENT-QA | NOT_STARTED — deferred by owner | Owner explicitly defers QA; no acceptance or waiver. This supersedes historical next-step priority, not security gates. |
| M3-F9-HOSTING | BLOCKED | Reviewed HTTP/IAM broker + authoritative shared D1 authorization composition + accepted separate decoder sandbox missing. Do not deploy decoder-only image as broker. |
| M3-F9-ACTIVATION | BLOCKED | Approved resources/budget/issuer, Linux execution, QA, migration/recovery evidence and explicit per-action owner approval required. |

See [F9 runbook](../M3_F9_STAGING_PROCESSOR_ACTIVATION_PREP.md) for exact inventory, commands (remote ones NOT EXECUTED), secret requirements and rollback. No runtime/app/SQL changes; no cloud or Git mutations. Earlier records preserved below.

---

# Active checkpoint — F7-LOCAL-03 — 2026-11-01

| Task | Status | Acceptance evidence / exact remaining work |
|---|---|---|
| M3-F7 | IN_PROGRESS | Local implementation reviewed by developer; full infrastructure execution criteria remain blocked. See F7 report. |
| M3-F7-BROKER-REPLAY | DONE (developer) | Exact owner/job/lease/policy/version/source binding; atomic nonce, rotation/revocation/failure/cancellation tests; real D1 shutdown/restart; signed response and genuine R2/D1/JPEG integration. Independent QA pending. |
| M3-F7-CLOUD-TRANSPORT | DONE (local contract) | Inactive STS/IAM/fixed-origin transport; synthetic audience/identity/expiry/redirect/outage/deadline tests pass. No real issuer or Google IAM acceptance claimed. |
| M3-F7-RECOVERY | DONE (local contract) | Raw-write reconciliation, diagnostics, immutable evidence preservation, terminal tombstone and conditional quota release tested. No default cleanup authority. |
| M3-F7-LOCAL-VERIFY | DONE | npm run check PASS: 370/370, zero failures/skips/cancellations; boundaries, typecheck and Worker/Vite builds PASS; UI 26/26, Studio 13/13, Python 20/20, tool integration/adversarial 6/6, Chromium six decodes, smoke/diff PASS. Initial failures and fixes recorded in report. |
| M3-F7-LINUX | BLOCKED | Docker/Podman unavailable; WSL not installed. Build pinned decoder image and run actual isolation/resource/termination probes; artifact/SBOM/native dependency acceptance required. |
| M3-F7-CLOUD-ACCEPTANCE | BLOCKED | Approved issuer/trust/least-privilege invoker/ingress and decoder isolation; no cloud provisioning or execution authorized here. |
| M3-F7-QUIESCENCE | BLOCKED | Real durable all-writer barrier must be supplied/accepted by infrastructure; lease expiry or decoder termination alone is insufficient. Quota stays held. |
| M3-F8-INDEPENDENT-QA | NOT_STARTED | Separate review of F6/F7 code, migrations, replay/auth/privacy/recovery and actual isolation evidence when available. |
| M3-F9-ACTIVATION | BLOCKED | Separate explicit owner authorization and prerequisite acceptance. No remote 0023/0024 migration/deployment performed. |

Exact changes, verification commands/logs, rollback and owner checkpoint recommendation: [F7 report](../M3_F7_SECURE_PROCESSOR_INFRASTRUCTURE_REPORT.md). Owner Git/configuration changes and prior historical records are preserved.

---

## M3-FINAL-FIVE — 2026-10-27

Local checkpoint DONE; live completion BLOCKED. H1 review complete; real processing PoC 11/11 and Chromium 6/6; H3 route/fixed private adapter 4/4; full 345/345, UI 26/26, Studio 13/13, smoke/staging/diff PASS. See M3_FINAL_FIVE_EXECUTIVE_REPORT.md. M3-FINAL-PROCESSOR-ACCEPTANCE BLOCKED: accepted isolated runtime/provenance and raw-source/new-asset evidence orchestration. M3-FINAL-INDEPENDENT-QA NOT_STARTED: separate reviewer for new code. M3-FINAL-EXTERNAL-ACCEPTANCE BLOCKED: owner approval, current Meta docs and retrieval/post acceptance. No deployment/commit/remote mutation/activation.

## STAGING-CLERK-REPAIR — 2026-10-27

IN_PROGRESS: confirmed deployed synthetic Clerk key. Isolate synthetic build output, validate owner key against issuer, prepare corrected assets and run checks. Earlier explicit no-Worker-deployment instruction remains in force; deployment approval is required after preparation. Preserve owner configuration and existing OAuth settings.

# Task tracker

## D6 final verification — 2026-10-27

Checkpoint: D6-VERIFY. Branch `m3-ai-content-studio`; HEAD `48320a2`; implementation uncommitted; no staged changes.

| ID | Status | Evidence / next acceptance |
| --- | --- | --- |
| D6-REELS | DONE (developer verification) | Private bounded MP4/Reels workflow is implemented. Focused Reels + D4 scheduler 26/26; R2 durability 17/17; full check 296/296; browser 26/26; integrated Studio 13/13; smoke, staging dry-run and diff check PASS. Populated 0019→0020 snapshot/FK/media-pin migration test passes. See `../M3_D6_REELS_IMPLEMENTATION_REPORT.md`. |
| D6-VERIFY | DONE | Exact final verification recorded in CURRENT_STATE and the D6 report. No product changes were needed. No real Meta calls, remote changes or deployment. |
| D6-INDEPENDENT-QA | NOT_STARTED | Fresh independent review of parser limits/unverified trust boundary, migration 0020, R2-only guard, scheduler scope, pins/uncertain outcomes, approval binding, UI and Meta-call isolation. Developer passes are not independent acceptance. |
| D6-LIVE-ACTIVATION | BLOCKED | Trusted video decoder/privacy pipeline, separately reviewed delivery capabilities/ranges, H031 prerequisites, current Instagram Login grant/app/account acceptance, operational budgets and explicit owner approval. No live transport, public R2 or deployed Cron. |

Historical task records below are retained for context; this D6 checkpoint supersedes their “final checks pending” descriptions.

## M3 local integration completion — 2026-10-26

Current HEAD observed on continuation: `6918515` (created outside this run; preserved). The implementation is developer-verified; independent QA remains next. [Report and owner-run instructions](../M3_LOCAL_INTEGRATION_FIX.md). Historical baseline/status descriptions below are retained for context.

## M3 master review — 2026-10-25

This current checkpoint qualifies the historical completion claims below. Actual HEAD is `28b3c42`; B3/H029 are committed. M3-02A/03A are uncommitted and independent acceptance remains deferred. See [consolidated review](../M3_ASTRA_MASTER_REVIEW.md).

| ID | Status | Evidence / next acceptance |
| --- | --- | --- |
| M3-MASTER-REVIEW | DONE | Source review complete; fresh focused generation/Studio suites 11/11, boundaries/typecheck/diff checks PASS. Additional isolated probes reproduce G1–G4; S1–S5 and H031 conditions documented. No application/migration changes or remote operations. |
| M3-LOCAL-INTEGRATION-FIX | DONE | Developer verification completed 2026-10-26. G1–G4/S1–S5 corrected; existing B3 composed for authenticated local synthetic journey. Full check 214/214, focused 16/16, real Worker/D1/R2 browser journey 9/9, intercepted browser suite 21/21, smoke and diff checks PASS. No live provider/H031-B work or new migration. See M3_LOCAL_INTEGRATION_FIX.md; independent QA remains required. |
| M3-02A-03A-INDEPENDENT-QA | NOT_STARTED | Owner deferred independent QA; focused tests in this review do not constitute full acceptance. Verify corrected integration, migration 0015 preservation, revocation races and browser-to-Worker behavior. |
| H031-CONDITIONS | BLOCKED | Reviewer recommends APPROVE WITH SPECIFIC CONDITIONS C1–C8; owner acceptance still required before H031-B. Preserve consent expiry, correct state/routing/schema assumptions, select trusted runtime validation, bound capability access. No new R3 architecture document. |

Historical task entries below are retained for provenance; do not interpret stale B3 BLOCKED rows as the current Git implementation state or developer DONE rows as independent acceptance.

## M3-02A AI Content Drafting Foundation (2026-10-25)

| ID | Status | Scope |
| --- | --- | --- |
| M3-02A-ADAPTER | DONE | Provider-neutral ContentGenerationAdapter with MockContentGenerationAdapter, deterministic SHA-256 prompt hash, multilingual authentic English, Telugu, and Hindi generation, bounded 3 variants, max 5 hashtags, prompt injection rejection, explicit synthetic metadata. Verified in tests/content-generation.test.ts. |
| M3-02A-QUOTA-DB | DONE | Additive migration 0015_ai_draft_generation.sql (content_generation_usage, content_generation_events, schema marker), ContentGenerationStore atomic increment with 10 requests/day per org ceiling, privacy-preserving audit ledger. Concurrency safe. Verified in tests/content-generation.test.ts. |
| M3-02A-API | DONE | POST /api/organizations/:org/drafts/generate and GET /api/organizations/:org/drafts/quota with strict input parsing, RBAC gating (owner/admin write access), 429 quota exhaustion, and integration with draft CRUD. |
| M3-02A-STUDIO-UI | DONE | AIDraftingDialog.tsx with focus containment, Escape key, light/dark themes, 320px–768px responsive layout, live character counter (2,200 chars), variant selection, and direct save to content_drafts. Verified in scripts/ui-test.mjs (20/20 checks). |
| M3-02A-VERIFY | DONE | Full verification: 205/205 unit tests pass (176s), 20/20 UI tests pass (29s), npm run check PASS, node scripts/smoke-synthetic.mjs PASS, git diff --check clean. Zero external model calls. Ready for owner review. |

## H030 Local Application Acceptance & Real Publishing Gap Assessment (2026-10-25)

| ID | Status | Scope |
| --- | --- | --- |
| H030-ACCEPTANCE-GAP | DONE | QA & Integration Reviewer; verified full application end-to-end (250/250 checks: full 198/198, focused B3 33/33, UI 19/19, smoke, staging, diff clean). Produced docs/H030_APPLICATION_ACCEPTANCE_GAP_ASSESSMENT.md with 5-phase prioritized real publishing path. GO for activation preparation; live calls/deploys remain NO-GO. |
| H031-A-ARCH | DONE | Lead Architect; delivered docs/H031_A_MEDIA_DELIVERY_ARCHITECTURE.md (Option B Worker capability route refined in H031-A-R1: configurable TTL, safe renewal, decoupled micro-lease, separated operational switches, positive JPEG/sRGB gate, cost corrections, kid key rotation). Awaiting owner approval for H031-B. |
| H031-B-DEV | BLOCKED | Requires owner approval of H031-A architecture; implementation of GET /media/egress/:token and Meta crawler ingress. |
| M3-LIVE-P1-MEDIA-EGRESS | IN_PROGRESS | Subsumes H031-A (architecture complete) and H031-B (pending owner approval). |
| M3-LIVE-P2-OAUTH-UI | NOT_STARTED | Phase 2: Studio "Upgrade to Publishing" OAuth button & Professional Account ID discovery. |
| M3-LIVE-P3-STUDIO-UI | NOT_STARTED | Phase 3: Studio PublishingModal.tsx (manifest display, explicit owner consent checkbox, UTC schedule picker, job status). |
| M3-LIVE-P4-TRANSPORT | NOT_STARTED | Phase 4: Meta v25.0 live transport adapter under INSTAGRAM_PUBLISHING_ENABLED and owner authorization kill-switch. |
| M3-LIVE-P5-TEST-POST | NOT_STARTED | Phase 5: First single owner-approved real photo publication on authorized tester account. |

## H028-B2 owner-authorized development (2026-10-25)

| ID | Status | Scope |
| --- | --- | --- |
| H028-B2-DEV | DONE | Codex, e8266a0; local implementation complete. Full check 141/141, focused B2/migration 13/13, UI 19/19, smoke, staging dry-run and diff check PASS. See ../H028_B2_IMPLEMENTATION.md. No B3 or remote actions. |
| H028-B2-QA | DONE | H028-B2-QA, 2026-10-25, e8266a0: NO-GO. Expanded full check 149 pass / 4 fail; focused B2 21 pass / 4 fail. Original 141 tests pass. UI 19/19, smoke, staging dry-run, migration/restart and diff checks pass. See ../H028_B2_SECURITY_REVIEW.md. Review complete; implementation not accepted. |
| H028-B2-FIX | DONE | Codex, e8266a0, 2026-10-25. Four failures corrected; independent test byte-for-byte unchanged. Final full check 165/165, focused B2 37/37, UI 19 checks, smoke/staging/diff checks pass. Migration 0013 preserves 29 valid historical snapshots and safely backfills duplicates/orphans. See ../H028_B2_REMEDIATION.md. GO to fresh QA only. Separate M3-02A worktrees untouched. |
| H028-B2-REVERIFY | NOT_STARTED | Fresh independent verification of B2-FIX/0013, including original regressions, lifecycle uncertainty/backfill and rollback. Owner approval still required before commit/B3. |
| H028-B2-PREVIEW-AUDIT | NOT_STARTED | Separate LOW review observation: clarify/complete preview audit contract under H025-B. Distinct from owner's Task 4 provider-revocation fix; disclose during independent re-review. |
| H028-B3-DEV | BLOCKED | Requires B2 independent acceptance and owner approval; media remains publishEligible=false. No dispatcher or Meta effects implemented. |

Checkpoint: H028-B1-ACCEPT — 2026-10-24 (Asia/Calcutta)
Maintainer: shared. H028-B1 accepted and committed in e8266a0. H028-B2's original NO-GO is followed by completed B2-FIX remediation; fresh independent acceptance and owner approval are still required before commit/B3.

| ID | Task | Status | Dependencies / acceptance / evidence |
| --- | --- | --- | --- |
| H028-B1-FIX | Remediate independent H028-B1 findings F1–F6 | DONE | Local implementation and regression work is present on `m3-ai-content-studio` at HEAD `c4729fa` (uncommitted). Identity namespace binding, stable connection generation, conditional grant-version concurrency, strict Creator/scope parsing, and complete credential-readiness proof are covered. Migration 0011 adds generation/version fences and quarantines old proof. |
| H028-B1-REVERIFY | Independently rerun H028-B1 checks and migration preservation | DONE | H028-B1-REVERIFY: focused suites 58/58; `npm run check` 128/128; UI 19 checks; synthetic smoke and staging dry-run PASS; `git diff --check` PASS. Populated 0001–0009→0010 and 0010→0011 preservation tests pass, including application-table snapshots, ciphertext, media bytes and foreign keys. This is verification evidence, not final security approval. |
| H028-B1-SECURITY-ACCEPT | Fresh independent review of the full remediation diff | DONE | Antigravity: Final Independent Security Audit completed. Verified F1–F6 remediation, migration 0011 generation triggers/fences, identity namespace separation without fallback, official Meta v25.0 Media_Creator/Business normalization, AES-GCM purpose separation, and atomic attempt outcomes. Full suite PASS 128/128, focused suites PASS 58/58, UI PASS 19/19, smoke PASS, staging PASS, diff check clean. Assessment: GO. Safe to commit locally. H028-B2 unblocked. Remote actions remain blocked. |
| H028-B2-PHOTO-APPROVAL | Immutable photo approvals and durable jobs (H025-B) | IN_PROGRESS | H028-B2-FIX complete, four failures corrected, full check 165/165. Await independent REVERIFY; no provider execution or remote publishing. |

Checkpoint: H027 — 2026-10-24 (Asia/Calcutta)
Maintainer: Antigravity; shared with GitHub Copilot and Codex. Status is scoped to each acceptance criterion.

| ID | Task | Status | Dependencies / acceptance / evidence |
| --- | --- | --- | --- |
| H027-AUDIT | Independent QA, security and regression audit of H026 (H025-A) | DONE | H027 Antigravity: complete independent audit of R2 durable storage, D1 journal, fault recovery, migration 0009, security boundaries, and UI regression. Confirmed 97 unit/Miniflare tests PASS, 29 focused durable media tests PASS, 19 UI checks PASS (including 1872x4096 mobile JPEG ingestion and interactive preview dialog), synthetic smoke PASS, staging dry-run PASS, clean git diff. Verified unsalted SHA-256 tenant key pseudonymization, post-await TOCTOU authorization re-check, fail-closed staging and retrieval gates. GO recommended for local H026 commit; remote deployment remains BLOCKED. |
| H026-R2-MEDIA | Durable R2 media storage adapter, D1 journal, and fail-closed private operations (H025-A) | DONE | H026 Astra & Antigravity: DurableMediaStorage interface (createOnce, stat, readVerified, remove), R2MediaStorageAdapter (MEDIA_BUCKET binding, conditional writes, timeout bounding, SHA-256 read verification), MemoryMediaStorageAdapter for fixtures. Additive migration 0009_durable_media_operations.sql (media_object_operations journal, media_quota_reservations, media_operation_events, schema marker, 2 MB BEFORE INSERT/UPDATE triggers, safe legacy quarantine backfill). Atomic quota reservations (50 assets, 100 MB held bytes, 5 intents/actor, 10/org). Journal state machine recovering from lost R2 responses, uncommitted D1 crashes, expired leases, and late delayed PUTs. Reference-safe deletion with 7-day held quota and durable tombstones. Strict 2,000,000-byte bounds across browser, streaming ingress reader, intent allocator, validator, and DB triggers. Removed browser decode-error direct upload bypass. Structural-private validation labeling with publishEligible: false and zero capability URLs. Owner-only loopback maintenance (/media/recover) and non-disclosing operation status (/media/operations). Evidence: tests/media-durable.test.ts (14 Miniflare R2/restart/fault injection tests) PASS; tests/media.test.ts (15 tests) PASS; npm test PASS 97/97; scripts/ui-test.mjs PASS 18/18; npm run check PASS; node scripts/smoke-synthetic.mjs PASS; npm run staging:prepare PASS. Local verification only; zero remote cloud resources provisioned or modified. |
| H025-GOV | Engineering standards and H025-A/B architecture contracts | DONE | Codex: playbook completed, parity synchronized, review + A/B proposals delivered, D024-D026 proposed; 80 tests, 17 UI checks, synthetic smoke and staging dry-run PASS. No feature implementation or remote mutations. |
| M3-BRIEF | Prepare comprehensive M3 implementation brief for Astra | DONE | H021 Codex: docs/M3_IMPLEMENTATION_BRIEF.md delivered; M2/code findings, dated official-index/Meta collection checks, constraints/uncertainties, AI/media/approval/jobs/scheduling, security, budgets, lifecycle, phased acceptance. npm run check PASS 61/61 plus boundaries/typecheck/local builds; whitespace PASS. Documentation only; no live verification or deployment. |
| M3-00 | Review M3 contracts and baseline | IN_PROGRESS | Astra reviews docs/M3_IMPLEMENTATION_BRIEF.md; agrees capability/grant verification, schema, approvals and job contracts; preserves connected account and local-only gates. |
| M3-FOUNDATION | Local mock photo approval/job foundation | DONE | H022 Codex & Antigravity: additive migration 0007_m3_mock_jobs.sql, M3MockStore, exact SHA-256 preview binding, atomic deduplicated enqueue, simulated dispatch, owner gating, 10-job rolling daily limit, zero credential access, and responsive rehearsal UI panel. tests/m3-mock.test.ts PASS 7/7; scripts/ui-test.mjs PASS 16/16; npm run check PASS 68/68; smoke and staging dry-run PASS. Synthetic only; no live egress. |
| M3-01 | Media foundation (quarantine, upload intents, JPEG validation, EXIF stripping, storage adapter, library UI, reference-aware deletion, high-res mobile ingestion) | DONE | H023/H024 Antigravity: migration 0008_m3_media_foundation.sql, MediaStore, validateJpeg, validateSourceJpeg, validateInstagramDerivative, calculateInstagramTransformation, stripJpegMetadata, computeMediaHash. 2 MB upload byte limit, 8.4 MP source decompression limit (supports 1872x4096 px), non-silent transformation preview dialog with crop-to-4:5 and fit-with-padding options. Fail-closed staging gate for ephemeral storage, responsive mobile layouts (320–1440px), immutable SHA-256 hashes, single-use intent concurrency. tests/media.test.ts PASS 12/12; scripts/ui-test.mjs PASS 17/17; npm run check PASS 80/80; smoke and staging dry-run PASS. Synthetic local only; zero cloud storage/egress. |
| M3-02..07 | Implement and verify the remaining local M3 phases | NOT_STARTED | Next planned slice is M3-02 (AI drafting). Individual dependencies and acceptance criteria are in docs/M3_IMPLEMENTATION_BRIEF.md. |
| M3-LIVE | Separately approved publishing activation | BLOCKED | Requires explicit owner approval after M3 local review, current Meta/dashboard evidence, verified grants, approved retrieval hosting and exact real test actions. No cloud work or real publishing authorized by H021. |
| M2-505 | Implement mobile responsive UI for Instagram connection card and studio controls | DONE | H020 Antigravity: HEAD 4230d0b. Restructured connection card into `.connection-header` and `.connection-actions`. Verified viewports 320px, 375px, 390px, and 430px in both dark and light modes. Zero horizontal overflow (`scrollWidth <= innerWidth`), zero element overlaps (mark, copy, status pill, actions), and accessible button touch targets (42px height). Playwright regression suite added to `scripts/ui-test.mjs` (PASS 15/15); `npm run check` PASS 61/61; smoke PASS; staging prepare PASS. Local changes ready for combined deployment. |
| M2-504 | Fix post-H019 Instagram profile HTTP 415 (`JSON required`) | IN_PROGRESS | H020 Copilot & Antigravity: committed in 4230d0b. Web `api()` sent no Content-Type on bodyless non-GET calls (profile, refresh, Instagram disconnect, member removal); Worker requires JSON on all non-GET. Fix: send `{}` as `application/json`. UI contract regression FAIL before / PASS after (15/15); route regression 415 vs 200; `npm run check` PASS 61/61; smoke and staging dry-run PASS. DONE requires owner-approved staging deploy showing the connected profile without 415. |
| M2-503 | Diagnose post-H018 `authorization_code_exchange failed: invalid_response` | DONE | H019 Copilot (committed 25a29d0); owner reports the real staging Instagram connection now succeeds with an active token. Original evidence: Only the `access_token` or `user_id` check emitted that line. Reproduced in workerd: numeric 17-digit `user_id` (>2^53) rounded by JSON.parse and rejected. Fix (D016): exact source-digit preservation via reviver `context.source`, fixed per-branch diagnostic categories. Workerd H019 test FAIL before / PASS after; `npm run check` PASS 61/61; UI PASS 13/13; synthetic smoke PASS; staging dry-run PASS. |
| M2-502 | Diagnose persistent staging OAuth 502 before source edits | DONE | H018 Codex & Antigravity: HEAD fb10c43. Staging diagnostic identified `authorization_code_exchange -> transport_or_invalid_response` caused by Cloudflare Workers runtime rejecting unsupported `redirect: "error"`. Replaced with `redirect: "manual"`, explicitly rejected HTTP 3xx responses with sanitized `redirect_rejected` diagnostic, verified no credentials forwarded or redirects followed, and added `tests/instagram-worker-runtime.test.ts` executing inside Miniflare/workerd runtime. `npm run check` PASS 60/60, UI PASS 13/13, synthetic smoke PASS. Ready for owner deployment and controlled retest. |
| H01 | Initialize shared handoff and synchronize agent instructions | DONE | Three substantive checkpoint files, byte-identical instructions, original drift assertion preserved; H002 npm run check passed: 25 tests plus typecheck/build; initial drift failure retained in history. |
| M2-01 | Reverify provider requirements for live activation | IN_PROGRESS | H004 (Copilot): direct official Business Login page retrieved. Confirms authorize/exchange/long-lived (graph.instagram.com/access_token, ig_exchange_token, 60 days) and refresh (refresh_access_token, ig_refresh_token, token >=24h old, unexpired); code valid 1h single-use; state optional echo; access_denied/user_denied; no PKCE parameters documented. H008 (Antigravity): confirmed no programmatic revoke endpoint exists on graph.instagram.com (DELETE /{user-id}/permissions returns unsupported for Instagram Login; disconnect is initiated in Instagram app settings); verified deauthorize and data-deletion callback specifications (HMAC-SHA256 signed_request with App Secret, D008). Live app-dashboard settings, public HTTPS staging and owner test account remain pending (M2-06). |
| M2-BASE | Existing state, credential, profile and local disconnect foundation | DONE | Code inspected and H002 check passed 25 tests; DONE refers only to this synthetic local foundation, not live M2. |
| UI-KEEP | Preserve Copilot's approved UI | DONE | H013: git diff --quiet HEAD -- apps/web package-lock.json AGENTS.md .github/copilot-instructions.md passed; UI 13/13. Recheck in every future session; original instruction parity validation retained. |
| M2-02 | Bind OAuth attempt to initiating browser and validate callback envelope | DONE | H004 (Copilot) evidence: npm run check PASSED (boundaries, typecheck, 30 tests 0 failed/skipped, Worker dry-run 746.84 KiB, Vite build); node scripts/smoke-synthetic.mjs PASSED; pre-0003 migration row test present in tests/instagram.test.ts. Synthetic only; no route enabled. |
| M2-03 | Wire authenticated HTTPS initiation/callback completion and clean redirect | DONE | H005 (Copilot), design D005, synthetic only. Config-gated start/GET callback/POST completion; sealed SameSite=Strict result cookie; cookies cleared on all outcomes; 303 to fixed clean path. Evidence: tests/instagram-routes.test.ts (full Worker flow on synthetic HTTPS origin: disabled/misconfigured 403/503, member/other-tenant 404, wrong user 400 without consumption, missing/tampered cookies, injected code, replay, denial, loopback 409, no secrets in responses); npm run check 34/34; smoke passed; code-review agent found no significant issues. SPA return handler moved to M2-05. |
| M2-04 | Instagram token lifecycle (long-lived exchange, expiry, single-flight refresh) | DONE | H007 (Copilot), design D006, synthetic only. Migration 0004 (additive + audit rebuild with row copy); adapter longLived/refresh with strict validation; complete() stores only the long-lived token (fail closed); InstagramService.refresh (owner/admin, >=24h, unexpired, D1 lease + version commit) and lifecycle (non-secret). Evidence: tests/instagram-lifecycle.test.ts (5 tests) + migration-preservation test; mutation checks (lease guard, version/lease commit, 24h age) each fail the suite; npm run check 39/39; smoke passed; code-review agent found no significant issues. No route exposes refresh/lifecycle yet (M2-05). |
| M2-04R | Provider-side revocation, deauthorize/data-deletion callbacks, key rotation, scheduled refresh | IN_PROGRESS | Callbacks DONE (synthetic) at H010 per D009; key rotation and scheduled refresh stay NOT_STARTED. Evidence: migration 0005 (provider_user_hash, connected_at, instagram_deletion_requests, audit rebuild with row copy); verifyMetaSignedRequest (HMAC verified before payload decode, exactly one signed_request with unsigned extra fields ignored per Meta reference parser, algorithm, digit-string or exact safe-integer user_id, issued_at -7 d/+5 min); InstagramProviderStore audit-then-delete batch limited to connected_at <= issued_at + 5 min and gated on an atomic per-request replay claim exclusive across both paths; POST /oauth/instagram/deauthorize, POST /oauth/instagram/data-deletion ({url, confirmation_code}, idempotent), GET /oauth/instagram/deletion-status; tests/instagram-provider-callbacks.test.ts (4 tests) plus 7 mutation checks caught; npm run check 43/43; smoke and ui-test 13/13 passed. Live ID equality of callback vs exchange user_id must be confirmed at M2-06. | Split from M2-04 at H007. Official specification verified at H008 (D008): graph.instagram.com lacks a programmatic revocation endpoint (returns unsupported delete request; disconnect occurs via user settings or local credential purge); deauthorize and data-deletion callbacks send POST with HMAC-SHA256 signed_request. Implementation requires signed_request parser, deauthorize handler, and data-deletion response endpoint; scheduled refresh needs a non-user principal design; key rotation needs re-encryption plan. |
| M2-05 | Authorized connection listing/profile/status API and UI panel | DONE | H008 (Antigravity), design D007, synthetic only. Authorized connection listing, status, single-flight refresh, profile read, and disconnect routes in apps/mcp-server/src/instagram-routes.ts and api.ts. Verified owner/admin gate, HTTPS origin requirement, sensitive headers, and zero secret leakage. Studio SPA (apps/web/src/App.tsx) handles disabled/enabled connect button, OAuth /?instagram=return completion, genuine profile display (@username), token lifecycle badges (Connected/Refresh due/Refreshing/Expired), single-flight refresh, and native confirmation dialog disconnect. Mock connections kept strictly separate. Evidence: tests/instagram-routes.test.ts covers listing, status, refresh eligibility, profile read, disconnect, role/tenant isolation, and secret leakage; scripts/ui-test.mjs covers 13 end-to-end studio checks (including dark mode, responsive layout, OAuth return, genuine account display, refresh, and disconnect); npm run check passes 39/39 tests, boundaries, typecheck, builds; smoke-synthetic passed. |
| M2-06 | Same-origin HTTPS staging and controlled real acceptance | BLOCKED | H013: authorized local preparation DONE; live acceptance requires owner approval/configuration. H014: security remediation completed (Windows ACL restricted, staging CSP-Report-Only). H015: staging-only ingress protection and rate limiting implemented per D012 (in-memory sliding window for meta_callback, deletion_status, oauth_flow, api_mcp, health_asset; WAF-in-software for path traversal, control chars, query/header sizes, method constraints). Zero D1 write / KV quota cost under Cloudflare Free plan. No interactive challenges for Meta webhooks. H016 deployed but still reported 502; H017 corrected the code-exchange body to official Meta multipart form, added envelope parsing and stage-safe diagnostics. `npm run check` PASS 58/58, UI 13/13, synthetic smoke and staging dry-run PASS. No live logs, remote changes or deployment in H017. A fresh owner-approved staging retest is still required. |
| M2-07 | M2 acceptance | BLOCKED | All brief criteria including genuine test-account connect/disconnect; synthetic tests alone cannot complete M2. |
| LATER-AI | Opt-in published-post analysis, multilingual critique/generation | NOT_STARTED | Later milestone, separate consent/data policy/permission and quality gates; not part of current features. |

## Checkpoint history

- H001: Inspected brief, dirty tree and code; initial check failed on instruction drift before tests.
  Initialized files and synchronized the protocol. Next: full check, then M2-02.

- H002: Handoff system validated; full check passed 25 tests, strict TypeScript, Worker/Vite builds.
  Codex claimed M2-02. Approved UI remains untouched. Next: browser nonce/callback security increment.

- H003: Browser proof/callback parser/service/D1 implementation saved. Typecheck and 14 focused tests
  passed (0 failures/skips). No UI changes. Next: actual migration-preservation case, full check and smoke.

- H004 (GitHub Copilot): M2-02 closed with full check (30 tests) and synthetic smoke; UI hashes unchanged.
  Official Business Login page retrieved directly (lifecycle facts recorded under M2-01). Claimed M2-03.

- H005 (GitHub Copilot): M2-03 server controller implemented per D005, synthetic only. npm run check passed
  34 tests; smoke passed; UI hashes unchanged. No live enablement. Next: M2-04 credential lifecycle.

- H005 Git checkpoint (GitHub Copilot, 2026-10-22): local commit "feat: checkpoint M1 and M2 Instagram OAuth
  foundation H005" on m1-identity-tenant-isolation, created after npm run check passed 34/34, a secret scan,
  ignore verification and UI-hash checks. Not pushed or merged. Resume M2-04 from this commit.

- H006 (GitHub Copilot): claimed M2-04 on top of commit d4837e2; lifecycle design recorded as D006.
  Create-app docs confirm deauthorize/data-deletion callback URLs exist but no revoke endpoint was verified.

- H007 (GitHub Copilot): M2-04 token lifecycle DONE (synthetic) per D006; follow-ups split into M2-04R.
  npm run check 39/39, smoke passed, UI hashes unchanged, code review clean. Uncommitted, awaiting
  owner approval to commit. Next: M2-05 (UI/API) or M2-04R once official callback spec is retrieved.

- H008 (Antigravity): M2-05 Instagram connection UI and authorized API routes DONE (synthetic) per D007.
  Switched to branch m2-instagram-oauth. Prepared reviewed checkpoint for M2-04. Implemented owner/admin
  routes for connections listing, lifecycle status, single-flight refresh, profile read, and disconnect.
  Wired Studio SPA with return handler, genuine profile display, token lifecycle badges, refresh action,
  and native delete dialog confirmation. npm run check passes 39/39 tests; scripts/ui-test.mjs passes 13/13;
  synthetic smoke passes. Live OAuth remains disabled. Ready for owner review.

- H009 (GitHub Copilot): resumed from 37cd949 on m2-instagram-oauth. Claimed M2-04R callbacks per D009
  (signed_request verification, deauthorize, data deletion, status page). Official data-deletion page and
  Business Login exchange response (user_id is the Instagram app-scoped user ID, a string) rechecked directly.

- H010 (GitHub Copilot): M2-04R deauthorize/data-deletion callbacks implemented per D009, synthetic only
  (migration 0005, signed_request verifier, provider store, three fixed routes, 4 new tests). npm run check
  43/43, smoke and ui-test 13/13 passed; 6 mutation checks caught (incl. replay and cross-path claims added after code review). apps/web untouched. Committed locally
  as f26adac after the H010 review. Next: M2-06 (owner-gated) or M2-04R key rotation design.

- H010 review and commit (GitHub Copilot, 2026-10-23): reverified the official data-deletion and Business
  Login pages. Verifier aligned with Meta's reference parser: unsigned extra fields are ignored, and exact
  numeric user_id values are accepted. Mapping uses the exchange's app-scoped user_id; equality with the
  callback user_id is to be observed at M2-06. Re-ran: npm run check 43/43, smoke passed, ui-test 13/13,
  7 mutation checks caught. Secret scan clean; .env/.dev.vars ignored and untracked; apps/web unchanged.
  Local commit f26adac on m2-instagram-oauth (parent 37cd949). Not pushed, merged or deployed; live OAuth
  disabled.


- H011 (Codex, 2026-10-23): verified clean 9791998/f26adac baseline; npm run check PASS 43/43. Claimed M2-06 local preparation. Official indexed docs distinguish Instagram OAuth credentials; callback secret/ID mapping remains unverified. No remote actions.

- H012 (Codex, 2026-10-23): staging/callback verification increment implemented. Focused tests PASS 9/9;
  typecheck PASS; synthetic staging build/dry-run PASS. Migration 0006 adds two-row non-identifying
  callback observation table. Next: full staging flow, migration rehearsal, owner guide, regression checks.

- H013 (Codex, 2026-10-23): M2-06 local preparation DONE, live portion BLOCKED. Final npm run check
  PASS 49/49, UI PASS 13/13, synthetic modern+legacy MCP smoke PASS, staging build/dry-run PASS,
  isolated local migrations 0001–0006 PASS with no pending migrations. New staging flow proves profile
  ID may differ from exchange ID and proven callback deletion works with OAuth off. Owner guide saved.
  Intermediate new-fixture failures (including 48/49 full run from wrong 201 status expectation) corrected;
  final tests have no failures/skips. No app UI/lockfile/instruction changes or remote operations.
  Next: owner-approved staging/Clerk/Meta setup and live signature/mapping/connection acceptance.
- H013 packaging: staged build re-run PASS after public-variable allowlist prevents secret bindings in
  owner manifests; boundaries, whitespace and preserved UI/lock/instruction checks PASS. No remote actions.

- H014 (Antigravity, 2026-10-23): security remediation increment. Restricted NTFS permissions on
  infra/cloudflare/staging.secrets.json to owner CHAITU\ctany, NT AUTHORITY\SYSTEM, and BUILTIN\Administrators
  with inheritance removed; backed up ACL to work/staging.secrets.acl.bak and work/staging.secrets.acl.xml;
  zero credential exposure. Implemented staging-only Content-Security-Policy-Report-Only header covering
  Clerk dev instances (*.clerk.accounts.dev), Turnstile (challenges.cloudflare.com), Clerk fraud protection
  (*.protect.clerk.com:*), avatar assets (img.clerk.com), inline styles/scripts, and worker blob URLs.
  npm run check PASS 49/49, UI PASS 13/13, synthetic MCP smoke PASS, staging build/dry-run PASS, local migrations PASS.
  Preserved approved UI, uncommitted owner .gitignore, and identical instruction parity. No commit, push,
  deploy, cloud changes or live OAuth enablement. Live acceptance remains BLOCKED awaiting owner cloud approval.

- H015 (Antigravity, 2026-10-23): staging-only ingress protection and abuse defense increment per D012.
  Built hybrid Cloudflare native RATE_LIMITER binding support with in-Worker sliding window rate limiter
  and WAF-like input validator in apps/mcp-server/src/staging-ingress.ts. Explicitly isolate-scoped defense-in-depth;
  does not claim global exact limits. Protected API, MCP, OAuth flow, deletion-status, and Meta callback
  endpoints against flood attacks without interactive challenges (captchas/Turnstile) for automated Meta webhooks.
  Enforced strict method boundaries, path traversal defenses, malformed URI encoding handling (URIError -> 400),
  path segment length bounds (256 chars), query string and header size bounds, and null byte rejection.
  Prevented X-Forwarded-For spoofing by collapsing unverified edge requests into a shared bucket.
  Bounded memory at MAX_RATE_LIMIT_BUCKETS = 1000 with FIFO eviction.
  npm run check PASS 57/57, UI PASS 13/13, synthetic smoke PASS, staging build/dry-run PASS, local migrations PASS.
  Preserved approved UI, uncommitted owner .gitignore, and identical instruction parity. No commit, push,
  deploy, cloud changes or live OAuth enablement. Live acceptance remains BLOCKED awaiting owner cloud approval.

- H016 (Antigravity, 2026-10-23): real Instagram OAuth 502 root cause investigation & fix per D013.
  Investigated 502 Bad Gateway failure during first real staging Instagram connection on POST /api/.../callback.
  Identified root cause: Meta token exchange endpoint (POST api.instagram.com/oauth/access_token) returns only
  access_token and user_id, without a permissions field; previous implementation threw 'Required Instagram permission
  was not granted' when grant.permissions was undefined, which completeInstagramConnection caught and converted
  to 502 without logging. Switched token exchange request body to standard URLSearchParams (application/x-www-form-urlencoded),
  made permissions validation optional (strictly validated when present, not required when absent), and supported
  id fallback in profile(). Added sanitized diagnostic logging (console.error) in routes and adapter without secret exposure.
  Added regression tests in tests/instagram.test.ts reproducing real Meta responses and verifying the fix.
  npm run check PASS 58/58, UI PASS 13/13, synthetic smoke PASS, staging build/dry-run PASS, local migrations PASS.
  Preserved approved UI, uncommitted owner .gitignore, and identical instruction parity. No commit, push,
  deploy, cloud changes or live OAuth enablement. Live acceptance remains BLOCKED awaiting owner cloud deployment.

- H017 (GitHub Copilot, 2026-10-23): local fix and checks DONE; live confirmation BLOCKED. Official Meta
  Business Login docs use `curl -F` multipart for code exchange and document a `data` response envelope;
  H016's switch to URL-encoded form was incompatible with the documented request. Restored multipart,
  added response-envelope and unsafe-ID checks, fixed operation/stage-safe diagnostics, and added adapter
  plus end-to-end callback regressions. OAuth single-use state/browser binding, long-lived exchange,
  ciphertext-only D1 storage and no-replay behavior remain tested. Targeted tests PASS 29/29; final
  `npm run check` PASS 58/58; UI PASS 13/13; synthetic MCP smoke and staging dry-run PASS. Initial test
  mock/header and type/assertion failures were fixed and final checks rerun. No live logs, credentials,
  Cloudflare changes, deployments or callback enabling. Exact retest procedure is in M2_06_OWNER_SETUP.md.

- H018 (Codex & Antigravity, 2026-10-23): Cloudflare Workers fetch runtime incompatibility resolved per D015.
  Live diagnostic on staging identified `authorization_code_exchange -> transport_or_invalid_response`.
  Root cause: `fetch(url, { redirect: "error" })` throws TypeError in Cloudflare Workers runtime (workerd).
  Replaced unsupported `redirect: "error"` with `redirect: "manual"` across all provider requests in MetaInstagramAdapter.
  Explicitly rejected HTTP 3xx status codes and opaqueredirect with sanitized diagnostic `redirect_rejected`.
  Verified redirects never follow or forward credentials. Added `tests/instagram-worker-runtime.test.ts`
  running MetaInstagramAdapter inside Miniflare/workerd runtime testing exchange, long-lived, refresh, profile,
  and 301/302/303/307/308 rejections. Updated lifecycle and adapter test expectations to `redirect === 'manual'`.
  npm run check PASS 60/60, UI PASS 13/13, synthetic smoke PASS. All changes uncommitted; owner deployment pending.

- H019 (GitHub Copilot, 2026-10-23): post-H018 `authorization_code_exchange failed: invalid_response` investigated per D016.
  Narrowed to the `access_token`/`user_id` checks; reproduced numeric 17-digit `user_id` rounding in workerd; fixed with
  exact source-digit preservation and fixed per-branch diagnostic categories. `npm run check` PASS 61/61, UI PASS 13/13,
  synthetic smoke and staging dry-run PASS. No deployment, commit, credentials or real OAuth attempt.

- H020 (GitHub Copilot & Antigravity, 2026-10-23): post-H019 profile 415 fixed per D017 in the web `api()` helper
  (committed in 4230d0b). Mobile UI responsiveness implemented and verified per D018: restructured Instagram connection
  card into `.connection-header` and `.connection-actions`; resolved overlapping badges, buttons, and text; eliminated
  horizontal overflow across 320px, 375px, 390px, and 430px viewports; provided accessible 42px touch targets for
  Refresh/Disconnect. Added Playwright responsive suite to `scripts/ui-test.mjs` verifying bounding box non-overlap in
  both light and dark modes. `npm run check` PASS 61/61, UI PASS 15/15, smoke and staging dry-run PASS. Changes uncommitted.
  No deployment, commit, credential, OAuth, D1 or connection change.
- H021 (Codex, 2026-10-23): M3 implementation brief authored (docs/M3_IMPLEMENTATION_BRIEF.md). Outlined
  phased local M3 roadmap: AI content generation, media library with validation pipeline, exact-digest
  approval, simulated publishing jobs, durable scheduling, and eventual Meta live activation gates.
  Document-only increment; npm run check PASS 61/61.

- H022 (Codex & Antigravity, 2026-10-23): M3-FOUNDATION recovered and completed locally. Additive D1 migration
  0007_m3_mock_jobs.sql (m3_mock_approvals, m3_mock_jobs, m3_mock_audit); M3MockStore with exact SHA-256
  manifest preview binding, atomic deduplicated job enqueueing, single-use approval consumption, and
  simulated dispatch. Enforced strict owner-only role gating, daily rolling budget limit (10 jobs), zero
  fetch calls, and zero access to real Instagram credentials. Added .m3-rehearsal responsive CSS (zero overflow
  on 320px–1440px). npm run check PASS 68/68; UI PASS 16/16; synthetic smoke PASS. All changes uncommitted.

- H023 (Antigravity, 2026-10-24): M3-01 Media Foundation completed and audited. Committed in 41a8963.
  Additive D1 migration 0008_m3_media_foundation.sql, MediaStore, validateJpeg, stripJpegMetadata, computeMediaHash,
  dedicated bounded binary upload route (/media/upload up to 8MB), and responsive MediaLibrary UI.
  npm run check PASS 78/78, UI PASS 17/17, smoke PASS, dry-run PASS.

- H024 (Antigravity, 2026-10-24): Staging media deployment readiness per D022. Added fail-closed staging feature
  gate in apps/mcp-server/src/media-routes.ts blocking upload intents, uploads, and mutations with HTTP 503 when
  running in staging without durable storage (Cloudflare R2). Wired MediaLibrary UI to disable upload button and display
  explicit warning banner. Verified M3 simulation endpoints (/m3/*) remain 403 in staging and UI is omitted. Prepared
  additive remote D1 migration and backup plan for 0007-0008. npm run check PASS 79/79, UI PASS 17/17, smoke PASS,
  staging prepare PASS, staging rehearsal migrations PASS. Local changes uncommitted. Ready for owner deployment review.

## H025 implementation dependency plan (proposed, 2026-10-24)

Historical DONE media rows describe local foundations, not durable/publishing acceptance. H025 code findings qualify earlier limit/security claims. Full acceptance criteria and dependencies: ../H025_ARCHITECTURE_REVIEW.md.

| ID | Task | Status | Dependency / next action |
| --- | --- | --- | --- |
| H025-REVIEW | Owner/Astra design review | NOT_STARTED | Review playbook, R2 and Instagram contracts; record approval before implementation |
| H025-PRE | Limit/validation/preview prerequisites | NOT_STARTED | H025-REVIEW; align 2 MB limits, strict ratio, bounded decoder strategy, real image fixtures |
| H025-A1 | R2 adapter and mock faults | NOT_STARTED | PRE; immutable conditional writes, checksums, tenant boundaries |
| H025-A2 | Upload journal and quotas | NOT_STARTED | A1; migration preservation and crash recovery |
| H025-A3 | References, deletion and reconciliation | NOT_STARTED | A2; deletion/ref races, missing/corrupt state, late writes |
| H025-A4 | Controlled media retrieval | NOT_STARTED | A3; capabilities, expiry, redaction, private bucket |
| H025-B1 | Explicit publishing grant upgrade | IN_PROGRESS | H028-B1 implemented locally but independent review is NO-GO: 9 regressions fail; see H028_B1_SECURITY_REVIEW.md and H028-B1-FIX |
| H025-B2 | Real photo approval/jobs | IN_PROGRESS | B1 accepted; B2 local implementation and 141-test full check complete. Independent B2 QA pending. |
| H025-B3 | Meta effect adapter and recovery | NOT_STARTED | A4+B2; uncertain outcomes cannot blindly republish |
| H025-B4 | Scheduling and maintenance | NOT_STARTED | B3; due-time/lease/revocation tests and scoped principal |
| M3-AI | Local AI generation contracts/mocks | NOT_STARTED | REVIEW; draft-only, budgets, tenant context; no paid activation |
| M3-INTEGRATION | Studio end-to-end local acceptance | NOT_STARTED | A/B/AI; final preview, accessibility, mobile and audit |
| M3-STAGING | Controlled live acceptance | NOT_STARTED | Local acceptance + separate explicit owner approvals |
| M3-CAROUSEL | Carousel capability | NOT_STARTED | Photo acceptance + format-specific design/limits |
| M3-REELS | Reel capability | NOT_STARTED | Photo acceptance + video pipeline/rights/budget design |
| M3-RELEASE | Milestone approval and rollout | NOT_STARTED | Applicable live criteria and review/access gates |

## H026 — authorized H025-A implementation

| ID | Task | Status | Scope |
| --- | --- | --- | --- |
| H026-R2 | Durable storage, migration 0009, fault recovery and local verification | DONE | Completed by Astra & Antigravity. 97 unit tests, 18 UI tests, Miniflare R2 persistence, fault injection, 0009 migration, 2 MB strict bounds, clean smoke & staging dry-run PASS. |

## H028-B1 — Instagram Publishing Authorization Implementation

| ID | Task | Status | Scope |
| --- | --- | --- | --- |
| H028-B1 | Instagram Publishing Authorization & Verified Grant Storage | IN_PROGRESS | Antigravity implementation retained. Independent review supersedes acceptance claim: NO-GO; 108/117 tests pass, 9 new regressions fail. Identity, generation, concurrency, enum, capability and permission-shape corrections required. Original 101-test suite and 19 UI checks pass; no live acceptance. |

## H028-B1 independent review

| ID | Task | Status | Evidence |
| --- | --- | --- | --- |
| H028-B1-REVIEW | Codex independent security and regression review | DONE | NO-GO at c4729fa, 2026-10-24. Report: ../H028_B1_SECURITY_REVIEW.md. Full check 108/117; focused 38/47; nine reproduced failures. UI 19, synthetic smoke, staging dry-run and migration preservation pass. |
| H028-B1-FIX | Correct review findings F1-F6 | IN_PROGRESS | Owner-authorized remediation, 2026-10-24, c4729fa. Preserve approved architecture/basic access and review tests; corrective additive migration, stable generation, namespace-safe identity, conditional outcomes, documented enum and usable capability. No B2/B3 or remote actions. |
| H028-B1-REVERIFY | Independent review after fixes | BLOCKED | H028-B1-FIX; all required checks must complete, migration preservation and concurrency evidence must pass before GO for owner commit review. |
| H028-B2 | Photo approvals, manifests and job queue | IN_PROGRESS | H028-B2-FIX complete after original NO-GO; full check 165/165. Await fresh independent QA and preview-audit clarification; see H028_B2_REMEDIATION.md. B3 remains blocked. |

## H028-B3 owner-authorized development (2026-10-25)

| ID | Task | Status | Evidence |
| --- | --- | --- | --- |
| H028-B3-DEV | Official Instagram Photo Publishing Adapter, Durable Dispatch and Recovery | DONE | Completed by Antigravity taking over from Astra's interruption. Full check 183/183 pass. Focused suite `tests/photo-dispatcher.test.ts` 18/18 pass. UI 19/19 pass. Synthetic smoke pass. Staging prepare pass. Migration 0014 preserves historical tables 0001–0013. Report: `docs/H028_B3_IMPLEMENTATION.md`. |
| H029-QA | Independent security, regression, and failure recovery review for H028-B3 | DONE | Completed by Independent QA Reviewer. 198/198 full test pass, 33/33 focused pass (18 B3 + 15 review tests), 19/19 UI pass, synthetic smoke pass, staging dry-run pass. 15 adversarial scenarios verified. Migration 0014 preserves historical tables 0001–0013. Recommendation: GO for local acceptance. Report: `docs/H029_INDEPENDENT_QA_REPORT.md`. |
## H031-B — owner-authorized implementation (2026-10-26)

| ID | Status | Scope / acceptance |
| --- | --- | --- |
| H031-B | BLOCKED | Capability foundation implemented and verified under owner-authorized C1–C8; trusted JPEG dependency and independent acceptance remain outstanding. Explicit fallback denies real delivery regardless of flags. Report: H031_B_IMPLEMENTATION_REPORT.md. No live/remote/Git actions. |
| H031-B-CAPABILITY | DONE | Local developer evidence: final check 236/236 (22 H031, 33 B3), UI 21/21, integrated Studio 9/9 via IPv6 loopback copy preserving owner demo, smoke/staging dry-run/diff PASS. Additive 0016 preserves historical tables/ciphertext and foreign keys. Does not mean independent or trusted-media acceptance. |
| H031-B-TRUSTED-JPEG | BLOCKED | No vetted Worker decoder/color pipeline installed. Select/pin/license-review and prove real JPEG entropy/profile/sRGB handling, canonical bytes and total CPU/memory bounds. Keep null verifier and publishEligible:false until accepted. Owner attachment explicitly permits this fail-closed dependency outcome. |
| H031-B-INDEPENDENT-QA | NOT_STARTED | Review signed/persisted bindings, scoped owner delegation, final authorization fences, expiry/cancellation/uncertainty, quota races, response-loss policy, GET/HEAD, defaults, migration preservation and platform URL logging. Independent acceptance required before external activation. |
## D2 — Publishing OAuth UI (2026-10-26)

| ID | Status | Scope / acceptance |
| --- | --- | --- |
| D2-PUBLISHING-OAUTH-UI | DONE | Developer completion on b2f22a9: explicit basic/publishing consent, owner upgrade, purpose/actor/workspace return context, shared positive capability display, status/revocation and accurate disconnect UI. Full check 239/239, browser 26/26, standard integrated Studio 9/9, focused 3/3, smoke PASS. See M3_PUBLISHING_OAUTH_UI_REPORT.md. B1/H031/backend/migrations/owner changes preserved; no live or Git actions. |
| D2-INDEPENDENT-QA | NOT_STARTED | Review D2 UI against existing B1 state/purpose/browser-cookie/owner/grant invariants; reproduce negative returns, role/tenant changes, expiry, failed upgrade, revocation and synthetic compatibility. Live HTTPS/Meta configuration acceptance remains separate. No publishing or H031 activation. |

## D3 — Meta photo transport (2026-10-26)

| ID | Status | Scope / acceptance |
| --- | --- | --- |
| D3-PHOTO-TRANSPORT | DONE | Local developer completion on c3449c8: explicit Meta mode, job-bound secure URL/request/lease fences, existing dispatcher recovery, copy-preserving 0017. Final check 259/259; focused D3 20/20; browser 26/26; standard integrated Studio 9/9; smoke, staging dry-run, browser-target bundle and diff PASS. Report: M3_D3_REAL_PHOTO_ADAPTER_REPORT.md. No real network composition, activation, cloud or Git actions. |
| D3-INDEPENDENT-QA | NOT_STARTED | Review new broker, exact immutable request/lease fences, mode/schema isolation, migration preservation, fault recovery, H031 integration and disabled runtime. Confirm official response variants and identity namespace; developer mocks are not live acceptance. |
| D3-LIVE-ACTIVATION | BLOCKED | Trusted JPEG/sRGB, independent H031/D3 security review, live OAuth acceptance and separately approved staging canary are outstanding. realPhotoReadiness always returns disabled; no environment string or synthetic fixture grants acceptance. D4 scheduling/real runtime composition is separate future work. |

## D4 + D5 (2026-10-26)

| ID | Status | Scope / acceptance |
| --- | --- | --- |
| D4-SCHEDULER | DONE | Developer local mock scope on 6cb7fe5: persisted service delegation, bounded scheduled handler, existing leases/recovery and explicit scope denials. Focused 4/4; final check 274/274; integrated future-due Worker journey passes. See M3_D4_SCHEDULER_IMPLEMENTATION_REPORT.md. No deployed Cron/live provider. |
| D5-CAROUSEL | DONE | Developer mock scope: ordered 2-10 JPEG selection/preview/consent, all-image pins and durable child/parent progress. Final check 274/274 (11 D5), browser 26/26, integrated Studio 11/11, migration/crash supplement 2/2, smoke/staging/diff PASS. See M3_D5_CAROUSEL_IMPLEMENTATION_REPORT.md. |
| D4-D5-INDEPENDENT-QA | NOT_STARTED | Reproduce final 274 tests, browser/integrated journey, scoped delegation and all-image fences, trigger ordering/migration preservation, crash uncertainty, rollout/rollback, retry fairness and realistic scheduling throughput. No live provider acceptance is inferred. |
| D4-D5-LIVE-ACTIVATION | BLOCKED | Trusted JPEG/sRGB, H031/D3/D4/D5 security review, OAuth acceptance and explicit owner approval remain required. No deployed Cron configuration or real carousel transport. Review per-child media capability design, budgets and operational reconciliation first. |

## D6 Reels (2026-10-26)

| ID | Status | Scope / acceptance |
| --- | --- | --- |
| D6-REELS | DONE (developer verification) | Implemented on 48320a2: bounded R2-only MP4, explicit unverified metadata, version-3 owner approval, shared mock dispatcher/scheduler, private playback and caption UI. Final focused Reels + D4 scheduler 26/26; R2 durability 17/17; full check 296/296; browser 26/26; integrated Studio 13/13; smoke/staging/diff PASS. See M3_D6_REELS_IMPLEMENTATION_REPORT.md. |
| D6-VERIFY | DONE | 2026-10-27 final verification: populated migration, R2 guard, scheduler restrictions, video pins and zero real Meta calls verified through synthetic tests. No product fix required. |
| D6-INDEPENDENT-QA | NOT_STARTED | Reproduce final checks; inspect parser resource bounds/unverified boundary, 0020 populated preservation, exact approvals, scoped service access, upload/provider uncertainty, pins and mobile journey. Developer evidence is not independent acceptance. |
| D6-LIVE-ACTIVATION | BLOCKED | Trusted video decoder/transcoder and privacy pipeline, separately reviewed video capabilities/ranges, H031 prerequisites, current Instagram Login grant/app/account acceptance, operational budgets and explicit owner approval. No live transport, public R2 or deployed Cron. |

## H1-H5 final engineering hardening (2026-10-27)

| ID | Status | Scope / evidence |
| --- | --- | --- |
| H1-TRUSTED-JPEG | BLOCKED | Local candidate boundary, privacy envelope, durable exact-byte attestation and renewal implemented; full decoding/sRGB/orientation/privacy acceptance requires an audited external implementation. H031 remains fail-closed. See M3_H1_TRUSTED_JPEG_REPORT.md. |
| H2-TRUSTED-VIDEO | BLOCKED | Local isolated protocol, policy/provenance and bounded interruption recovery implemented; full decode/transcode/privacy service absent. Provider remains unaccepted. See M3_H2_TRUSTED_VIDEO_REPORT.md. |
| H1-H2-LOCAL-FOUNDATION | DONE | Authorized fallback scope: 16/16 focused verification tests, including private R2 integrity, rollback/response loss, renewal, privacy envelope and unavailable-provider denial. Positive decoder evidence is synthetic, never real processing acceptance. |
| H3-SECURE-DELIVERY | DONE | Local foundation only: exact photo/carousel/Reel capabilities, bounded ranges, durable budgets and all authorization gates. All 20 verified-delivery tests pass in final 332-test check. Runtime cloud composition and real Meta retrieval remain blocked. |
| H4-INTEGRATION | DONE | Developer scope: final check 332/332, browser 26/26, integrated Studio 13/13, focused combined 61/61, renewal 16/16, smoke/staging/diff PASS. Populated 0021/0022 preservation passes. Initial failures documented in H4; independent QA remains separate. |
| H5-OPERATIONS | DONE | Local safeguards and runbook: persistent fairness/backoff, bounded stale-run reconciliation, owner diagnostics/maintenance; focused/full tests pass. Cloud resource/cost/alerting acceptance and configuration remain blocked. |
| H-HARDENING-INDEPENDENT-QA | NOT_STARTED | Fresh independent review of evidence semantics, all new gates/migrations/lease races, capability binding/ranges and operational budgets; reproduce final developer checks. See M3_HARDENING_FINAL_HANDOFF.md. |
| H-HARDENING-LIVE-ACTIVATION | BLOCKED | Trusted JPEG/video services, accepted runtime composition, current Meta/account fetch acceptance, URL-log protection, capacity/cost limits, independent QA and explicit owner configuration/activation approval. No remote/Git actions authorized. |

Architecture decision: docs/M3_HARDENING_ARCHITECTURE.md. Actual HEAD/upstream f9bb891; owner files preserved.

## Staging private photo uploads readiness (2026-10-27)

| ID | Status | Acceptance / evidence |
|---|---|---|
| STAGING-UPLOAD-READINESS | DONE (developer) | Root cause confirmed (absent `MEDIA_UPLOADS_ENABLED` plus unconditional build prohibition). Fixed staging quota leak for expired unconsumed intents; video uploader hidden unless server advertises it; owner-only build gate. Focused 34/34, `npm run check` 337/337, UI 26/26, Studio 13/13, smoke, staging dry-run and diff check PASS. Report: docs/M3_STAGING_PRIVATE_UPLOAD_READINESS.md |
| STAGING-UPLOAD-ACTIVATION | DONE (owner-reported) | Owner committed `4e613c1`, enabled `MEDIA_UPLOADS_ENABLED` in owner config, deployed, and reports private JPEG upload works in staging. Not independently verified by the agent. No egress, publishing, video or Cron. |

## H1 trusted JPEG readiness (2026-10-27)

| ID | Status | Acceptance / evidence |
|---|---|---|
| H1-R2-CONTENT-TYPE | DONE (developer) | New uploads store allowlisted server-derived `image/jpeg`/`video/mp4`; hostile or absent types fall back to octet-stream; existing objects and idempotent retries unchanged. Miniflare R2 tests in tests/h1-trusted-jpeg.test.ts. |
| H1-STRIP-HARDENING | DONE (developer); independent QA pending | Reproduced metadata surviving between progressive scans/appended data/JFIF thumbnail; whole-stream allowlist stripping, fail-closed markers, 400 on rejection. `npm run check` 341/341, UI 26/26, Studio 13/13, smoke, staging dry-run, diff check PASS. Report: docs/M3_H1_TRUSTED_JPEG_READINESS.md |
| H1-TRUSTED-PROCESSOR | BLOCKED (owner decision) | Needs owner-approved architecture (isolated pinned decoder via service binding and/or Images binding + independent verifier), dependency provenance/licence review, plan/billing. Acceptance: real decode, sRGB and orientation evidence under `jpeg-srgb-private-v1`, independent QA. |
## M3-F6 — 2026-10-28 — F6-LOCAL-01

IN_PROGRESS. Owner brief authorizes local raw-source persistence, authenticated normalization, new private asset/evidence integration, failure testing and cost analysis. Reuse MediaStore intents/quota/object journal and storage adapter; additive processing journal only. No runtime route or trusted-provider activation. Container execution blocked: Docker/Podman unavailable. No remote changes, commits or M4 work authorized.

## M3-F6 — F6-LOCAL-02 — 2026-11-01

M3-F6-LOCAL DONE (developer): authenticated local native service, raw/new private R2 object journal, immutable D1 evidence, existing-asset authorization and derivative photo preview. Acceptance: full 354/354, UI 26/26, Studio 13/13, processor 11/11, service 6/6, real HTTP integration 1/1, Chromium 6/6, smoke/staging dry-run/diff PASS. Report: M3_F6_TRUSTED_PROCESSOR_IMPLEMENTATION_REPORT.md. Pillow 13.0.0 and libjpeg-turbo 3.2.0 run in a local venv with verified hashes; global runtime preserved.

M3-F6-INDEPENDENT-QA NOT_STARTED: review new code/migration/runtime with report evidence. M3-F6-CONTAINER BLOCKED: no Docker/Podman; Linux confinement, broker/codec separation, image SBOM and executed artifact acceptance required. M3-F6-CLOUD BLOCKED: owner host/budget/identity choice, shared durable replay, configuration and separate remote authorizations. M3-F6-RETENTION NOT_STARTED: safe quiescence-based raw-quota release; current discard holds quota conservatively. M3-F6 overall PARTIAL under original container acceptance. Deployment/first photo NO-GO; no M4, commit, deployment or remote mutation.

## F7-LOCAL-01 � 2026-11-01
M3-F7 IN_PROGRESS: local isolation/auth/shared replay/recovery hardening under owner brief. Design: ../M3_F7_IMPLEMENTATION_DESIGN.md. Container execution BLOCKED: Docker/Podman absent. Required checks pending. No remote changes.

F7-LOCAL-02: M3-F7 IN_PROGRESS. Shared replay focused tests 2/2 PASS; typecheck PASS. Authorization tests in work/m3-f7/authorization.log. Next: integrate authorization/replay into broker, isolated decoder harness, WIF transport and quiescence recovery, then required full checks.

## F7-LOCAL-03 - 2026-11-01
M3-F7 IN_PROGRESS: takeover verified bf651a6; preserved prior edits. Existing authorization/replay 3/3 PASS; diff PASS. Claiming broker integration, adversarial tests, inactive cloud transport, isolated decoder harness and recovery. Docker/Podman unavailable; Linux execution BLOCKED. No remote actions.

## F9-PREP-01 - 2026-11-01
M3-F9-PREP IN_PROGRESS under owner preparation-only instruction. Preserve F7. Claiming inert configuration, offline migration preflight and activation runbook. F8 QA deferred by owner; F7 infrastructure blockers unchanged. No remote actions.

## F9A-LOCAL-01 - 2026-11-02
M3-F9A local integration DONE (developer verification) on e827654: explicit staging client, Google ID-token verification, bounded Cloud Run HTTP gateway, shared D1 authorization/replay RPC, and post-decode authorization/cancellation fence. Focused 7/7; `npm run check` 377/377; UI 26/26; Studio 13/13; synthetic smoke, staging dry-run and diff check PASS. Report: `docs/M3_F9A_CLOUD_PROCESSOR_INTEGRATION_REPORT.md`. No main route/decoder activation; no external issuer, real IAM/WIF or Linux execution claimed.

| ID | Status | Acceptance / evidence |
|---|---|---|
| M3-F9A-LOCAL-INTEGRATION | DONE (developer) | Seven focused F9A tests and full 377-test check pass; UI 26/26, Studio 13/13, synthetic smoke, staging dry-run and diff check pass. Synthetic integration verifies pre/post-decode authority and revocation. |
| M3-F9A-OIDC-IAM | BLOCKED | Owner-selected external OIDC issuer/subject token, WIF trust mapping, least-privilege service-account impersonation, Cloud Run audience/invoker/ingress and real end-to-end acceptance are not configured or tested. |
| M3-F9A-LINUX-ISOLATION | BLOCKED | No reviewed immutable Linux broker image, accepted decoder adapter, executed container probes, effective sandbox evidence, SBOM or independent F8 acceptance. |
| M3-F9A-ACTIVATION | BLOCKED | Cloud resources, billing, secrets, remote migrations and deployment require separate owner approval; F7/F8 prerequisites and all-writer barrier remain unresolved. |

## F9A-IDP-01 - 2026-11-02

| ID | Status | Acceptance / evidence |
|---|---|---|
| M3-F9A-IDP-DECISION | DONE (proposed; owner approval pending) | `docs/M3_F9A_IDENTITY_ARCHITECTURE_DECISION.md`, D058. Options A–F compared against official Google/Cloudflare docs; review-only, no tests applicable. |
| M3-F9A-ISSUER-IMPL | NOT_STARTED | Depends on D058 approval. Route-less issuer Worker + `SubjectTokenIssuer` service-binding adapter + tests; Cloud Run template ingress `all` and OpenID-token-creator binding corrections; authority staging route. |
| M3-F9A-IDP-ACCEPTANCE | BLOCKED | Depends on implementation and per-action owner approvals. Acceptance AC1–AC13 in the decision report with observed staging evidence. |

## F9B-LOCAL-01 - 2026-11-02
M3-F9B IN_PROGRESS on d5b3576 under owner assignment (local implementation only). Claiming route-less ES256 issuer Worker, rotation tooling, issuer client integration, F1–F6 corrections, staging authority origin configuration, security tests and the Google Cloud owner checklist. No deployment, IAM, secret creation, remote migration, billing or publishing activation.

## F9B-LOCAL-02 - 2026-11-02

| ID | Status | Acceptance / evidence |
|---|---|---|
| M3-F9B-ISSUER | DONE (developer) | Route-less ES256 issuer (fixed claims, 300 s, ≤2-key rotation, fail-closed config, internal-request-only, rate limit), key tooling, workerd service-binding execution. 14 focused tests. |
| M3-F9B-INTEGRATION | DONE (developer) | `stagingProcessorClientWithIssuer`, F4 audience enforcement, F6 grant/channel key split, F5 exact-origin authority, F2 redaction counter, F1 ingress `all`, F3 runbook role. Full check 391/391; UI 26/26; Studio 13/13; smoke, staging dry-run, preflight 5/5, diff PASS. Report: `docs/M3_F9B_STAGING_IDENTITY_RUNBOOK.md`. |
| M3-F9B-MAIN-WORKER-WIRING | NOT_STARTED | Main staging Worker service binding and disabled-flag composition need a separate reviewed change and approval. |
| M3-F9B-CLOUD-ACCEPTANCE | BLOCKED | Owner-executed checklist (runbook Section 6) and AC1–AC13 with observed evidence; F7 Linux isolation and accepted decoder adapter. |
| M3-F9B-INDEPENDENT-QA | BLOCKED | F8 independent review of F7/F9A/F9B not performed; required before any activation. |

## F9C-LOCAL-01 — 2026-11-02 — Codex
M3-F9C IN_PROGRESS: reuse F9B composition in main staging API, disabled by default; retain quota without all-writer proof. Owner F9C instruction authorizes local wiring and tests; no remote actions. Baseline 34cb11a.

## F9D-PREP-01 — 2026-11-02 — Codex
IN_PROGRESS: offline owner command catalog, canary/evidence protocol, rollback and migration preflight. Preserve F9C and owner work; no remote actions.


### M3-F9E — 2026-11-02 — Codex — IN_PROGRESS

Claimed local diagnostic export, controlled negative probes, approved authority hostname reconciliation, Linux artifact/isolation investigation and conservative all-writer quiescence review. No remote actions authorized. Checkpoint M3-F9E-2026-11-02; verification pending.


## F9E-LOCAL-01 — 2026-11-02 — Codex — local remediation; activation BLOCKED

M3-F9E local gateway operator aggregate diagnostics (default off), controlled test/operator negative probes, and exact approved authority hostname implemented. Tests prove exact signed-grant replay rejection, identity/time negatives, scoped outages and during-decode revocation/cancel through local composition. Source/templates use https://processor-authority.webc-staging.aiwebc.in. Private owner config/previous changes preserved. No deployment, IAM/secret/billing/remote migration/activation/egress/publishing/Cron/Git action.

Focused processor 18/18 and late-writer 2/2 PASS; typecheck PASS; pinned Windows Python 20/20 PASS; F7 local transport/adversarial 4/4 PASS; offline prep 11/11 PASS; UI27/27; Studio13/13; smoke/staging dry-run PASS. Full npm check still running; final result pending. Artifact/probe syntax PASS, no Linux execution.

Linux BLOCKED (no Docker/Podman; WSL not installed). Verified offline decoder context/license hashes prepared in work/m3-f9e; image digest=null/full SBOM pending; no accepted decoder adapter. All-writer barrier BLOCKED: reproduced late raw/output arrivals after cancel/expiry; completion fenced, quota retained, no automatic original deletion. F8 QA deferred/unaccepted; real cloud AC1–AC13 NOT RUN. NO-GO real staging canary. See ../M3_F9E_CANARY_AND_ISOLATION_REPORT.md. Next: collect full check, finalize ledger, then independent Linux/F8/owner-cloud review; never waive writer proof for quota.


## F9E-LOCAL-01 — 2026-11-02 — Codex — local remediation; activation BLOCKED

M3-F9E local operator aggregate diagnostics (default off), controlled test/operator negative probes and approved exact authority hostname implemented. Source/templates use https://processor-authority.webc-staging.aiwebc.in. Owner/private config and earlier work preserved. No remote deployment/IAM/secrets/migrations/activation/egress/publishing/Cron/commit/push.

Fresh focused processor18/18, late-writer2/2, Python20/20, F7 local transport/adversarial4/4, offline prep11/11 PASS; typecheck PASS; UI27/27, Studio13/13, smoke/staging dry-run PASS. Artifact/probe syntax PASS; Linux NOT RUN. Full npm check running, final result pending.

Linux BLOCKED (Docker/Podman absent; WSL not installed), accepted image digest/full SBOM/adapter absent. Verified offline context prepared. All-writer proof BLOCKED: late raw/output writes after cancellation/expiry reproduced; completion fenced and raw quota held. F8 QA deferred/unaccepted; cloud AC1–AC13 NOT RUN. NO-GO real staging canary. Report: ../M3_F9E_CANARY_AND_ISOLATION_REPORT.md. Next collect full check and finalize ledger, then independent Linux/F8/owner-cloud acceptance without waiving writer proof.


## F9E-LOCAL-01 FINAL — 2026-11-02 — Codex

**M3-F9E overall BLOCKED; local A/B/C DONE with developer verification.** Fresh full npm run check400/400 PASS, exit0, zero failures/skips/cancellations; boundaries/typecheck/Worker/Vite builds PASS. Initial full run399/400 had one stale invalid-hostname template assertion; corrected exact-approved-host assertion, focused issuer10/10 PASS, then full rerun400/400 PASS. UI27/27; Studio13/13; smoke/staging dry-run; offline prep11/11; focused processor18/18; late-writer2/2; pinned Windows Python20/20; F7 local transport/adversarial4/4; runbook2/2/Python syntax/diff checks PASS. Logs work/m3-f9e; report ../M3_F9E_CANARY_AND_ISOLATION_REPORT.md.

Ready for owner configuration review: default-off operator aggregates, reusable controlled negative harness, exact approved staging authority pin, verified offline build context and continuation commands. Linux isolation/image digest/full SBOM/accepted adapter BLOCKED (no Docker/Podman/Linux); all-writer durable proof BLOCKED (quota held); independent F8 QA deferred/unaccepted; cloud AC1–AC13 NOT RUN. **NO-GO real staging canary.** No deployment/IAM/secrets/remote migration/billing/activation/egress/publishing/Cron/commit/push. Owner and earlier work preserved; branch/HEAD unchanged.

Next: execute exact reviewed artifact on owner-provided Linux runtime and collect confinement/corpus/termination/SBOM/licenses; resolve durable all-writer barrier or retain quota; obtain independent F8; separately authorize real cloud acceptance. Do not replace accepted-decoder placeholder or release uncertain quota on developer tests.


## F9F-LOCAL-01 - 2026-11-02 - Codex - IN_PROGRESS

Claimed M3-F9F: execute pinned Linux decoder isolation and artifact inventory, investigate existing writer barrier, run required regressions and produce acceptance handoff. Local only; owner files and secrets preserved. Baseline branch m3-ai-content-studio, HEAD 1d094bdb2570a800271b778273566f88b8fcb31c.


## F9F-LOCAL-01 - 2026-11-02 - Codex - IN_PROGRESS verification

Actual pinned offline Docker Linux build/probes PASS. OCI index6400c16af1ac290fbd99c21e81c6d20fea33ace336fe15a7a8732be289b20e8d; Linux manifest a2f987fbc1fb85b0b5ba234f7ffe6daba4a43728d9ab971a499eb9d42326149b. All15 saved OCI blobs verified; Linux17/17 groups (reference13 included) PASS, observed child timeout/cancel and zero surviving containers. SPDX2.3/217 package records,107 notice files collected;40 missing/NOASSERTION declared licenses need independent review. Actual local R2 delayed-put test proves quota must remain held; durable all-writer barrier BLOCKED. Deployment-specific decoder adapter remains absent/BLOCKED. GO independent F8 review of local artifact; NO-GO staging activation. Full npm check running; focused recovery18/18, F7 local5/5, UI27/27/Studio13/13/smoke/staging dry-run PASS. No remote/Git actions; owner files preserved. Report ../M3_F9F_LINUX_AND_RECOVERY_ACCEPTANCE_REPORT.md.


## F9F-LOCAL-01 FINAL - 2026-11-02 - Codex

Local Linux evidence DONE; overall recovery/hosting acceptance BLOCKED. Fresh npm check401/401 PASS, exit0, zero failures/skips/cancellations, boundaries/typecheck/Worker/Vite builds PASS. UI27/27; Studio13/13; smoke/staging dry-run; recovery-focused18/18; F7 local broker/transport/adversarial5/5; offline prep11/11; runbook/Python syntax/diff PASS. Linux17/17 groups including reference13 PASS, actual JPEG corpus, acknowledged live-child timeout/explicit parent-child cancellation, zero survivors.

OCI index6400c16af1ac290fbd99c21e81c6d20fea33ace336fe15a7a8732be289b20e8d; Linux manifest a2f987fbc1fb85b0b5ba234f7ffe6daba4a43728d9ab971a499eb9d42326149b; config5b74362b4b640add3ba85a9a470a2e654651c75ecdbd9a422d24f9868856deac. All15 saved OCI blobs verified. SPDX2.3/217 records,107 notice files;40 unspecified declared licenses and independent native/CVE/license review pending. Evidence manifest work/m3-f9f/evidence-manifest.json.

GO independent F8 review of exact local artifact; NO-GO staging activation. All-writer proof BLOCKED (actual R2 delayed put after timeout/cancel/restart demonstrated; quota held, no automatic original deletion). Hosting-specific isolated decoder adapter remains absent/BLOCKED. F8 and real cloud AC1-AC13 NOT ACCEPTED/NOT RUN. Supersedes only the prior unavailable-Linux-runtime blocker. No cloud deployment/IAM/secrets/migrations/activation/egress/publishing/Cron/commit/push/M4. Owner files/private config/secrets preserved; branch/HEAD unchanged from baseline.

Report ../M3_F9F_LINUX_AND_RECOVERY_ACCEPTANCE_REPORT.md has complete changed-file inventory, image identities, evidence hashes, exact counts and owner prerequisites. Next independent artifact/SBOM review; owner/Astra resolves hosting and durable writer-proof decision; separately authorize real cloud configuration/acceptance after gates. Broader completion target remains BLOCKED.


## F10-LOCAL-01 - 2026-11-02 - Codex - BLOCKED

Owner conditional architecture approval authorizes local separate Cloud Run decoder service/remote-only gateway adapter/templates/tests and supply-chain review. Implementation acceptance is separate. Preserve disabled defaults, offline decoder public-key verification, no privileged parser capabilities, existing recovery/quota gates. No remote deployment/IAM/secrets/migrations/images/publishing/Git actions.

Local implementation and verification are complete: final pinned gateway/decoder images rebuilt offline; focused F9/F10 tests22/22, decoder container12/12, gateway container2/2, full npm check411/411, boundaries/typecheck/build and diff checks pass. The local Cloud Run template uses valid disabled public config and adds no decoder secret binding. `libXau` upstream COPYING notice is included in the decoder image.

Task remains BLOCKED for release/activation acceptance: Docker Scout CVE scan requires authentication and was not run; final image SBOMs retain 38 decoder and 29 gateway unresolved component-license records, and libXau binary provenance remains unverified. Cloud Run isolation/IAM/egress and DC1-DC13/AC1-AC13 are not tested. F9F all-writer barrier also remains BLOCKED. Evidence and exact IDs are in ../M3_F10_ISOLATED_CLOUD_RUN_DECODER_REPORT.md and ignored work/m3-f10/. Next: authorized current-database image CVE scan and independent license/provenance review; separately approve and perform Cloud Run acceptance only after all gates.


## F11-PREP-01 - 2026-11-02 - Codex - IN_PROGRESS

Claimed local deployment preparation and read-only verification; baseline8aa262dd97e71fb88e35249c6d5941afa45b6869. Existing resources owner-reported, no gcloud on PATH/common install paths; no remote facts verified. Preserve owner files/private Wrangler/secrets. No resource/IAM/deployment/upload/activation/migration/billing/Git change. Independent F10 QA deferred by owner, not waived.


## F11-PREP-01 FINAL - 2026-11-02 - Codex - DONE (preparation only)

Closes preceding IN_PROGRESS claim. Disabled staging gateway/decoder JSON configs, offline release validator, 18-step print-only read-only inventory, all migration/CVE/license/AC1-AC13/DC1-DC13/cost/rollback/approval procedures and complete changed-file inventory delivered in [F11 readiness report](../M3_F11_CONTROLLED_STAGING_DEPLOYMENT_READINESS.md). F10 undeclared mount corrected, no runtime redesign.

Verified npm check411/411 exit0; UI27/27; Studio13/13; focused23/23 including writer race; migration/recovery/replay5/5; offline prep16/16; decoder12/12; gateway2/2; F9F Linux17/reference13; smoke/staging local dry-run/syntax/diff PASS. Found stale old F10 image exports, preserved them and exported exact final cached images into F11 evidence; roots/all13+18 referenced blobs and SPDX bindings verified.

Preparation DONE is not release acceptance. READY owner review; CONDITIONAL GO independent local artifact review; NO-GO deployment now/activation. Current CVE/license/libXau, independent F10/F8 QA (deferred NOT waived), deployed isolation/F2/AC/DC and durable all-writer proof remain open. Quota/originals retained. Cloud resources owner-reported only (no configured gcloud found); no cloud call/mutation, upload, secret, migration, billing, activation, egress/publishing/Cron/Meta/M4/commit/push. Owner files/private configuration preserved. Await owner review; future controlled test-deployment and activation approvals separate.


## F12-PREP-01 - 2026-11-02 - Codex - IN_PROGRESS

Claimed controlled staging deployment runbook preparation only. Preserve all F11 and owner changes at baseline8aa262dd97e71fb88e35249c6d5941afa45b6869. No upload/deploy/IAM/DNS/Cloudflare/secret/billing/remote migration/activation/Git changes. Narrow staging blockers and defer comprehensive supply-chain/production hardening per owner F12; no isolation waiver.


## F12-PREP-01 FINAL - 2026-11-02 - Codex - DONE (preparation only)

Closes F12 IN_PROGRESS. Deliverable [F12 staging runbook](../M3_F12_STAGING_DEPLOYMENT_RUNBOOK.md), new public null-input template, disabled local renderer and four preparation regressions. Exact later owner upload/deployment/digest verification/rollback commands and minimal eight-check fixture plan complete; public references remain intentionally unfilled rather than invented. Renderer rejects activation/secret fields, wrong/mutable image digests, shared identities, stale key metadata, invalid origin/version values; emits disabled configs only and refuses output overwrite.

Fresh evidence: npm check411/411 exit0, boundaries/typecheck/build PASS; prep20/20, focused23/23, decoder12/12, gateway2/2, JS/7 PowerShell blocks/local JSON rendering/diff PASS. Cached final images independently match F10 identities/architecture/USER. Logs work/m3-f12/. No new UI/Studio/full Linux suite run claimed.

GO local preparation review, CONDITIONAL GO disabled scaffold after existing roleless decoder identity/network/secret/config/SDK/permission prerequisites and explicit owner upload/deploy approval; NO-GO current execution/processing canary. Comprehensive supply-chain and production hardening deferred for this disabled scope per F12; independent QA not waived. Actual cloud auth/F2/isolation, shared data prerequisites and retained-quota recovery boundary still gate processing. No remote action, secret access/change, upload/deploy/activation/provider/Meta/Git change. Owner/F11 changes preserved. Stop at owner review boundary.


## F12B-BOOTSTRAP-01 - 2026-11-04 - Codex - IN_PROGRESS

Claimed local two-phase first-deployment configuration bootstrap fix. Preserve existing F11/F12 and owner changes. Validate public config with actual runtime schema; require pinned config reference and exact public-payload comparison before disabled manifests. No secret/key access or creation, cloud operation, activation, commit or push.


## F12B-BOOTSTRAP-01 FINAL - 2026-11-04 - Codex - DONE (local implementation/preparation)

Closes preceding F12B IN_PROGRESS claim. Fixed first-deployment circular dependency: --prepare-config generates only disabled public gateway config and hash bindings with gatewayConfigVersion=null; actual gateway/decoder schema and original expiry validated. --prepare-disabled requires separate manifest inputs, exact pinned ENABLED staging secret metadata and matching owner-downloaded public bytes before emitting immutable disabled manifests. Public-input/expiry drift and overwrite rejected; key material never required/read by renderer. Real raw32-byte channel mount/access and cloud state remain unverified. remoteVerified=false and activationReady=false.

Changed: scripts/prepare-cloud-run-staging.mjs; tests/cloud-run-staging-preparation.test.mjs; docs/M3_F12_STAGING_DEPLOYMENT_RUNBOOK.md; docs/agent-handoff/CURRENT_STATE.md, TASK_TRACKER.md, DECISIONS.md. Runbook6A-6D has exact later owner create-version1, public-byte verification and manifest commands; existing secret/uncertain upload or post-review digest drift stops without automatic add/retry/overwrite. Creation and deployment approvals remain separate. Preserved all owner/F11 changes, .gitignore, .vscode, private configuration, immutable images and original key lifecycle. No application/image/dependency change.

Fresh verification: npm run check PASS exit0 (411/411, zero failures/cancellations/skips; boundaries/typecheck/Worker dry-run/web build PASS). Preparation25/25 PASS, including nine F12/F12B cases and sixteen existing prep regressions. JS syntax/offline default/F11 preflight PASS; all11 PowerShell blocks parsed, git diff --check and untracked touched-source whitespace checks PASS. Logs work/m3-f12b/. No new container/Linux/UI or real-cloud acceptance run claimed. No owner/cloud key or secret creation/access, infrastructure change, upload/deployment, remote migration, activation, egress/publishing/Cron, commit or push. Existing synthetic cryptographic tests only; no owner key material inspected.

GO local preparation; NO-GO cloud execution under this task. After filling verified public inputs in work/m3-f12/owner-inputs.json with gatewayConfigVersion=null, next owner command: node --experimental-strip-types scripts/prepare-cloud-run-staging.mjs --prepare-config. Then stop for review and separate config-upload approval (runbook6B); cloud access/startup/IAM/isolation/F2/QA and retained-quota writer gates remain unchanged. [F12 runbook](../M3_F12_STAGING_DEPLOYMENT_RUNBOOK.md), sections6/11. Branch m3-ai-content-studio, HEAD8aa262dd97e71fb88e35249c6d5941afa45b6869 unchanged.


## F12C-NETWORK-01 - 2026-11-04 - Codex - IN_PROGRESS

Claimed minimal network-interface tags array correction following owner-reported Google dry-run rejection. Preserve owner inputs/evidence/output byte-for-byte; use a new exclusive review directory for regeneration. No cloud validation/mutation/deployment, key/secret/IAM change, activation, commit or push.


## F12C-NETWORK-01 FINAL - 2026-11-04 - Codex - DONE (local fix and regeneration)

Closes F12C IN_PROGRESS. Both generated network-interface annotations now encode tags as string arrays. Corrected renderer, preflight expectation, two staging JSON templates and two related YAML templates. --review-id is a restricted path-free phase-two output label; all original config/reference/hash/expiry checks and exclusive directory/file writes remain. No default output overwrite, cleanup or revision/input identity changes.

Actual regenerated owner files: work/m3-f12/owner-review-f12c-01/{gateway,decoder,gateway-config-required,decoder-config,summary}.json. Both manifests differ from rejected originals only in tag representation; configuration/decoder/summary bytes identical. All11 existing public inputs/evidence/artifacts SHA256-unchanged at final verification; original key expiry still >10min. No phase-one rerun, new secret version or config upload needed. Old rejected artifacts preserved.

Exact changed-file inventory (12): scripts/prepare-cloud-run-staging.mjs; scripts/processor-release-preflight.mjs; infra/processor/staging/gateway.service.example.json; infra/processor/staging/decoder.service.example.json; infra/processor/cloud-run.activation.example.yaml; infra/processor/cloud-run.decoder.example.yaml; tests/cloud-run-staging-preparation.test.mjs; tests/processor-release-preflight.test.mjs; docs/M3_F12_STAGING_DEPLOYMENT_RUNBOOK.md; docs/agent-handoff/CURRENT_STATE.md; TASK_TRACKER.md; DECISIONS.md. Preserved all pre-existing owner/F11/F12 changes including .gitignore/.vscode/private configuration. No application/image/dependency update.

Fresh checks: npm run check PASS exit0,411/411 tests (zero failures/cancellations/skips), boundaries/typecheck/Worker dry-run/web build PASS; focused preparation28/28 PASS; all13 PowerShell blocks parsed; JS syntax/offline F11 preflight/diff/untracked whitespace checks PASS. Actual preservation comparison11/11 PASS. Logs work/m3-f12c/. No new container/Linux/UI or real-cloud acceptance run claimed. HEAD8aa262dd97e71fb88e35249c6d5941afa45b6869 unchanged on m3-ai-content-studio; no commit/push.

GO owner Google dry-run of corrected disabled files, with existing prerequisites still valid. Next: section12 owner-only decoder and gateway gcloud run services replace --dry-run commands against owner-review-f12c-01. For another local render use --prepare-disabled --review-id f12c-02 (or another fresh unused label); never delete/overwrite prior artifacts. Remaining blocker: corrected real-cloud acceptance NOT RUN here; prior IAM/startup/auth/F2/isolation/independent-QA/retained-quota writer gates remain unchanged for later execution/activation. No cloud mutation/deployment/IAM/secret/billing/DNS change, processing/egress/publishing/Cron activation. [F12 runbook](../M3_F12_STAGING_DEPLOYMENT_RUNBOOK.md), section12, contains complete inventory/procedure/evidence and approval boundaries.


## M3-FINAL-01 - 2026-11-04 - Codex - IN_PROGRESS

Claimed final repository audit, exact-origin disabled preparation, focused integration fixes and fresh local verification. Preserve all owner inputs/evidence and immutable images. No remote changes or activation; real-cloud, Meta and independent QA acceptance remain separate.


## M3-FINAL-01 - 2026-11-04 - Codex - IN_PROGRESS verification

Exact-origin normal and aggregate-diagnostics-only public config reviews prepared exclusively under work/m3-final; original35 owner files SHA256 unchanged. Loopback non-media WIF probe and no-overwrite container evidence paths implemented. Local UI27/Studio13, F10 decoder12/gateway2, F9F Linux17/reference13, smoke/staging dry-run pass. Full npm check still running; no final count claimed. Real Cloud Run metadata/native isolation, all-writer durable proof and trusted-provider/live photo route composition remain blocked on reviewed decisions. No remote mutation or activation. See M3_FINAL_STAGING_ACTIVATION_AND_PUBLISHING_RUNBOOK.md and draft completion report.


## M3-FINAL-01 FINAL - 2026-11-04 - Codex

Local preparation/verification deliverables: DONE. Overall M3/live acceptance: BLOCKED (not complete). Closes IN_PROGRESS execution; no active test process remains. Delivered the16-checkpoint M3_FINAL_STAGING_ACTIVATION_AND_PUBLISHING_RUNBOOK.md and M3_FINAL_DEVELOPMENT_COMPLETION_REPORT.md, exact-origin normal/aggregate-diagnostics-only public reviews, bounded loopback non-media WIF probe, focused regressions and preserved historical container evidence.

Acceptance evidence: npm check414/414 exit0 with boundaries/typecheck/build; final preparation21/21; initial focused28/28; migration preflight5/5; UI27/Studio13; decoder12/gateway2; Linux17/reference13; smoke/staging/auth-probe local dry-runs;12 PowerShell blocks; diff/whitespace;35/35 owner files preserved. Exact images retained. No simulated result promoted to cloud/Meta acceptance.

Remaining dependencies: actual WIF/F2 and internal-hop acceptance; native-child metadata/network confinement on Cloud Run (owner/F8 decision if current host cannot satisfy it); durable all-writer admission/fencing/provider reconciliation (retain quota meanwhile); independent accepted-media contract and reviewed live staging photo route/dispatcher composition; Meta app/account/OAuth/delivery and one approved photo; independent final review. Flags/secret configuration alone cannot close these code/trust gates. All requested safe local work is handed off without weakening those controls. No M3 completion or M4 authorization claimed.

Owner next: runbook1/2 read-only inventory,3 existing diagnostic public-config review; upload and disabled deployment approvals remain separate. Preserve v1/all owner evidence; no force/overwrite, key expiry extension, remote mutation or commit/push authorized by this task.
