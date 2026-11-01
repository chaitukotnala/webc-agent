# M3-F6 trusted processor integration

Initial design checkpoint F6-LOCAL-01, 2026-10-28. Final implementation and verification are recorded in [M3_F6_TRUSTED_PROCESSOR_IMPLEMENTATION_REPORT.md](M3_F6_TRUSTED_PROCESSOR_IMPLEMENTATION_REPORT.md), checkpoint F6-LOCAL-02, 2026-11-01. Local native service/R2/D1 integration is implemented; container/cloud acceptance remains blocked. No deployment authority.

## Implementation design

Extend the existing media lifecycle with an additive raw-processing journal. Raw bytes remain outside media_assets and cannot be listed, attached or published. Both raw and output use existing MediaStore upload intents/quota reservations and the existing immutable storage adapter. Consume the raw intent atomically with the processing journal before writing bytes; reserve a separate output intent. Output creation uses MediaStore.finalizeUpload and its existing object recovery journal. Evidence binds both object identities, organization, policy and processor version. Leases and bounded retries fence journal completion; output intent identity prevents duplicate assets. No output is trusted for publication: acceptedMediaProviders stays empty.

Use a server-injected authenticated fixed-endpoint adapter, signed request context and signed response digest, short expiry and durable replay claims. The processor uses actual Pillow normalization and a second fresh-process decode. No URL input or object credentials reach it. The candidate remains unaccepted. A local service does not prove cloud isolation.

No Docker/Podman executable is available at inspection. Container build/run and deployment acceptance must remain blocked unless an existing supported runtime is discovered. Finish independent local work; do not install a global runtime or provision infrastructure.
