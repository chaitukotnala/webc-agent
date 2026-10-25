# H028-B2 independent QA and security review

Date: 2026-10-25, Asia/Calcutta. Reviewer: Codex, owner-assigned independent verification pass. Repository: `C:\my apps\AIwebC\webc-agent`. Branch: `m3-ai-content-studio`. Actual HEAD: `e8266a03c0e5ecaa8483581e11693152e41e5ced`, matching the owner-confirmed baseline.

**Recommendation: NO-GO for accepting or committing H028-B2. H028-B3 remains blocked.** Three material recovery/lifecycle defects are reproduced by active regression tests. No unauthorized publication or credential disclosure was demonstrated; B2 has no publishing executor. This is local verification, not production readiness or live provider acceptance.

## Review boundary and preservation

Read AGENTS, ENGINEERING_PLAYBOOK, H025-B architecture, M3 brief, H028-B2 implementation report, M2 context and all three handoff documents. Inspected the actual API/export diff, new store, migration and original tests rather than accepting checkpoint claims. The implementation report identifies Codex as its implementer; this report records a new adversarial verification pass, not a claim that a separate external organization audited it.

The initial tree contained the owner's `.gitignore` edit, B2 API/export changes, three handoff edits and four untracked B2 implementation artifacts. Nothing was staged. This review adds only this report and `tests/photo-publishing-review.test.ts`, plus handoff updates. It leaves production source, original tests, migration 0012, previous migrations, credentials/configuration and the owner's edit unchanged. Initial hashes and local logs are under ignored `work/h028-b2-review/`.

No deployment, remote D1/R2 operation, Meta request, account reauthorization/disconnection, real credential mutation, commit, push or B3 implementation was performed. All disconnect/revocation cases use isolated synthetic D1 fixtures. Staging preparation is a placeholder dry-run.

## Severity-ranked findings

### R1 — MEDIUM: lost approval response strands an undiscoverable media pin

Location: `packages/data/src/photo-publishing.ts:98` (`approve`), `:150` (`releaseApproval`), and approval routes in `apps/mcp-server/src/api.ts`.

Every approval request generates a new random ID. Unlike job enqueue, approval creation has no request idempotency or recovery lookup. If D1 commits the approval/pin/audit batch and its response is lost, the client receives no approval ID. Repeating the identical preview/consent creates another active approval. Canceling that returned approval releases only its pin. The first pin survives expiration and existing media maintenance; there is no authenticated approval listing/recovery endpoint through which the client can discover it. Repeated failures can also exhaust the 20-active-approval cap indefinitely.

Reproduction: `B2 review R1` in `tests/photo-publishing-review.test.ts`. Inject commit-then-throw into the first approval batch, retry normally, cancel the returned approval, advance past expiry, run media cleanup. Expected no stranded approval pin; actual count is **1**. This is an availability/recovery defect, not an authorization bypass. Retaining pins for uncertain external outcomes is appropriate; these approvals have never dispatched anything.

Required correction: provide a tenant/actor-bound idempotent approval request with a request fingerprint, or an authenticated recovery/discovery mechanism with bounded, safe expiry release. Preserve approval/audit history and do not release job pins for unresolved effects. Add concurrent retry and conflict tests for the chosen contract. Do not solve this by weakening pin protection or removing the regression.

### R2 — MEDIUM: disconnect and verified revocation leave undispatched jobs queued

Location: `migrations/0012_photo_approval_jobs.sql:85-90`, existing `InstagramStore.disconnect` and `InstagramProviderStore` purge integration.

The new deletion triggers clear nullable live credential/grant foreign keys to preserve immutable history. They do not cancel unleased queued/scheduled jobs or release their held job reservations/pins. Synthetic owner disconnect and verified-provider-store deauthorization both purge credentials but leave the job **queued**. The approved H025-B section 2 explicitly requires cancellation of undispatched jobs on disconnect, callback revocation and data deletion.

Reproduction: `B2 review R2` and `B2 review R2 callback`. Both expect the retained history row to become `canceled`; actual state is `queued`. The callback test additionally verifies both credential tables were actually emptied before checking job state. Data deletion uses the same inspected purge path; it was not separately exercised by a new B2-specific test.

Required correction: atomically invalidate pending approvals and cancel definitely undispatched/unleased jobs on the relevant lifecycle transitions, with safe audit and reservation/pin release. Retain history. Keep leased/uncertain outcomes pinned and explicitly blocked pending reconciliation; do not infer absence of a remote effect from an expired lease. Cover disconnect, deauthorization, data deletion and generation replacement, including races against enqueue and transaction rollback. B3 must still revalidate authorization before every effect.

### R3 — MEDIUM: cancel commits but returns 404 for jobs beyond the latest 100

Location: `packages/data/src/photo-publishing.ts:141-148`.

`cancel` updates the tenant-qualified job and writes its audit, then searches `jobs()`, which returns only the newest 100 rows. An older job is absent from that list, so cancellation returns `404 Job unavailable` after committing. Repeating the request repeats the error. The proposed single-job progress endpoint is also absent, leaving older IDs unqueryable through this service.

Reproduction: `B2 review R3`. Create an old queued job, then 100 newer jobs using the public store, cancel each newer job and advance the synthetic clock to obey daily quotas. Cancel the old job. Actual result is a 404 exception. This is a deterministic API/recovery bug, not a cross-tenant read.

Required correction: read the result using the exact organization/job ID and live authorization, independently of list pagination. Provide bounded pagination or the proposed authenticated single-job endpoint. Preserve idempotent cancellation responses, audit-on-transition behavior and pin/uncertainty protections. Verify cancellation rollback and lost-response recovery.

### R4 — LOW: preview audit coverage is narrower than the approved design

Location: `PhotoPublishingStore.preview` and `photo_audit_events.action` in migration 0012.

The architecture calls for preview/approval/queue/revocation/cancel audit events. Preview has no audit mutation and the new table only permits `approved`, `enqueued`, `canceled`, `approval_released`. Successful approval/enqueue/cancel/release audits are transactional; failed approval/enqueue audit writes correctly roll back their state changes. Preview omission is source-confirmed, not a separately failing test. Job revocation auditing must be included in R2 remediation. Define and test the intended preview audit policy or obtain an explicit architecture clarification; never log content, credentials or signed URLs.

## Verified functionality and limits

| Area | Evidence and assessment |
| --- | --- |
| Canonical manifest | Server constructs a fixed-order, versioned object. Repeated previews produce equal digests. Every semantic field changes the digest when mutated. Caption normalization occurs before preview. This is canonicalization of this server schema, not a general-purpose arbitrary-JSON canonicalizer. |
| Approval binding | Tenant, draft/version/body, exact media ID/hash, connection/generation, publishing account, grant version, schedule/timezone and consent are bound. SQL immutable-field tests reject mutation. Changed account, draft, grant, schedule or digest prevents reuse. Client manifest JSON cannot replace server construction. |
| Owner and tenant boundary | Store tests reject admin/foreign tenant, expired approval and revoked owner. New tests revoke ownership during the async media read and revoke a grant immediately before the SQL write; neither creates an approval/job or transfers its pin. Full Worker tests independently verify signed JWT enforcement, hostile Origin/Host and tenant-header rejection, foreign tenant denial, owner list access and rejection of test-identity bypass. |
| Human approval boundary | Explicit versioned consent is required. No B2 approval/publishing tool is exposed to the model/MCP tool set. Existing model-generated text supplies no principal or approval authority. Browser B2 consent UI is not implemented; existing UI tests concern H022 and prior features. |
| Atomic enqueue | Original and new suites cover concurrent same-key requests, one job per approval, same-key/different-digest conflict, replay, expired approvals, SQL fences, pin transfer and budget reservation. A committed job with a lost D1 response is recovered using the same idempotency key. Approval response loss is separately broken by R1. |
| Media integrity | Store reads verified object bytes, scopes assets by organization and checks ready journal/hash. Missing/corrupt objects and H022 synthetic IDs fail. Approval/deletion race cannot leave an active unpinned approval. Failed approval or job audit batch rolls back new pins/state; uncertain committed approval outcome remains R1. |
| Eligibility | Responses retain `publishEligible:false`; preview reports dispatch disabled. Local job preparation is an intent, not permission to deliver structurally validated media to Meta. No dispatcher or public media retrieval exists. |
| Scheduling | Immediate and future jobs, canonical UTC, seven-day horizon, invalid zones, DST gap rejection and explicit fold disambiguation pass original tests. Approval expires at scheduled UTC plus 15 minutes. A UTC instant is required rather than guessing from wall time. Enqueue revalidates that a future schedule is not already past; dispatch grace is not implemented by an executor in B2. |
| Quotas | Concurrent 11-job race admits 10. Per-organization and account reservation predicates are inside the enqueue transaction. Cancellation marks the reservation released but retains recent-attempt accounting for 24 hours, as D033 documents. This conservative local budget is not verification of Meta's live quota. |
| Lease handling | An expired synthetic lease still prevents cancellation and retains job pin/reservation. This conservatively protects an unresolved outcome. There is no lease acquisition/reconciliation worker; lease expiry alone does not make B2 recovery operationally complete. |
| Restart | A new Miniflare instance opens the same isolated on-disk D1 after the previous instance is disposed. Approval/job/pin/budget/audit and both encrypted credential snapshots match exactly; same-key enqueue returns the same job, then cancellation succeeds. The media test adapter remains local in memory; this test proves job/D1 runtime restart durability, not remote R2 disaster recovery. |
| Credential privacy and egress | B2 store accepts no provider adapter and invokes no fetch. Existing end-to-end local API test uses provider methods that throw on invocation and observes zero calls. Returned job fields exclude ciphertext/tokens. B1 regressions remain active in the full suite. No real account or external service is contacted. |

The full Worker regression exercises ingress and list authorization. Positive preview/approval/enqueue is exercised through the direct API handler and data stores, not through a newly built B2 browser UI. Neither local test suite proves live Meta account mapping, app review, eligible JPEG delivery, actual publication or provider recovery.

## Migration preservation

Applied migrations 0001-0011 in fresh isolated local D1, populated representative historical records, then applied the actual unmodified 0012 file. All **25 pre-existing application table snapshots** were identical before and after 0012, including exact ciphertext and journal fields. Required populated categories were explicitly asserted: M1 organizations/users; M2 credential and Instagram audit; H022 simulated approval/job/audit; H026 media asset, object operation and event journal; H028-B1 publishing grant. Other historical tables were also compared, including those empty in this fixture.

`PRAGMA foreign_key_check` returned zero violations before/after B2 operations. Media bytes still matched their fixture. Explicit checks found `photo_jobs_due`, `photo_approvals_expiry`, `photo_budget_account`; cross-organization job reassignment and duplicate idempotency/approval relationships were rejected. The original B2 migration-preservation test independently passed too. Historical schema-upgrade tests remain in the full suite.

This establishes local additive migration compatibility and record preservation. It does not certify backups, remote migration execution or the missing lifecycle behavior in R2. No historical migration was edited.

## Actual verification results

| Command / check | Actual completed result |
| --- | --- |
| `npm run check` after review regressions | **FAIL**, exit 1: **149 passing, 4 failing, 153 total**, zero skipped/canceled. Boundaries and TypeScript passed; build was not reached after the test failure. |
| `node --experimental-strip-types --test tests/photo-publishing.test.ts tests/photo-publishing-review.test.ts` | **FAIL**, exit 1: **21 passing, 4 failing, 25 total**, zero skipped/canceled. All 13 original B2 tests pass; new review tests are 8 passing / 4 failing. |
| `node scripts/ui-test.mjs` | **PASS**, exit 0, **19 checks**. Existing browser regression coverage; no new B2 UI exists. |
| `node scripts/smoke-synthetic.mjs` | **PASS**, exit 0, modern and legacy local Worker scenarios. |
| `npm run staging:prepare` | **PASS**, exit 0, inert placeholder Worker/Vite dry-run only. |
| Local migration preservation and runtime restart | **PASS** in both expanded runs; 25 historical table snapshots unchanged, zero FK violations, tested index/unique constraints, preserved credential bytes and job state. |
| `git diff --check` | **PASS**. Additional whitespace checks cover new untracked review artifacts. |

The four failures are R1, R2 disconnect, R3 and R2 provider revocation. No other test failed. Original application behavior/tests were not changed. No corrections to production implementation were made in this review; the failing regressions remain active for remediation.

Baseline `npm run check` completed with **141/141 passing**, including boundary/type checks, local Worker dry-run and Vite build. The baseline was run independently before adding regressions. It does not supersede the expanded failing security suite.

Logs: ignored `work/h028-b2-review/{baseline-check,final-check,final-focused,ui,smoke,staging}.log`. Early test-development runs exposed two fixture assertions (JWT missing mandatory claims and D1 trigger-inclusive change counts); the fixture now supplies a valid synthetic JWT and verifies actual credential deletion. These were test-harness corrections, not application fixes or weakened security expectations. Original tests were not edited, skipped or deleted.

## Remediation and H028-B3 handoff

1. Claim H028-B2-FIX. Resolve R1-R3 with minimal changes within the approved architecture; record any necessary contract clarification. Resolve/document R4's audit contract. Keep the new regressions active and expand callback/data-deletion/generation, recovery and rollback cases around the fixes.
2. Re-run the complete required commands and populated migration preservation after correction. Obtain a fresh independent verification pass and owner commit approval. This review recommends **against committing the current B2 implementation as accepted**; no commit was performed.
3. Only after B2 acceptance and separate owner authorization, plan B3 states, service-principal claims, bounded lease recovery, durable effect intents and uncertain-outcome reconciliation. Revalidate owner membership, exact manifest/account/generation/grant, credential expiry, media identity/eligibility, schedule/approval expiry, quota and budget at each effect.
4. Trusted decode/sRGB validation and secure private-to-Meta delivery remain blockers. `publishEligible:false` cannot be overridden by a queued job. Keep all real provider calls, credential actions, cloud changes and deployment behind their existing approvals. Local simulation success must never be presented as production readiness.

The approved architecture is preserved. Review changes are evidence and handoff documentation only; no remediation or H028-B3 work is hidden in this checkpoint.
