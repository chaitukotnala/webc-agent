# M3-F9F - Linux isolation and recovery acceptance report

Checkpoint **F9F-LOCAL-01**, 2026-11-02 (Asia/Calcutta), Codex. Branch m3-ai-content-studio, baseline HEAD 1d094bdb2570a800271b778273566f88b8fcb31c. Started from committed F9E checkpoint. Only owner .gitignore and .vscode/settings.json were dirty/untracked; preserved byte-for-byte. Private Wrangler configuration/secrets untouched. No remote infrastructure, IAM, secrets, migrations, activation, media egress, publishing, Cron, commit/push or M4 work.

## Verdict

**GO for independent F8 review of the local reference artifact and recovery evidence. NO-GO for staging activation.** Local Linux execution is now demonstrated on the exact pinned artifact; this supersedes F9E's unavailable-runtime blocker only. It does not certify deployment-specific isolation, supply a cloud decoder adapter, establish all-writer storage quiescence or accept real cloud behavior. F8/license/security review and owner cloud acceptance remain outstanding.

| Area | Status |
|---|---|
| Pinned offline build and local Linux confinement | Developer evidence PASS; exact identities below |
| Real JPEG positive/adversarial corpus | PASS through the same immutable image |
| Timeout and explicit child cancellation | PASS with child startup acknowledgment, observed parent/child and daemon container removal/absence |
| SBOM/dependency/license collection | Generated SPDX2.3 and installed inventories; 40 unspecified declared-license fields and independent review remain |
| Durable all-writer proof | BLOCKED; no conclusive storage barrier in current architecture, raw quota retained |
| Cloud decoder hosting/adapter | BLOCKED; accepted-decoder.mjs absent; Docker Desktop controls do not establish Cloud Run confinement |
| Independent F8 QA | Ready for review, not independently accepted |
| Owner configuration/real cloud AC1-AC13 | Prepared but NOT EXECUTED/NOT ACCEPTED |
| Staging activation | NO-GO |

## Artifact identity and provenance

Docker Server29.9.2, linux/amd64. Cached base had exact approved digest but only python@digest alias; tag-plus-digest lookup failed. Added a local tag alias after verifying the cached RepoDigest/platform. No pull, dependency change or alternate base. prepare_artifact.py verified wheel SHA256 and produced exclusive work/m3-f9f/decoder-context. Build: docker build --pull=false --platform linux/amd64 --network=none -f work/m3-f9f/decoder-context/Dockerfile.decoder -t webc-jpeg-f9f-local work/m3-f9f/decoder-context. Pip used --no-index/--require-hashes with the cached wheel. No build credentials, host secrets or network-enabled RUN.

Base: python:3.12.14-slim-bookworm@sha256:392307d22300de8b5986851a12d9176dfc0fc073e65bf6523ebd7dcbeb23564e.
Linux wheel: pillow-13.0.0-cp312-cp312-manylinux_2_27_x86_64.manylinux_2_28_x86_64.whl, SHA25642d63be3af4f9b951b199b0a9d23365d37ab14687e6d77b74940432c8515c4ca.
Source inventory SHA2567557efd5e8711e728d249b58a3b72c2b77fd30981fe8249869403acf304201e3 (identical build inputs to F9E).

| Identity | Actual SHA256 |
|---|---|
| Local OCI image index / Docker .Id / RepoDigest | 6400c16af1ac290fbd99c21e81c6d20fea33ace336fe15a7a8732be289b20e8d |
| Linux/amd64 image manifest | a2f987fbc1fb85b0b5ba234f7ffe6daba4a43728d9ab971a499eb9d42326149b |
| Image configuration | 5b74362b4b640add3ba85a9a470a2e654651c75ecdbd9a422d24f9868856deac |
| Saved decoder-image.tar archive | a7b030edc3e53d4a6db72001644d649a87ae77b0fbfbda3ef5248ace7b2ffb32 |

Local RepoDigest: webc-jpeg-f9f-local@sha256:6400c16af1ac290fbd99c21e81c6d20fea33ace336fe15a7a8732be289b20e8d. Nothing was uploaded to a registry. Modern Docker's .Id here is the OCI index, not the configuration digest. Saved OCI-layout archive contains the index, platform manifest/config and attestation. Verified all **15 reachable blob hashes** directly from archive; no extraction/mutation. Preserve all identities separately; archive hash does not substitute for image digest. Registry publication and deployment identity remain future owner actions.

## Linux execution evidence

Existing container_probe.py passed unchanged. Extended linux_acceptance.py final **17/17 groups PASS**, with its reference group containing all 13 existing F7/F9E checks; these are grouped checks, not 17 repository unit tests.

| Group | Actual checks |
|---|---|
| Reference 13 | Nonroot65532/no processor env; no-new-privileges/capabilities; no socket/service module; root write denied; metadata-network denied; memory/PID cgroup bounds; CPU quota; tmpfs bound; PID exhaustion; forced live-writer timeout; memory exhaustion rejected; real decode; near-zero decode deadline cleanup |
| Four positive JPEG groups | Baseline, progressive, EXIF orientation6 and linear ICC; source/output hashes, pinned processor version, metadata removal, fresh confined decode verification, orientation pixels/dimensions and actual linear-to-sRGB pixel conversion |
| Eight negative JPEG groups | Truncated, appended payload, concatenated images, invalid ICC, dimension bomb, segment bomb, metadata bomb, malformed bytes; no successful decode |
| Unknown-colour/CMYK group | Both fail closed inside the same image |
| Acknowledged child timeout | Child writes scratch then emits readiness marker; timeout counts only after marker; force-removal and absence confirmed |
| Explicit cancellation | Observe readiness after child scratch write, docker top confirms parent+child, force-remove named container, attached CLI exits and no container survives |
| Mount/syscall/network group | Seccomp filter mode2, loopback-only interface, tmpfs noexec/nosuid/nodev, nonroot, no secret mount |

No image pulls, bind mounts, socket, host ports or secrets in decoder. Resource profile: CPU1, RAM512Mi/swap512Mi, PIDs16, scratch tmpfs16Mi, root readonly, UID/GID65532, cap-dropALL, no-new-privileges, FD32/core0, bounded input/output, <=10-second decode budget. Kernel/default Docker seccomp is present; this is not an independently tailored syscall profile or escape-proof certification. Test helper code runs only in the local acceptance harness.

Final zero surviving webc-probe-/webc-decoder- containers, and child/CLI termination checks pass. This demonstrates tested namespace/container lifecycle under this Docker host; unrelated containers were neither stopped nor removed. It does not prove raw/output R2 writer quiescence, survival after daemon/host failure or a Cloud Run isolation boundary.

Harness issues encountered and corrected: initial Python quoting syntax and Windows command-length limit when embedding normalized output. Verification now supplies small synthetic source bytes and independently decodes inside the image. Image/pins unchanged. One offline archive verifier used an incorrect file-size accessor; corrected to tar member metadata before completing all hash checks. These tooling errors are not recorded as isolation passes. Initial extended16/16 and final17/17 outputs are retained separately.

## SBOM and license review

Installed Docker Scout v1.27.0, commit1be68946eb316438e64568a2a8f1d4858ba9ba21, executable SHA256ec3f3c32ac5170d74cbcaa7903aca467a9fe421190147ca71314d3af220acfbb. Reviewed installed CLI help and official local:// source/SPDX documentation before use. No scanner download or dependency update. docker sbom plugin was unavailable; installed Scout was sufficient. Command: docker scout sbom --format spdx --output work/m3-f9f/sbom.spdx.json local://sha256:6400c16af1ac290fbd99c21e81c6d20fea33ace336fe15a7a8732be289b20e8d. Local-only source prevents registry fallback; no image publication.

Generated SPDX2.3: **217 package records** (CLI reported182 indexed packages; records include component/file package representations and duplicates, not 217 unique runtime dependencies). Creator docker-scout-1.27.0. Includes Pillow13.0.0/libjpeg3.2.0/Python3.12.14; runtime health additionally verifies LittleCMS2.19. Independent confined inventory records exact installed dpkg/Python package versions. It intentionally retains completeSbom=false because that inventory itself is not a complete SBOM; separate SPDX exists.

Collected **107 installed notice files** with text and hashes, including Python LICENSE.txt, Pillow bundled notices and base OS copyright files. Excluded Python code files merely living under a licenses directory. Earlier109-entry raw collection retained as intermediate. Scout declares Pillow MIT-CMU and libjpeg BSD-3-Clause OR IJG; **40 records have missing/NOASSERTION declared license**. Native bundled component coverage (including LittleCMS), declared/concluded license reconciliation, obligations and CVE/security review remain independent F8/release tasks. Generated SBOM and collected notices are not legal/security approval. No claim of a clean vulnerability scan; no database update/network vulnerability analysis run.

## Durable writer recovery investigation

Inspected RawMediaProcessing raw upload/conditional transitions/evidence batch/cancel/tombstone/reconcile/quota-release paths, R2MediaStorageAdapter and MediaStore operation claims/finalization. Raw writes are represented by media_processing_jobs (raw intent/source identity); derivative writes by output_intent and media_object_operations (state/lease/attempts). Unknown acknowledgment remains uncertain; absence of a journal entry does not prove an old request cannot still dispatch a write. Existing owner diagnostics expose job/writer state and quota-release blocker without keys or media.

R2 adapter timeout races the put promise; it cannot cancel the accepted storage operation. D1 lease/actor/state predicates deny stale job completion and processing evidence, but they cannot retract a dispatched R2 request. Repeated HEAD, lease expiry, request/container termination, timestamps or local tracking of currently live promises cannot fence an older/crashed Worker. Replica-local drain cannot cover all writers. Additional durable admission/fencing semantics across every raw/output dispatch and terminal storage acknowledgment would require an architecture change; no such proof exists in the current interfaces. This is a source-based engineering conclusion, supported by the actual local R2 race, not a claim about production R2 failure rates.

New processor-writer-race.test.ts delays an actual Miniflare R2 put beyond the real adapter timeout, cancels the job, expires time, then lets the put commit. Actual bytes appear afterward. Reconstructed service cannot complete the job or release quota; diagnostics retain quotaReleaseBlocked=true/quiescenceProven=false, reconciliation cannot resurrect it, another tenant is denied, evidence stays absent and raw bytes are not auto-deleted. Existing late-output tests and conditional completion/replay tests also pass. Already-admitted finalization may leave a private candidate object/journal; this report does not claim cancellation prevents every storage write or artifact creation. No processor completion evidence or publishable trust is granted by that orphan. Reconciliation and retained quota remain required. Local Miniflare is not remote cloud acceptance.

**All-writer proof remains BLOCKED.** Retain raw quota; no release authority supplied, automatic deletion introduced or originals deleted. Uncertain storage journals/data remain recoverable. This is the focused remaining recovery blocker. No schema/runtime redesign or new maintenance route was introduced. Owner cancellation is not storage cancellation.

## Independent F8 QA scope

GO to review/reproduce this exact local artifact and hash manifest. Reviewer must verify source/image relationship and base provenance; host/kernel/runtime and cgroup limits; seccomp/filesystem/network isolation; adversarial corpus and positive pixel behavior; timeout/cancellation/child cleanup and creation/daemon failure cases; bounded output/errors; SBOM native coverage/licenses/CVEs; raw/output race/tenant/replay/recovery consistency and held quota. Independently approve or reject the residual all-writer limitation. F8 acceptance requires its own signed findings, not this developer verdict.

A hosting-specific decoder transport still needs architecture/owner review. Cloud Run cannot be assumed to provide this Docker CLI profile or Docker daemon. Existing accepted-decoder.mjs remains absent; no same-process fallback or credential-bearing decoder added. Independent reviewer must accept the actual transport/runtime and cancellation semantics before gateway readiness or staging activation can pass.

## Google Cloud / Cloudflare owner prerequisites

Use F9D/F9B preparation only after separate owner authorization; nothing executed here. Confirm staging project, region asia-south1, budgets and request ceiling. Exact WIF issuer/public JWKS/subject+env condition; keyless invoker with roles/iam.serviceAccountOpenIdTokenCreator only on that SA; roles/run.invoker only on one service; separate minimally privileged runtime SA; no static SA keys. Only required config/channel secrets, no grant key in gateway/decoder. Accepted final gateway and deployment-specific decoder image/transport digests required.

Keep IAM required, ingress all, max1/min0/concurrency1, bounded CPU/RAM/timeout, nonroot. Confirm issuer service binding, authority exact https://processor-authority.webc-staging.aiwebc.in, split grant/channel keys, main staging bindings, migrations0023/0024 checksum/local preflight and approved remote inventory before any later migration. Keep processor/issuer/authority, media egress/publishing and Cron disabled until every gate passes. Then owner-authorized AC1-AC13 must prove actual STS/IAM/F2 signature behavior/auth verdict, authority reachability, replay/tenant/revocation/outage/cancel recovery, no accepted evidence/publishEligible and zero Meta calls; test rollback and preserve D1/R2/newer data. Docker-local success does not accept these cloud cases.

## Complete changed-file inventory

- tools/jpeg-processor/linux_acceptance.py: exact-image corpus, policy and observed child termination evidence harness.
- tools/jpeg-processor/collect_artifact_licenses.py: confined installed notice collection.
- tools/jpeg-processor/README.md: executed F9F procedure and remaining boundary gates.
- tests/processor-writer-race.test.ts: actual local R2 late-write/cancel/restart/tenant regression.
- docs/M3_F9F_LINUX_AND_RECOVERY_ACCEPTANCE_REPORT.md: this handoff.
- docs/agent-handoff/CURRENT_STATE.md, TASK_TRACKER.md, DECISIONS.md: matching F9F checkpoint/status/evidence.

All executable evidence, image archive, build context, SBOM, notices and logs are under ignored work/m3-f9f; they are not Git-tracked. No other source/config/dependency change. Owner .gitignore, .vscode/settings.json, private Wrangler/secrets preserved. Review pack must include saved evidence artifacts, not just this Markdown.

## Verification ledger

Linux final17/17 grouped checks PASS, including reference13. Focused storage/race/authorization/replay/recovery18/18 PASS; existing F7 genuine Windows broker integration/transport/adversarial5/5 PASS (distinguished from Linux image tests). UI27/27 and Studio13/13 PASS. Synthetic smoke and staging local dry-run PASS. Full repository check still running; final counts recorded below. Independent F8, cloud deployment, remote migrations, real STS/IAM/Cloud Run acceptance and hosting adapter acceptance NOT RUN.

## Reproduction and evidence

From repository root, reuse the saved immutable image with no pull; exclusive output paths must be new:

```powershell
$decoderId='sha256:6400c16af1ac290fbd99c21e81c6d20fea33ace336fe15a7a8732be289b20e8d'
python tools/jpeg-processor/linux_acceptance.py $decoderId work/m3-f9f/review-linux.json
if ($LASTEXITCODE -ne 0) { throw 'Linux acceptance failed' }
python tools/jpeg-processor/collect_artifact_inventory.py $decoderId work/m3-f9f/review-runtime.json
python tools/jpeg-processor/collect_artifact_licenses.py $decoderId work/m3-f9f/review-notices.json
node --experimental-strip-types --test tests/processor-writer-race.test.ts
```

Evidence hashes (SHA256):

- decoder-image.tar: `a7b030edc3e53d4a6db72001644d649a87ae77b0fbfbda3ef5248ace7b2ffb32`
- sbom.spdx.json: `8ff0b92218a4a536802777f9ef3ba80cec1c0988ad791f137d3822a6116248e0`
- image-inspect.json: `7d200c0c5e986f8758a447b9c05fcd305e89bf2b8c604885d32242c2ba6ea059`
- runtime-inventory.json: `3379674ba1a6c2298025d2bee2a6393c1ef85e7759be02d7d6c533ddd65de104`
- license-notices-final.json: `fd7511c7692ea13d8c276f185e7b9efcecdc7d11a08b057c04d4dae79e8fff1c`
- linux-acceptance-final.json: `3ec5969dbf2b304ff71b43491981546555024fd10806f1ed3ce4e7f68c5c5d5c`

Evidence manifest: work/m3-f9f/evidence-manifest.json. OCI index/manifest/config blobs, archive index, inspect and build logs retained alongside final Linux JSON. No registry artifact was uploaded.

Sources reviewed2026-11-02: [Docker Scout SBOM/local source](https://docs.docker.com/reference/cli/docker/scout/sbom/), [Docker build network/pull controls](https://docs.docker.com/reference/cli/docker/buildx/build/), [R2 Workers API](https://developers.cloudflare.com/r2/api/workers/workers-api-reference/), [Google service-account roles](https://docs.cloud.google.com/iam/docs/service-account-permissions), [Cloud Run identity](https://docs.cloud.google.com/run/docs/securing/service-identity). Existing F7/F9B/F9D/F9E repository reports remain architecture sources. Source/interface conclusions and observed test results are distinguished from provider guarantees.


## Final verification and disposition - F9F-LOCAL-01

Fresh `npm run check` **401/401 PASS**, zero failures/skips/cancellations, exit0; boundaries, strict typecheck, Worker bundle and Vite build PASS. Test duration813,277.8685ms. UI27/27 PASS; Studio13/13 PASS; smoke and staging local dry-run PASS; focused recovery/race/tenant/replay18/18 PASS; F7 genuine Windows broker/transport/adversarial5/5 PASS; offline preparation/preflight11/11 PASS. Linux final17/17 groups PASS (reference13 included); SPDX/inventory/notices collected and15 OCI blobs verified. Runbook1/1 and new Python syntax PASS; final diff check PASS. No failed required repository regression. Harness-only corrections disclosed above; final ledger collection also corrected a Windows log-encoding parse, without rerunning or relabeling checks.

F9F local Linux evidence collection DONE. Broader completion target remains BLOCKED by durable all-writer proof (retain quota) and deployment-specific decoder hosting/adapter (accepted-decoder.mjs remains absent). F8/license/security and real cloud acceptance NOT ACCEPTED/NOT RUN. **GO independent F8 review of the exact local reference artifact; NO-GO staging activation.** Next: independently reproduce saved image/evidence and review native SBOM/licenses/CVEs; owner/Astra resolves cloud decoder boundary and durable writer-proof decision; separately authorize owner configuration/real AC1-AC13 after gates. No remote/Git action or M4 work.
