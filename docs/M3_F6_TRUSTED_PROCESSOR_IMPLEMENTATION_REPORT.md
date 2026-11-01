# M3-F6 implementation report

Checkpoint F6-LOCAL-02, 2026-11-01 (Asia/Calcutta). Baseline d6d4ef2 on m3-ai-content-studio. Local development only; no commit, deployment, remote migration, public storage, provider publication, account change or billing activation.

## Executive decision

**M3-F6 PARTIAL against the original container acceptance criteria.** The Windows-local processing service and private R2/D1 integration are implemented and exercised with genuine synthetic images. **GO for independent local QA; NO-GO for deployment, live media egress or the first Instagram photo.** Docker/Podman is unavailable, so container execution and native isolation are unverified. Cloud identity, shared replay storage and release acceptance remain work, not completed infrastructure.

The updated brief's existing-asset and preview requirements are implemented as server-only methods. Older assets whose ICC/orientation was stripped cannot recover that provenance: they are rejected by the genuine processor. A fresh original is required. No browser route, environment flag or processing response can accept a trusted provider.

## Architecture and source changes

- `apps/mcp-server/src/raw-media-processing.ts`: owner-authorized raw upload/requestAsset/process/discard/previewPhoto orchestration. Uses existing MediaStore intents, quotas, storage adapter and finalization/recovery journal.
- `apps/mcp-server/src/authenticated-jpeg-processor.ts`: authenticated wrapper around the existing bounded fixed-endpoint candidate adapter; tenant/job/environment/policy/version/digest/nonce/time binding and response HMAC verification.
- `migrations/0023_raw_media_processing.sql`: additive processing job, append-only event and immutable versioned evidence tables. No old migration edited; no remote execution.
- `tools/jpeg-processor/processor.py`, `requirements.txt`: move the genuine codec path from Pillow 12.3/libjpeg-turbo 3.1.4.1 to Pillow 13.0/libjpeg-turbo 3.2.0; LittleCMS stays 2.19. New receipt version is pillow-13.0.0-f6-1.
- `tools/jpeg-processor/service.py`, `worker.py`, `health.py`: loopback-only authenticated service, persistent nonce claims, separate bounded normalize and verification subprocesses, safe offline health probe.
- `tools/jpeg-processor/Dockerfile`, `build-inputs.json`, `requirements.lock`, `requirements.windows.lock`, `README.md`: verified input hashes, pinned base digest, non-root build recipe, local reproduction and isolation instructions. No container image was built.
- `tests/raw-media-processing.test.ts`, `tests/authenticated-jpeg-processor.test.ts`, `tools/jpeg-processor/test_service.py`, `integration.test.ts`: persistence, migration, preview and real-codec/authentication tests.
- `package.json`: cap test-file concurrency at two to avoid large numbers of simultaneous Miniflare/native processes starving deadlines on this Windows host. Assertions and timeout limits are not weakened.
- Three handoff documents and this report. The companion M3_F6_TRUSTED_PROCESSOR_INTEGRATION.md retains the initial design and points here for final results.

Owner changes in `.gitignore` and `.vscode/settings.json`, ignored owner Wrangler configuration and existing OAuth credentials are preserved.

## Request flow and durable state

```text
verified owner + private upload intent / existing MediaStore asset
  -> raw_pending (raw intent consumed, output quota reserved, key/hash persisted)
  -> raw_ready (private immutable write and exact-byte reread)
  -> processing (60-second lease, at most three claims)
  -> received (authenticated output digest/policy/version)
  -> verified (independent subprocess decode, envelope and dimension checks)
  -> complete (NEW MediaStore asset + immutable evidence in one D1 batch)
```

Raw objects live under a tenant-hashed media/raw/v1 prefix, use neutral object MIME and never enter media_assets; ordinary media listing, draft attachments and publishing cannot select them. Originals are never rewritten. requestAsset reads through current MediaStore authorization and object-integrity validation, preserves that asset and creates a journaled raw copy. A unique original-asset binding provides idempotence; simultaneous unused reservations expire through the existing quota mechanism.

Output uses the existing media/v1 immutable object identity and finalization journal with one stored output intent. A retry therefore cannot silently create a second derivative. Output bytes are reread and hashed by MediaStore. The final D1 batch transitions the job and inserts immutable evidence and its completion event atomically. A failed batch cannot leave a successful job without its proof. Success lookup checks the proof again against the current asset and metadata hash.

Evidence binds organization, job, source key/hash, output asset/key/hash, metadata hash, normalization policy, processor version, evidence version 1 and assurance=unaccepted. Update/delete triggers reject evidence mutation; job identity/source/policy and events are protected too. This is normalization provenance, **not** a trusted media_verifications attestation. acceptedMediaProviders remains empty; the existing verification service continues to return blocked and no attestation.

previewPhoto calls the existing PhotoPublishingStore.preview with the derivative's ID. Its existing digest/manifest, draft version, grant, approval and pin checks remain authoritative. Processing provenance is a separate returned field marked processed_candidate/unaccepted/publishEligible=false. No Reel processing or live publishing path is enabled.

## Authentication, isolation and resource limits

The only processor URL is https://media-processor.internal/v1/jpeg/normalize, resolved by a server-injected binding. Requests carry no URL to fetch, R2 credential, user token or arbitrary object key. Tenant is a hash derived by the authorized backend, never accepted from a browser claim. A 32-byte random HMAC key signs a newline-delimited v1 purpose, environment, tenant, job UUID, nonce UUID, timestamp, source SHA-256, policy and processor version. Responses sign that exact request context plus output hash and fresh-process verification marker. Keys are non-extractable WebCrypto keys in the adapter; response hashes and envelope are independently checked.

The service accepts only local environment, a maximum 30-second-old timestamp (five-second future skew), exact image/jpeg, complete bounded body, matching hash and valid MAC. SQLite claims a nonce transactionally before codec work; replay after failure or service restart is denied. Expired nonce rows are pruned. Retry uses a new nonce but the same durable job/output intent. SQLite must persist across local service restarts; ephemeral per-instance SQLite is NOT an acceptable Cloud Run replay store.

No request logging, parser diagnostics, source bytes or credentials are emitted by the service. GET returns 404. Health is an offline version check. The HTTP service is single threaded on 127.0.0.1, uses bounded bodies and socket deadlines, and is a local harness—not a production public HTTP server. A reviewed ingress/rate-limiting adapter is required before cloud use.

Input/output cap: 2,000,000 bytes. Processor cap: 8,388,608 pixels, axis 4096, bounded marker count/scans/metadata, valid complete JPEG only. ICC is required and bounded; malformed or unknown colour is rejected. EXIF orientation precedes sRGB conversion; encoding starts from a fresh RGB canvas with no sensitive metadata. A second subprocess reopens exact output bytes, fully decodes and checks hash, dimensions, RGB/privacy properties. This is independent process state with the same pinned codec, not a second vendor implementation. Chromium additionally decodes the fixture outputs.

Worker adapter deadline is ten seconds and aborts/cancels streams. Each native subprocess has a four-second wall deadline. Linux child limits are five CPU seconds, 512 MiB virtual address space, 3 MB output files and 32 descriptors; Windows does not enforce those Linux limits. Child environments omit service secrets. Python socket APIs are disabled in codec children, but that is not a native-code network sandbox. Container network/syscall restrictions and memory/CPU enforcement require actual Linux tests. The proposed run profile is non-root, read-only root, bounded tmpfs, no network, no capabilities, no-new-privileges and PID/CPU/memory limits.

## Quota, failure and recovery policy

Native isolation caveat: the local service and decoder share an OS account. Removing secrets from child environment variables does not prevent compromised native code from reading same-user files. Before accepting real input, the credential-holding broker must run outside the codec sandbox, or an independently tested filesystem/syscall boundary must make key/nonce files inaccessible to codec workers. The Docker recipe alone does not establish that separation. No customer input was used.

Both raw and output reserve capacity using existing tenant limits (50 slots, 100 MB; pending actor/org limits unchanged). Each successful image consumes two slots; an existing-asset copy additionally retains the original. At most three processing claims, 60-second leases and one-second failure backoff. Automatic retries are not launched; an authorized owner retries the same job. A 15-minute output intent remains the recovery window; expired intents require operator reconciliation/new upload, never an invented successful proof.

An R2 acknowledgement loss retains the existing journal; missing/corrupt bytes cannot complete. A D1 failure after output creation leaves an identifiable output intent for recovery or deletion. Expired processing leases may be reclaimed; old workers cannot commit proof through a newer lease. No exactly-once external execution is claimed. discard first fences the job with a tombstone, then uses existing reference-aware asset deletion and deletes only its exact raw key. Repeat discard removes late raw writes. Raw quota is deliberately retained after discard: safe automatic release after confirmed quiescence remains a maintenance limitation, preventing undercounted delayed objects. No cleanup scans or modifies remote R2.

## Runtime provenance and dependency review

Windows-local venv: work/m3-f6/runtime, CPython 3.12.14, Pillow 13.0.0, libjpeg-turbo 3.2.0, LittleCMS 2.19. Installed only the related Pillow wheel inside this repository. Windows wheel SHA-256: ff3fe9eb621fbb9db4c4be33ab946f6bac5f98ab50ca8d3260503653656c961b. Linux wheel SHA-256: 42d63be3af4f9b951b199b0a9d23365d37ab14687e6d77b74940432c8515c4ca. Both downloaded artifacts matched [PyPI release metadata](https://pypi.org/pypi/Pillow/13.0.0/json). The Docker manifest response hash matched its registry digest, recorded in build-inputs.json. Linux wheel execution/native versions and completed image reproducibility are not verified.

The review found [Pillow 13 security fixes](https://pillow.readthedocs.io/en/stable/releasenotes/13.0.0.html), including JPEG geometry and EXIF-related issues. That prompted the local upgrade, rather than accepting the former 12.3 pin for deployment. [The SOF3/draft advisory](https://github.com/python-pillow/Pillow/security/advisories/GHSA-8g5g-8vmr-9782) concerns a path excluded by this parser, but that exclusion is not a substitute for updating the runtime. No claim of zero vulnerabilities or completed penetration review is made.

Pillow's wheel includes its license file; preserve its bundled notices. Pillow MIT-CMU/HPND-family, libjpeg-turbo IJG/BSD/zlib components and LittleCMS MIT require artifact-specific notice review. Base OS, Python, native libraries, SBOM and a fresh vulnerability scan remain release gates. No production dependency was installed or activated.

## Hosting and estimated monthly costs

Official provider pages were inspected during this work; amounts below are planning estimates, not account eligibility or invoices. USD, excluding tax. Assume 1 MB input + 0.5 MB output, one processing request/image, 30-day retention, 2 vCPU-seconds processing + 1 cold-start CPU-second/image, low concurrency and no minimum instances. Retained storage is 0.15/1.5/15 GB. The existing per-tenant caps mean high throughput must be distributed across tenants or paired with retention management; this estimate does not raise quotas.

| Architecture | 100/month | 1,000/month | 10,000/month | Security/acceptance constraint |
|---|---:|---:|---:|---|
| Cloud Run + R2, eligible unused allowances | ~$0 | ~$0 | ~$0.52 | Lowest estimated target; IAM/WIF, durable shared replay store and container acceptance still required |
| Cloudflare Containers basic + R2 | ~$5 | ~$5 | ~$5.56 | Includes Workers Paid minimum; durable proxy/replay and container acceptance required |
| Images transformations + R2 only | ~$0 | ~$0 | ~$2.58 | Not a complete replacement: independent decoder/provenance acceptance cost excluded; free plan stops new transforms at 5,000 |

Cloud Run model: one vCPU, 1 GiB, three billed seconds/image = 300/3,000/30,000 CPU and GiB seconds; within unused [request-based allowances](https://cloud.google.com/run/pricing) of 180,000 CPU seconds, 360,000 GiB seconds and two million requests. Free tier requires an eligible [billing account](https://docs.cloud.google.com/free/docs/free-cloud-features); eligibility and other consumption were not inspected. Scale-to-zero cold starts must be benchmarked against deadlines. No warm minimum, connector, NAT, load balancer or VPC fee is assumed.

Cloud Run output transfer at 10,000 images is 5 GB = 4.657 GiB. Assuming qualifying North America routing and 1 GiB unused transfer allowance, [network pricing](https://cloud.google.com/vpc/network-pricing) at $0.12/GiB gives ~$0.44. Destination/routing can change this. Registry assumption: one 0.3 GiB image, same region, below [0.5 GiB allowance](https://cloud.google.com/artifact-registry/pricing); pruning required. Builds: local, $0 provider build fee; alternatively four five-minute default e2-standard-2 builds fall inside the documented promotional [2,500 minutes](https://cloud.google.com/build/pricing), otherwise ~$0.12 at $0.006/minute. Optional scanning/logging costs are not included; price before enabling.

Containers model: basic 1/4 vCPU, 1 GiB, 4 GB disk. Three CPU seconds need ~12 seconds wall time; assume ten seconds extra awake time/image. At 10,000: 220,000 GiB-seconds, 30,000 CPU seconds and 880,000 GB-seconds. After [included usage and rates](https://developers.cloudflare.com/containers/platform/pricing/), estimated overage is $0.325 memory + $0.15 CPU + $0.0112 disk. Add $5 base and ~$0.075 R2 storage. Worker/DO requests, duration, replay writes and 5 GB egress are assumed within unused paid allowances; shared account use, long sleep delays and larger instances add charges. This is not a free hosting option; if Workers Paid already exists, its base is shared, not a second $5 subscription.

[R2](https://developers.cloudflare.com/r2/pricing/) model: two writes and up to eight reads/image, below unused operation allowances; storage over 10 GB is 5 GB at $0.015 = $0.075. Longer retention/tombstoned raw quota increases storage. D1 is already part of the app; indexed per-job queries and evidence writes must remain within actual account quotas and be measured. No account quota availability is assumed verified.

[Images pricing](https://developers.cloudflare.com/images/pricing/) includes 5,000 transformations; the next 5,000 on Paid costs $2.50. A [byte-stream binding](https://developers.cloudflare.com/images/optimization/transformations/transform-via-workers/) can avoid public R2 source URLs. Its exact ICC/orientation/metadata output and independent fresh decoder contract still require acceptance. It cannot be declared equivalent to the pinned native pipeline solely from its price. No additional free host is recommended without verified durable storage, identity and isolation; promotional credits are not sustainable free capacity.

**Recommendation:** Cloud Run is the lowest estimated operating-cost target, conditional on a reviewed workload-identity solution and durable shared replay service. Cloudflare Containers is the simpler single-cloud alternative if that identity work is disproportionate. Neither is deployable from this local harness today. If a new identity broker, paid Worker tier or network component is needed, re-price it before selecting Cloud Run; the table does not hide those unresolved prerequisites inside a zero-dollar claim.

## Exact owner configuration and rollout gates

1. Approve a deployment architecture and region, budget/account eligibility, data residency and retention. No resource has been created.
2. Provide a Linux container runtime for local isolation testing; use README's pinned inputs and restrictive run profile. Verify native versions, syscall/egress blocking, malformed corpus, time/memory kills, health, notices and image digest. No global runtime installation was attempted.
3. Replace local SQLite replay persistence with a shared durable claim service or reviewed Cloudflare DO gate. Cloud Run instance files disappear and cannot supply cross-instance replay protection. Keep default processing disabled until this is tested.
4. For Cloud Run, keep IAM invocation authenticated. [External workload identity federation](https://docs.cloud.google.com/run/docs/authenticating/service-to-service) requires a supported external issuer, constrained subject/audience, least-privilege invoker and audience-bound Google ID tokens. A Cloudflare Worker has no automatic Google identity. Ingress controls and IAM authentication are distinct; internet-reachable ingress may be necessary without approved private networking. Do not make the processor unauthenticated to avoid identity setup. Provisioning this federation/token adapter remains incomplete.
5. Provision a fresh staging-only 32-byte HMAC secret through the approved secret manager/Worker secret mechanism; mount it to the processor and import it server-side. Use separate production identity/key/store later. Never place values in Wrangler vars, repo, browser, model or logs. Rotation must invalidate expired request windows and preserve durable replay claims. Do not reuse Clerk/Instagram credentials.
6. Independent QA reviews this diff, immutable evidence, owner fences, cleanup/quota limits and preview integration. Acceptance of a trusted verifier is a separate explicit review; do not flip assurance values or copy candidate evidence into trusted attestations.
7. Only after separate authorization: take a fresh staging recovery bookmark, verify migration 0023 against current populated data, apply it to staging, then deploy inactive composition. No remote migration/deployment was performed here. Keep callback, egress, publishing and Cron disabled and R2 public domains/dev URL disabled.
8. Any later controlled retrieval or actual Instagram photo needs its own owner-approved content/account/time/budget and live Meta acceptance. This task supplies none of those approvals.

## Monitoring, shutdown and rollback

Monitor aggregate state counts, retries/lease expiry, quota held, output mismatch, replay/auth rejection and processing latency; do not log signed headers, raw keys/tenant identifiers or content. Alert on any hash mismatch and sustained failed/stuck jobs. Emergency action: disable injected processing capability, stop ingress and rotate the dedicated processor key; retain recovery evidence. Publishing/egress flags remain off throughout.

Rollback application composition to the prior Worker build after separate deployment authorization. Migration 0023 is additive, so keep its tables/evidence and held quota intact; old code does not consume them. Do not drop the journal or restore an old DB snapshot over subsequent valid data. Reconcile each job's output intent/object hash and references; delete only newly created unreferenced derivatives/raw copies through owner-authorized cleanup. A timed-out process is not proof that its write was canceled. Never bulk-delete media prefixes or alter original R2 objects.

## Verification ledger

Evidence lives in work/m3-f6. Initial failed/aborted runs are retained: unsupported strip-only TypeScript constructor syntax corrected; test transport changed from Node fetch to bounded node:http after an Undici stream assertion; SQLite handles explicitly closed; the deliberate trailing-payload fixture changed to expect rejection; sole-owner removal test corrected; concurrent test load caused one processor deadline and one Studio fetch failure. A prior full run lost its execution session, and another outdated overloaded run was stopped. NODE_OPTIONS rejected test-concurrency, so the supported test command now sets it directly. None of these runs is counted as a passing full suite.

| Final check | Actual result | Evidence |
|---|---|---|
| npm run check | PASS, exit 0; 354/354, 0 failed/skipped/cancelled; 797.95 seconds test duration; boundaries/typecheck/Worker+web builds pass | check-bounded.log |
| node scripts/ui-test.mjs | PASS, exit 0, 26 checks | ui-final.log |
| node scripts/local-studio-test.mjs | PASS, exit 0, 13/13; zero provider requests/browser exceptions | studio-final.log |
| node scripts/smoke-synthetic.mjs | PASS, exit 0; modern and legacy discovery/tenant/preview | smoke-final.log |
| npm run staging:prepare | PASS, exit 0, dry-run only | staging-final.log |
| Python 13 runtime test_processor.py | PASS, exit 0, 11/11 | processor13.log |
| Python 13 runtime test_service.py | PASS, exit 0, 6/6 | service13.log |
| JPEG_PYTHON + node --experimental-strip-types --test tools/jpeg-processor/integration.test.ts | PASS, exit 0, 1/1 integration scenario: four genuine successful normalizations, appended-data rejection, H1-stripped original rejection, replay/unauthenticated/context rejection, private R2/D1 persistence | integration13-final.log |
| node tools/jpeg-processor/browser-verify.mjs | PASS, exit 0, six independent browser decodes, 0 outbound requests | browser-decode13.log |
| Python health.py | PASS, exit 0, exact Python/Pillow/native version checks | health.exit |
| git diff --check | PASS, exit 0 | final handoff check |

Nine new TypeScript tests are included in the 354: seven raw/evidence/preview/migration tests and two authentication/deadline tests. Migration 0023 was applied to a populated local 0022 fixture; exact snapshots of users, organizations, memberships, assets, object operations and verifications were preserved; foreign_key_check returned no violations. Existing immutable-media and publishing tests cover the unchanged photo/carousel/Reels mechanisms. Mocks are used for fault injection and synthetic candidate provenance; the separate Python HTTP test performs actual decode/ICC conversion and fresh-process verification with local Miniflare R2/D1.

Unsupported/not run: Docker/Podman image build/run, Linux kernel resource/egress isolation, independent security reviewer, cloud IAM/WIF or shared nonce service, remote DB/R2 acceptance, billed load test, live Meta retrieval/publication. No skipped test is used to imply those gates passed. Input pins were verified; a reproducible executed container artifact was not produced.

## Final classification

- **Implemented and locally verified:** authenticated local service, genuine JPEG normalization, private raw/new-output persistence, immutable evidence, duplicate/retry/recovery boundaries, existing-asset authorization and photo preview compatibility, updated runtime corpus and required local checks.
- **Implemented but requiring independent QA:** new migration/service/auth/state/cleanup/preview code and dependency upgrade. GO to that review with the above limitations.
- **Blocked on owner configuration:** selected host/region/budget/data residency, dedicated identity and secrets, release approvals, fresh staging recovery bookmark and migration/deployment authorization.
- **Blocked on external infrastructure:** executed isolated Linux image, credential broker separation, shared durable replay claims, cloud ingress/IAM transport, full SBOM and operational monitoring acceptance. Raw quota release after confirmed quiescence remains an explicit maintenance follow-up.
- **Blocked on live Meta acceptance:** accepted trusted verifier, owner-authorized delivery/retrieval and real publication test. Egress, publishing, callbacks and Cron remain off; no first photo or M4 work.
