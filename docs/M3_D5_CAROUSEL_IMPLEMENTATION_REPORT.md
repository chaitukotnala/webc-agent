# D5 - Ordered Instagram carousel simulation

Date: 2026-10-26 (Asia/Calcutta). Developer: Codex. Branch `m3-ai-content-studio`; baseline `6cb7fe5525673c900d0ca54b4a991abac159e2ea`. Owner's combined assignment authorizes D4 followed by D5, local and mock-first only.

## Studio and approval

The existing PublishingModal now offers single photo or carousel. Select 2-10 distinct ready JPEG assets, reorder with keyboard-accessible Earlier/Later controls, remove images, inspect each thumbnail and preview the exact approved sequence with individual hashes. One shared draft caption, account, timezone and UTC schedule use the existing workflow. Controls expose count, per-image validation and matching-dimension errors. Images must have the same dimensions; WebC does not silently crop, transform or replace approved bytes. This deliberately conservative product constraint prevents an inaccurate sequence preview.

The existing canonical PHOTO version-1 bytes are unchanged. CAROUSEL uses version 2 and explicitly binds the authorizing owner, ordered asset IDs/hashes, draft/version/caption, organization, account, connection generation, grant version, schedule/timezone and `carousel-publish-v1` consent. Changes produce a different digest or fail the live authorization fence. The backend revalidates every asset and exact order, not a client-supplied hash. `publishEligible:false` and real dispatch disabled remain truthful.

The common B2 approval/job rows remain lifecycle envelopes: their existing primary `asset_id` is the first-image anchor, never the complete carousel content. The new `carousel_approval_assets` extension stores every ordered asset and explicit carousel consent, with immutable rows and atomic validation/pinning triggers. The legacy base SQL consent column retains its old value for compatibility; authorization for version-2 manifests requires explicit carousel consent and the extension. A photo consent string cannot approve a carousel. Never run an older mode/kind-unaware dispatcher over new carousel jobs.

All images receive approval pins in the same transaction, then job pins when the approval is consumed. Failed approval/job creation rolls back. Identical approval retries recover the same immutable result. Cancellation/expiration releases only safe references; terminal cleanup releases all job pins, while uncertain outcomes preserve every image. Current owner/tenant, grant generation/expiry, matching identity, unchanged draft/media and all per-image pins are repeated at dispatch fences.

## Durable dispatch

D5 extends the existing B3 dispatcher and D4 scheduler rather than creating another job queue. Optional typed mock carousel operations create child containers, create the parent from ordered finished child IDs and verify the final mock carousel reference. Shared quota/status/publish and all existing intent/result/recovery logic are reused. Child progress persists in `carousel_children`; child progress and the corresponding execution transition commit atomically. Finished children are immutable. No in-memory progress is authoritative.

Each child takes a bounded create and processing step. Only after every approved child is finished can the parent be created, processed, published and verified. Exact parent caption comes from the approved manifest. A partial definitive child failure stops the workflow and safely cleans up; an interrupted/unknown child or parent creation becomes `create_unknown` and is never recreated automatically. Unknown publication allows only existing safe reconciliation, never blind publication replay. Cancellation or authorization removal blocks new effects; uncertain outcomes retain all pins/history. A failed child-progress commit leaves durable create intent and conservatively recovers as unknown.

Carousels have a persisted ceiling of 64 provider operations, sufficient for ten children and bounded polling; single photos retain the existing 20-operation ceiling. Standard processing backoff remains one minute. The original fifteen-minute approval grace is unchanged, so sufficiently delayed or backlogged work requires new review rather than extending consent. Mock outcomes are visibly labelled and are never shown as a real Instagram post.

## Meta contract evidence and limits

On 2026-10-26, Context7's indexed official [content publishing guide](https://developers.facebook.com/documentation/instagram-platform/content-publishing) and [IG User media reference](https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user/media) specify up to **10** child containers, ordered `children`, `media_type=CAROUSEL`, and child containers created with `is_carousel_item=true`. WebC's carousel requires 2-10 images. Do not infer the API limit from a different Instagram consumer-app limit.

The provider sequence is create/process children, create/process parent, `media_publish` with the parent creation ID, then verify the final reference. The indexed reference includes Facebook Login examples; this checkpoint does not copy their host/token model. Future live support must retain approved Instagram Login and graph.instagram.com/v25.0, both positively verified business scopes and the correct Professional identity. Direct Meta pages remain inaccessible/rate-limited; this is indexed contract evidence, not live verification of every response variant.

No live carousel wire transport is implemented. The mock adapter operates on approved internal asset/hash/ordinal inputs and returns synthetic IDs; it has no native fetch or public image URL. H031 and D3 explicitly reject carousel manifests so that their single-photo capability cannot expose only the anchor image or accidentally publish it. A future live carousel capability model must separately authorize each child without widening the current one-photo capability. Trusted JPEG/sRGB, independent security QA and live provider acceptance remain blockers.

## Files and migrations

- New `apps/web/src/CarouselSelection.tsx`, `tests/carousel-publishing.test.ts`, `migrations/0019_carousel_workflow.sql`.
- `packages/data/src/photo-publishing.ts`: version-2 canonical manifest, explicit carousel consent, per-image checks, ordered extension verification and final all-pin fences.
- `packages/integrations/src/instagram-photo.ts`, `apps/mcp-server/src/local-studio.ts`: optional mock carousel operations; no live provider composition.
- `apps/mcp-server/src/photo-dispatcher.ts`: durable child steps using existing execution journal, budgets and atomic finish; safe child progress in status.
- `apps/mcp-server/src/api.ts`, `apps/web/src/PublishingModal.tsx`, `apps/web/src/styles.css`: existing endpoints accept ordered asset selection, UI preview/approval/progress and responsive layout.
- `apps/mcp-server/src/media-delivery.ts`, `meta-photo-dispatch.ts`: explicitly preserve the PHOTO-only live-foundation boundary.
- `scripts/local-studio-harness.mjs`, `scripts/local-studio-test.mjs`: real local Worker/D1/R2 carousel browser and scheduled-event journey.
- D4 scheduler, reports and all three handoffs are shared checkpoint changes.

0019 adds immutable ordered approval assets and durable child progress. SQLite requires a copy-preserving rebuild of `photo_executions` to extend its reads CHECK from 20 to 64; all columns/modes/history are preserved and existing due index/terminal triggers recreated. No table references that execution table. Single-photo runtime behavior remains capped at 20. New triggers create/release secondary-image references atomically and prohibit rewrites/deletion of manifest rows and finished child identity. No previous migration is modified. Apply only locally here; future remote rollout requires review and owner approval with all live gates off.

## Actual evidence

Logs: `work/d4-d5/`. Initial focused D5 **10/10 PASS**, zero failures/skips/cancellations, 214.66s. Covers deterministic/order-sensitive consent, recovery, every-image pins/deletion conflict, ten-image D4 journey with overlapping invocations, lost child/parent/publish responses, partial failure, cancel/revoke and migration preservation. Further focused coverage adds child-result/progress transaction interruption and stronger populated historical migration fixtures. The final combined run is the authoritative final-code result.

Combined results: initial `npm run check` **273/273 PASS** (230.01s; boundaries/typecheck/Worker/Vite builds passed), supplemental populated migration/child-progress crash tests **2/2 PASS** (27.19s), final browser **26/26 PASS**, expanded integrated Studio **11/11 PASS**, smoke and staging dry-run PASS. The integrated journey uses a future scheduled UTC carousel, proves no early execution, drives the actual Worker scheduled handler, verifies one publish intent, releases all known-terminal pins and survives restart with zero provider egress. Final typecheck/build and diff checks passed after CSS changes.

The first integrated run found mobile header/history overflow; corrected layout passed the original assertion. Two subsequent harness issues were corrected (ambiguous datetime selector and waiting for an existing job heading instead of the new enqueue response). No test assertion or security regression was weakened. Logs preserve these intermediate failures. The final full run after scheduler-delegation restrictions passed **274/274**, zero failed/skipped/canceled, 273.89s tests; boundaries, typecheck and both builds also passed. This includes all 11 D5 tests and four D4 tests. `git diff --check` passed at final handoff.

## Review and activation requirements

Independent QA must inspect version-1 compatibility, consent separation, ordered canonical JSON, live all-image fences, transactional trigger order, owner/job delegation, changed/revoked grant behavior, cross-tenant asset references, child result/finish crash boundaries, old-worker rollback hazards, history preservation and mock-only status. Re-run fault and migration tests on the final patch.

No cloud deployment, remote D1 migration, real Meta request, public R2, live media-delivery activation, owner secret/configuration change, commit, push or merge occurred. The owner's .gitignore and .vscode/settings.json changes are preserved. Reports distinguish implementation/simulation from independent acceptance and blocked live capabilities. **D5 is developer-complete for the authorized mock scope. GO to independent QA; real publishing remains NO-GO.**
