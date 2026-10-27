# D6 — private Reels ingestion and local mock publishing

Date: 2026-10-26, Asia/Calcutta. Developer: Codex. Baseline inspected: `48320a22539afe785dc8c704e7e2c585fd6cd67d`, branch `m3-ai-content-studio`.

**Status: local implementation and developer verification complete; independent QA pending. NO-GO for real Reels publishing.** This report records the final verification run on 2026-10-27. Owner `.gitignore`, `.vscode/settings.json` and pre-existing D1–D5 work are preserved. No commit, push, merge, deployment, remote migration, real Meta request, private Wrangler change, secret change or bucket activation was performed.

## Scope and architecture

D6 extends the existing media asset, H026 operation journal, B2 approval/job, B3 dispatcher and D4 scheduler contracts. It does not add a second queue, credential system, scheduler or publishing endpoint. Photos retain version-1 manifest serialization; carousels retain version 2. Reels use version 3 and explicit `reel-publish-v1` consent.

The local journey is: select Reel → upload/select private MP4 → play portrait preview → save caption → choose immediate/future UTC schedule → inspect canonical content → owner approval → durable job → local scheduled handler → simulated container processing/publication/verification → durable result. All results are labelled mock outcomes. The existing basic Instagram connection cannot authorize this journey; the B1 positive publishing grant and current owner authorization remain necessary.

### Verification boundary

`ready` means stored bytes have passed immutable SHA-256/size integrity checks and the bounded container parser. It **does not mean trusted video decoding, media safety, sRGB verification or live eligibility**. Video metadata has `verification: unverified`, database `verification_state=unverified`, and parser `mp4-structure-v1`. There is no implementation that promotes it to verified. A future verified row is rejected by the current mock-only contract until a separately reviewed implementation exists.

The server derives properties from uploaded bytes using the MIME pinned in the durable upload intent; browser MIME, extension and supplied metadata are not evidence. The parser checks BMFF lengths, box budgets, track layout, fast-start ordering, declared codecs, dimensions, timing and frame counts. It deliberately **does not decode H.264/AAC payloads, prove playable sample offsets, closed GOP, chroma, audio bitrate or entropy validity**. Structurally plausible malicious or corrupt payloads may therefore enter private unverified storage, and browser playback may reject them. This is the explicitly permitted unverified/mock boundary, not a production verifier.

No FFmpeg, third-party muxer, decoder package or processing vendor was installed. The browser test creates synthetic frames with Chromium WebCodecs and an original, test-only minimal MP4 muxer. That playable fixture demonstrates the local UI; it is not server verification evidence or a deployment dependency.

## Official API evidence and selected profile

Consulted 2026-10-26: indexed official Meta documentation through Context7. Direct retrieval of these two Meta pages was unavailable in the browser research tool; no live account/API test was attempted. Reconfirm against Meta before activation.

- [Content publishing](https://developers.facebook.com/documentation/instagram-platform/content-publishing): Instagram Login uses `graph.instagram.com`, Instagram User tokens, `instagram_business_basic` plus `instagram_business_content_publish`. Its Reels example uses `POST /v25.0/{IG_ID}/media` with `media_type=REELS` and `video_url`; publication uses the existing container/publish flow. Do not substitute Facebook Login tokens or hosts from generic reference examples.
- [Media reference](https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user/media): indexed requirements list MP4/MOV, front-loaded moov/no edit lists, H.264/HEVC progressive 4:2:0 closed GOP, AAC mono/stereo up to 48 kHz, 23–60 fps, horizontal resolution up to 1920, 3 seconds–15 minutes, VBR up to 25 Mbps, audio 128 kbps, and **300 MB**. This differs from the attachment's approximate 1 GB; D6 does not rely on either large-file ceiling. 9:16 is recommended.

Internal constraints are intentionally narrower:

| Property | D6 local contract |
| --- | --- |
| Request and stored original | 1–2,000,000 bytes; oversized stream canceled before accumulation beyond the bound |
| Container | MP4 with one ftyp, moov before mdat; no fragmented/extended-size boxes, edit lists or transformed track matrix |
| Declared video | One `avc1` H.264 track with AVC configuration |
| Declared audio | None or one `mp4a` track with ES descriptor, 1–2 channels and declared rate ≤48 kHz; no decoded AAC assurance |
| Dimensions | Width 320–1080, height ≤1920, ratio 0.55–0.58; approximately 9:16 |
| Timing | 3–60 seconds, average declared 23–60 fps, ≤3600 frames |
| Resource budget | ≤4096 parsed boxes, fixed traversal depth, bounded timing-table iteration; no transcoding |
| Options | No custom cover, trim, audio replacement, tagging, collaborators or trial Reels; feed sharing fixed off in mock contract |

Creator/Business eligibility and account ID namespace remain governed by B1; consumer accounts and unverifiable identities fail closed. Dashboard readiness is not a grant. App review/access level and real account acceptance remain separate owner tasks. No resumable upload endpoint is assumed available for Instagram Login based on Facebook Login examples.

## Implementation by file

| File | Change |
| --- | --- |
| `packages/data/src/video-validation.ts` | Bounded original MP4 structure parser and explicitly unverified canonical metadata |
| `packages/data/src/media-store.ts` | MIME-pinned video intents, original-byte storage/hash, atomic immutable video evidence, existing upload recovery, evidence comparison on reads, scoped service access |
| `packages/data/src/r2-media-storage.ts` | Content-neutral private object metadata; HTTP media MIME is assigned only by authenticated routes |
| `packages/data/src/photo-publishing.ts` | Version-3 owner/video/metadata manifest, explicit consent, exact digest reconstruction and SQL evidence fence |
| `packages/data/src/index.ts` | Scheduler identities cannot mutate drafts/membership/organizations, enumerate unrelated resources or read unrelated drafts |
| `packages/data/src/instagram.ts` | Scheduler cannot mutate OAuth credentials or read basic credential material; capability proof limited to its persisted job's connection |
| `apps/mcp-server/src/index.ts`, `media-routes.ts`, `api.ts` | Bounded MP4 ingress, local/test-only video intents, private typed retrieval, Reels input allowlist |
| `packages/integrations/src/instagram-photo.ts` | Typed optional mock Reels create/verify operations sharing existing quota/status/publish operations |
| `apps/mcp-server/src/local-studio.ts`, `photo-dispatcher.ts` | Pure local Reels outcomes; shared durable state machine; explicit rejection of Reels in Meta mode |
| `apps/web/src/VideoUpload.tsx`, `AuthenticatedVideo.tsx` | Size-bounded upload, same-intent retry, authenticated blob playback and cleanup; no public URL |
| `apps/web/src/PublishingModal.tsx`, `MediaLibrary.tsx`, `App.tsx`, `styles.css` | MIME-separated selection, video cards/player, saved caption editing, exact approval preview, responsive layout |
| `migrations/0020_reels_workflow.sql` | Copy-preserving media table extension, immutable video evidence, Reel approval validation and schema marker |
| `tests/helpers/reel-fixtures.ts`, `tests/reels-publishing.test.ts` | Structural fixtures, migration/security/storage/lifecycle regressions |
| `scripts/reel-test-video.mjs`, `scripts/local-studio-test.mjs` | Playable original synthetic MP4 and full integrated Reels journey |

## Approval, lifecycle and recovery

Canonical approval binds org, owner, draft ID/version and normalized saved caption; connection ID/generation, publishing account and grant version; video ID/SHA-256 and parser metadata; UTC schedule/timezone and consent version. Rebuilding that exact server manifest is mandatory for approval, enqueue and dispatch. Editing a field invalidates authorization. The historical SQL consent column remains the common photo envelope; the versioned canonical manifest and Reel-validation trigger carry Reel-specific authority, as the carousel extension does for its own consent.

Existing triggers transfer approval pins to job pins atomically. Known cancellation/failure/success releases pins and reservations through existing lifecycle rules. Unknown create/publish retains them and never blindly repeats a mutation. Persisted intent precedes every mock provider effect; durable state includes claimed/creating/processing/publishing, unknown outcomes and verification pending. Reads retain the 20-operation budget for single-media jobs. Container creation imposes a 60-second processing delay; injected IN_PROGRESS/error/expired/rate-limit outcomes use the same bounded recovery logic. Provider verification proves only the simulated result.

Upload retries reuse the original intent and content/name fingerprint. R2 write loss leaves a durable operation; owner recovery checks stored SHA-256 before promoting readiness. Pre-write interruption remains non-ready until retry. D1 rollback and commit-with-lost-response both recover without another asset. Expired abandoned intents release reservations; deleted object tombstones retain the existing bounded lifecycle. Missing/corrupt bytes quarantine the asset. Referenced videos cannot be deleted. No R2/D1 transaction is falsely claimed to be atomic.

Scheduler runs remain restricted to one persisted org/job/owner, one-minute delegation, current authorization and exact SQL fences. Their identity cannot edit drafts, approve/enqueue jobs, enumerate media or retrieve unrelated assets/basic credentials. Interactive owner sessions remain required for these actions.

## Migration 0020 and rollout requirements

JPEG-only CHECK constraints require rebuilding `media_assets` and `media_upload_intents`; no historical migration is edited. Within one atomic D1 batch, 0020 defers foreign keys, saves existing rows and media references, recreates the parents under their original names, reinserts rows, restores cascade-affected pins, then restores original indexes and affected triggers. It adds `video_properties`, immutable evidence triggers, Reel approval validation and `reels_schema=1` last.

An initial copy-to-new-table/rename approach left SQLite deferred-FK counters unresolved at commit despite an empty foreign_key_check. It was rejected and replaced with insertion into the recreated original parent names. The populated local D1 regression, rather than the schema inspection alone, is the acceptance evidence.

Apply the entire migration transactionally in an isolated fixture first. A future authorized rollout must pause writers, back up/verify all historical tables and pins, apply 0020 before exposing the new UI/worker, then compare rows, constraints/indexes and foreign keys. Do not use statement-by-statement execution against populated deployed data. Current empty-database test harnesses can initialize sequentially; populated preservation uses a single D1 batch.

Rollback means disabling new ingestion/dispatch while retaining schema and all journals/pins. Do not downgrade to a JPEG-only worker that mislabels video retrieval or discard unknown outcomes. Remote compatibility, migration duration and capacity must be independently reviewed; no remote migration was attempted.

## Delivery and operational blockers

H031 photo capabilities are **not approved for video delivery**. Current private playback fetches a bounded authenticated blob; it is not a Meta fetch endpoint and has no public range support. H031 trusted JPEG/sRGB remains blocked and unchanged. Meta-mode Reels are explicitly rejected even with a test media-delivery service present.

Before video egress: select and audit a trusted decoder/transcoder with pinned license/provenance, memory/CPU/time limits, sandbox and metadata/privacy handling; validate codec payloads and canonical output. Design job/account/generation/hash-bound short-lived capabilities without OAuth tokens in URLs, controlled GET/HEAD and single-range semantics, total-byte/read budgets, fetch retry window, conditional requests, logging redaction and revocation. Reconfirm Meta's actual delayed fetching/range behavior and container expiry. Retain pins until delivery/publication uncertainty resolves. Independent security QA and owner approval must precede any public capability route.

D6 deliberately excludes large video/multipart upload. The 2 MB request is accumulated only within the existing small-media bound; R2 hashing/read verification may create additional bounded copies. Future larger media requires a different streaming/multipart quarantine and trusted processing design; increasing this constant alone is unsafe. Existing org limits remain 50 assets/100 MB, pending upload limits 5 per actor/10 per org, 10 recovery operations per call and bounded scheduler batches. Load-test aggregate concurrent Worker memory/CPU and D1 write contention before activation.

Cost planning remains: stored GB-month + R2 create/read operations + D1 rows read/written + Worker requests/CPU + any future verifier/transcoding cost. Repeated proof/list/dispatch reads fetch and hash media; count these in budgets. No paid service or deployed Cron was activated. Review current official Cloudflare pricing when planning activation, rather than treating a free allowance as permanent.

## Verification ledger

- Initial D6 suite: 16 tests, 11 pass/5 fail. Fixed Reel create routing, populated migration commit behavior, and fixture setup for last-owner removal/missing media. No existing regression was removed or weakened.
- Corrected initial focused suite: **16/16 passed**, 66.73 seconds.
- Final focused command: `node --experimental-strip-types --test tests/reels-publishing.test.ts tests/publishing-scheduler.test.ts` — **26/26 passed**, zero failed/skipped/cancelled. This includes parser and security boundaries, approval, scheduler overlap, processing/recovery cases, migration, retention, service-principal and Meta-mode gates.
- R2 durability/recovery: `node --experimental-strip-types --test tests/media-durable.test.ts` — **17/17 passed**, zero failed/skipped/cancelled.
- `npm run check`: **296/296 passed**, zero failed/skipped/cancelled; boundary checks, typecheck, Worker dry-run (**1017.69 KiB / 210.18 KiB gzip**) and Vite build completed successfully.
- `node scripts/ui-test.mjs`: **26/26 passed**, exit 0.
- `node scripts/local-studio-test.mjs`: **13/13 passed**, exit 0. Real local Worker, D1, R2 and scheduled handler; final assertion confirms zero outbound provider requests and zero browser exceptions. Includes playable synthetic MP4, caption save, 390px preview, exact consent, future due time, no early execution, processing restart and one simulated result.
- `node scripts/smoke-synthetic.mjs`: **PASS**, modern and legacy local Worker scenarios.
- `npm run staging:prepare`: **PASS**, dry-run only; no upload.
- `git diff --check`: **PASS**, exit 0. Git printed CRLF-to-LF normalization warnings for pre-existing/mixed line endings; no whitespace errors.
- Initial integrated runs exposed JPEG-only outer ingress and narrow-screen Reel-card overflow; both were corrected and the integrated journey rerun successfully.

### Final security and migration evidence

- **R2 guard:** video intents require durable R2 storage and the `reels_schema` marker; upload completion repeats the guard. Both metadata lookup and byte reads enforce the same guard, require immutable `video_properties` in `unverified` state with the expected parser label, compare reparsed metadata against stored evidence, validate R2 SHA-256, and recheck authorization/asset state after the storage await. Non-R2/no-schema, missing/corrupt object and mismatched evidence cases fail closed in regression coverage.
- **Migration 0020:** the populated `0001–0019 → 0020` synthetic D1 regression snapshots every application table and confirms no row changes after applying the migration; representative M1–M3 content, credentials/ciphertext, audit, H022 jobs, H031/D3 records, carousel approvals/pins, media metadata and foreign keys are covered. It verifies zero `PRAGMA foreign_key_check` violations. Media objects are local R2-compatible test fixtures; no remote bucket or database was accessed.
- **Scheduler authorization:** focused D4/D6 tests verify the scheduled identity is restricted to its persisted organization/job/owner/run lease and cannot mutate drafts, create/consume approval, enumerate unrelated jobs/media, read unrelated media or Instagram credentials, or act after delegation expiry/revocation. Overlapping schedules create/publish only once.
- **Video pin retention:** unknown create/publish outcomes retain the job pin; cancellation/final terminal completion release it; referenced media cannot be deleted. Tests verify scheduler processing and restart behavior without duplicate side effects.
- **Provider isolation:** integrated harness asserts outbound provider requests equal zero. A separate Meta-mode Reel test asserts blocked state, zero provider operations and zero media capability issuance. All publishing outcomes are synthetic; no real Meta API was called.

### Changed worktree

Branch `m3-ai-content-studio`, HEAD `48320a2`; no staged changes. D6 files remain uncommitted. Modified tracked paths: `.gitignore` (owner change), `apps/mcp-server/src/{api.ts,index.ts,local-studio.ts,media-routes.ts,photo-dispatcher.ts}`, `apps/web/src/{App.tsx,MediaLibrary.tsx,PublishingModal.tsx,styles.css}`, all three agent-handoff documents, `packages/data/src/{index.ts,instagram.ts,media-store.ts,photo-publishing.ts,r2-media-storage.ts}`, `packages/integrations/src/instagram-photo.ts`, and `scripts/local-studio-test.mjs`. New/untracked paths: `.vscode/settings.json` (owner configuration), `apps/web/src/{AuthenticatedVideo.tsx,VideoUpload.tsx}`, this report, `migrations/0020_reels_workflow.sql`, `packages/data/src/video-validation.ts`, `scripts/reel-test-video.mjs`, `tests/helpers/reel-fixtures.ts`, and `tests/reels-publishing.test.ts`. No dependency or lockfile changes; private Wrangler configurations are unchanged.

## Independent QA and activation gates

QA must reproduce final tests and review bounded parsing/fuzz cases, metadata trust labels, upload concurrency/recovery, schema transaction/cascade preservation, immutable technical evidence, service identity restrictions, changed approval fields, revoked owner/grant/account, lost mutation outcomes, missing video, cancellation races, D1/R2 faults, capability denial and 390px/keyboard/error-state UI. Expand cross-browser playback checks; unsupported codecs produce an honest preview error, not eligibility.

Real activation remains NO-GO until trusted video verification, video delivery design and independent security acceptance, verified Instagram Login permissions/account identity/app access, approved operational budgets/monitoring/maintenance, rollback plan and explicit owner authorization are complete. No environment flag in D6 satisfies these gates.
