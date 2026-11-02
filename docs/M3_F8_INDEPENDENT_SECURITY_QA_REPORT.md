# M3-F8 Independent Security QA Report

## Executive decision

No high-confidence exploitable vulnerability was identified in the reviewed local implementation. The controls demonstrated by the local tests and the F9F Linux image are useful evidence, but they do not establish Cloud Run isolation or real Google/Cloudflare acceptance.

| Area | Recommendation |
|---|---|
| Local implementation | **CONDITIONAL GO** for local candidate processing and independent reproduction only |
| Real staging canary | **NO-GO** until a hosting-specific decoder boundary is implemented and independently accepted, then cloud AC1–AC13 are completed |
| Trusted processor activation | **NO-GO** until Cloud Run decoder isolation, image/runtime controls, and authorization/recovery canaries are independently accepted |
| Live Instagram publication | **NO-GO**; independent media acceptance is pending and real publishing remains disabled |

These are security/release recommendations, not authorization to change cloud resources or activate any feature.

## 1. Baseline, scope, and evidence

- Branch: `m3-ai-content-studio`
- HEAD: `1d094bdb2570a800271b778273566f88b8fcb31c` (`feat: M3-F9E canary diagnostics and isolation hardening (QA pending)`)
- Merge-base with `main`: `3efdbdd`
- The pre-audit worktree already contained owner/developer changes in `.gitignore`, the three handoff files, `tools/jpeg-processor/README.md`, and the listed untracked F9F report, tests, and tools. These were preserved. No product code, cloud configuration, credentials, or remote resources were changed for this audit.
- F6, F7, F9A–F9F reports, the applicable handoff documents, and H1–H5 media-hardening documentation were reviewed. Claims in those documents were treated as claims until independently exercised or otherwise verified.

### F9F artifact verification

The local `work/m3-f9f/` evidence directory contained 42 files. The six report-listed SHA-256 values matched `evidence-manifest.json`; all 15 OCI blob hashes in `decoder-image.tar` matched. The Linux/amd64 image identity was:

- OCI index / Docker image ID / RepoDigest: `sha256:6400c16af1ac290fbd99c21e81c6d20fea33ace336fe15a7a8732be289b20e8d`
- Linux/amd64 manifest: `sha256:a2f987fbc1fb85b0b5ba234f7ffe6daba4a43728d9ab971a499eb9d42326149b`
- Image config: `sha256:5b74362b4b640add3ba85a9a470a2e654651c75ecdbd9a422d24f9868856deac`
- `decoder-image.tar`: `a7b030edc3e53d4a6db72001644d649a87ae77b0fbfbda3ef5248ace7b2ffb32`
- Pinned base: `python:3.12.14-slim-bookworm@sha256:392307d22300de8b5986851a12d9176dfc0fc073e65bf6523ebd7dcbeb23564e`

The saved report receipt agrees with the image identity and records `independentQaAccepted:false` and `cloudIsolationAccepted:false`. Local `image-inspect.json` is UTF-16 encoded; its reported hash matched. The fresh Linux, runtime inventory, and notices review outputs were generated locally during this audit.

## 2. Verification performed

Commands were run locally only. Exit codes below are from the actual commands; no remote service or provider was contacted.

| Command | Result |
|---|---|
| `npm run check` | **PASS, exit 0** — boundary checks, typecheck, 401/401 tests passed, 0 failed, 0 skipped, production build passed |
| `node scripts/ui-test.mjs` | **PASS, exit 0** — 27 browser/UI checks passed; no browser dialogs, uncaught errors, external provider calls, or real credentials |
| `node scripts/local-studio-test.mjs` | **PASS, exit 0** — 13/13 integrated Studio checks; real local Worker/D1/R2 with synthetic dependencies |
| `node scripts/smoke-synthetic.mjs` | **PASS, exit 0** — modern and legacy local Workers MCP discovery, tenant filtering, and preview |
| `npm run staging:prepare` | **PASS, exit 0** — dry-run only; inert placeholder values and disabled OAuth, media egress, publishing, callbacks, and trusted processing were shown |
| `git diff --check` | **PASS, exit 0** |
| Archive SHA-256 check, `docker image load`, and `docker image inspect` for the pinned F9F digest | **PASS** — loaded digest and platform matched the recorded artifact |
| `python tools/jpeg-processor/linux_acceptance.py <image-digest> work/m3-f9f/review-linux.json` | **PASS, exit 0** — 17/17 Linux acceptance groups |
| `python tools/jpeg-processor/collect_artifact_inventory.py <image-digest> work/m3-f9f/review-runtime.json` | **Completed** — runtime inventory collected; tool explicitly reports complete SBOM and independent license review remain pending |
| `python tools/jpeg-processor/collect_artifact_licenses.py <image-digest> work/m3-f9f/review-notices.json` | **Completed** — 107 installed license-notice files collected; this is not a complete license or CVE audit |
| `node --experimental-strip-types --test tests/processor-writer-race.test.ts` | **PASS, exit 0** — 1/1 writer-race regression, 0 failed or skipped |

The independently repeated Linux groups included non-root/container policy probes, baseline/progressive JPEG, orientation and color conversion, malformed/oversized input rejection, live-child timeout and cancellation, and runtime syscall/mount/network policy. This is evidence for the saved local image on this local Linux container engine only; it is not evidence that Cloud Run applies equivalent confinement.

## 3. Findings

No confirmed exploitable vulnerability was found in the reviewed local code. The following security/release findings remain open:

| # | Severity | File | Lines | Vulnerability | Confidence |
|---|----------|------|-------|---------------|------------|
| 1 | 🟡 MEDIUM | [main.ts](../apps/processor-gateway/main.ts) | 19–33 | Cloud Run readiness requires an accepted decoder module, which is not present/accepted; the deployment template does not demonstrate an equivalent hosting-specific isolation boundary. The current behavior fails closed, but a real canary and trusted processing are not accepted. | 10/10 |
| 2 | ⚪ LOW | [F9F report](./M3_F9F_LINUX_AND_RECOVERY_ACCEPTANCE_REPORT.md) | 58–64, 76–80 | The recorded SPDX evidence has 40 entries with missing or `NOASSERTION` license declarations, and no completed CVE review. No vulnerable dependency was confirmed, but provenance/license risk remains unresolved. | 10/10 |

These are release-readiness gaps, not claims that the currently disabled staging configuration is exploitable. The exact Cloud Run configuration and image must be independently assessed before activation.

## 4. Independently accepted controls

The following are accepted only to the extent demonstrated by source review and local synthetic tests:

- **Authentication and tenant isolation:** reviewed paths enforce server-verified identity and organization/resource ownership; local test coverage includes forged/unavailable processor responses, wrong-tenant contexts, non-owner dispatch/status denial, and revoked authorization.
- **Issuer, grant, and replay boundary:** local tests exercise signed subject-token handling, authorization/replay authority behavior, and fail-closed invalid cases. Local simulations do not prove Google STS, IAM, or deployed Worker behavior.
- **Private raw media and verification boundary:** local flows use private R2, bind processing evidence to the intended media, and do not treat unverified media as accepted for live publication.
- **Approval and publishing boundary:** AI-generated content does not approve or publish; execution depends on owner approval for the relevant content/media version and remains subject to revocation and capability gates. `realPhotoReadiness` still returns `independent_acceptance_pending` in [meta-photo-dispatch.ts](../apps/mcp-server/src/meta-photo-dispatch.ts#L53).
- **Disabled-state behavior:** the dry-run template and synthetic test results show Instagram media egress, publishing, callbacks, and trusted processing disabled. No real Meta API call or publication was performed.
- **Local Linux decoder image:** the exact recorded image was loaded and independently exercised; 17/17 checks passed.
- **Late R2 writer behavior:** the actual delayed-write regression passed. The late write cannot complete the cancelled/stale processing operation or release its reserved quota, including across restart/tenant checks.

## 5. Retained-quota recovery decision

**Conditional acceptance for a future, tightly limited staging canary only.** Retaining quota and requiring explicit operator reconciliation is an acceptable compensating control when all of the following remain true:

1. Quota stays reserved while write completion is uncertain.
2. New processing stops at the quota ceiling.
3. Reconciliation is explicit and manual.
4. No uncertain raw/output object is deleted or treated as quiescent.
5. No uncertain result can become trusted verification evidence or publication media.

The storage timeout races the R2 write promise but cannot cancel the underlying storage operation ([r2-media-storage.ts](../packages/data/src/r2-media-storage.ts#L25)). Therefore a **durable all-writer barrier is mandatory before releasing quota, deleting uncertain objects, or asserting quiescence**. Lease expiry or cancellation alone does not establish writer termination. The canary itself remains NO-GO until the other hosting and cloud acceptance gates pass.

## 6. Cloud Run decoder-hosting acceptance requirements

Before any real canary:

1. Supply a hosting-specific decoder adapter and prove the gateway fails readiness unless the exact accepted adapter and immutable decoder image are present.
2. Document and test Cloud Run’s effective security properties for the deployed revision: non-root identity, read-only root filesystem or equivalent, bounded writable scratch, network egress restrictions, process tree termination, request/CPU/memory/concurrency limits, and syscall/capability restrictions where supported.
3. Independently reproduce hostile JPEG, malformed ICC, metadata/dimension bombs, timeout, cancellation, and concurrent/late-write tests against the deployed hosting boundary—not only the local Docker image.
4. Bind every result to exact image digest, revision, configuration, and test evidence. Prove that raw bytes, generated code, and untrusted provider content cannot alter the accepted adapter or authorization state.
5. Keep quota held after uncertain writes until a durable writer barrier or operator reconciliation proves the storage state. Test restart, retry, cancellation, revocation, and overlapping writers.
6. Complete the real cloud AC1–AC13 canary and incident/rollback exercises with the feature disabled by default. Local Google STS/IAM simulations are not a substitute.
7. Complete the image SBOM/license reconciliation, native dependency inventory, provenance verification, and CVE review before production-like acceptance.

If Cloud Run cannot provide and evidence the required decoder isolation properties, use a separately controlled compute boundary that can, rather than weakening the decoder policy.

## 7. Cloud owner prerequisites and unverified controls

No cloud configuration was performed. Before reconsidering a canary, the owner and cloud operator must:

- Review and approve the F9A identity architecture and F9B–F9F runbooks.
- Configure and verify the external Cloudflare OIDC issuer, Google Workload Identity Federation provider, exact issuer/audience/subject restrictions, and least-privilege Cloud Run invoker identity.
- Protect issuer signing keys and document rotation/revocation. Keep grant and channel keys separate and distribute only to their designated components.
- Configure authority/service origins to exact HTTPS hostnames; verify private service binding/authentication and deployed D1 authorization/replay semantics.
- Deploy only the reviewed immutable gateway/decoder artifacts with the approved ingress and IAM policy; no broad public unauthenticated invocation.
- Execute AC1–AC13 against the deployed system, including token forgery, replay, cross-tenant access, rotation/revocation, timeout, failure recovery, and disabled-state behavior.
- Confirm D1 migration readiness and rollback procedure without applying migrations as part of this QA.
- Set/verify budget alerts, logs that exclude credentials/raw request bodies, incident contacts, and an immediate disable/rollback procedure.
- Keep media egress, publishing, Cron, and real Meta actions disabled until separately approved and independently accepted.

Not independently verified in this local-only audit: real Google token-signature behavior and IAM enforcement; deployed issuer key protection/rotation; Cloudflare-to-Google network/ingress; production D1 migration behavior; real Cloud Run decoder confinement; cloud canary AC1–AC13; Meta delivery/uncertain-response behavior against the real provider; and full dependency CVE/license status.

## 8. Required remediation and next review

1. Implement and independently accept the Cloud Run decoder adapter and hosting-specific isolation boundary.
2. Complete SBOM/license attribution, native dependency/provenance review, and CVE assessment.
3. Resolve the writer barrier/reconciliation operational procedure and demonstrate it on the deployed storage boundary.
4. Complete and preserve evidence for AC1–AC13 in staging without enabling external media delivery or publishing.
5. Request a fresh independent security review of the deployed candidate and its evidence. Do not mark F8, trusted processing, or publishing accepted solely because local tests pass.

## 9. Changes and limitations

This audit added only this report. Existing owner/developer modifications were preserved. The local verification generated ignored review artifacts under `work/m3-f9f/`; no source fix, deployment, remote migration, IAM mutation, secret operation, or real provider request was performed.
