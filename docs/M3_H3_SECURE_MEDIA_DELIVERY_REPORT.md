# H3 — exact verified-media capabilities

2026-10-27; Codex; baseline f9bb891. **Local protocol implementation; trusted infrastructure and live activation blocked.** The runtime still has a null trusted JPEG verifier and no accepted media processors. No public route/configuration was activated.

## Extension of H031

The existing `MediaCapabilitySigner` accepts a purpose-separated version-2 token for photo/carousel/Reel while preserving version-1 photo behavior. Web Crypto HMAC verification, bounded canonical fields, fixed origin, key IDs/rotation windows, generation and expiry remain mandatory. Constant-time signature comparison is delegated to Web Crypto; rejection paths as a whole are not claimed constant-time.

`MediaDeliveryService` retains its legacy path and adds an explicit verification-service composition. Migration 0022 adds per-job/per-asset/per-ordinal capability records, exact attestation reference, manifest digest, token hash, request/byte reservation budgets and immutable delivery events. Existing capability/event tables are untouched. Raw bearer tokens and URLs are never persisted in these tables.

Issuance reuses exact B2/D5/D6 dispatch proof and active lease, matches the selected asset and ordinal against the immutable manifest, reads verified R2 bytes and requires the current exact attestation. Each item gets one capability; replayed/lost issuance does not mint another. Carousel proof checks all approved items/pins, so neither reordering nor substituting an asset can authorize a child. Retrieval repeats owner/grant/account/generation/job/cancel/pin/budget checks before and after asynchronous work. Both delivery and publishing flags are independently required for the new composition. Nonlocal legacy configuration also requires both flags.

The D3 photo broker can authorize a version-2 photo capability through the same exact-job boundary. Local integration exercises its create/status/publish/verify cycle with injected responses. Carousel/Reel delivery is tested directly alongside the existing mock workflows; no real carousel/Reel wire adapter or activation was introduced.

## Range and replay policy

Reels support bounded single byte ranges, suffix/open ranges, ETag, Content-Length, Content-Range and Accept-Ranges. HEAD ignores Range and returns representation headers without a body; mismatched If-Range returns the full representation; unknown range units are ignored. Invalid/multiple/unsatisfiable byte ranges receive 416 after authorization, with no bytes. Implementation follows the relevant [HTTP semantics](https://www.rfc-editor.org/rfc/rfc9110.html#name-range); it does not prove Meta's crawler behavior.

Every request reserves 2 MB against a 20 MB representation budget before expensive proof/media work, including HEAD and tiny ranges. Thus a capability allows at most ten retrieval attempts, with the existing ten-per-minute ceiling. A response lost after reservation consumes the budget; replay is intentional but bounded. Full object hash verification precedes slicing. Authorization proof also reads referenced media; the representation budget is **not a measurement of all R2 I/O**. Ten-image carousels can require repeated reads of all items and need operational cost/load review.

Signed URLs are bearer capabilities: anyone obtaining one can attempt retrieval until expiry, subject to live authorization and limits. They do not require a Clerk session. TLS, no-store/no-referrer headers and redacted logs reduce exposure but do not make URLs non-replayable. Platform access logs and downstream URL handling require explicit staging acceptance. Do not log full tokens/URLs or put them in analytics.

## Delayed fetch and live blockers

TTL remains 300–3600 seconds, default 900, capped by job/approval and evidence expiry. Retrieval is limited to creating/processing/create_unknown; cancellation revokes delivery while unknown outcome pins remain. Expiry cannot silently extend approval, mint a replacement for an uncertain container or justify replaying publish. Operator review is required if Meta processing outlives the authorization window. Owner maintenance retires expired capabilities without deleting evidence or pins.

Meta Instagram Login URL-based Reels retrieval is the existing D6 documented mechanism. Range support here is defensive local implementation; Meta fetch retries/ranges/timing and alternative upload methods remain unverified externally. Trusted H1/H2 processors, accepted complete D1 schema, active owners/grants/accounts, approved keys/origin, both flags, independent security QA, staging acceptance and explicit owner approval are all required before activation. Private R2 remains private. See [H4](M3_H4_INTEGRATION_SECURITY_REPORT.md) for evidence and [H5](M3_H5_OPERATIONS_RUNBOOK.md) for emergency controls.
