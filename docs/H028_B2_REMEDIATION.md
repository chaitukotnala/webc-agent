# H028-B2 regression remediation

Date: 2026-10-25. Baseline: `m3-ai-content-studio`, `e8266a0`. Owner-authorized local remediation under H025-B; independent review tests remain unchanged. No B3 or remote operations.

## Clarifications before implementation

- R1: recover the same **active, unexpired** approval for the same organization, actor and server-recomputed manifest digest. Revalidation remains mandatory; retry never extends expiry or changes consent. Consumption/cancellation/expiration ends that approval lifecycle; a subsequent explicit consent can create a new approval. Concurrent identical approval submissions must converge. Bounded owner maintenance expires unused approvals with transactional audit and approval-pin release; job pins remain separate.
- R2/R4: preserve immutable snapshots and old migrations. Add migration 0013 with an immutable tenant/job invalidation journal and triggers connected to the existing nullable live-credential/grant links. Disconnect/provider deletion and generation replacement invalidate matching jobs atomically. Only never-leased, never-attempted queued/scheduled jobs cancel and release reservations/pins. Potentially uncertain jobs retain state/lease/pins and receive a durable invalidation marker that forbids a new claim. This is cancellation fencing, not a dispatcher.
- R3: use the composite organization/job primary key for direct read/cancel; retain the list's 100-row limit. Keep the independent >100-history regression unchanged, prioritizing the explicit no-edit instruction over fixture optimization.
- Additive migration must preserve all historical rows, ciphertext and immutable approval fields. Existing duplicate active approvals may be canceled with audit while retaining one canonical active record before creating the unique recovery index. Existing orphaned authorization links must be backfilled through the same invalidation policy.

Root causes: random approval IDs without recovery; history-preservation triggers without lifecycle invalidation; cancellation response lookup through a capped list; provider deletion sharing the same incomplete lifecycle integration. The review's separate low-priority preview-audit observation is distinct from the owner's Task 4 provider-revocation defect.

## Implementation

### R1 — Approval recovery and pin expiry

`PhotoPublishingStore.approve` now performs bounded expiry maintenance, conditional creation, creation audit and result selection in one D1 batch. The recovery identity is `(organization_id, actor_id, digest)` for an active approval. The digest is recomputed from trusted state before the batch and SQL eligibility is checked again when selecting the recovered result. A retry returns the stored ID/digest/expiry, never the newly generated candidate or a renewed expiration. Atomic `NOT EXISTS` plus the partial unique index serialize competing approvals. A failed batch rolls back all effects; a lost committed response is recovered by identical consent.

`expireApprovals` handles at most 20 active expired records per owner-authorized call, preserving audit and deleting only approval references through the existing state trigger. `POST .../approvals/recover` exposes this local-only maintenance without requiring a lost approval ID. Creating a new approval also runs this bounded maintenance. No timer or impersonated service principal is introduced. Expiry counts use returned row IDs rather than trigger-inclusive D1 change counts.

### R2 / Task 4 — Shared disconnect and provider-revocation policy

Migration `0013_photo_approval_recovery.sql` observes existing nullable live connection/grant links. Both owner disconnect and verified provider purge already clear these links inside their D1 transaction. The new trigger creates one immutable `photo_job_invalidations` record per affected nonterminal job, cancels safely undispatched jobs, releases their job pin/held reservation through the existing cancellation trigger, and cancels unused approvals with audit. A connection generation change clears old-generation approval links through the same policy. Basic credential version/expiry refresh does not.

The safe-cancellation predicate requires queued/scheduled state, `lease_token IS NULL`, `lease_until IS NULL`, and `attempts=0`. Lease expiry, a cleared lease with retained history, or any prior attempt cannot establish that no external effect happened. Such jobs retain their state and pin/reservation; the invalidation journal permanently fences fresh lease acquisition. This is a durable authorization block, not a claim that uncertain external work has been canceled. The current B2 DTO still reports its underlying state; a future B3 status/reconciliation design must expose the invalidation reason and honor the journal before any effect. No dispatcher is implemented here.

Canceled history is left intact. Replay creates no duplicate journal or cancellation audit. Callback receipt, credential deletion, lifecycle journal, job state and references share the same D1 transaction; fault injection demonstrates rollback. Lifecycle-generated photo audit rows identify the original approval/job actor, following the existing provider-audit convention; the journal records automatic invalidation and the Instagram audit records the disconnect/provider event. These entries must not be interpreted as a fresh interactive approval.

### R3 — Direct cancellation lookup

`job(org,id)` uses the composite primary key and current owner predicate. `cancel` reads its result through this method rather than the capped job list. `GET .../jobs/:id` exposes the same safe result. The separate list limit remains 100, with an added history index. Cancellation remains conditional and audit-on-transition; retry after response loss returns the durable canceled job. The independent test still creates/cancels 100 newer jobs through the public store: its coverage and bytes were preserved, so it remains relatively expensive.

## Migration implications and compatibility

Migration 0012 and every earlier migration are unchanged. 0013 adds the invalidation journal, immutable-journal/claim-fencing/lifecycle triggers, approval recovery uniqueness and supporting indexes. It does not rebuild credential tables or change ciphertext.

For existing 0012 data, orphaned/replaced live authorization links go through the same safe invalidation policy. Duplicate active approvals are retained as history: the oldest `(created_at,id)` remains active and the others are audited/canceled, releasing only their approval pins. Historical manifest/digest/expiry fields remain identical. Valid historical records are unchanged.

The local HTTP routes fail closed with 503 if the 0013 completion marker is absent or empty. The marker is written last, after indexes, triggers and backfill, so partial installation does not advertise readiness. Low-level store compatibility with 0012 remains solely for preservation/migration fixtures; it is not an endorsed pre-0013 runtime deployment. A future authorized rollout must install migration 0013 before enabling the revised API. Old workers can encounter uniqueness conflicts on duplicate approvals, so do not roll back to a worker that lacks recovery semantics while enabling publishing. Keep dispatch disabled and preserve invalidation history on rollback. No remote migration or rollout was performed.

Legacy test loaders do not uniformly strip SQL comments before splitting statements. The first expanded run exposed five migration-fixture failures; explanatory comments were moved to the migration header, outside trigger bodies/boundaries, without changing SQL semantics or weakening legacy tests. The final runs below supersede that failed intermediate run.

## Evidence and actual checks

- Before changes, the exact four independent regressions were run first: **0 passing / 4 failing**.
- After the core fix, the same unchanged four tests completed: **4 passing / 0 failing**, zero skips/cancellations.
- New tests cover concurrent approval recovery and unchanged expiry; bounded expiration/rollback; enqueue versus disconnect; provider deauthorization/data-deletion replay; uncertain lease/attempt retention and forbidden reclaims; purge rollback; cancellation rollback/lost response/concurrency; tenant denial; basic refresh versus generation replacement; new API routes and missing-schema fail-closed behavior; historical migration preservation and defect backfill.
- Populated 0012→0013 valid-data migration preserved all **29 historical table snapshots**, exact credential ciphertext and media bytes. Separate fixtures verify duplicate and already-disconnected backfill with immutable snapshots retained and uncertain-job pins held. Foreign-key checks are clean. The unchanged independent 0001–0012 preservation test remains active.

| Check | Completed result |
| --- | --- |
| Four independent regressions, before / after core fix | 0/4 passing before; **4/4 passing after**. Independent file unchanged. |
| `npm run check` | **PASS, 165/165**, zero failures/skips/cancellations; boundaries, TypeScript, Worker dry-run and Vite build completed. Final frozen-source rerun also completed with exit 0 (`stable-check.log`). |
| `node --experimental-strip-types --test tests/photo-publishing.test.ts tests/photo-publishing-review.test.ts tests/photo-publishing-remediation.test.ts` | **PASS, 37/37**, zero failures/skips/cancellations. |
| Post-marker schema/migration focused verification | **PASS, 3/3**, including absent/partial/empty marker rejection and populated migration preservation. |
| `node scripts/ui-test.mjs` | **PASS, 19 checks**, exit 0. Existing browser regression; no B2 publishing UI is claimed. |
| `node scripts/smoke-synthetic.mjs` | **PASS**, modern and legacy local Worker scenarios, exit 0. |
| `npm run staging:prepare` | **PASS**, inert placeholder dry-run only, exit 0. |
| `git diff --check` | **PASS**, including separate whitespace checks for new untracked artifacts. Final SHA-256 comparison confirms all protected files are unchanged. |

The intermediate expanded run was **159 passing / 5 failing / 164 total** due to the SQL-comment splitter incompatibility described above, with build not reached. After correction, the unchanged legacy grant/staging suites passed **18/18**. One additional schema-gate test brings the final suite to 165. No application security regression was removed or skipped to achieve green results.

Evidence logs: ignored `work/h028-b2-fix/`. Initial SHA-256 inventory covers all 138 pre-existing tracked/untracked nonignored files. The independent review test, owner `.gitignore`, B1/media implementation, old migrations, configuration and lockfile must remain unchanged. No separate M3-02A checkout was opened or edited.

## Changed files and scope

- `packages/data/src/photo-publishing.ts`: approval recovery/expiry and direct cancellation lookup.
- `apps/mcp-server/src/api.ts`: exact-job and bounded recovery routes; 0013 schema gate.
- `migrations/0013_photo_approval_recovery.sql`: additive lifecycle, recovery and backfill.
- `tests/photo-publishing-remediation.test.ts`: new regressions and migration fixtures.
- `tests/photo-publishing.test.ts`: the existing 11-request quota race now uses distinct drafts, since identical active manifests intentionally recover one approval. The 10-admitted/1-rejected assertion and exact schedule checks are unchanged.
- This report, an implementation-report pointer and all three handoff documents.

`tests/photo-publishing-review.test.ts` is unchanged. No edits to Instagram OAuth/provider code, frontend, existing credentials or cloud configuration are needed.

## Remaining limits and review recommendation

The owner's four failing cases are the remediation scope; Task 4 provider revocation corresponds to the review's second R2 regression. The review report's separate **R4 LOW preview-audit omission** remains an open audit-contract clarification, not a reproduced provider-revocation failure. This change does not silently expand/rebuild the audit schema to resolve that separate observation. Fresh QA must consider it explicitly.

Unused approvals expire through owner maintenance or a subsequent approval request, not a background task. Uncertain invalidated jobs intentionally retain pins and reservations until a future approved reconciliation mechanism. No public/Meta media retrieval, trusted JPEG decode/sRGB acceptance, B3 execution, live quota verification or real publication is introduced. `publishEligible:false` and staging restrictions remain in force.

Recommendation: **GO to fresh independent H028-B2 QA only**, not approval to commit, proceed to B3, deploy or claim production readiness. Independent acceptance and owner approval remain required. The developer stops at B2 remediation.
