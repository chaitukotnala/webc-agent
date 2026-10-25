# H028-B2: immutable photo approvals, durable jobs and media pins

Update, 2026-10-25: the original development results below are historical. Independent QA found four failing regressions. The subsequent owner-authorized corrections, migration 0013, current results and remaining limits are recorded in [H028-B2 remediation](H028_B2_REMEDIATION.md). Fresh independent acceptance is still required; this document does not authorize commit or B3.

Date: 2026-10-25 (Asia/Calcutta). Implementer: Codex in the owner-assigned architecture/backend role. Baseline: `m3-ai-content-studio`, `e8266a03c0e5ecaa8483581e11693152e41e5ced`. B1 independent acceptance D032 and the owner's B2 authorization were verified before development. Only the owner's `.gitignore` change was initially dirty; it remains unchanged.

**Scope: local B2 backend implementation, ready for independent QA after the completed checks below. No B3 dispatcher, Meta effect or AI generation is implemented.**

## Implemented contracts

`PhotoPublishingStore` composes the existing live-membership store, H026 `MediaStore` and the B1 encrypted-grant boundary. It has no provider transport, fetch function, public delivery URL or scheduler executor. It does not convert H022 mock approvals into real approvals.

### Manifest and owner consent

The server constructs one fixed-order, version-1 PHOTO manifest containing organization, draft ID/version, connection ID/generation, professional publishing identity, publishing grant version, asset ID/SHA-256, normalized caption, UTC schedule, canonical IANA timezone and `photo-publish-v1` consent. Caption normalization is explicit: CRLF/CR becomes LF and Unicode becomes NFC before preview. Draft body remains the authoritative input. The digest is SHA-256 of the server-generated JSON; clients cannot provide arbitrary manifest JSON.

Preview returns the exact manifest and digest with `publishEligible: false` and dispatch disabled. Approval recomputes the preview, requires an active organization owner and explicit consent, and compares the digest. Atomic SQL predicates bind the exact draft version/body, grant version/ciphertext/scopes, identity/generation, current credential expiry, media hash and ready object journal state. Approval manifests and their content/account/schedule fields cannot be updated after insertion. A new preview/approval is required for changes.

Stored media is read and integrity-verified through H026 before preview/approval/enqueue. Both grant scopes, professional identity, current generation and encryption-key usability are checked through B1. The final SQL predicates recheck mutable state after asynchronous reads. External corruption after verification remains possible outside a D1 transaction; future B3 must verify media immediately before delivery. B2 never delivers it.

### Atomic media references

Migration 0012 creates approval/job records and transactional triggers that use H026's existing `media_references` table. An approval insert checks ready asset/journal state and creates its approval reference. A job insert creates its job reference, consumes the approval and removes the approval reference within the same D1 transaction. Existing `MediaStore.deleteAsset` checks references within its conditional deletion transaction. Thus a deletion/approval race has one winner; a successful approval cannot coexist with a deletion tombstone from that race.

Generic media APIs still refuse caller-created job/approval references. H022 mock jobs do not pin these assets. Cancellation releases only the corresponding undispatched job pin. Active approvals can be explicitly released; expired approvals are marked expired by that operation. Expired or unresolved records conservatively retain pins until an owner releases/cancels them. There is no unattended cleanup principal or background timer in B2.

### Jobs, concurrency and budget

Enqueue requires the approving owner to remain active, an unexpired active approval and an unchanged manifest. It creates a durable `queued` immediate job or `scheduled` future job, consumes the approval and records a budget reservation/audit atomically. Unique tenant-qualified keys enforce one job per approval and one job per idempotency key. The fingerprint binds organization, approval ID and digest. Same-key retries return the existing job, including after a lost successful response; a different fingerprint conflicts. A canceled job is returned as canceled on retry and is never silently recreated.

Limits are server-side and checked in the insert transaction: 20 active approvals, 10 outstanding jobs per organization, 10 reservations per organization per rolling 24 hours, and 10 recent-or-held reservations for the protected publishing account across tenants. Cancellation releases the held reservation but retains its recent budget history, preventing cancel/re-enqueue quota bypass. Cross-tenant quota errors are generic and reveal no other tenant details. These conservative WebC reservations are not a claim about Meta's provider quota; B3 must reconcile actual provider allowance.

Jobs include due/expiry timestamps, lease token/until and attempt count for later dispatcher integration. B2 exposes no lease acquisition or execution path. Cancellation is restricted to queued/scheduled jobs without a lease. Job and approval history survive connection/grant deletion through nullable live foreign-key links; immutable destination snapshots remain for audit. Media pins remain until owner cancellation because no background dispatcher resolves these jobs.

### Scheduling clarification

The API requires a canonical UTC instant (`YYYY-MM-DDTHH:mm:ss.sssZ`) plus an IANA timezone, or `scheduledUtc: null` for immediate work. It does not guess a UTC instant from ambiguous local text. Optional `localTime` (`YYYY-MM-DDTHH:mm`) must equal the wall time obtained by formatting the explicit UTC instant in the supplied zone. Both occurrences of a repeated DST hour are selectable by different UTC instants; nonexistent local times cannot pass that comparison. A local-only schedule without explicit UTC is rejected.

Future schedules are limited to seven days from validation. Approval expires at the scheduled instant plus fifteen minutes, or fifteen minutes after approval for immediate jobs. Enqueue rejects expired approval. There is no execution path, so expiry cannot result in accidental execution. B3 must enforce due time and expiry again at claim and before each external effect.

## API surface

All routes are under `/api/organizations/:org/instagram/publishing/`, require the existing authenticated API boundary and active owner authorization, and are restricted to local/test environments on loopback. Staging returns 403; incomplete credential or media configuration fails closed.

| Method/path | Input/purpose |
| --- | --- |
| `POST previews` | `draftId`, `connectionId`, `assetId`, `scheduledUtc`, `timeZone`, optional `localTime` |
| `POST approvals` | Same selection plus exact `digest` and `consent: photo-publish-v1` |
| `POST jobs` | `approvalId`, `digest`, `idempotencyKey` |
| `GET jobs` | Bounded tenant job list; dispatch disabled |
| `POST jobs/:id/cancel` | Empty JSON body; cancel undispatched job |
| `POST approvals/:id/cancel` | Empty JSON body; release active/expired approval pin |

No routes expose ciphertext, raw tokens, storage keys, provider bodies or public media access. No MCP/AI tool can create approvals.

## Migration and preservation

`0012_photo_approval_jobs.sql` is additive. Migrations 0001–0011 are unchanged. New tables: `photo_approvals`, `photo_jobs`, `photo_budget_reservations`, `photo_audit_events`. Every relationship to a tenant-owned row includes organization ID. Nullable live connection/grant links are cleared by deletion triggers, preserving the immutable snapshot and existing B1 disconnect behavior. Approval/job pin triggers and manifest immutability are database-enforced.

The populated-0011 fixture includes basic encrypted credentials, verified publishing grants, existing Instagram audit, H022 mock approval/job, a draft, finalized media and recovery records. Every pre-existing application table is snapshotted before 0012 and compared afterward without normalization; all rows match. Foreign-key checks return zero violations, and stored media bytes remain equal. Full-suite historical migration tests also run. This is synthetic local preservation evidence, not a remote backup/restore rehearsal.

## Exact changed files

- `packages/data/src/photo-publishing.ts` — new canonical manifests, owner approval, scheduling, jobs, cancellation and budget logic.
- `packages/data/src/index.ts` — exports the B2 store/types/helpers.
- `apps/mcp-server/src/api.ts` — local-only authenticated route composition.
- `migrations/0012_photo_approval_jobs.sql` — additive records, constraints, pins and preservation triggers.
- `tests/photo-publishing.test.ts` — B2 integration, race, migration and fault tests.
- This report and the three agent-handoff documents.

## Actual validation

Logs are in ignored `work/h028-b2/`. No skipped test is counted as a pass.

| Check | Result |
| --- | --- |
| Focused B2 tests, including populated migration | PASS: 13/13, zero failures/skips |
| `npm run check` | PASS: 141/141, boundaries, typecheck, Worker dry-run and Vite build |
| `node scripts/ui-test.mjs` | PASS: 19/19 checks |
| `node scripts/smoke-synthetic.mjs` | PASS: modern and legacy local Worker smoke |
| `npm run staging:prepare` | PASS: inert placeholder dry-run; no deployment |
| `git diff --check` | PASS |

Focused command: `node --experimental-strip-types --test tests/photo-publishing.test.ts`.

Tests cover determinism/mutation, explicit consent, H022 ID rejection, concurrent identical enqueue, one job per approval, idempotency conflict, pin transfer/release, approval expiry, changed grant, revoked owner, two tenants, admin denial, missing/corrupt objects, deletion versus approval, audit-trigger rollback, lost database response, quota races, scheduled-job expiry, DST gap/fold, history-preserving disconnect and a complete local API flow with provider methods that throw if called. Provider call count stays zero. The initial typecheck found a route composition property typo (`adapter` versus `storage`), corrected before passing checks; the initial 10-test suite was expanded to 13.

## Independent QA checklist and limits

1. Re-run all required commands from the final tree; inspect immutable manifest normalization, digest binding and tenant predicates independently.
2. Review trigger ordering with simultaneous deletion/pinning, duplicate keys and D1 rollback/response loss. Confirm existing H022 mock flows and B1 deletion callbacks remain compatible.
3. Verify populated 0011→0012 preservation, nullable live foreign-key behavior, budget races across tenants sharing an account, and cancellation while lease metadata is present.
4. Exercise the new API with the full Worker authentication/Origin boundary, in addition to the direct API tests. The existing browser suite validates unchanged Studio behavior; B2 has no new Studio UI.
5. Evaluate retention and cancellation UX. Expired approvals and stale jobs retain conservative pins until explicit release/cancel; no automatic reconciliation or maintenance daemon exists yet.
6. Confirm no Meta effect, delivery capability, publishing-ready media claim, real credential mutation or network-enabled test transport was added.

Known operational limits: H026 media remains structurally validated/private and `publishEligible: false`; trusted decode/sRGB acceptance and secure Meta retrieval are unresolved gates. Existing B1 live ID mapping, app review and key-rotation operational limits remain. Raw D1 failures fail closed through the generic API error boundary; retries must reuse the same idempotency key. Canonical UTC disambiguation is supported; a local-wall-time-only scheduling UI is not implemented. History retention can keep draft/media records referenced until a future reviewed retention policy.

**Next: independent H028-B2 QA and owner approval.** Only then may separately authorized H028-B3 add dispatcher states/leases, due-time and expiry claims, revalidation of owner/grant/media, secure eligible media delivery, provider quota checks, durable create/publish intent and uncertain-outcome reconciliation. B2 jobs must not be dispatched while media remains ineligible. Do not equate local idempotency with exactly-once Meta publication.

No commits, pushes, remote migrations, deployments, real Meta requests, R2 bucket changes or paid-provider activation were performed in B2.
