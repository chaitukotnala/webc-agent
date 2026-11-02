# M3-F9D — Cloud activation tooling and staging canary preparation

Checkpoint **F9D-PREP-01**, 2026-11-02, Codex. Branch `m3-ai-content-studio`; unchanged baseline `34cb11a6fbd864a36d08d01d80799aa4652898dd`. Preparation only. Existing uncommitted F9C work and owner files preserved, including the existing gateway YAML modification. No cloud state was queried or changed, owner/cloud secrets generated, billing changed, migrations applied remotely, deployments performed, flags activated, Meta traffic, Cron, commit or push.

## Decision and readiness

| Area | Status |
|---|---|
| Owner identity/configuration preparation | READY for owner review and filling exact resource values; print-only command catalog and ordered procedure below |
| Linux isolation | BLOCKED: accepted decoder artifact/adapter and exact-digest probes absent |
| F8 QA | BLOCKED: independent review deferred/not accepted; developer checks are not independent review |
| All-writer quiescence | BLOCKED: retain raw quota; neither cancellation nor timeout proves writes stopped |
| Real cloud acceptance | BLOCKED / NOT RUN: AC1–AC13 must be evidenced on actual deployments |
| Complete automated AC1–AC13 execution | PARTIAL: safe default/offline plan, disabled and positive app canaries supplied; negative-token/replay/outage probes and F2 export require reviewed diagnostic hooks described below |
| Staging activation | **NO-GO** |

This is a developer-reviewed preparation package, not a claim of independent approval or a fully executable negative-probe harness. The owner can execute the configuration steps individually after their gates. Do not attempt to pass blocked acceptance cases with local fixtures.

F9B Section 6 step 19 is superseded by F9C app wiring. F9B's source-file deletion rollback is **not** a cloud rollback procedure; use Section 8 here. F9B suggested `processor-authority.webc-staging.aiwebc.in`, but F9C still pins `https://processor-authority.webc-staging.example.invalid` in source. No real hostname approval is inferred. Exact authority-hostname source/config change is a separate reviewed prerequisite; setting a live var alone fails closed.

## 1. Tools and offline checks

Run from `C:\my apps\AIwebC\webc-agent`:

```powershell
# All commands below are local/offline.
./scripts/processor-owner-steps.ps1
./scripts/processor-owner-steps.ps1 -Step 03-provider
node scripts/processor-staging-preflight.mjs
node scripts/processor-staging-canary.mjs
node scripts/processor-owner-config.mjs # writes new disabled placeholder copies only; refuses overwrites
```

The PowerShell tool only prints commands and accepts one named step; it never evaluates text, invokes gcloud/Wrangler, reads credentials or writes files. The canary default emits AC1–AC13 as NOT_RUN and activationReady=false. Explicit `--execute-disabled` / `--execute-candidate` are real future owner actions; **not executed here**. There is no batch activation script. The order below overrides numeric catalog order (particularly migration preflight before Worker provisioning).

Files added: `scripts/processor-owner-steps.ps1`, `scripts/processor-owner-config.mjs`, `scripts/processor-staging-canary.mjs`, `infra/processor/cloud-run.activation.example.yaml`, `tests/processor-activation-prep.test.mjs`, this report. Three handoffs updated. Existing F6–F9C runtime, migrations and owner-private configuration were not changed by F9D.

## 2. Owner worksheet — fill before copying any remote command

Every following remote mutation requires a later explicit owner decision. Run one command, check its exit code and sanitized outcome, then proceed. Never blindly rerun creation commands or use `--quiet` to bypass an unexpected prompt. A partially existing resource requires inspection and an explicit update plan.

```powershell
$ErrorActionPreference='Stop'
$projectId='aiwebc-processor-staging'
$region='asia-south1'
$pool='webc-staging-pool'
$provider='cf-worker-issuer'
$service='webc-processor-staging'
$subject='cf-worker:webc-agent-staging:media-processor'
# Fill only after owner approval; no production hostname or guessed project number.
$projectNumber='<APPROVED_NUMERIC_PROJECT_NUMBER>'
$issuerUri='<APPROVED_HTTPS_ISSUER_IDENTIFIER>'
$authorityOrigin='<APPROVED_EXACT_HTTPS_STAGING_AUTHORITY_ORIGIN>'
$ownerDir='<ABSOLUTE_PRIVATE_CONFIGURATION_DIRECTORY>'
$keyDir='<ABSOLUTE_PRIVATE_DIRECTORY_OUTSIDE_REPOSITORY>'
$previousRevision='<RECORDED_COMPATIBLE_DISABLED_REVISION_OR_NO_PREVIOUS_REVISION>'
$invokerEmail="webc-processor-invoker@$projectId.iam.gserviceaccount.com"
$runtimeEmail="webc-processor-runtime@$projectId.iam.gserviceaccount.com"
$principal="principal://iam.googleapis.com/projects/$projectNumber/locations/global/workloadIdentityPools/$pool/subject/$subject"
$subjectAudience="https://iam.googleapis.com/projects/$projectNumber/locations/global/workloadIdentityPools/$pool/providers/$provider"
$providerAudience=$subjectAudience.Substring(6)
if($projectNumber -notmatch '^[0-9]{6,20}$'){throw 'Fill approved project number first'}
if($authorityOrigin -match 'example|invalid|<|>' -or $authorityOrigin -notmatch '^https://[a-z0-9.-]+$'){throw 'Approve authority hostname first'}
if($authorityOrigin -in @('https://aiwebc.in','https://www.aiwebc.in')){throw 'Production origin forbidden'}
```

Record: approver/time, operator identity, GCP project number, Cloudflare account ID, staging D1 UUID and existing applied migration inventory, private R2 bucket name/public-access setting, main app HTTPS origin, exact hostname decision, invoker numeric uniqueId, issuer kid, key ID/expiry, pinned secret versions, approved broker/decoder image digests, prior revision and traffic/tags, and owner-approved request/spend window. Never record secret values, tokens, media bytes, signed grants or cookies.

Verify CLI versions locally (`gcloud version`, checked-in Wrangler via `node node_modules/wrangler/bin/wrangler.js --version`). Use the pinned local Wrangler, not an unpinned download. Project APIs needed: IAM, STS, IAM Credentials, Cloud Run, Secret Manager; existing image registry only if selected. Do not enable unrelated services, create service-account keys, add project-wide invoker roles or use pool-wide principalSet grants. Existing budget alerts are owner-reported, not remotely verified here.

## 3. Migration preflight before provisioning

Reuse the F9 checksum validator; do not replace its immutable pins:

| File | SHA-256 after CRLF→LF normalization |
|---|---|
| 0023_raw_media_processing.sql | da9f15ea1fad5248a53cbe4b012220d62962ce473ad44154a72d9dc77f341582 |
| 0024_processor_replay.sql | 697b3dcda6ac5d2ecc1ab4ae0e9e2c75e3e675c7a7dfe02794f71f0be6ba9714 |

```powershell
node scripts/processor-staging-preflight.mjs
node --test tests/processor-staging-preflight.test.mjs
node --experimental-strip-types --test --test-name-pattern='additive migration|cleanup holds' tests/raw-media-processing.test.ts tests/processor-broker.test.ts
```

Local Miniflare migration compatibility and terminal-tombstone/replay fixtures are executable evidence; checksum validation alone is not compatibility proof. For a later remote operation: review catalog `23-d1-inventory` and `24-d1-bookmark`, record the complete pending set and recovery bookmark, compare 0001–0022 prerequisites and target database identity. Migration listing may initialize tracking metadata; treat it as owner-authorized remote work. `25-d1-apply` applies **all pending migrations**, not only the two named files. Execute it only if the reviewed pending set is exactly the approved set. Already-applied 0023/0024 must not be reapplied or edited. If extra/newer pending files appear, stop. Do not use D1 Time Travel restore or down migrations as automatic rollback.

## 4. Google identity and secrets — commands NOT EXECUTED

Use catalog steps `01-project`, then `02-pool`, `03-provider`, `04-invoker`, `05-runtime`, `06-id-token-role`, `07-invoker-id`. To view one:

```powershell
./scripts/processor-owner-steps.ps1 -Step 06-id-token-role
# Copy the printed command only after this individual action is approved.
```

Provider uses uploaded **public** JWKS, exact `google.subject=assertion.sub`, `attribute.env=assertion.env`, and exact `sub` plus `env=staging` condition. Omit `--allowed-audiences` to retain Google's canonical provider audience check; issuer tokens use `https:` form, STS request uses `//` form. Grant only `roles/iam.serviceAccountOpenIdTokenCreator` on the single invoker SA to the exact principal. No `roles/iam.serviceAccountTokenCreator` or broad `workloadIdentityUser` substitution. The runtime SA has no project role and only secret-level access to two secrets.

Later owner-only local key preparation (NOT RUN here):

```powershell
node scripts/processor-issuer-keys.mjs generate --kid staging-canary-a --private-out "$keyDir/issuer.private.json" --public-out "$keyDir/issuer.public.json"
node scripts/processor-issuer-keys.mjs bundle --in "$keyDir/issuer.private.json" --private-out "$keyDir/issuer-secret.json"
node scripts/processor-issuer-keys.mjs jwks --in "$keyDir/issuer.private.json" --public-out "$keyDir/provider-jwks.json"
# Exclusive creation prevents overwriting existing material; output stays outside the repository.
function Write-NewPrivateFile([string]$Path,[byte[]]$Bytes){
  $stream=[IO.File]::Open($Path,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
  try{$stream.Write($Bytes,0,$Bytes.Length)}finally{$stream.Dispose()}
}
$repoRoot=(Get-Location).Path.TrimEnd('\','/')+[IO.Path]::DirectorySeparatorChar
$keyRoot=[IO.Path]::GetFullPath($keyDir).TrimEnd('\','/')+[IO.Path]::DirectorySeparatorChar
if($keyRoot.StartsWith($repoRoot,[StringComparison]::OrdinalIgnoreCase)){throw 'Private keys must stay outside the repository'}
$grantBytes=[Security.Cryptography.RandomNumberGenerator]::GetBytes(32)
$channelBytes=[Security.Cryptography.RandomNumberGenerator]::GetBytes(32)
Write-NewPrivateFile "$keyDir/channel.bin" $channelBytes
$workerSecrets=@{PROCESSOR_GRANT_KEY=[Convert]::ToBase64String($grantBytes);PROCESSOR_CHANNEL_KEY=[Convert]::ToBase64String($channelBytes)}|ConvertTo-Json -Compress
Write-NewPrivateFile "$keyDir/processor-worker-secrets.json" ([Text.Encoding]::UTF8.GetBytes($workerSecrets))
$issuerSecrets=@{PROCESSOR_ISSUER_PRIVATE_KEYS=[IO.File]::ReadAllText("$keyDir/issuer-secret.json")}|ConvertTo-Json -Compress
Write-NewPrivateFile "$keyDir/issuer-worker-secrets.json" ([Text.Encoding]::UTF8.GetBytes($issuerSecrets))
[Array]::Clear($grantBytes,0,32);[Array]::Clear($channelBytes,0,32)
Remove-Variable workerSecrets,issuerSecrets,grantBytes,channelBytes
```

Use an encrypted owner directory with restrictive ACLs, no transcript/debug tracing. Memory clearing is best effort, not a guarantee for managed strings. Grant key goes only to main+authority; channel key goes to main+authority+gateway; ES256 private key only to issuer. No Google secret may contain the grant key.

Create reviewed `gateway-config.json` from `infra/processor/gateway-config.example.json`: keep `enabled:false`, environment staging, exact invoker numeric subject/email, exact service audience (see bootstrap below), exact approved authority origin, shared key ID, future `keyNotAfter` milliseconds and accepted decoder version. Catalog `08-channel-secret`/`09-config-secret` create only channel/config secrets; `10-channel-access`/`11-config-access` grant runtime access to those resources only. Record explicit numeric versions. Never use `latest` in mounts. If names already exist, review a separately approved `gcloud secrets versions add NAME --project $projectId --data-file FILE`; do not overwrite blindly.

## 5. Cloudflare configuration preparation — commands NOT EXECUTED

The local `processor-owner-config.mjs` tool creates absolute-path, disabled, placeholder copies in `work/m3-f9d/disabled-templates` with exclusive-create writes. Copy these into the owner-selected directory and fill reviewed public values; it never reads or overwrites owner files. Prepare **new reviewed copies** `issuer.json`, `authority.json`, `main.json` in `$ownerDir`; do not overwrite the owner's existing private files. Source templates are `infra/processor/wrangler.issuer.json`, `infra/processor/wrangler.authority.json`, `infra/cloudflare/wrangler.staging.json`. Relocation changes relative-path resolution: make `main`, each D1 `migrations_dir`, and main `assets.directory` absolute paths resolved against the ORIGINAL template directory before saving. Main assets must point to the reviewed owner web build, not the synthetic build. Set the exact Cloudflare account ID in these copies. Keep no secrets in `vars`.

| Copy | Required values/checks |
|---|---|
| issuer | `workers_dev:false`, `preview_urls:false`, no routes; issuer URI, subject, `https:` audience, active kid; `PROCESSOR_ISSUER_ENABLED:false` |
| authority | One custom-domain route matching `$authorityOrigin`; same staging D1 UUID as main; key ID/expiry; `PROCESSOR_AUTHORITY_ENABLED:false` |
| main | Existing Clerk/app owner settings preserved; private R2 and staging D1; issuer/authority service names from F9C; exact issuer URI/subject, `//` provider audience, invoker email/uniqueId, service URL, authority origin, processor version, key ID/expiry; `TRUSTED_MEDIA_PROCESSING_ENABLED:false` |
| all applicable copies | Instagram media egress and publishing false; no Cron; no public R2; no test identity; logging redaction reviewed |

Before remote use, reconcile `STAGING_AUTHORITY_ORIGIN` in `processor-app-config.ts` with the owner-approved hostname through a separate reviewed code change. F9D intentionally does not change that pin. Prepare `.disabled.json` companions using the same exact artifact/config/secrets and false processor flags; validate them before relying on rollback.

Provision issuer disabled (`17-issuer-deploy`), install issuer secret (`18-issuer-secret`); provision authority disabled (`19-authority-deploy`), install split keys (`20-authority-secrets`); install main split keys (`21-main-secrets`) and deploy reviewed main disabled (`22-main-deploy`). Existing main secrets must be preserved; the bulk file contains only the two new key names and no null deletion entries. Secret operations themselves may create Worker versions/deployments: approve and inspect each. Keep the issuer service-binding-only; never expose a temporary token-returning route for canary convenience. Confirm version/preview URLs are disabled in deployed state as well.

## 6. Cloud Run manifest and bootstrap

Use the new `infra/processor/cloud-run.activation.example.yaml`; the owner's existing YAML was preserved. It pins region label `asia-south1` and commands also explicitly select that region; ingress all with IAM enforced; service and revision max 1; service and revision min 0; concurrency 1; startup CPU boost off and request CPU throttling on; CPU 1, RAM 512Mi, timeout 10 seconds. Non-root UID/GID 65532 is in the existing gateway Dockerfile and must be verified on the final immutable image. Cloud Run YAML does not establish decoder filesystem/network isolation. Only config and channel secret volumes are allowed. TCP probes are process liveness, not accepted decoder/authority readiness.

Fill all REQUIRED tokens in a new `$ownerDir/cloud-run.yaml`: reviewed broker digest, dedicated runtime email, the two secret names and pinned numeric versions. Decoder digest and `accepted-decoder.mjs` remain absent/REQUIRED until Linux isolation is accepted; do not ship an in-process decoder substitute. The current Dockerfile copies only gateway.mjs, so packaging an accepted adapter is still a reviewed artifact prerequisite, not accomplished by changing this YAML.

Cloud Run URL bootstrap: if the service does not exist, an owner-approved disabled bootstrap revision can use the placeholder service URL in config with `enabled:false`; no invoker binding yet. After service creation retrieve its exact URL using `15-run-inventory`, update the disabled config audience to that URL, create a new pinned config version and redeploy disabled before granting invocation. Do not guess the URL or use an operator user token as evidence for the federated invoker. If the returned canonical URL is rejected by the existing `*.a.run.app` validator, stop for a reviewed compatibility fix.

Validate via `12-run-validate` (Google-side validation, still a remote call, NOT RUN); deploy via `13-run-deploy` only after the artifact gate. `services replace` can change traffic: for an existing service preserve its recorded disabled revision traffic in the reviewed YAML. Do not assume `--no-traffic` exists on `replace`. A first service can receive 100% traffic only while disabled and with no invoker grants. Then `14-invoker-binding` grants run.invoker on **this service only**, followed by `16-run-policy` inspection. No public IAM member, no project-wide invoker. Capture prior revision/traffic/tags before any later canary revision rollout.

## 7. Canary execution and AC1–AC13 ledger

Use a dedicated staging test owner, second tenant, and repository synthetic JPEG only. Record start/end UTC, exact image/config/secret version IDs, approver, test job IDs, sanitized status/counter deltas and before/after D1 counts. Never retain signed grants/tokens/raw responses in logs. Keep a private in-memory probe capture only where specifically reviewed. A replay check must reuse the **same signed grant**, not merely repeat an app request (the latter tests idempotency).

Owner-run app checks (NOT RUN): supply an approved staging origin/org and a short-lived verified owner Clerk session in the process environment from an interactive secure prompt, never CLI arguments/history/source. Clear session afterward. CLI explicitly makes real calls:

```powershell
$env:WEBC_CANARY_ORIGIN='<APPROVED_STAGING_APP_ORIGIN>'
$env:WEBC_CANARY_ORG='<DEDICATED_CANARY_ORG_ID>'
$secureSession=Read-Host 'Short-lived canary owner session' -AsSecureString
$env:WEBC_CANARY_SESSION=[Net.NetworkCredential]::new('', $secureSession).Password
try {
  node scripts/processor-staging-canary.mjs --execute-disabled
  # Only in a separately approved canary window, after required hooks/gates and controlled flags:
  # node scripts/processor-staging-canary.mjs --execute-candidate
} finally {Remove-Item Env:WEBC_CANARY_SESSION;Remove-Variable secureSession}
```

Disabled check asserts false capability and a 503 from processing a fixed nonexistent job ID; it creates no job or upload. Candidate check uses original JPEG → job → real processor composition → candidate evidence response, checks `unaccepted`, false publishEligible, separate derivative, stable duplicate identity and held raw quota. No publish route exists in this tool. It always returns `cloudAcceptance:false`: one positive request cannot accept AC1–AC13. Exceptions print a generic failure and never dump credentials. An interrupted upload may have persisted: inspect the job/journal before retrying. No automatic cleanup or quota release.

Temporarily enabling canary flags is a future owner-authorized activation action, NOT part of this preparation. Keep media egress, publishing and Cron false throughout. Stage enabling issuer, authority, accepted gateway and main one at a time, retaining their exact disabled rollback copies. Do not open a canary window before Linux/F8 gates or waive them through this report.

| ID | Exact procedure and required evidence | Execution readiness |
|---|---|---|
| AC1 | Mint via real issuer binding; STS positive token exchange. Negative tokens: validly signed wrong sub/env/aud, unknown kid, expired/future iat, alg:none/HS256, excessive lifetime. Check each issues no federated token. Positive app flow + correlated STS audit establishes positive chain. | Negative signing fixture must be separate reviewed probe; never make production issuer caller-selectable. BLOCKED pending probe. |
| AC2 | Same federated principal calls `generateIdToken` for exact invoker/audience; call `generateAccessToken` and second-SA/second-subject cases and require denial. Do not grant extra permissions to make probe pass. | In-memory STS/IAM probe required; normal app only invokes positive ID-token path. |
| AC3 | Invoke service `/readyz` with no token, access token, wrong-audience ID token, other-SA ID token; require 401/403 and no decoder admission. Correct invoker reaches gateway. | Needs approved temporary negative identities/tokens and minimal probe; no owner user token substitution. |
| AC4 | Observe actual Authorization signature shape received for federated invoker; record intact/redacted boolean and gateway auth verdict, never token text. A 401 alone does not prove redaction. | BLOCKED: `signatureRedacted` counter exists only in-process; no exporter/endpoint/log hook in current main. Add separately reviewed aggregate-only instrumentation before canary. If redacted, fail closed and obtain explicit R3 decision. |
| AC5 | Positive request proves gateway→exact authority HTTPS reachability; deny forged ack, redirected authority and mismatched tenant before decoder. | Positive app tool ready; negative transport hook on isolated staging revision required. |
| AC6 | Capture one valid grant only inside reviewed probe, replay exact bytes/signature through gateway, require nonce rejection and unchanged decode count. Also run candidate duplicate app request. Reusing ID token with a fresh legitimate grant is not forbidden by protocol. | App idempotency ready; exact-grant probe/counter export pending. This clarifies overbroad wording in original AC6. |
| AC7 | Measure main flag off, issuer off, authority off, invoker IAM removal, owner membership revocation during decoder await, and cancellation. Wait propagation, use fresh attempts and an already-issued token; no late accepted completion. | Rollback commands ready; deterministic pause hook/isolated test owner and recorded restore action required. Do not disable a real owner's account. |
| AC8 | Add new public kid to uploaded JWKS, switch issuer active kid with two-key bundle, wait >=10 minutes, remove old kid; freshly test old/new signatures. Preserve rollback material securely. | Existing F9B key tooling; exact owner key lifecycle approval required. |
| AC9 | Individually disable/unavailable issuer, STS, IAM, Cloud Run, authority, D1 and decoder; require bounded failure, no accepted evidence, no unexpected retries. Measure warm/cold latency versus 10-second deadline. | Disabled flag tool ready; STS/IAM/D1 outage injection requires reviewed per-probe fault hooks, not destructive service/API shutdown. Decoder-absent disabled revision can only prove denial. |
| AC10 | Inspect log schemas/controlled canary exports for token/key/grant/body leakage; only counts, status and timing allowed. Correlate without customer IDs. | Logging sink/export selection and audit-log access pending; no default raw log export in tooling. |
| AC11 | Run F7 network/credentials/filesystem/resource/termination adversarial probes on exact deployed decoder digest and accepted adapter. | BLOCKED Linux isolation. |
| AC12 | Inspect service/revision caps, IAM and observed usage; confirm existing budget alert delivery via owner-approved test threshold and restore it. Alerts are not a hard cap. | No billing changes authorized here; no new services. |
| AC13 | Independent F8 reviewer signs exact artifacts/configuration, outcomes and residual risks. | BLOCKED independent QA. |

Additional mandatory invariants for **every** negative case: no accepted `media_processing_evidence`, no new publishing attestations, no publishEligible true, raw quota retained unless a genuine all-writer proof exists, no Meta publishing or delivery request. Capture D1 baseline and after-state using approved read-only SQL on the canary DB. Example owner query (output counts only):

```sql
SELECT assurance,COUNT(*) AS count FROM media_processing_evidence GROUP BY assurance;
SELECT state,COUNT(*) AS count FROM media_processing_jobs GROUP BY state;
SELECT COUNT(*) AS stuck FROM media_processing_jobs WHERE lease IS NOT NULL AND lease_until < unixepoch()*1000;
SELECT state,COUNT(*) AS count,SUM(bytes) AS bytes FROM media_quota_reservations GROUP BY state;
```

Counts must be interpreted against an exclusive canary window and baseline. Query the actual accepted-attestation/publishing tables from the reviewed schema inventory; do not equate unaccepted candidate rows with a publishing grant. Inspect main/gateway outbound audit counters for zero Meta requests; flags alone are configuration evidence, not observed zero traffic. No remote SQL was executed in F9D.

## 8. Rollback and stop procedure — NOT EXECUTED

On an unexpected successful negative test, credential/log exposure, nonzero accepted evidence, unexpected Meta request, runaway retries or quota growth: end the canary window and record sanitized evidence.

1. Print/review `R1-revoke-invoke`, then remove the one service-level run.invoker binding. Propagation is not instantaneous and does not terminate existing requests.
2. Deploy exact disabled main, issuer and authority copies: `R2-disable-main`, `R3-disable-issuer`, `R4-disable-authority`. These must preserve all other owner settings/secrets/assets; do not redeploy placeholder templates.
3. If identity compromise is suspected, `R6-disable-provider` closes new federation. Already-issued tokens still require IAM and authority denial; do not assume immediate revocation.
4. With invocation closed, `R5-traffic` routes to the recorded **compatible disabled** prior revision and clears tags. If no safe prior revision exists, leave invocation revoked and flags disabled; do not invent a revision. Old revisions may expect different key versions/hostname; validate compatibility before rollback. Reinspect service IAM/traffic and denial after each action.
5. Preserve all D1/R2 data, journals, evidence, replay claims, pins, reservations and raw quota. Do not delete source files, drop tables, restore the database to an older bookmark, remove newer objects, or release quota automatically. D1 Time Travel is a disaster-recovery decision with a separately reviewed data-loss window.
6. Reconcile late writes after the incident and obtain all-writer drain proof before any quota release. Secret/key rotation after compromise is a separate explicit lifecycle action; retain evidence and revoke before destroying material.

## 9. Observability and cost guardrails

| Signal | Source / owner action |
|---|---|
| Authentication / WIF / IAM failures | Cloud Run request 401/403 and STS/IAM audit aggregates; any unexpected positive negative-probe result stops canary |
| F2 redaction / replay denial / decoder failure | Existing gateway in-memory counters plus authority events need reviewed aggregate-only export; NOT currently a deployed dashboard |
| Cloud Run 5xx / unavailable | Request status counts and latency; stop on sustained failures; no automatic retry loop |
| Stuck leases / failed jobs | Read-only D1 count queries and authenticated job diagnostics; expired lease is not writer quiescence |
| Processing latency | Owner tool elapsed time plus gateway aggregate duration; compare cold/warm runs with 10-second transport deadline |
| Quota usage | Held reservation bytes/counts before/after each probe; stop at owner-approved test allowance, preserve uncertain reservations |
| Logging privacy | No Authorization, cookies, tokens, grants, raw images, secret payloads or user request bodies; audit logging cost/retention reviewed before enablement |

Use staging project/region only; service+revision max=1, concurrency=1, min=0, 1 CPU/512Mi, short bounded request window, no scheduler and no always-on helper. Max instances can briefly be exceeded; it is not a transactional lock or hard spending cap. Existing alerts must be verified by the owner; no thresholds changed here. Budget for Secret Manager, existing registry storage, request compute, D1/R2/Workers and cross-cloud transfer (authority source validation adds transfers). Do not add a load balancer, VPC connector, VM, new logging pipeline or Cloud Build service merely for this canary. Owner explicitly sets spend/request ceiling and watches usage; quota release is never a cost shortcut.

## 10. Verification and remaining work

Local results: offline tooling/preflight tests **11/11 PASS**; additive migration/preservation and recovery tests **2/2 PASS**; migration checksums match. Print-only catalog executed locally to enumerate steps; PowerShell catalog and all six runbook command blocks parse successfully; `git diff --check` PASS. Fresh full `npm run check` **394/394 PASS**, zero failures/skips/cancellations, exit 0; boundaries/typecheck/Worker dry-run bundle/Vite build PASS (test duration 1,095,787.7089 ms). The 11 `.mjs` preparation tests were run separately because the repository full-suite command selects `.test.ts` files. No failed verification run in F9D. Logs: `work/m3-f9d/`. No UI/runtime change in F9D; F9C browser results are historical, not new runs.

Before calling the completion target fully ready for real canary execution, complete reviewed aggregate diagnostics (especially F2), negative identity/grant/outage/pause hooks, exact hostname source change, accepted decoder packaging/isolation and F8 review. This report does not hide those gaps behind a passing positive app request. No activation command is automatically run or recommended before those gates.

Sources verified 2026-11-02: [Google OIDC provider CLI](https://docs.cloud.google.com/sdk/gcloud/reference/iam/workload-identity-pools/providers/create-oidc), [OpenID-only role](https://docs.cloud.google.com/iam/docs/service-account-permissions), [D1 bookmark command](https://developers.cloudflare.com/d1/wrangler-commands/), [WIF uploaded JWKS](https://docs.cloud.google.com/iam/docs/workload-identity-federation-with-other-providers), [Cloud Run service replacement](https://docs.cloud.google.com/sdk/gcloud/reference/run/services/replace), [traffic rollback](https://docs.cloud.google.com/sdk/gcloud/reference/run/services/update-traffic), [service-to-service authentication](https://docs.cloud.google.com/run/docs/authenticating/service-to-service), [max instances](https://docs.cloud.google.com/run/docs/configuring/max-instances), [min instances](https://docs.cloud.google.com/run/docs/configuring/min-instances), [CPU limits](https://docs.cloud.google.com/run/docs/configuring/services/cpu), and [Wrangler secrets](https://developers.cloudflare.com/workers/wrangler/commands/workers/) (Context7). Original command/procedure text; no third-party code copied. Repository F9A architecture, F9B runbook and F9C report remain the design sources.
