# M3-F10 Isolated Cloud Run Decoder — Local Verification Report

**Checkpoint:** F10-LOCAL-02  
**Date:** 2026-11-02  
**Branch / HEAD:** `m3-ai-content-studio` / `1d094bdb2570a800271b778273566f88b8fcb31c`  
**Scope:** Local implementation, builds, tests, and supply-chain disposition only. No Cloud Run deployment or cloud configuration was performed.

## Executive disposition

The F10 implementation is present locally and its applicable tests and images were independently rebuilt and exercised. The final images remain **local test artifacts**; passing Docker tests does not establish Cloud Run isolation or service acceptance.

| Area | Recommendation |
|---|---|
| Local F10 implementation and synthetic tests | **CONDITIONAL GO** — local behavior verified; dependency/license and Cloud Run acceptance gates remain open |
| Cloud Run decoder staging canary | **NO-GO** — no deployed Cloud Run isolation, IAM, egress, or AC1–AC13 evidence |
| Trusted media processing | **NO-GO** — Cloud Run isolation, independent F8 review, image CVE/license review, and durable writer-barrier evidence remain outstanding |
| Media egress or live Instagram publishing | **NO-GO** — not authorized or tested; existing gates remain disabled |

## 1. Git and interrupted-work inspection

- Branch and HEAD remained `m3-ai-content-studio` at `1d094bdb2570a800271b778273566f88b8fcb31c`.
- The existing F10 source, tests, container scripts, build scripts, templates, local image IDs, SBOMs, and run logs were present before this verification. The tracker still marked `F10-LOCAL-01` **IN_PROGRESS** and the final F10 report was absent.
- Local gateway and decoder images from the interrupted work were already present. They were rebuilt from the current source, templates, pinned bases, and cached wheel; fresh IDs and SBOMs were generated.
- Existing owner changes to `.gitignore` and `.vscode/settings.json` were preserved. Other uncommitted F8/F9F work was also preserved.
- No dependencies were installed and no manifests or lockfiles were changed.

## 2. Implementation verified

- A separate decoder service authenticates a Google-shaped caller token against a fixed audience, subject, email, signature, and bounded time claims. Its decoder configuration excludes private keys and secret fields.
- The gateway adapter obtains an audience-bound ID token from the Cloud Run metadata endpoint, disallows redirects, bounds response sizes and deadlines, verifies decoder receipts and hashes, and leaves results explicitly `assurance: "unaccepted"` and `publishEligible: false`.
- The broker retains the existing consume-before-decode and authorization-recheck-after-decode behavior. The decoder receives only bounded image bytes and returns a candidate; it has no D1/R2 binding, grant/channel key, provider credential, or storage capability.
- The decoder uses a fixed Python entrypoint and byte-only stdio, bounded input/output and deadline, and terminates its process group on timeout/cancellation. Its local image tests use Docker restrictions; Cloud Run is not shown to provide those exact flags.
- Missing, disabled, or unaccepted isolation configuration remains fail-closed. The Cloud Run example now passes only an inert public configuration inline; no secret binding was added. The boundary assertion prohibiting decoder secret bindings remains intact and now also validates that the template config matches the disabled example.
- The gateway and decoder configuration, Cloud Run templates, Dockerfiles, and preparation scripts remain inert/preparation-only. The Cloud Run template contains placeholders and is not an activation manifest.

## 3. Builds and tests

### Offline image builds

Both images were rebuilt locally with cached pinned bases and `--pull=false --network=none`. No registry push occurred.

```powershell
node scripts/build-processor-gateway.mjs
node scripts/build-processor-decoder.mjs
docker build --pull=false --network=none --platform linux/amd64 --iidfile work/m3-f10/gateway-image-id.txt -t webc-gateway-f10-local:latest work/m3-f10/gateway-context
docker build --pull=false --network=none --platform linux/amd64 --iidfile work/m3-f10/decoder-image-id.txt -t webc-decoder-f10-local:latest work/m3-f10/decoder-context
```

All four commands completed successfully. The image inspection confirmed Linux/amd64 and configured user `65532:65532`.

| Image | Local immutable image ID | Build manifest | Config digest |
|---|---|---|---|
| Gateway | `sha256:1c142a9491ea9bd0fb4a0ef6c3678603fe1518ea6ca71db52af4842666c9e600` | `sha256:470b1e1d0c848e2bf420ba4fa39e6f9bed04578cce0fe4dd8ad8f6cf43e02b83` | `sha256:ace300218df93453035dece61d9e8f7b93b032bbb016446b417e21d047717696` |
| Decoder | `sha256:c36ab723db481a3cb783acdc75707ad5c35a72725b97b6c425ad4980b605ba2d` | `sha256:706e406a87f09663362cf62e899a0d702d0e4f447cbb3ad98316c6285bde2bd0` | `sha256:7dd72984cd1d3f8270eaf0525e52745bea1f80a5ce0d859642ba066a082cfb83` |

Pinned bases: Node `24.22.0-bookworm-slim` at `sha256:a8efdaa8f2458a83ad61c9b8e957c94c2312a9e60604d5b9b093cf89ad9f5984`; Python `3.12.14-slim-bookworm` at `sha256:392307d22300de8b5986851a12d9176dfc0fc073e65bf6523ebd7dcbeb23564e`.

### Verification ledger

| Command | Result |
|---|---|
| `node --experimental-strip-types --test --test-concurrency=2 tests/processor-app.test.ts tests/processor-authority.test.ts tests/processor-decoder.test.ts tests/processor-gateway.test.ts` | **PASS, exit 0** — 22 tests; 22 passed, 0 failed/cancelled/skipped |
| `node scripts/processor-decoder-container-test.mjs` | **PASS, exit 0** — 12/12 local decoder container checks, including four real synthetic JPEG cases, malformed/oversize input, replay, observed process-group cancellation, disabled default, and log redaction |
| `node scripts/processor-gateway-container-test.mjs` | **PASS, exit 0** — 2/2 local gateway container checks; missing configuration fails startup and the adapter stays disabled |
| `npm run check` (final run) | **PASS, exit 0** — 411/411 tests; 0 failed, cancelled, or skipped; boundaries, typecheck, Worker bundle, and web build passed |
| `npm run check:boundaries` (after strengthening the template assertion) | **PASS, exit 0** |
| `npm audit --offline --json` | **Exit 0** — 0 advisories in the available cached npm audit data; cache freshness not established |
| `git diff --check` | **PASS, exit 0** after final report and handoff edits |

The first full-check attempt failed at the boundary assertion because an initial template edit referenced `secretName`. That was corrected by removing the secret binding, using a valid disabled public-config placeholder, and adding a check that it matches the disabled example. The boundary assertion was not weakened. The final full check and a separate post-change boundary check passed.

Container checks used synthetic identities and synthetic JPEGs only. They are **not** tests against Google IAM, Cloud Run, Cloudflare, Meta, or real media.

## 4. SBOM, licenses, and CVE disposition

Docker Scout `v1.27.0` generated SPDX reports from the final local image IDs using the local-image source; no registry pull was required:

- `work/m3-f10/decoder-final.spdx.json`: 218 package records; 40 records have no declared license or `NOASSERTION`.
- `work/m3-f10/gateway-final.spdx.json`: 302 package records; 30 records have no declared license or `NOASSERTION`.
- `work/m3-f10/f8-license-dispositions.json`: 70 exact-image records. It explicitly preserves unresolved statuses rather than asserting licenses not present in the scanner SBOM.
- `work/m3-f10/decoder-final-notices.json`: 107 installed license-notice files. The final decoder image's `/opt/decoder/NOTICE.txt` was checked and its SHA-256 is `affd678816daa5f3a7f45d245788d2dfa4310e02b7c91b4af6a5003bb627e39f`.
- `work/m3-f10/runtime-node-inventories.json`: bundled Node dependency inventory and lockfile hash.

### libXau

The pinned Pillow wheel contains `pillow.libs/libXau-154567c4.so.6.0.0`. The final decoder SPDX reports `libXau` version `1.0.9-3.el8` with `NOASSERTION`; the exact wheel-to-distro provenance/version has not been independently established. The official upstream `libXau-1.0.9/COPYING` notice was retrieved from [freedesktop.org](https://gitlab.freedesktop.org/xorg/lib/libxau/-/raw/libXau-1.0.9/COPYING), recorded at [libXau-1.0.9-COPYING.txt](../infra/processor/licenses/libXau-1.0.9-COPYING.txt), included in the decoder image notice, and verified in the rebuilt image. This resolves the upstream notice text, **not** the binary provenance or independent legal review; the SPDX license finding remains unaltered.

The Docker Scout CVE logs for F10 show that CVE scanning requires Docker authentication. No credentials were supplied and no sign-in was attempted. `trivy`, `grype`, `osv-scanner`, and `syft` were not installed. No scanner/database downloads were made. The offline npm audit returned zero findings from locally cached metadata, but it does not cover OS/Python/native image components and does not establish advisory database freshness.

**CVE disposition: BLOCKED / NOT VERIFIED for both final images.** The 38 remaining decoder package license attributions and 29 gateway package license attributions marked unresolved by the disposition script, plus libXau provenance/review, remain open. No vulnerability-free claim is made.

## 5. Cloud Run and recovery blockers

- No Cloud Run service, IAM policy, network/firewall, Secret Manager value, or Google resource was created or changed.
- The decoder template remains an inert example with internal ingress, placeholder VPC/network identifiers, disabled egress-deny example policy, bounded scratch, and a disabled configuration. Effective DNS/metadata egress controls, Cloud Run process/resource limits, IAM, startup/readiness, shutdown, concurrency, and deployed decoder behavior are **not verified**.
- Local Docker's read-only filesystem, `--network=none`, PID/capability limits, and process-group tests must not be represented as Cloud Run acceptance.
- The F9F late-R2-write result still applies: cancellation/lease expiry is not a storage-writer barrier. Quota retention and operator reconciliation do not prove all writers quiescent; the durable barrier remains required before releasing quota or deleting uncertain data.
- F8 independent acceptance and Google/Cloudflare AC1–AC13 remain uncompleted.
- `INSTAGRAM_MEDIA_EGRESS_ENABLED`, `INSTAGRAM_PUBLISHING_ENABLED`, Cron, and trusted processing were not enabled. No real Meta call or publication occurred.

## 6. Complete worktree file inventory

This is the complete Git status inventory at handoff. `M` means modified; `??` means untracked. The `.gitignore` and `.vscode/settings.json` changes are pre-existing owner work and were preserved.

```text
M  .gitignore
M  apps/processor-gateway/config.ts
M  apps/processor-gateway/http-server.ts
M  apps/processor-gateway/main.ts
M  docs/agent-handoff/CURRENT_STATE.md
M  docs/agent-handoff/DECISIONS.md
M  docs/agent-handoff/TASK_TRACKER.md
M  infra/processor/Dockerfile.gateway
M  infra/processor/cloud-run.activation.example.yaml
M  infra/processor/gateway-config.example.json
M  scripts/build-processor-gateway.mjs
M  scripts/check-boundaries.mjs
M  tools/jpeg-processor/README.md
?? .vscode/settings.json
?? apps/processor-decoder/config.ts
?? apps/processor-decoder/contract.ts
?? apps/processor-decoder/main.ts
?? apps/processor-decoder/native.ts
?? apps/processor-decoder/service.ts
?? apps/processor-gateway/accepted-decoder.ts
?? apps/processor-gateway/decoder-loader.ts
?? docs/M3_F8_CLOUD_RUN_DECODER_HOSTING_PROPOSAL.md
?? docs/M3_F8_INDEPENDENT_SECURITY_QA_REPORT.md
?? docs/M3_F9F_LINUX_AND_RECOVERY_ACCEPTANCE_REPORT.md
?? docs/M3_F10_ISOLATED_CLOUD_RUN_DECODER_REPORT.md
?? infra/processor/Dockerfile.decoder-service
?? infra/processor/cloud-run.decoder.example.yaml
?? infra/processor/decoder-config.example.json
?? infra/processor/decoder-egress-policy.example.json
?? infra/processor/licenses/libXau-1.0.9-COPYING.txt
?? scripts/build-processor-decoder.mjs
?? scripts/processor-decoder-container-test.mjs
?? scripts/processor-gateway-container-test.mjs
?? scripts/processor-supply-chain-review.mjs
?? tests/processor-decoder.test.ts
?? tests/processor-writer-race.test.ts
?? tools/jpeg-processor/collect_artifact_licenses.py
?? tools/jpeg-processor/linux_acceptance.py
```

The image archives, IDs, logs, SPDX, and generated reports under ignored `work/m3-f10/` are local evidence and are not Git-tracked.

## 7. Next gates

1. Complete independent attribution review for the unresolved SPDX components and confirm libXau's exact wheel-binary provenance.
2. Obtain an authorized CVE scan for the exact immutable gateway and decoder images with a current vulnerability database; do not infer safety from the npm-only offline audit.
3. Independently validate the decoder service on the exact deployed Cloud Run revision: IAM, network egress, metadata/DNS access, resource/process limits, shutdown/cancellation, logging, and full DC1–DC13/AC1–AC13 criteria.
4. Resolve durable all-writer proof and retain-quota/reconciliation operational controls.
5. Obtain fresh independent F8 review before any activation.

No deploy, IAM change, secret operation, remote migration, activation, real provider call, commit, or push was performed.
