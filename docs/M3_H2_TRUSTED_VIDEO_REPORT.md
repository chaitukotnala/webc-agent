# H2 — isolated video verification boundary

2026-10-27; Codex; baseline f9bb891. **BLOCKED on a deployed, audited decoder/transcoder and privacy pipeline.** D6 upload, preview, structural metadata, mock approval and scheduling remain compatible and unverified.

## Implemented locally

The shared `MediaVerificationService` handles JPEG/MP4 with distinct policies. Exact input/output hashes and a digest of byte count, dimensions and D6 technical metadata bind evidence to the stored object. The service requires full decode, privacy, resource, container and video codec/synchronization evidence; header parsing, MIME and browser playback do not satisfy it. Provider identity/version/assurance are selected by server code, not by provider JSON. Default accepted providers are empty.

`IsolatedMediaInspectionProvider` implements an unwired service-binding protocol to a fixed internal HTTPS URL. It sends only bounded bytes, request ID, hash, MIME and policy headers; no Instagram credentials, owner secrets or client-selected URLs. It rejects redirects, non-JSON, oversized/malformed/extra-key evidence and nonboolean checks. Its assurance is permanently `unaccepted`; the orchestration refuses to send media to an unaccepted provider. This allows contract testing without accidentally activating external processing.

Migration 0021 adds immutable versioned verification identities/results, attempts, leases, retry times and sanitized event records. Claims allow at most three attempts, a 30-second lease and a 10-second response deadline. Finalization requires the matching live lease, active owner and still-ready exact object. A lost committed response recovers the same result; rollback leaves no verified evidence. Expired verification can be renewed into a new immutable record. Owner maintenance reconciles interrupted attempts; no verified result is manufactured from a stale lease.

## Required processing service

A pinned, isolated implementation must decode every frame/audio sample, verify complete sample tables and codec configuration, enforce duration/rate/dimensions and A/V synchronization, reject malformed nested atoms/oversized fields, and produce a canonical metadata-free derivative under measured memory/CPU/wall-clock ceilings. Reject location/author/device/UUID/user-data and hidden private metadata; a container-header scrub alone is insufficient. Treat decoder input as hostile, disable network/file protocols, restrict filesystem access, run nonprivileged with per-job quotas and patch promptly.

The eventual accepted implementation must independently derive and compare the canonical technical metadata represented by `mediaEvidenceHash`, not merely echo the request's metadata digest. The current service protocol is deliberately unaccepted until that semantic contract, actual decode checks and deployment identity are independently reviewed. Any changed output needs a new private asset; inspection evidence here can only authorize the exact already-stored bytes.

No FFmpeg was installed. If selected later, evaluate the exact build and codec libraries: [FFmpeg licensing](https://ffmpeg.org/legal.html) varies with enabled components. Pin source/build hashes and provenance; obtain appropriate licensing review before distribution or deployment. Workers native/WASM processing has not been proven safe for this workload; an isolated service is the proposed boundary, not an activated vendor.

Use private service identity, no public ingest, bounded idempotent request IDs, encrypted transport, zero raw-media logging, explicit regional processing policy and short scratch-data deletion. Retain only required attestations; delete scratch input/output on success, failure and timeout. Document vendor retention/backups and deletion guarantees before sending user data. Costs must include compute seconds, scratch storage, requests and transfer—not just R2 storage.

## Evidence limits

Synthetic adapters exercise positive/negative receipts, source/output/metadata mismatches, missing checks, policy changes, R2 corruption, concurrency, database failure and restart. They do not establish playback, metadata removal or service isolation for a real transcoder. D6 `video_properties.verification` stays unverified; no existing approved manifest is silently rewritten. Larger videos, multipart ingestion, real provider acceptance and independent security QA remain blocked. See [H4](M3_H4_INTEGRATION_SECURITY_REPORT.md) and [H5](M3_H5_OPERATIONS_RUNBOOK.md).
