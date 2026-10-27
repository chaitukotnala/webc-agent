# H1 independent security review

Checkpoint M3-FINAL-FIVE, 27 October 2026. Reviewed Copilot's uncommitted H1 implementation against HEAD 4e613c1. This reviewer did not author the original H1 diff. The new processor/H3 integration in this checkpoint still needs another reviewer before live acceptance.

## Decision

**GO for the reviewed privacy/MIME changes for private staging uploads only**, subject to explicit owner deployment approval. **NO-GO for trusted JPEG or publication.** No deployment was performed. The decision does not authorize deployment of the inactive processor as trusted infrastructure.

## Method and findings

- Inspected the complete H1 source diff and original upload→validation→stripping→hash→journal→conditional R2 write→verified read path.
- Original genuine fixtures generated locally: baseline and progressive JPEG, real EXIF orientation/GPS structure, valid sRGB ICC, valid custom linear-RGB ICC, and injected comments between progressive scans plus an appended JPEG. No customer data.
- Every stripped fixture was fully decoded with Pillow and independently with Chromium. Segment stripping preserves these images; metadata/comment/appended content is absent; stripping is idempotent. Header-only fixtures were not used as decoding evidence.
- Checked marker length bounds, 4096-segment bound, entropy stuffing/restart handling, first-EOI truncation, APP/COM removal, canonical thumbnail-free JFIF, unsupported frames/precision/components, truncated/oversized input and pixel/aspect limits. Existing H1 tests cover these rejected structures and server-derived MIME allowlisting.
- R2 MIME argument derives from successful JPEG validation or MP4 inspection and the persisted intent, not a browser Content-Type. Conditional create/retry does not rewrite existing objects. Private cache directives remain.
- Tenant membership, actor-bound expiring intents, quotas, immutable object hash, conditional journal and read verification remain unchanged. Existing durable/tenant tests and the final suite are the evidence; no remote object was read or altered.
- **Residual medium limitations:** legacy stripping removes rather than applies orientation and strips rather than converts ICC. Direct-API colour/orientation can change. Structural parsing cannot establish valid entropy decoding. These bytes remain private and ineligible; do not describe the current storage-ready state as trusted processing. Historical stripped sources cannot recover lost ICC/EXIF.
- No new critical/high issue was confirmed within the private-upload gate. The processor prototype is deliberately not wired into upload ingestion or accepted as a trusted verifier.

Initial new harness run had two fixture mistakes (COM declared length, rotated pixel sample locations); both were corrected without relaxing assertions. Successful reruns and exact test counts are recorded in M3_INTEGRATION_SECURITY_QA.md.

External delivery and publication remain disabled; acceptedMediaProviders is empty and trustedJpegVerifier is null. These runtime checks, not the browser UI, enforce fail-closed eligibility.
