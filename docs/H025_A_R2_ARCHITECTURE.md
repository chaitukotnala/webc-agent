# H025-A — Durable private media on R2

Status: **PROPOSED; owner review required before implementation.** Date: 2026-10-24. Architecture owner: Astra. This document defines future work; no binding, migration, bucket policy or application implementation is included in H025 governance.

## 1. Scope and existing contracts

Reuse `MediaStore`, the authenticated media routes, current media library, JPEG transformation utilities and tenant membership gates. The owner reports an existing private Standard bucket named `webc-agent-staging-media`; its settings were not inspected remotely. Keep public access disabled. H025-A stores approved JPEG derivatives only, at most **2,000,000 bytes** each. Originals, PNG/WebP source bytes and video storage are outside this phase.

The present adapter has `write/read/delete/exists` and optional `isDurable`; its memory implementation is intentionally temporary. Staging rejects non-durable storage, but no R2 implementation/binding construction exists. Current upload writes the object before the D1 batch: a database exception can orphan it. Deletion marks the record deleted before deleting the object without a durable retry record. These are concrete reasons to extend lifecycle contracts, not replace the working library UI.

## 2. Composition and module responsibilities

| Module | Required responsibility |
| --- | --- |
| `packages/data/src/media-storage.ts` (new) | Provider-neutral versioned interface and typed outcomes; no application authorization |
| `packages/data/src/r2-media-storage.ts` (new) | Private Worker binding adapter, immutable conditional puts, bounded reads, checksum comparison and idempotent deletes |
| `packages/data/src/media-store.ts` | Tenant/role checks, intent reservation, D1 operation journal, references, quota, audit and lifecycle orchestration |
| `packages/security/src/media-validation.ts` | Shared strict derivative policy, metadata stripping and trusted validation boundary |
| `apps/mcp-server/src/media-routes.ts` | Bounded request parsing, stable public errors and DTOs; never return storage keys or provider diagnostics |
| Worker composition root | Inject storage, clock and operation executor; select local memory or local R2 mock explicitly |
| Future maintenance dispatcher | Execute bounded journal/reconciliation tasks with an explicit maintenance principal; no fabricated user session |

Future configuration: `MEDIA_STORAGE_MODE=memory|r2`, optional typed `MEDIA_BUCKET: R2Bucket`, schema readiness and feature enable flag. In staging, an absent binding, wrong mode or missing schema fails closed with a sanitized unavailable response. Never silently fall back to memory. No S3 keys are needed for Worker bindings. Binding names and any allowlist changes in staging preparation must be implemented together after approval, without printing secrets.

Proposed storage contract (types are design, not installed code):

```ts
type ObjectIdentity = { key: string; sha256: string; bytes: number };
type ObjectReceipt = ObjectIdentity & { etag: string };
interface DurableMediaStorage {
  createOnce(object: ObjectIdentity, bytes: Uint8Array): Promise<
    | { kind: 'created' | 'already_matching'; receipt: ObjectReceipt }
    | { kind: 'conflict' | 'unknown' }>;
  stat(key: string): Promise<ObjectReceipt | null>;
  readVerified(object: ObjectIdentity): Promise<Uint8Array | null>;
  remove(key: string): Promise<void>; // absent is success; errors remain retryable
}
```

Use the pinned Workers type definitions to implement conditional `put` with `If-None-Match: *` and a supplied SHA-256 checksum. `stat` must validate stored checksum/metadata and size; ETag alone is not the application SHA-256. An existing object with a different identity is a conflict, never overwritten. Immutable keys: `staging/v1/{opaqueOrgId}/{assetId}/{operationId}/{sha256}.jpg`. No original names, usernames, emails or caller-selected paths. Keys are an organization aid, not an authorization boundary. Memory mocks must copy byte buffers on input/output.

## 3. D1 schema and invariants

Reserve the next unused migration after `0008` at implementation time (expected `0009`, not created now). Never rewrite historical migrations. Add:

- `media_object_operations`: operation ID, tenant/actor, intent ID, asset ID, deterministic key, request fingerprint, expected byte count/hash, state, lease token/expiry, attempt count, next attempt, safe last reason and timestamps. Unique `(org_id,intent_id)` and object key. Bind all asset/intent relations with tenant-qualified constraints.
- `media_quota_reservations`: operation-scoped count/bytes reservation, expiry and settlement. Enforce active plus reserved totals inside the same conditional transaction as claiming an intent.
- Extend media audit action constraints using a tested copy/rebuild migration where necessary; add operation IDs and safe lifecycle events. Existing `media_assets` statuses can remain `quarantined/ready/deleted`: journal state supplies storage progress, and readiness requires both asset ready and operation ready.
- A durable deletion/outbox operation and tombstone retention. Use the same journal with an operation kind, or a separate table with equivalent constraints; implementation must use **one authoritative operation record per effect**, not two independently updated queues.

Journal state machine: `reserved -> writing -> ready`; uncertain write -> `uncertain` -> verified ready or `delete_pending`; owner cancel/revocation/expiry -> `delete_pending -> deleted`. Missing or corrupt ready objects become `missing/corrupt` journal states and cease to be eligible. Claims require a lease token and compare-and-set updates. Expired leases permit reconciliation, not assumption that the old network request never happened.

Persist asset metadata as quarantined with the initial reservation. Upload intents remain short lived (15 minutes). Proposed starting limits: 50 active/reserved assets and 100,000,000 active/reserved bytes per organization, 5 pending intents per actor and 10 per organization. These are product policy defaults, adjustable only server-side; a database aggregate/counter guard must handle concurrent requests. Count retained objects awaiting confirmed deletion against physical storage budgets. Reconcile counters rather than trusting eventual cleanup to enforce quotas.

## 4. Upload protocol and failure handling

1. Authenticate and authorize the actor; obtain tenant from trusted session context. Validate all limits before allocating storage. Reserve count/bytes and claim the intent atomically; insert quarantined asset, journal operation and audit event. Repeated same-actor/same-payload intent requests return the same asset/operation. Different payload returns conflict. Other actors receive no existence disclosure.
2. Enforce 2,000,000 bytes at ingress, intent service, validator and persistence. Compute SHA-256 and size **after** approved transformation/metadata stripping. Store this immutable identity. A changed derivative is a new asset requiring new approval.
3. Commit `writing` intent before the R2 call. Execute conditional create with the stable key. Timeouts become uncertain; inspect/retry the same immutable key. Never generate a second asset key merely because the response was lost.
4. Verify stored size/checksum. Finalize asset ready, journal ready, quota settlement, intent consumption and audit together in D1, conditioned on the operation lease and current authorization. Recheck membership/revocation before making the asset visible.
5. If D1 fails after R2 succeeds, the pre-existing journal remains discoverable. Retry finalization or move to deletion if authorization/intent was invalidated. A lost successful response returns the same result after authorized reconciliation.
6. If R2 fails after the initial D1 commit, the quarantined record is never exposed as ready. Retry with bounds or mark cleanup pending and eventually release reservations.

R2 does not share a transaction with D1. Strong consistency does not create a cross-service atomic transaction. A negative HEAD after a timed-out PUT does not prove that PUT cannot later commit. Resolve via the same conditional key and keep cleanup tombstones for late writes; never reuse a deleted key. Sweep uncertain operations repeatedly with bounded backoff, and alert on a late-write tail beyond the configured recovery window. Do not claim exactly-once physical writes or immediate guaranteed orphan removal.

## 5. Validation prerequisite and integrity

Current server validation parses markers/dimensions and searches for suspicious strings; it is not a complete JPEG decoder or proof of sRGB. The current UI decodes before checking pixel count and has a JPEG decode-error direct-upload fallback. Before public media retrieval, remove that production fallback, use real image fixtures, and enforce bounded server-side decode/re-encode or an equivalently reviewed trusted image validation pipeline. Select and license-review the decoder during prerequisite implementation; if Worker CPU/memory limits cannot accommodate it, keep public retrieval blocked and submit a scoped processing-service design. No cloud image service is authorized now.

Keep source limits 4096 per dimension and 8,388,608 pixels, and derivative width 320–1440, height at most 1800, pixels at most 2,592,000. Check source dimensions before expensive decoding where format parsing permits. Strict publishing aspect ratio is **0.80–1.91**, not the present 0.79–1.92 tolerance. Validate full decode, terminal structure, color conversion to sRGB and the final output. Metadata stripping must not silently invalidate color interpretation. UI should preview the final derivative before accepting any transform that changes visible content; clearly disclose automatic resizing/re-encoding. Browser processing is helpful UX, not a security boundary.

Before returning image bytes, compare expected size/hash. Missing objects return a safe unavailable state, block approvals/jobs and create a repair incident. Corrupt bytes are never served. Recovery requires verified restoration of the identical immutable object, or a new asset and new approval. Do not substitute another image.

## 6. Retrieval, references and deletion

Authenticated library retrieval stays tenant-authorized. Use explicit safe DTOs excluding storage keys and internal actor IDs unless needed. Check live membership at service entry and again after slow storage operations before returning protected bytes. `Cache-Control: private, no-store`; fixed `image/jpeg`, `X-Content-Type-Options: nosniff`.

All draft/approval/job references must validate that the target exists in the same tenant. Reference acquisition and delete eligibility must serialize in D1; arbitrary polymorphic IDs are insufficient. Create job pins in the approval/enqueue transaction. Release only after terminal outcome is reconciled and capability lifetime is over. Unknown publishing outcomes retain pins until resolved or explicitly adjudicated.

Deletion sequence: owner authorization -> atomically check no live references and tombstone asset -> deny reads/new references/capabilities immediately -> enqueue durable R2 deletion -> confirm absence -> settle quota and record audit. R2 deletion errors keep retryable outbox state. A concurrent reference must either win and block deletion or lose and fail, never attach to a tombstone. Recheck membership within conditional writes, including reference removal.

GC is application-led and reference-aware. Do not apply age-based deletion to all published or active asset keys. Proposed defaults: expired unfinalized intents cleaned within 24 hours; unreferenced ready media retained until owner deletion; deletion tombstones retained at least 7 days plus the maximum known in-flight operation horizon, with late-object sweep/alerts thereafter. Retention policy for account deletion and audit must be agreed before live acceptance. Bucket lifecycle rules, if later approved, target only explicitly disposable prefixes and account for recovery windows. No bucket policy change in H025.

## 7. Capability delivery for Meta (future H025-B)

A private bucket cannot be fetched directly by Meta. Design a dedicated HTTPS Worker route backed by an opaque 256-bit bearer capability, stored hashed and bound to tenant, job, exact asset hash, expiry and connection generation. The URL grants anyone possessing it bounded access; it is **not Meta-authenticated**. Do not promise Meta-only access or rely on user-agent/IP checks.

Mint only after an approved job is claimed. A short configurable TTL (initial proposal 60 minutes, bounded by the job processing window) must cover Meta's repeated fetches; renew only before a new known-safe create attempt, never mutate an existing container's media identity. Support GET/HEAD and validated single byte ranges only if required/tested; deny invalid multi-ranges and excessive bytes. No cookies, redirects, listings, arbitrary URL proxy or public bucket/CDN cache. Validate job eligibility and pins on every request. Redact URL tokens at ingress, application logs and audit. Repeated fetches are necessary; capabilities cannot be one-use. Rate/byte budgets must accommodate legitimate Meta retries and fail visibly when exhausted. The existing global host/auth/ingress policy needs a narrowly reviewed route exception with its own capability authorization.

## 8. Tests, cost controls and acceptance

Use local R2 mock/fault injector and Miniflare; no remote bucket access. Cover conditional create races, identical retry, differing hash, lost PUT response, delayed PUT after negative HEAD/delete, D1 exception before/after object write, stale leases, crash/restart, corrupt/missing objects, concurrent quotas, cross-tenant references, revocation during await, deletion/ref races and repeated GC. Assert no secrets/keys in DTOs/logs. Run migration preservation fixtures including existing assets, intents and references. UI covers keyboard transform dialog, focus return, mobile overflow and error recovery.

Storage upper bound at the proposed tenant quota is 100 MB of active derivatives; temporary reservations/tombstones and backups add overhead. Cost model: stored GB-month + Class A writes/list operations + Class B reads + Worker requests/CPU + D1 operations. Put per-tenant and global limits on bytes, uploads, capability reads and maintenance work; warnings at 80%, hard stop at 100%, and no new storage writes after hard stop except deletion/reconciliation. Track estimated usage; reconcile billed usage independently before widening access. R2's current pricing page is authoritative; no permanent free-cost promise.

Acceptance: all new failure/race fixtures pass; existing 80-test baseline and UI/smoke remain green; no ready asset lacks a verified object; retries return stable identities; cleanup is durable and observable; two-tenant isolation holds; migration preserves old rows; staging without binding stays closed. Local acceptance is distinct from separately approved staging acceptance.

Deployment proposal only: approve architecture -> implement locally -> independent review -> owner approves exact migration/config diff and staging test budget -> apply data-preserving schema before enabling adapter -> controlled upload/read/delete canary. Rollback disables upload/capability flags, retains schema and journal, drains or safely suspends pending effects, and never falls back to memory. Old workers must not serve data under incompatible lifecycle rules. No destructive down-migration.

## Official references and evidence limits

Read 2026-10-24: [R2 Worker API](https://developers.cloudflare.com/r2/api/workers/workers-api-reference/), [R2 consistency](https://developers.cloudflare.com/r2/reference/consistency/), [R2 pricing](https://developers.cloudflare.com/r2/pricing/), [object lifecycles](https://developers.cloudflare.com/r2/buckets/object-lifecycles/), [D1 database API](https://developers.cloudflare.com/d1/worker-api/d1-database/). Conditional write and strong-consistency behavior were retrieved from official documentation; bucket existence/configuration remains owner-reported. Interface/state-machine choices and quotas above are WebC design proposals, not vendor guarantees.
