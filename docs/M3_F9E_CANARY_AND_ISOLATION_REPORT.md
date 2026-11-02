# M3-F9E — Canary diagnostics and isolation report

Checkpoint **F9E-LOCAL-01**, 2026-11-02, Codex; branch `m3-ai-content-studio`. Local implementation only. Existing owner/private work preserved. No deployments, IAM changes, real secrets, remote migrations, processor activation, media egress, publishing, Cron, commit or push.

## Decision and gates

**NO-GO for real staging canary.** Local diagnostic/probe/hostname remediation is ready for owner configuration review. Linux isolation and all-writer quiescence remain BLOCKED. Independent F8 QA is deferred/not accepted. Real cloud AC1–AC13 acceptance is NOT RUN. Developer tests cannot accept those gates.

| Gate | Result |
|---|---|
| Owner configuration preparation | Ready locally; this report supersedes F9D hostname, diagnostic and local probe gaps |
| Linux isolation/accepted decoder | BLOCKED: Docker/Podman absent; WSL reports Linux not installed. No image built/executed or accepted OCI digest |
| Complete SBOM/license review | BLOCKED on exact image; hashed source/wheel license inventory exists |
| All-writer quiescence | BLOCKED: late raw/output writes reproduced; durable storage writer barrier absent |
| Independent F8 QA | BLOCKED/deferred, no independent acceptance claimed |
| Real cloud acceptance | BLOCKED/NOT RUN: actual STS/IAM/F2/authority/D1/R2/rollback evidence required |

## A. F2 aggregate operator export

Gateway exports a frozen fixed schema to an injected operator sink only with diagnosticsEnabled=true. Optional config defaults false, validates boolean type and rejects unknown fields. main.ts writes only this aggregate JSON to operator logs. Example processing/diagnostic flags remain false. No diagnostic HTTP route or new secret.

Fields: event/schema, authAccepted/authRejected, signatureVerified/signatureRedacted/signatureUnverified, unavailable/processingRejected/completed, busy/stopping. Only existing successful Google signature and claim verification increments signatureVerified. Exact Google signature-redaction marker increments signatureRedacted and denies 401; other rejection increments signatureUnverified. No request fields, identities, tokens, signatures, grants, cookies, payloads or exception text enter export. Logging failure cannot authorize requests. Tests assert exact schema, secret absence, default off, production denial and 401/404 behavior.

Later AC4 procedure: retain disabled config; select exact reviewed revision; enable diagnostics for an exclusive bounded canary window using the reviewed owner configuration process. Read operator Cloud Logging for jsonPayload.event="processor_gateway_aggregate" on that service/revision. Record counter deltas and HTTP auth verdict. Counts are cumulative per process, reset at restart, and snapshots must not be summed. Valid intact delivery increases authAccepted/signatureVerified together; redacted delivery increases authRejected/signatureRedacted and denies. Absence of logs proves neither outcome; platform IAM may deny before the gateway. Review platform log privacy separately. No real Cloud Run token delivery observed here. Failed F2 requires stop/fallback architecture review; unsigned claims remain forbidden.

## B. Controlled negative probes

`tools/processor-canary/probes.ts` requires explicit enabled=true, staging and a Cloud Run-shaped service origin. No normal-user route accepts fault controls. Boundary checks recursively forbid importing this module into apps/packages. It never synthesizes successful service responses or changes remote IAM/services.

| Probe | Implementation/evidence |
|---|---|
| Wrong subject/environment/audience, expired/future | Caller signs negative claims in memory. Integration uses ephemeral ES256 test signer and JWT condition simulator; future includes nbf. Local simulation is not Google acceptance |
| Exact signed-grant replay | Bounded capture of actual gateway request; same grant/MAC/body, one-shot direct replay, no new app call/grant; rejected without another decode; disposed, never logged |
| STS/IAM failure | Scoped transport 503, no infrastructure shutdown |
| Cloud Run timeout | Wait for caller's actual abort deadline without contacting/stopping Cloud Run |
| Authority rejection | Scoped authority transport 403 |
| D1 authority unavailable | Authority-only D1 prepare throws; main application DB remains available. Generic harness also offers transport outage |
| Decoder unavailable | Canary decoder throws without fallback |
| Owner revocation/cancel during decode | Awaited harness callback performs real local D1 revocation/application cancellation; post-decode completion denied |

Existing full application integration now runs these reusable hooks through issuer → STS simulator → IAM fixture → gateway → durable authority. Every failure preserves evidence baseline; readable negative statuses have publishEligible=false. Revoked owner cannot read afterward. Positive evidence stays unaccepted and nonpublishable. Cross-tenant, disabled processor, abort, stale lease, evidence/storage failure coverage remains.

Later cloud testing needs an isolated operator harness, synthetic tenant/jobs, reviewed transports and an in-memory signer already deliberately trusted by the canary issuer. Do not relax subject/environment/audience/time conditions. Record actual Google negative rejections separately from injected outages. A non-200 replay alone is insufficient: confirm gateway authentication succeeded, the authority rejected the consumed nonce and decoder count did not increase; unrelated 401/timeout/outage is inconclusive. No probe signer/grant credentials enter the decoder. During-decode real cloud tests additionally require bounded pause/acknowledgment support in the independently accepted adapter; local callbacks are not a deployed pause facility. The default-offline F9D CLI still cannot declare cloud acceptance.

Use F9D exclusive-window before/after evidence, attestation, replay, quota and outbound-provider counts. Stop on accepted evidence, publishEligible true, Meta traffic or unexpectedly successful negative. Preserve uncertain uploads/quota. Real AC1–AC13 remain NOT RUN.

## C. Authority hostname

Shared exact staging origin is now `https://processor-authority.webc-staging.aiwebc.in`. Main composition, gateway validator, authority predicate and public main/authority/gateway templates agree. Authority route matches exactly. Production roots, HTTP, wildcards, alternate hosts, workers.dev, ports, paths/trailing slash, missing/mismatched values fail. Deployment-validator fixture URLs updated; generic low-level transport fixtures need not be deployment pins. Private Wrangler files and existing owner Cloud Run changes untouched. This supersedes historical invalid authority placeholders in F9B/F9C/F9D for future configuration. No DNS/deployment action.

## D. Linux artifact — BLOCKED

Verified cached wheel: pillow-13.0.0-cp312-cp312-manylinux_2_27_x86_64.manylinux_2_28_x86_64.whl; SHA256 `42d63be3af4f9b951b199b0a9d23365d37ab14687e6d77b74940432c8515c4ca`. Base pin: python:3.12.14-slim-bookworm@sha256:392307d22300de8b5986851a12d9176dfc0fc073e65bf6523ebd7dcbeb23564e. Health requires Python3.12.14/Pillow13.0.0/libjpeg-turbo3.2.0/LittleCMS2.19.

prepare_artifact.py verifies wheel and creates a new exclusive decoder-only context plus source/wheel-license hashes. Prepared `work/m3-f9e/decoder-context/source-inventory.json` explicitly records artifactDigest=null, linuxExecuted=false, completeSbom=false. Source hash is not OCI digest. Existing README records license families; complete base/native licenses and independent security review pending.

Runner enforces no pulls/network/credentials/mounts/socket/ports; nonroot65532; readonly root; cap-drop ALL/no-new-privileges; CPU1/RAM512Mi/swap512Mi/PIDs16/tmpfs16Mi noexec,nosuid,nodev; FD/core limits; bounded bytes/deadline. Confirmed creation, daemon-owned force removal and absence check required; uncertain cleanup is not proof. Runner accepts full immutable local sha256 configuration ID or repository digest, never floating tags; preserve distinction for deployment.

F7 container_probe additionally checks CPU quota, scratch capacity, PID exhaustion and a live forked writer timeout/removal, alongside existing network/root/capabilities/socket/memory/real decode checks. These Linux checks NOT RUN. Local Python syntax/regressions cannot prove Linux isolation. Container termination cannot establish all application storage writers stopped.

Later on owner-approved local Linux Docker host (PowerShell commands from repository root; exact pinned base must already exist):

```powershell
python tools/jpeg-processor/prepare_artifact.py work/m3-f6/linux-wheels/pillow-13.0.0-cp312-cp312-manylinux_2_27_x86_64.manylinux_2_28_x86_64.whl work/m3-f9e/linux-context
docker image inspect python:3.12.14-slim-bookworm@sha256:392307d22300de8b5986851a12d9176dfc0fc073e65bf6523ebd7dcbeb23564e
if ($LASTEXITCODE -ne 0) { throw 'Pinned base unavailable; STOP' }
docker build --pull=false --platform linux/amd64 --network=none -f work/m3-f9e/linux-context/Dockerfile.decoder -t webc-jpeg-f9e-local work/m3-f9e/linux-context
if ($LASTEXITCODE -ne 0) { throw 'Build failed' }
$decoderId = (docker image inspect --format '{{.Id}}' webc-jpeg-f9e-local).Trim()
if ($LASTEXITCODE -ne 0 -or $decoderId -notmatch '^sha256:[a-f0-9]{64}$') { throw 'Immutable ID missing' }
docker image inspect $decoderId > work/m3-f9e/image-inspect.json
if ($LASTEXITCODE -ne 0) { throw 'Image inspection failed' }
docker image save --output work/m3-f9e/decoder-image.tar $decoderId
if ($LASTEXITCODE -ne 0) { throw 'Image archive failed' }
Get-FileHash work/m3-f9e/decoder-image.tar -Algorithm SHA256
python tools/jpeg-processor/container_probe.py $decoderId
if ($LASTEXITCODE -ne 0) { throw 'Isolation failed' }
```

Retain inspect record, configuration ID, archive hash, repository digest if present, source inventory and exact probe output. Archive/configuration hashes cannot substitute for registry manifest digest in Cloud Run. No accepted registry artifact exists. accepted-decoder.mjs placeholder remains until independent Linux/transport acceptance.

Exact inventory command (same confined image):

```powershell
python tools/jpeg-processor/collect_artifact_inventory.py $decoderId work/m3-f9e/runtime-inventory.json
if ($LASTEXITCODE -ne 0) { throw 'Artifact inventory failed' }
```

Dependency inventory without host mount/secret: on the operator Python host, import `run` from tools/jpeg-processor/container_probe.py, read artifact_inventory.py into code, call `run(decoderId,code)`, require returncode=0, parse stdout JSON and save runtime-inventory.json. It executes under the same profile; no network/mount is added. It collects Python distributions/license hashes, native versions and dpkg packages but completeSbom remains false. Full SPDX/CycloneDX generation needs a separately reviewed immutable scanner/provenance and saved exact image, including bundled native libraries/base notices. No scanner version or full SBOM is fabricated. F8 must review restrictions, live-child removal, native corpus and adapter on the exact digest.

## E. All-writer result

Raw createOnce/derivative finalize may already be dispatched when cancellation or D1 lease changes. Conditional D1 transitions fence completion/evidence but cannot atomically revoke R2 requests. Regressions reproduce raw arriving after cancel/expiry/explicit tombstone and output arriving after expiry/cancel; evidence remains absent, quota held and raw preserved. Reconciliation cannot resurrect tombstone.

No runtime supplies the server-injected durable releaseDiscardedQuota barrier. Missing/false proof retains quota. Timers, repeated stat/cleanup and decoder absence cannot replace it. Explicit owner discard remains distinct from automatic cleanup; no new deletion/release route or automatic original deletion. Diagnostics expose quiescenceProven=false and quotaReleaseBlocked=true. Safe release needs durable per-job admission closure plus terminal acknowledgment/reconciliation for every raw/output writer, including unknown storage acknowledgment. Current independent D1/R2 interfaces cannot prove it. **BLOCKED; retain quota and operator reconciliation.**

## Files and verification

Changed: gateway config/gateway/main; staging keys/app config; public main/authority/gateway templates; canary module/boundary checker; processor app/authority/gateway/identity/canary tests; raw-processing tests; decoder runner/probe/test/README and preparation/inventory scripts; report and all handoffs. Earlier owner/F9C/F9D changes preserved.

Focused processor 18/18 PASS; all-writer 2/2 PASS; typecheck PASS; pinned Windows Python 20/20 PASS; existing local F7 transport/adversarial 4/4 PASS. Full/browser/preparation results being collected. Linux build/isolation/full SBOM/cloud checks NOT RUN/BLOCKED.

Docker references verified 2026-11-02: [create](https://docs.docker.com/reference/cli/docker/container/create/), [inspect](https://docs.docker.com/reference/cli/docker/image/inspect/), [save](https://docs.docker.com/reference/cli/docker/image/save/). Existing F7/F9D reports remain design sources.


Prepared source inventory SHA256: `7557efd5e8711e728d249b58a3b72c2b77fd30981fe8249869403acf304201e3`; 8 hashed build inputs and 1 wheel license notice files. This identifies local preparation only.

Additional completed checks: UI27/27; integrated Studio13/13; synthetic smoke PASS; staging:prepare local dry-run PASS; offline activation/preflight11/11; PowerShell runbook2/2 syntax PASS; decoder Python syntax PASS; git diff --check PASS. Full npm check pending final collection.


Verification correction: initial full npm run check completed 399/400 with one stale F9B template assertion requiring example.invalid. Updated only that assertion to require the approved exact authority origin; focused issuer suite 10/10 PASS. Initial output retained at work/m3-f9e/check-initial.log. Full check rerun in progress; do not interpret initial run as PASS. All build/check final status pending below.


## Final verification — F9E-LOCAL-01

Fresh full `npm run check` rerun **400/400 PASS**, zero failures/skips/cancellations; exit0. Boundaries, strict typecheck, Worker local bundle and Vite build PASS; test duration 1,029,708.7652ms. The initial stale-assertion failure and focused correction above remain part of the ledger. UI27/27 PASS; Studio13/13 PASS; synthetic smoke PASS; staging:prepare dry-run PASS; separate offline activation/preflight11/11 PASS; focused processor18/18, quiescence2/2, corrected issuer10/10, Python20/20, local F7 transport/adversarial4/4 PASS. Runbook2/2 and Python/probe syntax PASS. git diff --check PASS. Logs: work/m3-f9e/. Unsupported Linux artifact/build/probe/SBOM and real cloud checks explicitly NOT RUN/BLOCKED.

Local A/B/C remediation is DONE (developer verification); D Linux isolation and E durable all-writer proof remain BLOCKED. Overall F9E acceptance remains BLOCKED. Ready for owner configuration review; not ready to activate. Independent F8 and real cloud acceptance remain pending. Next: owner provides reviewed Linux runtime, executes exact immutable-artifact/corpus/resource/child-termination inventory procedure, supplies independently accepted adapter and complete SBOM/license review; resolve durable writer barrier or retain quota; obtain F8 review; then separately authorize real staging AC1–AC13. No activation implied. Branch/HEAD unchanged: m3-ai-content-studio / 34cb11a6fbd864a36d08d01d80799aa4652898dd.
