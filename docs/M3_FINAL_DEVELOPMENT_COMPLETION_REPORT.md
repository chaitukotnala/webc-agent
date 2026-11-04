# M3 FINAL ? local development and acceptance handoff

Checkpoint M3-FINAL-01, 2026-11-04, Codex. Branch m3-ai-content-studio; HEAD8aa262dd97e71fb88e35249c6d5941afa45b6869 unchanged. No commit/push. Local preparation and validation are delivered; **M3 is not complete**. This report does not represent deferred trust/live-publication integration as completed or only external configuration.

## Outcome and implemented changes

1. Added an exclusive FINAL wrapper around the F12 two-phase renderer. It derives actual gateway/decoder origins from owner-reported deployment facts and verifies exact original public numeric identities, decoder SA, network, image digests and secret names/versions. It preserves original expiry and refuses version1 reuse for the new configuration, changed phase inputs, mutable versions, mismatched snapshots and overwrites. Both runtime config validators run before output. No key payloads, private configuration or cloud CLI is read/invoked.
2. Generated two new public-only local release reviews: normal exact-origin disabled and an explicitly selected diagnostics-only variant. The latter enables only the already implemented aggregate counters for F2, with gateway/decoder processing and isolationAccepted stillfalse. F12's existing CLI/default remains diagnosticsfalse. Phase-two byte/hash/reference validation binds the selected variant; normal/diagnostic evidence cannot be mixed. No final deployable manifests or remote-version evidence were fabricated: these await owner upload/readback of an actual new version.
3. Reused the existing issuer?STS?IAM?gateway implementation for a bounded non-media GET /readyz probe. A loopback-only owner diagnostic Worker uses the existing private issuer service binding, then missing/invalid-token negatives. Explicit approval variable defaultsfalse; no JPEG/grant/private-key/token output, public route, production configuration or media activation. It shares the main transport, but local/remote-binding execution is **not proof of deployed main Worker wiring**. Actual provider acceptance is pending.
4. Added isolated evidence labels to existing container harnesses so fresh tests do not overwrite historical F10 results. Both tests still use cached immutable image IDs, --pull=never, networknone, non-root, read-only/capability/PID/memory/CPU limits. No build/pull/image replacement occurred.
5. Added focused tests for exact-origin derivation, immutable/public input and secret evidence binding, exclusive outputs, diagnostics-only hash binding, non-media WIF reuse, loopback/browser rejection, sanitized failure and no token/media response. Created one ordered16-checkpoint runbook with separate config, disabled deployment, auth, processing, OAuth/egress and photo approvals; explicit stops where current code/runtime cannot provide acceptance.

## Exact changed-file inventory for this task

Pre-existing F11/F12/F12B/F12C and owner edits were retained. These15 files were added/modified by FINAL:

| File | Change |
|---|---|
| apps/mcp-server/src/processor-cloud-auth.ts | Shared bounded request path plus non-media probe; existing media authentication unchanged |
| scripts/prepare-cloud-run-staging.mjs | Explicit diagnostics boolean in reusable rendering API; defaults unchanged; exact evidence binding retained |
| scripts/prepare-m3-final.mjs | New exact-origin normal/diagnostic two-phase wrapper with exclusive paths and original identity/image pins |
| scripts/processor-auth-probe.ts | New owner-only loopback auth diagnostic; no main application route or provider fallback |
| infra/processor/wrangler.auth-probe.json | New loopback dev config; private remote issuer binding; approvalfalse, no public deployment settings |
| scripts/processor-decoder-container-test.mjs | Optional fresh evidence label; preserves historical outputs |
| scripts/processor-gateway-container-test.mjs | Optional fresh evidence label; preserves historical outputs |
| tests/processor-cloud-auth.test.ts | Non-media WIF/IAM/audience/no-body/failure coverage |
| tests/processor-auth-probe.test.ts | New loopback/approval/no-egress-on-denial, positive/negative and sanitization coverage |
| tests/m3-final-preparation.test.mjs | New two-phase/no-overwrite/pins/expiry/diagnostic binding regression coverage |
| docs/M3_FINAL_STAGING_ACTIVATION_AND_PUBLISHING_RUNBOOK.md | Ordered owner procedures and stop/approval/recovery/cost boundaries |
| docs/M3_FINAL_DEVELOPMENT_COMPLETION_REPORT.md | This evidence and blocker report |
| docs/agent-handoff/CURRENT_STATE.md | FINAL checkpoint and readiness |
| docs/agent-handoff/TASK_TRACKER.md | Claim, delivered local evidence and BLOCKED live acceptance |
| docs/agent-handoff/DECISIONS.md | Append-only D070 trust/diagnostics/evidence decision |

Generated ignored evidence is under work/m3-final/: both exact-origin config reviews, preservation baseline, original Git snapshot, test/build logs, isolated container results, Linux acceptance and image identities. Owner-input/config/summary files contain public values only. `.gitignore`, `.vscode/settings.json`, previous F12 inputs/verification/manifests and all35 baselined owner files are SHA256-unchanged. No private Wrangler edit or secret/key read. Existing tracked YAML/template changes and untracked F11/F12 files predate this task. No change to dependencies, migration SQL, decoder/gateway image source, R2/D1 records or approved architecture.

## Fresh verification

| Command / verification | Actual result |
|---|---|
| npm run check | PASS exit0: boundaries, strict typecheck,414/414 tests (0 failures/cancellations/skips), Worker local bundle and web build; test duration705950.498ms |
| node --experimental-strip-types --test tests/processor-auth-probe.test.ts tests/processor-cloud-auth.test.ts tests/m3-final-preparation.test.mjs tests/cloud-run-staging-preparation.test.mjs tests/processor-release-preflight.test.mjs | Initial focused28/28 PASS; before diagnostics-only extension |
| node --experimental-strip-types --test tests/m3-final-preparation.test.mjs tests/cloud-run-staging-preparation.test.mjs tests/processor-release-preflight.test.mjs | Final renderer/preparation21/21 PASS including diagnostics extension |
| node --experimental-strip-types --test tests/processor-staging-preflight.test.mjs | 5/5 PASS; strict plan/migration hash checks |
| node scripts/ui-test.mjs | 27/27 PASS, synthetic browser/API fixtures |
| node scripts/local-studio-test.mjs | 13/13 PASS, actual local Worker/D1/R2 with synthetic provider and controlled response loss |
| node scripts/smoke-synthetic.mjs | PASS, modern/legacy MCP discovery, tenancy and preview on ephemeral local Worker |
| npm run staging:prepare | PASS, local disabled staging bundle/dry-run; no deployment |
| node scripts/processor-decoder-container-test.mjs decoder-01 | 12/12 PASS; pinned F10 Docker service, synthetic Google-shaped signed tokens, real JPEG/cancel/replay/bounds |
| node scripts/processor-gateway-container-test.mjs gateway-01 | 2/2 PASS; missing config startup fails; bundled remote adapter disabled |
| python tools/jpeg-processor/linux_acceptance.py sha256:6400c16af1ac290fbd99c21e81c6d20fea33ace336fe15a7a8732be289b20e8d work/m3-final/linux-acceptance.json | 17/17 groups PASS including original13 reference probes; no surviving probe/decoder containers |
| node --experimental-strip-types scripts/processor-staging-preflight.mjs | PASS,0023/0024 exact LF-normalized hashes; no remote application |
| Pinned Wrangler deploy --dry-run --config infra/processor/wrangler.auth-probe.json --outdir work/m3-final/auth-probe-bundle | PASS, local bundle only; approvalfalse/private binding; no remote probe |
| Public owner evidence SHA256 comparison | 35/35 unchanged |
| PowerShell parser on runbook command blocks | 12/12 parse PASS (syntax, not cloud execution) |
| git diff --check and new-file whitespace/syntax review | PASS; tracked diff check plus whitespace review of12 new/modified source/document files |

Initial focused9/9 passed; first standalone typecheck found an exactOptionalPropertyTypes error in an undefined optional body. Fixed with conditional body inclusion before full check; no security relaxation. No prior411 count was reused. Counts above overlap; do not sum them into a fabricated total. Local RSA/ES256 test fixtures and simulated Google/Meta replies are not real provider acceptance. No real auth probe, cloud dry-run, provider call or Meta mutation was executed by the agent.

Fresh image inspect: both pinned service images linux/amd64, USER65532:65532. Gateway sha256:1c142a9491ea9bd0fb4a0ef6c3678603fe1518ea6ca71db52af4842666c9e600; decoder sha256:c36ab723db481a3cb783acdc75707ad5c35a72725b97b6c425ad4980b605ba2d. These equal the owner-reported deployed indexes. Local invocation validates those cached artifacts, not the remotely resolved revision image. Prior F10/F11 archive/platform/SBOM evidence is retained, not regenerated or relabeled fresh. Dependency versions/licenses/SBOM/current-CVE dispositions were not newly certified; comprehensive supply-chain work is deferred for disabled staging. Any identified material security defect still needs disposition before trusted execution.

## Audit findings and precise blockers

### A/B. Google configuration and Cloudflare federation

Normal public config SHA2560b0f5b572b524c29c7091c2227f17e81e1fa0ceb0fcee5d9e37f337200f1127e; recommended F2 diagnostics-only SHA25637312a08aaf80e7fa171ae634b7b256708eaa1ca01852bfa88d6c14ac445c5aa. Original notAfter1801511492949 unchanged. Exact origins and numeric IDs are locally schema-verified against preserved owner public inputs, not live Google queries. New config version, payload readback, disabled manifest render, actual revision policies and effective IAM are owner-only.

Private issuer fixes ES256/kid/iss/sub/aud/env and300s lifetime; service client checks claims/audience and STS verifies signature. STS `//` audience differs intentionally from assertion `https:` audience. IAM requests exact invoker and service audience/includeEmail; response claim sanity is not signature validation. Gateway requires Google RS256 signature plus exact identity/audience/time; no platform-header or unsigned-claims fallback. Wall deadlines, bounded response streams and no token logging remain. Main/issuer/authority deployment and grant/channel metadata still require owner verification; no private key copied/generated/rotated for configuration.

New probe allows real non-media positive/missing/invalid-token testing later. Wrong signed identity/audience/expiry and forbidden extra impersonation need permitted test identities/fixtures, not elevated rights invented by the tool. Real F2 aggregate signature evidence, authority reachability, deployed main binding and AC1?AC13 remain pending. JWT bearer reuse is allowed until expiry; jti alone is not a durable replay ledger.

### C/D. Gateway/decoder identity and confinement

Existing adapter requests metadata Google ID token for exact decoder audience, locally verifies Google signature/subject/email before egress, uses fixed destination and2s token/3s readiness/7s decode deadlines. Decoder accepts only exact runtime identity with offline public JWKS and freshness; default empty/expired snapshot remains unready. In-memory decoder nonce cache is bounded/restart-local; durable authority grant replay remains upstream. No ingress/egress relaxation, unsigned fallback or native parser was added to gateway.

Fresh Docker evidence proves actual JPEG decoding, malformed/oversized/color/dimension rejection, resource profile, observed live native child cancellation/termination and absence of survivors under **Docker** confinement. It does not prove Cloud Run native-child confinement. Current native spawn inherits service network; no child network namespace/seccomp is established in Cloud Run. Roleless runtime does not eliminate metadata-issued identity credentials; VPC firewall is insufficient proof. Required real metadata/DNS/network/filesystem/resource observations are unavailable in the deployed immutable service without a reviewer-approved runtime inspection method. **Hard blocker:** owner/F8 must approve and demonstrate confinement, or review a minimal hosting/instrumentation correction before any replacement image. Do not set isolationAccepted=true to obtain a positive test.

### E. Durable writers and recovery

Reviewed raw-media-processing, R2 storage adapter, media_object_operations and writer race test. Raw/source intents and output_intent journal survive; lease/tenant/actor/state checks fence stale completion, not a PUT already accepted by R2. A local timeout/cancel/crash cannot conclusively stop that write. Fresh actual Miniflare delayed-R2-put/restart/tenant regression is included in full check. Current safe behavior retains raw/output quota and originals, blocks accepted evidence/publish eligibility and refuses fabricated quiescence. No safe in-architecture durable all-writer proof was established; adding a boolean or HEAD poll would weaken safety. Durable writer admission/fencing and terminal provider reconciliation require a focused architecture/provider decision. A tightly bounded retained-quota synthetic test may be considered by owner/F8 after other gates; broad activation/reclamation remains blocked.

### F. Instagram integration and live composition

Existing adapters/store/dispatcher cover exact account/permission/credential authorization, encrypted OAuth lifecycle, callback revocation, private job-bound media capabilities, canonical approval digest, pins/budget, durable intent and lease, unknown-state reconciliation, duplicate prevention, rate limits and sanitized audits. Simulated Meta wire tests exercise the per-request proof immediately before provider egress. Existing v25.0 photo protocol is retained; Meta app access/permissions/version eligibility must be checked in the live dashboard. No external account requirement is marked complete.

**Actual remaining repository release gate:** trustedJpegVerifier=null and acceptedMediaProviders={} intentionally prevent trusted media acceptance. realPhotoReadiness alwaysfalse. api.ts photo preview/approval/job routes are restricted to local/test and construct MockPhotoDispatcher; real dispatcher has only simulated composition. These are not fixed by owner secrets, app review or flag changes. An independent accepted-provider contract and explicit live activation decision are needed before composing the existing real adapter/authorization proof into staging routes. This task did not invent that authority, remove safety gates or add unusable dead-code live routes. After the decision, a focused reviewed composition change and its live acceptance are still required; M3 is therefore not ?all development finished, only owner configuration left.? Runbook12?14 explicitly stops instead of supplying a direct Meta API bypass.

External Meta prerequisites: professional test account, correct Instagram Login permissions/app mode/access review, registered HTTPS redirect/callbacks, server-only credentials, consent and verified active connection/expiry/revocation mapping. Delivery and one-photo publication require separate owner approval and real observations. No live OAuth/media delivery/publishing call occurred.

### G. Studio

Fresh UI27 and integrated Studio13 cover authenticated synthetic access, JPEG upload/preview, AI draft/edit/approval, candidate processing/failure/recovery display, media selection, scheduling, idempotent simulated publication and result retention/restart/cancel. Actual local Worker/D1/R2 is used by the integrated harness; provider identities/results are simulated. Accepted media selection exists in local test composition but there is no trusted accepted-media provider for real staging. Publishing preparation routes remain local-only. Preserve UI; no redesign or false promise that a staging Publish button currently works.

## Owner-only handoff and recommendation

Follow [the16-checkpoint runbook](M3_FINAL_STAGING_ACTIVATION_AND_PUBLISHING_RUNBOOK.md) in order. Next owner action is read-only inventory1/2, then inspect the already-generated diagnostics-only public config under3. Do not rerun configuration generation into existing directories. Upload approval4 is separate from disabled replacement5, auth7, isolation8, processor9, OAuth/delivery12 and photo13.

| Readiness | Recommendation |
|---|---|
| Local implementation/tooling | GO for review of delivered safe tooling and tested foundations; CONDITIONAL for end-to-end M3 release because trusted-provider/live route composition still awaits a reviewed decision |
| Disabled staging | Owner reports deployed Ready services; CONDITIONAL GO for newly pinned exact-origin diagnostics-only revisions after inventory, version readback, real dry-run and separate approval |
| Authenticated processing | NO-GO: actual WIF/F2/internal hop/native isolation, fresh offline JWKS, AC/DC, independent QA and bounded retained-quota decision outstanding |
| Real Instagram publishing | NO-GO: trusted media/live composition, external OAuth/permissions/delivery and one-photo acceptance outstanding |
| Overall M3 | NO-GO; required real staging/publishing evidence and independent release review absent |

Staging risks may be *proposed* for owner/reviewer acceptance (cold-start deadline failures, retained quota for bounded synthetic tests, deferred comprehensive supply-chain work). They are not accepted by this report. Missing signatures, metadata/native isolation, tenant/replay failures, fake accepted evidence and ambiguous duplicate publication are blockers, not waivable convenience issues. F8 independent QA remains deferred/not passed/not waived.

No deployment, image upload/build/replacement, IAM/secret/billing/DNS change, remote migration, real media egress/Meta publishing/Cron enablement, uncertain data/quota deletion, commit/push or M4 work occurred. Documentation network access was limited to official platform references; Cloud Run/Cloudflare/Meta workload acceptance was not run.


Final verification closure: automatic approval review temporarily could not execute the last verification command because of a usage limit. After the owner requested continuation, the same authorized verification succeeded; this was not a security rejection and no approval was bypassed. Exact fresh full-suite result is414/414, exit0. Final focused preparation21/21, migration preflight5/5,12 runbook PowerShell blocks parsed and35/35 owner-file hashes unchanged. No remote acceptance was added by this closure.

Owner-only next checklist:

1. Review the runbook and perform its read-only Google/Cloudflare inventory; verify exact identities, revisions, effective IAM, private bindings and original expiry.
2. Review the prepared diagnostics-only public config; separately approve a new numeric config version/readback and then the two disabled revisions/dry-runs. Preserve version1.
3. Approve and run non-media WIF/F2 tests; arrange independent review of actual Cloud Run native/metadata isolation and the precise durable-writer/retained-quota decision.
4. Obtain the accepted-media and live-publishing composition decision/review before approving any processing or media delivery; configure and verify the required Meta app/account/OAuth prerequisites.
5. After the reviewed release and its acceptance gates, approve exactly one test photo, reconcile its result, and obtain independent M3 signoff. M3 remains NO-GO until that evidence exists.
