# M3-F11 - Controlled staging deployment readiness

Date: 2026-11-02. Branch: `m3-ai-content-studio`. Scope: local preparation only; no remote action.

## 1. Readiness decision

**GO for owner configuration review; CONDITIONAL GO for independent review of local artifacts; NO-GO for deployment now or staging activation.** Independent F10 security QA is **deferred by the owner, not waived**. No accepted processor evidence, media egress, publishing, Cron or M4 authorized.

Prepared disabled gateway/decoder templates, offline preflight, print-only inventory, migration/supply-chain procedures, AC1-AC13/DC1-DC13 plans, cost controls and rollback. Existing Workers/D1/private R2 and separate decoder topology preserved. No runtime redesign.

| Gate | Status |
| --- | --- |
| Owner configuration preparation | READY locally; placeholders remain |
| Local Docker/Linux isolation | PASS on exact images; not Cloud Run acceptance |
| Independent F10/F8 QA | DEFERRED, NOT WAIVED |
| Current full-image CVE review | BLOCKED; authorized database/scanner access absent |
| License attribution / libXau provenance | BLOCKED |
| Cloud inventory / AC/DC | NOT INSPECTED / NOT RUN |
| Durable all-writer proof | BLOCKED; quota/original media retained |
| Deployment / activation approval | NOT GRANTED; separate decisions |

Supply-chain disposition, independent artifact review and owner test-deployment approval precede a controlled deployment. Deployed AC/DC and independent revision review precede activation. Undeployed cloud tests cannot be accepted locally; F11 grants neither approval.

## 2. Verified baseline

Commit `8aa262dd97e71fb88e35249c6d5941afa45b6869`, branch above; F10 committed. Initial unrelated changes: `.gitignore` and untracked `.vscode/settings.json`, neither edited. Ignored owner configuration/secrets not read or rewritten. No commit/push.

Reviewed F10 report, F8 QA report/hosting proposal, F9F Linux/recovery report, F9B runbook, three handoffs, relevant gateway/decoder source, infra/scripts and migrations 0023/0024. Earlier F9D/F9E procedures remain historical except explicit supersessions below. Fresh results are in section 14; synthetic publishing is not Meta activity.

## 3. Cloud inventory and read-only verification

No gcloud found on PATH or checked standard Cloud SDK paths. No authentication state, credentials or account inspected; no cloud request made. This does not establish that no SDK exists elsewhere. All following facts are **owner-reported**, not independently verified:

| Resource | Reported value |
| --- | --- |
| Project / number | `aiwebc-processor-staging` / `103844758157` |
| Region | `asia-south1` |
| Pool / provider | `webc-staging-pool` / `cf-worker-issuer` |
| Issuer | `https://processor-issuer.webc-staging.aiwebc.in` |
| Subject | `cf-worker:webc-agent-staging:media-processor` |
| Invoker | `webc-processor-invoker@aiwebc-processor-staging.iam.gserviceaccount.com` |
| Gateway runtime | `webc-processor-runtime@aiwebc-processor-staging.iam.gserviceaccount.com` |
| Registry | `asia-south1-docker.pkg.dev/aiwebc-processor-staging/webc-processor-staging` |
| WIF | Uploaded ES256 public JWKS; exact-principal OpenIdTokenCreator binding reportedly installed |
| Alerts | Previously reported existing; delivery/configuration unverified |

**Do not recreate resources or blindly execute F9D's older creation catalog.** Reconcile inventory first. Authority `https://processor-authority.webc-staging.aiwebc.in` is the repository's approved planned origin, not deployed DNS evidence.

Unknown: actual Run URLs/revisions/traffic, numeric SA subjects, distinct roleless decoder SA, effective inherited IAM, public JWKS/freshness, network/subnet/firewall, shared D1 ID/ledger, R2 privacy, deployed bindings and secret versions. No guessed value promoted to verified fact.

Safe local commands:

```powershell
node scripts/processor-release-preflight.mjs
node --test tests/processor-release-preflight.test.mjs tests/processor-staging-preflight.test.mjs tests/processor-activation-prep.test.mjs
& ./scripts/processor-release-owner-steps.ps1 -Step list
& ./scripts/processor-release-owner-steps.ps1 -Step provider
```

Catalog **only prints** read-only commands; never invokes gcloud/Wrangler/shell. Unknown steps fail. Later owner manually runs selected commands with already authorized tooling after scope review. Covers project/pool/provider, SA IDs/policies, project IAM, registry, Run IAM/status, network/firewall, D1 pending migrations/bookmark. Review folder/org/resource effective roles too; project policy alone is insufficient. Review uploaded public JWKS/fingerprints via secure existing administration, never private keys/tokens.

Printed D1 commands require verified existing private `$ownerDir/authority.json` mapping staging. No such file read/created here; do not execute placeholders or production mappings.

## 4. Gateway configuration

Public bundle `infra/processor/staging/` uses Cloud Run v1 Service JSON (valid YAML syntax), **locally contract-validated, not Google API/schema-validated**. No automatic deployment command.

| Control | Gateway plan |
| --- | --- |
| Service / region | `webc-processor-staging` / `asia-south1` |
| Ingress / IAM | all for Cloudflare reachability; IAM required, no public invoker |
| Runtime | Reported dedicated gateway SA; exact image USER 65532:65532 |
| Limits | 1 CPU, 512Mi, concurrency 1, timeout 10s |
| Scaling | Service/revision min0/max1; request CPU, startup boost off |
| Image | Reviewed immutable registry digest placeholder |
| Network | Direct VPC all-traffic; required reviewed network/subnet and gateway tag |
| Mounts | Pinned config `/var/run/processor/config.json`; separate channel `/var/run/secrets/processor-channel/key` |
| Prohibited | Grant/issuer/private Google keys, DB/storage credentials, public invoker |
| Default | Gateway/diagnostics/remote decoder disabled; isolationAccepted false |

Unchanged F10 input/output limit 2,000,000 bytes, bounded auth/network/decode and request deadline. Cold starts may exceed budget: measure/fail closed, no automatic extension. Exact real gateway origin must match main Worker service origin, gateway audience and IAM generateIdToken audience. Numeric invoker uniqueId is caller subject. Check actual Run URL against strict existing validators; incompatible URL shape is a blocker, not permission to broaden matching. No path/query/redirect/alternate audience.

Public operational config currently needs a mounted file, hence config/channel Secret Manager resources with explicit pinned versions. Grant access only on these required resources; no extra secrets.

## 5. Decoder configuration

| Control | Separate decoder plan |
| --- | --- |
| Service / environment | `webc-decoder-staging`, separate service/instance, gen2 |
| Runtime | Required distinct roleless SA; never gateway/invoker/default Compute SA |
| Ingress / IAM | Internal, IAM required; gateway runtime sole ordinary invoker |
| Limits | 1 CPU, 512Mi, concurrency1, timeout8s, min0/max1 |
| Non-root / scratch | Exact image USER65532:65532; memory-backed /tmp16Mi within memory budget |
| Public config | Inline disabled; empty JWKS, expired freshness and zero digest intentionally unready |
| Credentials | No application secrets/mounts, grant/channel key or DB/storage/authority permissions |
| Isolation | enabled/isolationAccepted false; no in-process fallback |
| Egress | Direct VPC all-traffic and decoder deny tag; rule example still disabled |

Match actual decoder audience/artifact digest across gateway and decoder, plus gateway runtime email/numeric subject. Offline reviewed Google public JWKS snapshot has bounded freshness; owner-approved offline rotation before expiry, otherwise readiness fails. No credential/key-fetch proxy in decoder.

Fixed F10 template defect: removed `/var/run/decoder` mount referencing undeclared config volume in `infra/processor/cloud-run.decoder.example.yaml`; public config already inline. No secret binding added.

Cloud Run does not inherit Docker read-only root/network-none/capability/PID/host-supervisor restrictions. Scratch bound is not read-only root. Roleless SA is not absence of platform identity. Docker evidence cannot accept these differences.

## 6. IAM and Cloudflare integration

Exact federated member:

```text
principal://iam.googleapis.com/projects/103844758157/locations/global/workloadIdentityPools/webc-staging-pool/subject/cf-worker:webc-agent-staging:media-processor
```

Provider: google.subject=assertion.sub, exact issuer/subject/environment/audience and bounded times, approved uploaded ES256 JWKS. Assertion audience is `https://iam.googleapis.com/projects/103844758157/locations/global/workloadIdentityPools/webc-staging-pool/providers/cf-worker-issuer`; STS request uses corresponding `//iam.googleapis.com/...`. Run audience is separate.

| Principal | Required scoped authority | Boundary |
| --- | --- | --- |
| Exact WIF subject | roles/iam.serviceAccountOpenIdTokenCreator on invoker SA | No project token creator/access-token/signBlob/signJwt expansion |
| Invoker SA | roles/run.invoker on gateway only | No decoder/DB/storage/secrets |
| Gateway runtime | roles/run.invoker on decoder only; secretAccessor on required config/channel resources | No project invoker/editor/owner/grant/storage |
| Decoder runtime | No useful app roles/secrets/storage | Audit inherited roles; no downstream invoker |
| Deployer | Separately approved administration/actAs | Never runtime permission |
| Route-less issuer | Private signing material; main binding | Issuer identifier does not require public route |
| Main Worker | Existing auth/shared D1/private R2, issuer/authority bindings, protocol grant/channel references | Owner/tenant checks at grant/completion |
| Authority Worker | Same replay/lease D1, grant/channel validation | Exact hostname and live consume/recheck |
| Decoder | Public verification keys only | No grant/channel/storage key |

Reject allUsers/allAuthenticatedUsers, wildcard principalSet, inherited broad invoker/token roles and static SA keys.

New disabled copies reconcile reported issuer/project/provider/invoker without modifying historical/private templates. Main/authority share deliberately invalid zero D1 ID; owner inserts the **same verified existing staging DB ID**. R2 `webc-agent-staging-media` must be confirmed private. Exact PROCESSOR_ISSUER/PROCESSOR_AUTHORITY bindings; route-less issuer, exact authority hostname, workers.dev/preview off, no Cron; processing/egress/publishing/issuer/authority flags false.

`node scripts/processor-release-preflight.mjs --prepare-disabled` creates exclusive `work/m3-f11/disabled-owner-review`; already run, refuses overwrite. Default validates fixed **inert public sources**, not populated private owner config; activationReady false, remote not inspected. Filling placeholders later requires independent review/CLI schema checks, never automatic READY.

## 7. Network and egress - unresolved hosting acceptance

Gateway must route decoder traffic through the staging VPC for intended internal Cloud Run ingress. Same project alone is insufficient. Verify all-traffic routing, subnet/DNS and actual gateway path before acceptance. [Cloud Run ingress](https://docs.cloud.google.com/run/docs/securing/ingress).

Prepare decoder-specific IPv4/IPv6 deny-all egress with tag webc-decoder-deny-egress, no higher-priority allow and all-traffic routing. Existing example is **disabled**, providing no protection now. Do not apply here. Gateway needs approved authority HTTPS, Google verification and metadata identity paths; never apply decoder tag to gateway or add generic outbound proxy.

**Critical limitation:** VPC firewall is not proof metadata/platform DNS is denied. Google documents metadata-server traffic as always allowed for Compute VPC firewall purposes; do not infer Cloud Run credential isolation from a deny-all rule. Even roleless decoder identity may expose platform tokens. Actual Cloud Run DC3/DC7 is mandatory, with credential values never logged. [Firewall limitations](https://docs.cloud.google.com/firewall/docs/firewalls).

Probe actual native child/service boundary: resolver and external DNS, IPv4/IPv6/literal IP, metadata IP/hostname including identity-token and credential endpoints, authority, Google APIs and storage. Record only booleans/status/timing, never returned credentials or source-media network payloads. If prohibited metadata/DNS/network remains reachable, **STOP** accepted isolation/activation. Socket monkeypatches/offline JWKS are not confinement.

If internal routing is incompatible, present the proposal's **owner-approved** IAM-required external decoder alternative with exact caller/audience and independently proven outbound isolation. Current preflight rejects ingress all for decoder; no silent fallback. Revised reviewed configuration and DC4/DC6/DC7 required. External ingress does not solve metadata isolation. If Cloud Run cannot meet requirements, return focused hosting blocker for owner/F8 decision about stronger host/sandbox; do not relax the boundary or implement another host in F11.

## 8. Migration preflight

Verified SHA256 over LF-normalized source (CRLF normalization only):

| Migration | SHA256 LF |
| --- | --- |
| 0023_raw_media_processing.sql | `da9f15ea1fad5248a53cbe4b012220d62962ce473ad44154a72d9dc77f341582` |
| 0024_processor_replay.sql | `697b3dcda6ac5d2ecc1ab4ae0e9e2c75e3e675c7a7dfe02794f71f0be6ba9714` |

Later owner sequence, processing admission disabled:

1. Verify account, existing staging DB identity and both bindings; read pending migration ledger. Establish applied 0001-0022 prerequisite schema. Stop for drift/divergent history. Other pending migrations require separate dependency review, never blind directory apply.
2. Capture fresh D1 Time Travel bookmark, DB identifier/time, retention/restore access in restricted record. Capture aggregate existing row counts and PRAGMA foreign_key_check baseline; inspect schema/indexes/triggers without customer/token/nonce dumps. Resolve baseline FK errors first.
3. Local populated-schema compatibility, FK checks, shared replay/restart and uncertain-ack recovery passed five fresh tests. This is not actual remote schema inspection or a remote transaction rehearsal.
4. Review 0023 composite tenant FKs to media_assets/media_upload_intents, immutable binding/evidence/events and assurance restricted to unaccepted. Additive journal does not promote existing media. 0024 depends on journal, adds shared (environment,nonce) replay PK and deleted-job tombstone. Kid rotation does not reset replay identity; both Workers must share DB.
5. Only with explicit migration approval apply exact reviewed pending set in order using verified staging mapping. No apply command runs here. Recheck ledger, table/index/trigger shapes, FK integrity and existing counts; synthetic replay/authorization writes need separate canary authorization.
6. On inconsistency stop admission, preserve D1/R2/history/quota and roll back compatible code first. Never automatically DROP tables, delete replay claims/tombstones or restore bookmark. Historical restore can undo newer data and desynchronize R2; manual recovery requires writer freeze, change inventory, reconciliation and new approval.

No remote SQL, original deletion or quota release executed. Code rollback is not data rollback or all-writer proof.

## 9. Artifact evidence and supply-chain blockers

Exact cached F10 Linux/amd64 USER65532:65532 images unchanged. Distinguish index, Linux manifest, config and archive hashes; none substitutes for verified Artifact Registry deployment identity.

| SHA256 identity | Gateway | Decoder |
| --- | --- | --- |
| Local OCI index | `1c142a9491ea9bd0fb4a0ef6c3678603fe1518ea6ca71db52af4842666c9e600` | `c36ab723db481a3cb783acdc75707ad5c35a72725b97b6c425ad4980b605ba2d` |
| Linux manifest | `470b1e1d0c848e2bf420ba4fa39e6f9bed04578cce0fe4dd8ad8f6cf43e02b83` | `706e406a87f09663362cf62e899a0d702d0e4f447cbb3ad98316c6285bde2bd0` |
| Config | `ace300218df93453035dece61d9e8f7b93b032bbb016446b417e21d047717696` | `7dd72984cd1d3f8270eaf0525e52745bea1f80a5ce0d859642ba066a082cfb83` |
| F11 archive | `b9e77f1efdb0f97a0800d9502f855bbf05d595b6b49a6c1732d967be96bfda8e` | `91f804eecbf36bd2f8752d4f2ba99308ffb6fb81508094454b53be95f3da9184` |
| Referenced blobs verified | 13 | 18 |
| F10 SPDX records | 302 | 218 |
| Missing/NOASSERTION declared licenses | 30 | 40 |

Exact new exports: work/m3-f11/gateway-final-image.tar and decoder-final-image.tar. Cached IDs only; no build/pull/update/upload. Every reachable OCI blob size/hash verified and archive roots match final IDs.

**F11 finding:** old work/m3-f10/gateway-image.tar and decoder-image.tar contain stale intermediate roots `58a6420aa6a4f7e33b0d1f47a03de8a8c694794ab0c0b5ec520be0989ec4ae9a` / `2ff40edacbede2ec60c110fb567a8cb9cd50006318e25535b3da9263a89789d6`. Preserve history; **do not scan/deploy as final evidence**. Old archive hashes: `214d13b14b8abb0ba7b70c52864efaec59d2f5aaf3a309ad69dd7e9b969afc00` / `9e47842c92cd2625a3a1ea4b766544b252d069009be10a37b22322de8d77efcc`. Both final SPDX root OCI purls match correct final IDs, not stale archives.

Final SPDX file hashes: gateway `7a59684d5f2ab876fe592704a92eebfc5f4845e9929686452f1a72b8b06cd2ac`; decoder `d65fc354dcd1f81ff48bcbc6fae586affba01169ef518b1d602956591159955f`. Missing-license counts include aggregate/document-root records, distinct from F10 unresolved component counts 29 gateway/38 decoder. Both measurements retained; work/m3-f11/*-license-open.json enumerates unresolved records. No fabricated license values.

Bundled pillow.libs/libXau-154567c4.so.6.0.0 has notice but scanner version 1.0.9-3.el8 is not independently established binary provenance. COPYING does not prove binary origin/patch level/complete attribution. Full current image CVE, license and provenance remain BLOCKED. Cached npm advisories do not cover image native/Python/OS components.

### Future reproducible scanning - separate authorization required

Installed Scout1.27.0 previously produced local SPDX; CVE required login. No F11 login, scan-service access/upload, scanner install or database download. First owner approves reviewed scanner plus advisory-service authentication/network/data disclosure, or supplies approved offline scanner/current DB. Do not install/download/authenticate to unblock this report implicitly.

After approval reverify local IDs/platform, archive roots and source; resolve local only to avoid registry fallback. Future gateway example (repeat for exact decoder ID in separate output directory):

```powershell
# FUTURE AUTHORIZED SCAN ONLY; not executed by F11.
$scanDir = 'work/m3-f11/owner-approved-gateway-scan'
if (Test-Path -LiteralPath $scanDir) { throw 'Preserve earlier scan; select new directory' }
New-Item -ItemType Directory -Path $scanDir | Out-Null
$imageId = 'sha256:1c142a9491ea9bd0fb4a0ef6c3678603fe1518ea6ca71db52af4842666c9e600'
docker image inspect $imageId --format '{{.Id}} {{.Os}}/{{.Architecture}} {{.Config.User}}'
if ($LASTEXITCODE -ne 0) { throw 'Exact local image absent' }
docker scout version
docker scout cves "local://$imageId" --format sarif --output "$scanDir/cves.sarif.json" --exit-code
$scanExit = $LASTEXITCODE
if ($scanExit -notin 0,2) { throw 'Scan incomplete; release blocked' }
# Record exit, UTC, scanner identity, image/platform digest, database/feed
# version/update time, coverage, findings and explicit reviewed dispositions.
# Exit2 means findings; exit0 alone does not prove database freshness.
```

No only-fixed/severity/base/suppression filters. Cover both images including OS/Python/native/Node. Missing coverage/current feed attestation remains BLOCKED. Preserve all findings/fixability/owners/dispositions; no automatic dependency replacement or risk waiver. Inspect actual registry subject later and rescan if changed. [Scout local-source/CVE command](https://docs.docker.com/reference/cli/docker/scout/cves/).

## 10. Acceptance matrix and evidence rules

Categories: **L** fresh local evidence passed; **O** runnable offline; **C** requires deployed staging; **A** requires explicit future owner authorization, including canary writes/faults/IAM/key/traffic changes. **Every cloud row NOT RUN.** Local support is not a cloud pass.

Use two synthetic tenants, disposable synthetic owner, fixture JPEGs, exclusive bounded admission and no customer media. Per test preserve exact revision/digest/config hash, UTC window, expected/actual sanitized verdict/counter delta, journal/quota observation, reviewer and PASS/FAIL/INCONCLUSIVE. No customer IDs or raw tokens/grants/signatures/keys/bodies in logs/transcripts. Operator probe signers/transports never become production interfaces or caller-selectable issuer claims.

Reuse scripts/processor-staging-canary.mjs (default offline NOT_RUN plan), tools/processor-canary/probes.ts (controlled operator negatives), and F9E aggregate gateway diagnostics. Deployed negative Google identities and deterministic pause/acknowledgment/fault orchestration still need reviewed operator setup; do not claim executable cloud coverage for missing hooks.

| AC | Real-staging procedure / pass condition | Category / support |
| --- | --- | --- |
| AC1 | Real issuer binding to Google STS positive exchange. Reviewed memory-only negative signer: wrong sub/env/aud, unknown kid, expired/future/long-lived, alg:none/HS256; Google rejects each without token issuance. | C/A; identity negatives L |
| AC2 | Real federated principal generateIdToken for exact invoker/Run audience succeeds; generateAccessToken, second-SA and second-subject denied without widening roles. | C/A; approved negative identities pending |
| AC3 | No token/access token/wrong aud/other-SA ID token:401/403, no decode. Correct invoker reaches gateway; disabled downstream503 is distinct from auth failure. | C/A; gateway auth L |
| AC4 | Approved aggregate diagnostics on exact revision/process observe actual signature delivery. Intact:signatureVerified+authAccepted. Google-redacted:signatureRedacted+authRejected, fail closed. No token text. Missing logs/IAM401 alone inconclusive. | C/A; F9E exporter exists, actual F2 NOT RUN |
| AC5 | Exact pinned authority HTTPS consume/recheck works; forged ack, redirect and tenant mismatch rejected before decode. Reviewed isolated transport faults only. | C/A; protocol negatives L |
| AC6 | Replay identical grant bytes/signature across instances/restart using shared D1; gateway auth must succeed then nonce reject with unchanged decode count. Duplicate app request stable. Fresh grant with reused ID token is not grant replay. | C/A; shared replay L |
| AC7 | Individually disable main/issuer/authority, revoke service invoker, revoke synthetic owner during acknowledged decode, cancel. Wait IAM propagation, test old/fresh tokens; no late authorized completion. Quota/original retained. | C/A; recovery/tenant/late-write L; deployed pause pending |
| AC8 | Approved JWKS rotation: overlap public kids, securely switch private active key, wait >=10min/actual cache expiry, remove old kid, verify old/new behavior. Expired offline decoder snapshot fails readiness. | C/A; key lifecycle approval required |
| AC9 | Bounded individual issuer/STS/IAM/gateway/authority/D1/decoder unavailability, no fallback/accepted evidence/publishEligible. Measure warm/cold deadline/retries. Use isolated hooks, not shared API shutdown. | C/A; missing decoder/default-off/bounds L |
| AC10 | Inspect positive/negative app/platform/audit logs: no tokens/grants/secrets/body/source/output; counts/status/timing only. Missing events not redaction evidence. | C/A; app/container redaction L |
| AC11 | Exact deployed digest isolation: native corpus, network/metadata/DNS, filesystem/resources and observed child termination. Deployment-specific controls required. | C/A; Docker/Linux L only |
| AC12 | Inspect actual caps/usage and existing budget alert routes/delivery. Prior evidence or approved notification test; no billing/threshold changes here. Alerts not hard cap. | C/A; config O, budget unverified |
| AC13 | Independent F8 signs exact artifacts/config/AC outcomes and residual risks. Developer results cannot sign deferred F10 QA. | C/A; DEFERRED, NOT WAIVED |

F9D instrumentation/unavailable-local-Linux blockers superseded by F9E/F9F/F10, but real F2/deployed isolation unobserved. Diagnostics counters reset per process; compare same-instance snapshots, never sum cumulative snapshots. Redacted signature stops activation and returns F2 architecture decision to owner/reviewer; unsigned claims forbidden.

| DC | Real-staging procedure / pass condition | Category / support |
| --- | --- | --- |
| DC1 | Immutable published gateway/decoder digests, source/provenance, exact SBOM, complete licenses/current CVE dispositions. Reject stale archives/mutable tags. | O/C/A; exact local export L; supply-chain BLOCKED |
| DC2 | Distinct services/revisions/instances, approved gen2 and remote-only path; no same-instance/in-process fallback. | C/A; adapter L |
| DC3 | Observe non-root UID, mounts/env, effective IAM; no useful roles/app secrets/DB/R2/authority access. Probe metadata credentials without logging values; violations block. | C/A; USER/no-secret config L/O |
| DC4 | Gateway runtime sole ordinary resource-level decoder invoker, no public/inherited broad members; missing/wrong identity rejected. | C/A; auth negatives L |
| DC5 | Actual Google signature/issuer/time/exact audience/numeric identity verified; wrong aud/sub/kid/expiry rejected; offline JWKS freshness enforced. | C/A; signed local fixtures L |
| DC6 | Actual internal VPC gateway path and unauthorized-source denial. External IAM-required alternative only after prior approval/new review. | C/A; internal config O |
| DC7 | Native child DNS, IPv4/IPv6/literalIP, metadata token/credential, Google API/storage/authority probes all denied where prohibited. Review route/firewall priorities/tags. | C/A; Docker L, Cloud Run UNPROVEN |
| DC8 | Real corpus, oversize input/output, pixel/dimension/ICC bombs, CPU/memory/scratch/concurrency/deadline/repeated requests bounded; inspect observations. | C/A; corpus/limits L |
| DC9 | Acknowledged work cancellation/disconnect/timeout/shutdown/restart, delayed response/raw/output writes, stale lease/overlap: no stale accepted/publishable media. Uncertain writes retain quota. | C/A; observed child cancellation and real R2 race L |
| DC10 | Tamper hashes/nonce/job/tenant/policy/version/response binding: reject before finalization. Positive candidate stays unaccepted/publishEligible false. | C/A; cross-tenant/binding L |
| DC11 | Positive/negative/crash/timeout app and platform logs/traces contain no secrets or source/output/body bytes. | C/A; container log checks L |
| DC12 | Bounded requests/caps/alarms/kill switches and compatible disabled rollback demonstrated. Main processing/egress/publishing/Cron off except separately approved processor-only test window. | C/A; defaults O, actual rollback NOT RUN |
| DC13 | Independent F8 accepts exact deployed revision/recovery boundary; separate AC1-AC13 completion. No simulated barrier/self-signoff/blanket waiver. | C/A; NOT ACCEPTED |

Future disabled canary uses existing --execute-disabled only after explicit owner staging origin/org/session setup; processingEnabled false/process503 expected. Candidate mode **writes fixture media** and needs separate bounded processor-only canary authorization, accepted host preconditions and retained-quota plan. Existing --execute-candidate checks unaccepted evidence, publishEligible false, stable duplicate/held quota; it does not establish all AC/DC. No canary or session environment setup in F11.

DC9 compensating boundary: tenant/job leases fence finalization; shared replay/live owner recheck mandatory. Real F9F R2 delayed-put proves timeout/cancel/restart cannot guarantee writer termination. Stop admission, preserve quota/journal/pins/originals and manually reconcile uncertain writes. Timer/HEAD/child kill/zero requests/max instances is not all-writer proof. Future full activation needs barrier resolution or explicit narrowly bounded retained-quota canary decision with F8; no such approval here.

Observability before any canary: auth/F2 failures, STS vs IAM failures, replay/authority rejection, Run401/403/429/5xx, decoder unavailable/corpus/resource/termination failures, stuck lease age/attempts, uncertain writes/retained quota, end-to-end/decode cold/warm latency, instance/request/CPU/RAM/network/storage usage. Stop for tenant/replay leakage, accepted evidence/publishEligible, secret logging, admission/budget exhaustion, unexplained late completion or missing proof. Diagnostics default false; only bounded approved aggregate window, never raw HTTP logging.

## 11. Cost/resource controls

Staging only; no billing/alerts/quotas/services changed. All following may incur charges.

| Resource | Conservative control / review |
| --- | --- |
| Two Cloud Run services | Each min0/max1, CPU1/512Mi/concurrency1, request CPU/boost off. Gateway10s/decoder8s, small fixed fixture count/manual admission stop. Measure cold starts; no zero-cost or strict global instance/request quota promise. |
| Existing Artifact Registry | Immutable approved artifacts, storage/transfer inventory; owner reviews cleanup without deleting evidence/rollback images automatically. No upload here. |
| Cloud Logging/audit | Bounded aggregate/status window, reviewed retention/exclusions; ingestion/storage/query/export can charge. No raw bodies/tokens/unnecessary exports. |
| Secret Manager | Config/channel pinned versions only; versions/access charge. No decoder secret, Google grant key, static SA key or unnecessary duplicates. |
| Network | Direct VPC subnet/IP/routing and network/IP/transfer charges need review. Connector adds infra/cost, not proposed by default. No NAT/proxy/load balancer solely to enable prohibited egress. |
| D1/R2/Workers | Fixture-only allowance, bounded retries/leases, retained uncertain quota. Existing storage/requests/operations may charge; no automatic original cleanup. |
| STS/IAM/API quotas | Bounded exchanges/cache lifetimes, observe throttling without retry storms; no unrelated APIs/services enabled. |
| Existing budget alerts | Verify routes/delivery. Notifications are not spending caps/admission controls; no threshold change here. |

[Direct VPC/connectors](https://docs.cloud.google.com/run/docs/configuring/connecting-vpc); [budget limitations](https://docs.cloud.google.com/billing/docs/how-to/budgets). No price estimate without usage/retention/network facts.

## 12. Future deployment order - review only

1. Owner reviews report and approves independent artifact review plus current-advisory scan access/data handling. Resolve CVE/licenses/libXau, record exact source/image/config. No pinned replacement without approval.
2. Read-only inventory with authorized tools verifies existing WIF/JWKS/SA/registry/alerts; reconcile rather than recreate. Identify distinct roleless decoder SA/network/subnet/effective IAM. Resolve metadata/DNS hosting decision.
3. Independent F10 artifact review (deferred, not waived), migration/cap/rollback review. Obtain **explicit controlled test-deployment approval** for exact scope, charges, image uploads, IAM/network/secret operations and bounded acceptance window. F11 does not supply it.
4. Under later approval verify uploaded immutable registry identity and least-privilege identities/network/required secret versions. Record prior compatible disabled revisions, IAM snapshot and recovery record; no static keys.
5. Separately approve exact pending migrations after checks/bookmark. Main/issuer/authority and all processor flags stay off.
6. Deploy decoder disabled, then gateway disabled, with exact IAM/audiences/roles/caps/artifacts/mounts. Verify actual revisions/traffic. Never mark isolation accepted just to pass readiness.
7. Configure route-less issuer, exact authority hostname/main bindings with shared existing D1/private R2 and all flags off. Key/secret operations via separate secure owner process, never source/log/history.
8. Approved disabled baseline, then specifically approved isolated acceptance probes/limited canary. Real JWKS/identity/digest populated through review; collect actual F2/metadata/network/AC/DC. Test-only probe never becomes user bypass. Stop on failure/inconclusive.
9. Independent exact-revision review and gate closure. Separate owner processor activation decision afterward. Egress/Meta/publishing/Cron remain outside task and off.

Do not reuse historical suggested server dry-run flags without checking installed SDK/API support. F11 preflight validates repository contracts only; no remote replacement/dry-run sent.

## 13. Rollback and exact approvals

Rollback plan, **not executed**:

1. Stop admission; authorized config disables main processing, issuer, authority, gateway remote adapter/isolation/diagnostics. Egress/publishing/Cron remain off. Preserve restricted token/key/revision references.
2. Under incident authorization revoke invoker's **gateway-service** run.invoker and gateway runtime's **decoder-service** run.invoker if needed; never unrelated IAM. Confirm propagation with fresh/existing tokens. Flags/IAM do not conclusively terminate admitted work.
3. Restore recorded compatible **disabled** Run revisions/traffic and Worker versions. No known compatible disabled revision: keep admission off, never arbitrary rollback to incompatible schema. Preserve evidence/image/secret versions.
4. Observe child exit/shutdown/leases/pending writes; reconcile exact tenant/job. Preserve originals/derivatives, D1 evidence/history/replay/tombstones and uncertain quota. No automatic deletion, quota refund, D1 restore or undo newer data. Destructive recovery needs new plan/approval.
5. Record remaining uncertain writers/outcome/cost/sign-off; no automatic re-enable/rotation/retry/publishing.

Concrete future approvals required:

- Reviewed current-advisory scanner/auth/database access and data disclosure; no install/update implied.
- Independent F10/F8 QA scheduling/acceptance, license attribution and libXau provenance disposition; deferred is not waived.
- Exact host/metadata isolation; external ingress/stronger host requires new review.
- Controlled staging test deployment: exact digests/resources/charges, uploads, scoped IAM/network, decoder SA if absent, secret/key versions and traffic. Never casually recreate owner resources.
- Verified shared staging DB, exact migration set/bookmark and recovery procedure.
- Synthetic owner/tenant/session handling, negative signing/pause/fault probes, bounded fixture writes, key/IAM/revocation/rollback windows and retained-quota allowance.
- Independent deployed AC/DC acceptance and explicit writer-barrier decision, never automatic quota release.
- Separate later activation after gates. No production/Meta/egress/publishing/Cron/M4/Git approval included.

## 14. Fresh local verification

Logs/evidence in ignored work/m3-f11/. No cloud pass inferred.

| Check | Exact result | Evidence |
| --- | --- | --- |
| npm run check | PASS exit0, 411/411, zero failed/cancelled/skipped; boundaries/typecheck/Worker+Vite builds pass | check.log |
| UI | PASS27/27 | ui.log |
| Integrated Studio | PASS13/13, zero outbound provider calls | studio.log |
| Synthetic smoke | PASS modern/legacy discovery and tenant filtering | smoke.log |
| staging:prepare | PASS local Wrangler dry-run only | staging.log |
| Focused F9/F10 + storage race | PASS23/23 | focused.log |
| Migration/recovery/shared replay subset | PASS5/5 | migration-recovery.log |
| Offline F9/F9D/F11 prep | PASS16/16 final rerun after tighter validation | preflight-tests-final.log |
| F10 decoder container | PASS12/12 actual JPEG/auth/replay/cancel/redaction | decoder-container.log |
| F10 gateway container | PASS2/2 missing mounts/default-off readiness | gateway-container.log |
| F9F pinned Linux baseline | PASS17 groups including reference13/corpus/observed child termination | f9f-linux.log/json |
| Public release preflight | PASS, activationReady false, remote not inspected | preflight-final.json |
| Final archive/SPDX identity | PASS13/18 referenced blobs; final SPDX purls match, stale exports excluded | f10-evidence-review.json |
| PowerShell catalog/report snippets | PASS catalog, 18 printed commands and 2 report blocks parse; unknown action refused; no printed command executed | Final local parser review |
| git diff --check | PASS exit0 after final edits | Final local review |
| Cloud acceptance / image CVE | NOT RUN | No fabricated result |

First ad hoc archive verifier mistakenly treated image-config JSON as descriptor, stopped with KeyError before acceptance; corrected to recurse only index/manifests, then both exports fully passed. Intermediate prep rerun selected nonexistent third filename and ran ten discovered tests; final three existing files passed sixteen. These incomplete attempts are not acceptance passes.

The report exceeded Windows command length on first write. Automatic approval review rejected partial overwrite due potential truncation. Read-only check confirmed no final report existed. Safer resolution: exclusive new part files, complete assembly/section validation, then create final path only if absent; no owner file overwritten.

## 15. Complete authored file inventory and final handoff

- infra/processor/staging/release-plan.example.json
- infra/processor/staging/gateway.service.example.json
- infra/processor/staging/decoder.service.example.json
- infra/processor/staging/gateway-config.example.json
- infra/processor/staging/decoder-config.example.json
- infra/processor/cloud-run.decoder.example.yaml (undeclared mount removed)
- scripts/processor-release-preflight.mjs
- scripts/processor-release-owner-steps.ps1
- tests/processor-release-preflight.test.mjs
- docs/M3_F11_CONTROLLED_STAGING_DEPLOYMENT_READINESS.md
- docs/agent-handoff/CURRENT_STATE.md
- docs/agent-handoff/TASK_TRACKER.md
- docs/agent-handoff/DECISIONS.md

Ignored outputs: disabled owner-review copies, logs/preflight, final image exports, SPDX/license review and Linux JSON; preserve alongside source review pack. They do not replace tracked evidence/independent review. Owner .gitignore/.vscode/private config preserved.

**GO preparation review; CONDITIONAL GO independent local artifact review; NO-GO deployment now/staging activation.** Configuration/approval, CVE/license/provenance, independent QA and real cloud evidence outstanding; durable writer proof separately blocked with quota held. No deployment/IAM/secret/billing/resource/image upload/remote migration/activation/egress/publishing/Cron/Meta/M4/commit/push occurred. Wait for owner review.
