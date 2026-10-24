# H026 — H025-A implementation clarifications

Owner authorization: local implementation of durable R2 storage; H025-B, deployment, remote bucket/database operations, credentials and Git publishing remain excluded. Branch baseline: `m3-ai-content-studio`, `0eb130813e400b87cad8c63afd256bcc459a9901`. Prior H025 documentation and unrelated owner changes are preserved.

## Contract clarifications

1. `DurableMediaStorage` is provider-neutral and includes an explicit memory/R2 kind. Its operations are `createOnce`, `stat`, `readVerified`, `remove`. The memory adapter implements the same recovery contract; legacy write/read/delete helpers exist only for local fixture compatibility. R2 uses a private Worker binding, conditional create, supplied SHA-256 and full bounded read verification. Each binding call has a finite deadline; a timed-out write remains ambiguous and can arrive later.
2. Migration `0009_durable_media_operations.sql` is additive. It introduces journal/reservation/event/schema-marker tables and size-enforcement triggers without rewriting `0008`. Legacy assets and references are preserved; legacy ready assets become quarantined until separately recovered/migrated because old in-memory bytes cannot be assumed to exist in R2. Legacy oversized rows survive for inventory/deletion, while all new/updated sizes are capped at 2,000,000 bytes. Unconsumed legacy intents are clamped to that cap. A final schema marker prevents partial migration from enabling routes.
3. Quota is reserved at intent creation, before an asset exists. The reservation is linked to an operation through its unique tenant/intent key. `consumed` now means the intent has allocated exactly one operation, not that publication or storage succeeded. Successful finalization settles reserved bytes to actual stored size. The default cap is 50 assets/100,000,000 held bytes, 5 pending intents per actor and 10 per tenant. Constructor configuration may lower these limits, not raise them.
4. Same actor + same intent + same sanitized bytes + same normalized filename is an idempotent retry. A changed payload/filename conflicts. Concurrent attempts may return busy; retry retains the same asset/key. A reserved/writing/uncertain record survives process or D1-response failure. Eight write/recovery attempts with persisted backoff cap automatic retries. Owners can delete exhausted operations; no automatic payload replacement occurs.
5. The object prefix is `media/v1/{SHA256(tenantId)}/{assetUUID}/{operationUUID}/{contentSHA256}.jpg`. Environment isolation is supplied by distinct bindings/buckets; the prefix does not authenticate or expose raw tenant names. Keys never come from user input and never appear in route DTOs.
6. Deletion marks metadata inaccessible before removal and retains a durable tombstone. Quota remains held for at least seven days after deletion, even after an observed absence, to cover delayed writes. Tombstones continue to be swept after release and are not purged by H026. This favors recovery safety; metadata retention and automated maintenance cadence need deployment review. A negative storage observation does not fence an old PUT.
7. Maintenance is an explicitly authenticated **owner** operation, at most 10 journal operations per call, through a loopback/local/test-only recovery route. No Cron, queue or fabricated owner/service principal is installed. A reviewed scoped maintenance principal and scheduler are deployment prerequisites, including recovery when an organization has no active owner. Storage timeouts are bounded; maintenance may require repeated invocations. Missing/corrupt previously ready assets remain quarantined for explicit owner action, preserving references.
8. Only real same-tenant draft references can be added/removed. H022 synthetic job/approval IDs are deliberately rejected for real-media references. H025-B must add its own real approval/job pins atomically with their records; it cannot reuse these mock identities. Existing draft references block deletion even if their target is later removed, until explicitly released by an authorized editor/owner.
9. Every advertised ready asset is checked against stored bytes; reads recheck live membership/deletion after storage awaits. Listing verifies up to 50 objects sequentially. This is conservative and bounded in memory but can use substantial D1/R2 requests; staging subrequest/CPU/cost profiling is required before enabling beyond a small canary. No cached receipt alone establishes readiness.
10. JPEG validation is honestly labeled **structural-private**, not full decode/sRGB certification. Strict 0.80–1.91 ratio and 2 MB limits apply. The browser decode-error upload bypass is removed; UI tests use a real browser-generated JPEG. Browser post-decode pixel checks and server structural parsing are not a complete decompression defense. Public/Meta capability routes do not exist, `publishEligible` is always false, and every file read requires session/tenant authorization. Full bounded decoder/color pipeline review remains mandatory before public retrieval. H026 does not claim that gate is complete.

## Local configuration and future staging example

Existing runnable local/staging templates remain inert; no binding is added to the owner's configuration. Local `APP_ENV=local|test` defaults to memory. Explicit `MEDIA_STORAGE_MODE=r2` requires `MEDIA_BUCKET`. Staging additionally requires `MEDIA_UPLOADS_ENABLED=true` and complete schema; missing/unknown/production configuration fails closed. An injected object claiming `isDurable=true` cannot bypass configuration.

Future owner-reviewed staging fragment, **documentation only**:

```json
{
  "vars": { "MEDIA_STORAGE_MODE": "r2", "MEDIA_UPLOADS_ENABLED": "false" },
  "r2_buckets": [
    { "binding": "MEDIA_BUCKET", "bucket_name": "webc-agent-staging-media" }
  ]
}
```

Merge the fragment with existing public variables only after reviewing the exact deployment diff; do not replace existing OAuth/auth variables. The bucket stays private. Staging preparation accepts only the documented binding shape and requires uploads disabled for its dry-run. No S3 credentials, public bucket policy, custom domain or public media URL is required for H026.

## Security and deployment boundaries

R2/D1 have no shared transaction. A DB commit followed by a failed response can be recovered via the journal, and an ambiguous storage call can leave late bytes requiring another sweep. No exactly-once physical-write or zero-orphan claim is made. Recovery correctness is backed by local fault injection and Miniflare tests, not live provider acceptance.

Before deployment: independent review; migration/inventory of legacy assets and references; configured maintenance and alerts for exhausted/manual recovery; operational retention and global cost caps; subrequest/CPU profiling; owner approval of exact migration/configuration/deployment; local tests and rollback plan. Disable uploads before rollback, retain journal/schema, never fall back to memory in staging, and never delete unresolved operation records to hide uncertainty. No deployment is authorized in H026.

Official adapter contract checked against [Cloudflare R2 Worker API](https://developers.cloudflare.com/r2/api/workers/workers-api-reference/) through its official documentation index on 2026-10-24. Conditional precondition failure returns null; supplied SHA-256 is available in metadata. Tests verify pinned Miniflare behavior locally. Follow [R2 consistency](https://developers.cloudflare.com/r2/reference/consistency/) for delayed-request caveats.

Actual final verification results and precise next tasks are recorded in `agent-handoff/CURRENT_STATE.md` at handoff. In-progress test logs are not acceptance evidence until their processes finish.
