# H1 — JPEG verification boundary

2026-10-27; Codex; baseline f9bb891, m3-ai-content-studio. Architecture: [hardening decision](M3_HARDENING_ARCHITECTURE.md).

**H1 remains BLOCKED on a trusted color/decode implementation and cloud acceptance.** Local boundaries, evidence journal and negative tests are implemented. No asset is made live eligible; H031's default verifier remains null.

## Implemented

`media-processing-providers.ts` contains a typed Cloudflare Images private-stream candidate adapter. It checks the existing 2 MB/dimension profile before processing, bounds output and time, requests fixed JPEG/quality/dimensions, strips existing metadata segments, rejects malformed output and returns exact source/output hashes. Its result is always `verified:false` and `publishEligible:false`. It is not wired to a runtime binding, public route or paid service.

`jpeg-privacy-envelope.ts` independently rejects EXIF/GPS APP1, ICC APP2, Adobe/CMYK APP14, comments, noncanonical APP0/embedded thumbnails, trailing data and prohibited markers, including between progressive scans. This is envelope checking, not entropy decoding or proof of sRGB. All bytes still require an accepted provider's complete decode/color/privacy/resource evidence.

`media-verification.ts` records exact-asset verification with source/output SHA-256, technical-metadata digest, versioned policy, provider/version and server-selected assurance. Owner authorization, a durable claim and bounded provider invocation precede the final R2 re-read and transactional evidence commit. Input/output substitution, incomplete checks, missing schema, provider exceptions or changed bytes fail closed. Synthetic results stay synthetic. Evidence expires after 24 hours; renewal creates another immutable record and retains earlier history. Changed provider/policy excludes previous evidence.

Normalization never rewrites an approved asset. A changed candidate must become a new private asset and receive a new content approval. Existing structural uploads may already have lost orientation/ICC information when metadata was stripped; their original color/orientation provenance cannot be reconstructed. A future accepted ingestion flow must retain a bounded private original long enough to process it correctly and explicitly approve the resulting derivative.

## Official capability evaluation

Reviewed 2026-10-27: [Images binding](https://developers.cloudflare.com/images/optimization/binding/) supports private byte-stream input; the pinned Workers types expose `info`, `input`, `transform` and JPEG output. No public input URL is needed. The binding documentation does not establish all of this application's sRGB/privacy acceptance criteria.

[Transformation features](https://developers.cloudflare.com/images/optimization/features/) describe applying color profiles/orientation and `metadata=none` for the URL/fetch interface. The pinned binding's output options do not expose that same metadata switch. Those statements do not prove complete removal of every JPEG metadata form or a validated sRGB conversion path for this binding. The local envelope check narrows output but cannot supply missing color/decode assurance.

## External dependency and acceptance

Select either a proven Images-plus-independent-verifier combination or an isolated pinned decoder/color implementation. Require a corpus with actual RGB/CMYK/ICC, orientation, GPS, thumbnails, truncated entropy, progressive scans and decompression attacks; prove all output pixels decode under resource limits, orientation is baked in, sRGB conversion is correct and forbidden metadata is absent. Record implementation/version/license, platform limits and measured resource ceilings. Cloud account/binding configuration and any paid usage require separate owner approval.

No new dependency, decoder, credential or cloud binding was installed. Candidate tests use a simulated Images binding and structural fixtures. They verify rejection/gating, not the vendor's real decoder. See [H4](M3_H4_INTEGRATION_SECURITY_REPORT.md) for actual command results and [H5](M3_H5_OPERATIONS_RUNBOOK.md) for rollout gates.
