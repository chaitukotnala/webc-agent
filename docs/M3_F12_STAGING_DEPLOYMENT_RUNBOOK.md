# M3-F12 - Controlled Cloud Run staging deployment runbook

Updated 2026-11-04 / F12C-NETWORK-01 (prior F12B-BOOTSTRAP-01; original F12-PREP-01: 2026-11-02) / branch m3-ai-content-studio / baseline 8aa262dd97e71fb88e35249c6d5941afa45b6869.

**F12C continuation:** existing owner inputs and verification evidence are already prepared. Use section12 for corrected manifests and dry-run commands; do not repeat earlier config-secret/bootstrap steps.

## 1. Decision and approval boundary

**GO for owner review of this preparation. CONDITIONAL GO for a disabled, synthetic-data-only staging scaffold after prerequisites and explicit upload/deployment approval. NO-GO for execution now or a processing-enabled JPEG canary.** No remote action has been authorized by F12; commands below are for later owner execution, one section at a time.

Use existing F9A-F11 topology: Cloudflare main -> route-less issuer -> STS -> IAM ID token -> IAM gateway -> IAM separate decoder; gateway also calls fixed authority/D1. No architecture redesign, same-process decoder fallback, static Google key, public invocation, relaxed tenant checks or automatic quota release.

F12 narrows F11's staging gate: comprehensive current-advisory CVE scanning, full license/libXau provenance disposition and production hardening are **deferred from disabled scaffold deployment**, not completed/waived globally. Owner approval must acknowledge unscanned candidate images for this bounded staging-only scope. Independent F10/F8 review remains deferred, not waived. Production readiness and processing activation remain separate. No scanner installation, login, package update, image build or advisory download was done.

| Actual execution blocker | Disabled scaffold | Enabled synthetic processing |
| --- | --- | --- |
| Owner upload/deployment approval, authorized SDK, verified staging project and deployer permissions | Required; not available/verified here | Required |
| Distinct roleless decoder SA, existing network/subnet and service-agent network permissions | Required; not verified | Required |
| Existing channel version and expiry; config version created only after local phase one; gateway secret access and raw channel exactly32 bytes | Required; no secrets created/accessed here | Required, matching main/authority channel lifecycle |
| Exact candidate identity, bounded nonpublic/IAM configuration and no existing active processing traffic | Required | Required |
| Exact actual origins/numeric caller IDs, invoker service bindings, Google JWKS freshness, F2 behavior | Public metadata/disabled config reviewed; bootstrap may use inert audiences | Positive real tokens and exact audiences required |
| Native-child metadata/DNS/egress and deployed isolation | Remains unaccepted; decoder stays disabled | Hard stop until actual evidence/reviewer accepts host boundary |
| Shared D1 migrations/authority/Cloudflare configuration | Not needed to start disabled services; leave unchanged | Existing prerequisites must already be verified; absent -> STOP, no remote migration here |
| Durable all-writer proof | No writes/admission, not a scaffold blocker | Quota retained; no automatic cleanup/refund; bounded canary needs explicit residual-risk allowance |

No gcloud found on PATH/checked common install locations; no authentication state/credentials or cloud account queried. All existing cloud resources below remain **owner-reported**. Local tests cannot verify them. If a prerequisite is absent, stop and return that focused setup task to the owner; no commands are executed by the renderer. Section6B now documents a separately approved first config-secret upload; IAM, network, DNS, channel keys and Cloudflare setup remain separate owner prerequisites. The original F12 gcloud availability observation is historical, not a fresh SDK check.

## 2. Fixed configuration and identity contract

Project aiwebc-processor-staging, number 103844758157, region asia-south1; existing registry webc-processor-staging. Existing pool webc-staging-pool/provider cf-worker-issuer. Issuer identifier https://processor-issuer.webc-staging.aiwebc.in; exact subject cf-worker:webc-agent-staging:media-processor. Do not recreate.

| Setting | Gateway | Decoder |
| --- | --- | --- |
| Service | webc-processor-staging | webc-decoder-staging |
| Runtime SA | webc-processor-runtime@aiwebc-processor-staging.iam.gserviceaccount.com | Owner supplies existing distinct roleless staging SA |
| Ingress / invoker IAM | all / required | internal / required |
| Ordinary service invoker | webc-processor-invoker@aiwebc-processor-staging.iam.gserviceaccount.com only | Gateway runtime only |
| Generation / image USER | gen2 / 65532:65532 | gen2 / 65532:65532 |
| CPU / RAM / concurrency | 1 / 512Mi / 1 | 1 / 512Mi / 1 |
| min/max instances | 0/1 at service and revision | 0/1 at service and revision |
| Request timeout | 10s | 8s, native decode bounded7s |
| CPU billing/boost | request CPU / boost off | request CPU / boost off |
| Network | Direct VPC all-traffic, webc-gateway-staging tag | Direct VPC all-traffic, webc-decoder-deny-egress tag |
| Config/secrets | Pinned config and existing channel only; no grant/issuer/static SA key | Inline public config only, no application secret/storage role |
| Scratch | Existing gateway behavior | /tmp memory16Mi; no read-only-root claim |
| Default | enabled=false, diagnostics=false, adapter=false/isolationAccepted=false | enabled=false/isolationAccepted=false, empty JWKS/unready |

Authentication validated locally: gateway runtime gets metadata ID token for exact decoder audience, verifies signed Google issuer/audience/sub/email/time before sending; decoder independently verifies same caller against offline Google RSA public keys. No access-token substitution or unsigned-claims fallback. Replay/bindings/tenant checks remain in existing authority/broker. Google platform stripping signatures must fail closed (F2); actual behavior still needs cloud observation.

Only exact WIF subject receives roles/iam.serviceAccountOpenIdTokenCreator **on invoker SA**. Invoker run.invoker on gateway only; gateway runtime run.invoker on decoder only plus secretAccessor on required gateway resources. Decoder no useful app/inherited IAM/secret/storage roles. No allUsers/allAuthenticatedUsers/project-wide invoker/wildcard principalSet. A first disabled service can safely have no invoker binding; that is not positive auth acceptance. Missing required invoker grants block the later positive test; no IAM mutation command is supplied.

Connectivity: internal Run calls must actually route through the approved VPC. Same project alone is insufficient. Verify DNS/routes/private Google path for decoder and gateway egress to Google verification/metadata and fixed authority HTTPS. All-traffic gateway may need an **existing approved** outbound route/NAT for public authority; do not create NAT/proxy to make tests pass. Direct VPC startup connectivity can be slow: measure within current budgets, do not increase timeouts automatically. [Internal ingress](https://docs.cloud.google.com/run/docs/securing/ingress), [Direct VPC](https://docs.cloud.google.com/run/docs/configuring/vpc-direct-vpc).

Deny-all VPC firewall does not prove metadata/DNS denial or credential-free native parsing. The decoder example rule remains disabled, not protection. Cloud Run root/PID/capability/metadata differ from Docker. Do not set isolationAccepted=true to manufacture readiness. Failure to isolate metadata/network is a real blocker to decoding, requiring owner/F8 host decision, not a production-only hardening item.

## 3. Owner session and read-only prerequisites

PowerShell5.1+ or7, Node24, Docker Linux/amd64, already installed/authorized gcloud. **STOP if SDK/auth missing**; no credential request or new login is part of these steps. Run from repository root in a dedicated owner terminal with no transcript/debug/HTTP logging. Values below are public references, never key/token values.

```powershell
$ErrorActionPreference = 'Stop'
$project = 'aiwebc-processor-staging'
$region = 'asia-south1'
$registryHost = 'asia-south1-docker.pkg.dev'
$registry = "$registryHost/$project/webc-processor-staging"
$gateway = 'webc-processor-staging'
$decoder = 'webc-decoder-staging'
$ownerAccount = Read-Host 'Expected already authorized Google account email'
if (-not (Get-Command gcloud -ErrorAction SilentlyContinue)) { throw 'SDK prerequisite missing' }
function Invoke-StagingGcloud {
 param([string[]]$CommandArgs)
 $result = & gcloud @CommandArgs --project=$project --account=$ownerAccount
 if ($LASTEXITCODE -ne 0) { throw 'Google command failed; stop, inspect sanitized status' }
 return $result
}
function Write-NewUtf8 {
 param([string]$Path,[string]$Text)
 $bytes = (New-Object System.Text.UTF8Encoding($false)).GetBytes($Text)
 $stream = [IO.File]::Open((Join-Path $PWD $Path),[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
 try { $stream.Write($bytes,0,$bytes.Length) } finally { $stream.Dispose() }
}
$active = & gcloud auth list --filter='status:ACTIVE' --format='value(account)'
if ($LASTEXITCODE -ne 0 -or @($active).Count -ne 1 -or $active -ne $ownerAccount) { throw 'Authorized account mismatch' }
$number = Invoke-StagingGcloud -CommandArgs @('projects','describe',$project,'--format=value(projectNumber)')
if ($number -ne '103844758157') { throw 'Wrong project' }
Invoke-StagingGcloud -CommandArgs @('artifacts','repositories','describe','webc-processor-staging','--location=asia-south1','--format=json(name,format,mode)')
Invoke-StagingGcloud -CommandArgs @('run','services','list','--region=asia-south1','--format=table(metadata.name,status.url)')
& ./scripts/processor-release-owner-steps.ps1 -Step list
```

Last command only prints catalog step names. Manually review/execute the selected printed read-only project/pool/provider/invoker/runtime/policy/network/subnet/firewall commands with explicit staging project/account. Do not execute earlier F9D resource-creation commands. Review effective inherited IAM, R2 privacy and deployed Worker defaults through existing owner administration; no secret access/dumps. Existing budget alerts unchanged; each Run service can charge CPU/RAM/requests, registry storage/transfer, logging, secrets and networking may charge. Min0/max1 and alerts are not a hard spending cap. Bound owner verification to this one release and the fixture count in section8.

## 4. Public inputs and pinned image tagging

F12 adds `scripts/prepare-cloud-run-staging.mjs`, a **local-only renderer**, reusing F11 templates. No deployment/CLI/network/env/secret access. New `infra/processor/staging/f12-owner-inputs.example.json` has null prerequisites, deliberately fails rendering until filled. It accepts only known public fields; no enabled/private-key field. Outputs always disabled. Phase one allows gatewayConfigVersion=null; the planned gatewayConfigSecret name is still required and must differ from the existing channel secret. Phase two uses a separate manifest-inputs.json and owner-captured public configuration evidence. Node24 runs the actual TypeScript runtime validators without loading either entrypoint. No real owner plan was populated here.

Future owner session: choose a fresh release ID/tag, verify tags unused in existing repository (not permission errors), and supply verified public references plus the **planned new config-secret name**:

```powershell
New-Item -ItemType Directory -Path 'work/m3-f12' -Force | Out-Null
$inputPath = 'work/m3-f12/owner-inputs.json'
if (Test-Path -LiteralPath $inputPath) { throw 'Preserve existing input; review it, do not overwrite' }
$inputs = Get-Content -Raw -Encoding UTF8 infra/processor/staging/f12-owner-inputs.example.json | ConvertFrom-Json
$inputs.deploymentId = Read-Host 'Fresh release ID beginning f12- (up to20 suffix characters)'
foreach ($field in @('decoderServiceAccount','network','subnet','gatewayChannelSecret','gatewayChannelVersion','channelKeyId')) {
 $inputs.$field = Read-Host "Existing verified public reference: $field"
}
$inputs.gatewayConfigSecret = Read-Host 'Planned new staging config-secret name (not the channel secret)'
$inputs.gatewayConfigVersion = $null # No config secret/version needs to exist for phase one.
$inputs.channelKeyNotAfter = [long](Read-Host 'Existing channel expiry, Unix milliseconds; more than 10min remaining')
$inputs.invokerSubject = Invoke-StagingGcloud -CommandArgs @('iam','service-accounts','describe','webc-processor-invoker@aiwebc-processor-staging.iam.gserviceaccount.com','--format=value(uniqueId)')
$inputs.gatewayRuntimeSubject = Invoke-StagingGcloud -CommandArgs @('iam','service-accounts','describe','webc-processor-runtime@aiwebc-processor-staging.iam.gserviceaccount.com','--format=value(uniqueId)')
Invoke-StagingGcloud -CommandArgs @('iam','service-accounts','describe',$inputs.decoderServiceAccount,'--format=json(email,uniqueId,disabled)')
Invoke-StagingGcloud -CommandArgs @('compute','networks','subnets','describe',$inputs.subnet,'--region=asia-south1','--format=json(name,network,region,privateIpGoogleAccess,stackType)')
$state = Invoke-StagingGcloud -CommandArgs @('secrets','versions','describe',$inputs.gatewayChannelVersion,"--secret=$($inputs.gatewayChannelSecret)",'--format=value(state)')
if ($state -ne 'ENABLED') { throw 'Existing channel secret version not enabled' }
$localGateway = 'sha256:1c142a9491ea9bd0fb4a0ef6c3678603fe1518ea6ca71db52af4842666c9e600'
$localDecoder = 'sha256:c36ab723db481a3cb783acdc75707ad5c35a72725b97b6c425ad4980b605ba2d'
$gatewayTag = "$registry/gateway:$($inputs.deploymentId)"
$decoderTag = "$registry/decoder:$($inputs.deploymentId)"
$localTags = & docker image ls --format '{{.Repository}}:{{.Tag}}'
if ($LASTEXITCODE -ne 0 -or $localTags -contains $gatewayTag -or $localTags -contains $decoderTag) { throw 'Docker unavailable or local release tag already exists' }
foreach ($imageId in @($localGateway,$localDecoder)) {
 $identity = & docker image inspect $imageId --format '{{.Id}} {{.Os}}/{{.Architecture}} {{.Config.User}}'
 if ($LASTEXITCODE -ne 0 -or $identity -ne "$imageId linux/amd64 65532:65532") { throw 'Candidate image identity mismatch' }
}
docker image tag $localGateway $gatewayTag
if ($LASTEXITCODE -ne 0) { throw 'Gateway tagging failed' }
docker image tag $localDecoder $decoderTag
if ($LASTEXITCODE -ne 0) { throw 'Decoder tagging failed' }
```

Only tagging is local mutation in this block. No secret values accessed. Owner confirms decoder is distinct, enabled, roleless including inherited permissions, subnet belongs to approved network and region, exact deployer/service-agent permissions, and gateway access to the existing channel. Config-secret existence/access is a phase-two/deployment prerequisite, not a local configuration-generation prerequisite. **Startup blocker:** gateway main requires a raw 32-byte channel and future keyNotAfter even when enabled=false. Existing F11 keyNotAfter1 is inert, not deployable. Verify existing channel lifecycle from owner records without key access. Generate the public configuration first in section6A; config-secret upload and exact public-byte comparison follow only in a separately approved owner session (6B/6C).

No build/pull needed. If cache is absent, use the F11 verified final archives only after checking archive SHA256: gateway b9e77f1efdb0f97a0800d9502f855bbf05d595b6b49a6c1732d967be96bfda8e, decoder 91f804eecbf36bd2f8752d4f2ba99308ffb6fb81508094454b53be95f3da9184. `docker image load --input work/m3-f11/gateway-final-image.tar` and corresponding decoder-final-image.tar are local restores, followed by identity checks above. **Never use stale work/m3-f10/*-image.tar**, latest tags or rebuild updated dependencies.

## 5. STOP - owner upload approval boundary

Nothing below has been executed. Owner must approve exact two images, fresh tags, existing registry, potential charges and deferred comprehensive supply-chain review for this **disabled-only** scope. Registry credentials/helper must already be authorized. If the owner chooses to configure the local helper, that is an explicit local credential-helper change, not a new login or IAM grant:

```powershell
# FUTURE OWNER-APPROVED upload session only.
# Optional, only if required and owner approves local Docker helper configuration:
# Invoke-StagingGcloud -CommandArgs @('auth','configure-docker',$registryHost)
docker image push $gatewayTag
if ($LASTEXITCODE -ne 0) { throw 'Gateway upload incomplete; stop' }
docker image push $decoderTag
if ($LASTEXITCODE -ne 0) { throw 'Decoder upload incomplete; stop' }
$inputs.gatewayImageDigest = Invoke-StagingGcloud -CommandArgs @('artifacts','docker','images','describe',$gatewayTag,'--format=value(image_summary.digest)')
$inputs.decoderImageDigest = Invoke-StagingGcloud -CommandArgs @('artifacts','docker','images','describe',$decoderTag,'--format=value(image_summary.digest)')
$allowedGateway = @($localGateway,'sha256:470b1e1d0c848e2bf420ba4fa39e6f9bed04578cce0fe4dd8ad8f6cf43e02b83')
$allowedDecoder = @($localDecoder,'sha256:706e406a87f09663362cf62e899a0d702d0e4f447cbb3ad98316c6285bde2bd0')
if ($allowedGateway -notcontains $inputs.gatewayImageDigest -or $allowedDecoder -notcontains $inputs.decoderImageDigest) { throw 'Registry subject differs from reviewed OCI index/platform manifest; stop, do not bypass' }
# If local phase one ran before upload, preserve its exact selected image subjects.
if (Test-Path -LiteralPath $inputPath) {
 $frozenInputs = Get-Content -Raw -Encoding UTF8 $inputPath | ConvertFrom-Json
 if ($frozenInputs.gatewayImageDigest -cne $inputs.gatewayImageDigest -or $frozenInputs.decoderImageDigest -cne $inputs.decoderImageDigest) { throw 'Registry resolution differs from phase one; stop for a separately reviewed release, no overwrite' }
}
$gatewayImage = "$registry/gateway@$($inputs.gatewayImageDigest)"
$decoderImage = "$registry/decoder@$($inputs.decoderImageDigest)"
Invoke-StagingGcloud -CommandArgs @('artifacts','docker','images','describe',$gatewayImage,'--format=json(image_summary)')
Invoke-StagingGcloud -CommandArgs @('artifacts','docker','images','describe',$decoderImage,'--format=json(image_summary)')
```

No mutable tag is used at deployment. F10 local image index/platform digests are distinguished from config hashes. A registry rewrite/unexpected digest is a focused identity-review stop, not permission to change the renderer allowlist. [Registry push procedure](https://docs.cloud.google.com/artifact-registry/docs/docker/pushing-and-pulling), [official digest resolution](https://docs.cloud.google.com/kubernetes-engine/docs/concepts/about-container-images).

## 6. Two-phase configuration bootstrap, exact URLs and rollback record

### 6A. Local public configuration (no config-secret version required)

Run after verifying the public inputs in section4. This phase may run **before image upload**: in that case set both image digests to the verified local index identities below. If section5 was already approved/executed, retain its verified registry digests instead. Never change a reviewed image/identity/expiry between phases. If registry resolution later differs, stop and prepare a separately reviewed release; do not rewrite the existing phase-one evidence.

For existing services read actual status.url; for new services both origins may be null, using inert audiences with all processing disabled. This proves neither authentication nor processing readiness. Do not guess URLs or loosen the runtime validators.

```powershell
# Uses verified $inputs and section3 helpers; only the service metadata queries contact Google.
if ($null -eq $inputs.gatewayImageDigest) { $inputs.gatewayImageDigest = $localGateway }
if ($null -eq $inputs.decoderImageDigest) { $inputs.decoderImageDigest = $localDecoder }
$knownServices = @(Invoke-StagingGcloud -CommandArgs @('run','services','list','--region=asia-south1','--format=value(metadata.name)'))
if ($knownServices -contains $gateway -and $knownServices -contains $decoder) {
 $inputs.gatewayOrigin = Invoke-StagingGcloud -CommandArgs @('run','services','describe',$gateway,'--region=asia-south1','--format=value(status.url)')
 $inputs.decoderOrigin = Invoke-StagingGcloud -CommandArgs @('run','services','describe',$decoder,'--region=asia-south1','--format=value(status.url)')
} # Otherwise retain both null for disabled bootstrap.
Write-NewUtf8 -Path $inputPath -Text ($inputs | ConvertTo-Json -Depth 20)
# LOCAL ONLY. For an already saved, reviewed owner-inputs.json, start at this command.
node --experimental-strip-types scripts/prepare-cloud-run-staging.mjs --prepare-config
if ($LASTEXITCODE -ne 0) { throw 'Public config prerequisites incomplete; stop' }
$configDir = 'work/m3-f12/config-review'
$configPath = "$configDir/gateway-config-required.json"
$configSummary = Get-Content -Raw -Encoding UTF8 "$configDir/summary.json" | ConvertFrom-Json
Get-Content -Raw -Encoding UTF8 "$configDir/summary.json"
```

Phase one writes **only** gateway-config-required.json and summary.json into an exclusive new config-review directory. It invokes the actual gateway/decoder runtime validators, requires the original key expiry to have more than ten minutes left, and binds every public input except the not-yet-assigned config version with SHA256. There are no Cloud Run manifests, secret reads, key generation, CLI/network calls or entrypoint startup. The public config contains key ID/expiry, never key bytes. All activation/diagnostic/isolation flags remain false. Config-secret name is a planned resource name; its existence is deliberately not queried here.

**Startup scope:** local schema/expiry checks pass, but full gateway startup still depends on a readable raw32-byte existing channel mount, gateway access to both pinned versions, port8080 and existing Cloud Run infrastructure. Key material/length/access are NOT verified here. Confirm channel lifecycle from existing owner records without reading or printing the channel/private key. The renderer never extends expiry. If expiry becomes stale during review, stop for the existing key-lifecycle procedure; do not edit it to manufacture readiness.

### 6B. STOP - later owner-approved first config-secret upload only

No secret is created in this development task. After reviewing the exact public JSON and original expiry, the owner may separately approve the following **one new staging config secret/version1**. Existing channel key, IAM, billing and other resources stay untouched. This replaces F12's circular requirement for an already-existing config version. A deployer permission to create/access this public config and the gateway's eventual least-privilege access are separate prerequisites; no IAM grant is supplied or inferred. Missing permissions -> stop for owner configuration.

```powershell
# FUTURE SEPARATELY APPROVED OWNER SESSION ONLY. No key creation/access.
$inputs = Get-Content -Raw -Encoding UTF8 $inputPath | ConvertFrom-Json
$configSummary = Get-Content -Raw -Encoding UTF8 "$configDir/summary.json" | ConvertFrom-Json
if ($inputs.gatewayConfigVersion -ne $null) { throw 'First-creation path requires null config version' }
if ($inputs.gatewayConfigSecret -eq $inputs.gatewayChannelSecret) { throw 'Config and channel resources must differ' }
if ((Get-FileHash -Algorithm SHA256 -LiteralPath $configPath).Hash.ToLowerInvariant() -ne $configSummary.configurationSha256) { throw 'Reviewed config bytes changed' }
if ($inputs.channelKeyNotAfter -ne $configSummary.channelKeyNotAfter -or $inputs.channelKeyNotAfter -le [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()+600000) { throw 'Original key expiry stale or changed' }
# Create fails if this name already exists. Never fall back automatically to versions add.
Invoke-StagingGcloud -CommandArgs @('secrets','create',$inputs.gatewayConfigSecret,'--replication-policy=user-managed','--locations=asia-south1',"--data-file=$configPath",'--format=value(name)')
```

Use --data-file directly; no PowerShell text pipe or serialization of the payload. The create command creates the resource and its first version from those bytes and refuses an existing resource. A failed/uncertain response means **stop and reconcile**, not retry/add/delete/overwrite. For an existing config secret, skip6B, obtain its explicitly reviewed numeric version, and use6C; if its bytes differ, stop for a separately approved version change. Never access the channel secret to perform this comparison.

[Official create semantics and regional replication](https://docs.cloud.google.com/sdk/gcloud/reference/secrets/create), [version metadata](https://docs.cloud.google.com/sdk/gcloud/reference/secrets/versions/describe), [raw-byte public config download](https://docs.cloud.google.com/sdk/gcloud/reference/secrets/versions/access) checked2026-11-04. Documentation retrieval is not a cloud operation or execution approval.

### 6C. Verify pinned public version, then render disabled manifests

Use the same dedicated owner terminal and section3 helpers. The following read-only Google calls inspect **only the config secret's public JSON**, not channel/issuer/grant/private keys. Captured evidence is public and must come from the named version, not a hand-written receipt. Phase two remains offline and labels this an owner snapshot, not independent live verification. The initial owner-inputs.json and config-review outputs stay unchanged.

```powershell
$manifestInputPath = 'work/m3-f12/manifest-inputs.json'
$verificationDir = 'work/m3-f12/config-verification'
$reviewDir = 'work/m3-f12/owner-review'
foreach ($path in @($manifestInputPath,$verificationDir,$reviewDir)) {
 if (Test-Path -LiteralPath $path) { throw 'Preserve prior inputs/evidence/output; do not overwrite or auto-clean' }
}
$manifestInputs = Get-Content -Raw -Encoding UTF8 $inputPath | ConvertFrom-Json
# First successful create in6B: exactly version1. For a previously existing config,
# explicitly substitute its separately reviewed positive numeric version, never latest.
$manifestInputs.gatewayConfigVersion = '1'
$expectedVersion = "projects/103844758157/secrets/$($manifestInputs.gatewayConfigSecret)/versions/$($manifestInputs.gatewayConfigVersion)"
$versionJson = Invoke-StagingGcloud -CommandArgs @('secrets','versions','describe',$manifestInputs.gatewayConfigVersion,"--secret=$($manifestInputs.gatewayConfigSecret)",'--format=json(name,state)')
$version = ($versionJson -join "`n") | ConvertFrom-Json
if ($version.name -cne $expectedVersion -or $version.state -cne 'ENABLED') { throw 'Exact enabled config version not verified' }
New-Item -ItemType Directory -Path $verificationDir | Out-Null
Write-NewUtf8 -Path "$verificationDir/version.json" -Text ($versionJson -join "`n")
$publicSnapshot = "$verificationDir/gateway-config-public.json"
if (Test-Path -LiteralPath $publicSnapshot) { throw 'Preserve prior public snapshot' }
Invoke-StagingGcloud -CommandArgs @('secrets','versions','access',$manifestInputs.gatewayConfigVersion,"--secret=$($manifestInputs.gatewayConfigSecret)","--out-file=$publicSnapshot")
if ((Get-FileHash -Algorithm SHA256 -LiteralPath $publicSnapshot).Hash -cne (Get-FileHash -Algorithm SHA256 -LiteralPath $configPath).Hash) { throw 'Uploaded public config bytes differ; stop' }
Write-NewUtf8 -Path $manifestInputPath -Text ($manifestInputs | ConvertTo-Json -Depth 20)
# LOCAL ONLY: requires both phase-one files and the two config-verification files.
node --experimental-strip-types scripts/prepare-cloud-run-staging.mjs --prepare-disabled
if ($LASTEXITCODE -ne 0) { throw 'Config reference/payload/public inputs/startup metadata rejected; no deployment' }
Get-Content -Raw -Encoding UTF8 "$reviewDir/summary.json"
```

Phase two requires projects/103844758157/secrets/EXACT_NAME/versions/NUMERIC_VERSION in ENABLED state, exact SHA256 of downloaded public bytes and generated bytes, unchanged public input binding, runtime schema validation and still-unexpired original key metadata. Wrong project/name/version, latest, disabled/destroyed state, changed image/subject/origin/channel/expiry, missing evidence or edited JSON bytes fail closed **before any output directory is created**. A metadata match alone is insufficient. The final manifests pin the reviewed version and immutable image digests; all flags remain off. No grant/static SA key mount or channel-key read is introduced.

For a corrected manifest render using unchanged inputs/evidence, use the exclusive named review directory procedure in section12. No automatic cleanup or rerun into existing directories. A partial failure leaves evidence intact and blocks overwrite; reconcile separately and preserve the attempted release. Do not fabricate evidence or edit the phase-one summary to bypass a rejection. The snapshot is not signed attestation or a promise that remote IAM/state cannot change; recheck the exact pinned version state/access and expiry before deployment. Upload approval is not deployment or activation approval.

### 6D. Record existing disabled rollback state

```powershell
$recordDir = 'work/m3-f12/owner-deployment-record'
if (Test-Path -LiteralPath $recordDir) { throw 'Preserve earlier deployment record' }
New-Item -ItemType Directory -Path $recordDir | Out-Null
foreach ($service in @($gateway,$decoder)) {
 if ($knownServices -contains $service) {
  $snapshot = Invoke-StagingGcloud -CommandArgs @('run','services','describe',$service,'--region=asia-south1','--format=json(metadata.name,status.url,status.latestReadyRevisionName,status.traffic)')
  Write-NewUtf8 -Path "$recordDir/$service-before.json" -Text ($snapshot -join "`n")
 }
}
```

Review existing service caps/traffic including tagged revisions before complete replacement. All reachable revisions must already be disabled with no admitted processing writers; otherwise STOP. Record a known compatible disabled unexpired rollback revision per existing service. The renderer pins100% traffic to the new disabled revisions, not a no-traffic canary. First creation has no earlier rollback revision: record verified disabled bootstrap as the baseline before later experiments.

After bootstrap read actual URLs using section7. An incompatible URL is a stop. Before any authenticated JPEG test, exact audiences need a separately reviewed config/version and fresh two-phase evidence. Do not overwrite a prior release directory or secretly enable flags. Bootstrap startup is not end-to-end authentication acceptance.

## 7. STOP - owner deployment approval; dry-run, deploy and verify

Requires separate explicit approval for exact two disabled service replacements, routing100% to disabled new revisions, resources/charges and existing role/network/secret prerequisites. **No IAM/DNS/Cloudflare/secret/billing changes in these commands.** Installed SDK must support the documented services replace --dry-run flag; inspect local help first. If unsupported, stop/update tooling only under owner approval, never silently skip validation. These validation calls contact Google; not executed in F12.

```powershell
# FUTURE APPROVED SESSION ONLY; uses section3 helper and section6 outputs.
$manifestInputs = Get-Content -Raw -Encoding UTF8 'work/m3-f12/manifest-inputs.json' | ConvertFrom-Json
if ($manifestInputs.channelKeyNotAfter -le [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()+600000) { throw 'Original key lifetime insufficient; no deployment' }
$configState = Invoke-StagingGcloud -CommandArgs @('secrets','versions','describe',$manifestInputs.gatewayConfigVersion,"--secret=$($manifestInputs.gatewayConfigSecret)",'--format=value(state)')
if ($configState -cne 'ENABLED') { throw 'Pinned config version no longer enabled' }
# Reconfirm gateway access to both exact mounted versions via existing owner administration.
gcloud run services replace --help
Invoke-StagingGcloud -CommandArgs @('run','services','replace',"$reviewDir/decoder.json",'--region=asia-south1','--dry-run')
Invoke-StagingGcloud -CommandArgs @('run','services','replace',"$reviewDir/gateway.json",'--region=asia-south1','--dry-run')
# Stop/review both validation results and full config before actual replacement.
Invoke-StagingGcloud -CommandArgs @('run','services','replace',"$reviewDir/decoder.json",'--region=asia-south1')
Invoke-StagingGcloud -CommandArgs @('run','services','replace',"$reviewDir/gateway.json",'--region=asia-south1')
$summary = Get-Content -Raw -Encoding UTF8 "$reviewDir/summary.json" | ConvertFrom-Json
foreach ($service in @($decoder,$gateway)) {
 Invoke-StagingGcloud -CommandArgs @('run','services','describe',$service,'--region=asia-south1','--format=json(metadata.name,metadata.annotations,status.conditions,status.url,status.latestReadyRevisionName,status.traffic)')
 Invoke-StagingGcloud -CommandArgs @('run','services','get-iam-policy',$service,'--region=asia-south1','--format=json(bindings,etag)')
}
foreach ($revision in @($summary.decoderRevision,$summary.gatewayRevision)) {
 Invoke-StagingGcloud -CommandArgs @('run','revisions','describe',$revision,'--region=asia-south1','--format=json(metadata.name,metadata.annotations,spec.serviceAccountName,spec.containerConcurrency,spec.timeoutSeconds,spec.containers.image,spec.containers.resources,spec.containers.volumeMounts,spec.volumes,status.imageDigest,status.conditions)')
}
$actualGatewayOrigin = Invoke-StagingGcloud -CommandArgs @('run','services','describe',$gateway,'--region=asia-south1','--format=value(status.url)')
$actualDecoderOrigin = Invoke-StagingGcloud -CommandArgs @('run','services','describe',$decoder,'--region=asia-south1','--format=value(status.url)')
if ($actualGatewayOrigin -notmatch '^https://[a-z0-9-]+\.a\.run\.app$' -or $actualDecoderOrigin -notmatch '^https://[a-z0-9-]+\.a\.run\.app$') { throw 'Actual URL incompatible; stop before authenticated canary' }
# Status only; no headers/bodies/credentials, no redirect following.
$denied = & curl.exe --silent --show-error --max-time 10 --output NUL --write-out '%{http_code}' "$actualGatewayOrigin/readyz"
if ($LASTEXITCODE -ne 0 -or $denied -notin @('401','403')) { throw 'Missing-token denial not demonstrated' }
$invalid = & curl.exe --silent --show-error --max-time 10 --output NUL --write-out '%{http_code}' --header 'Authorization: Bearer synthetic-invalid-token' "$actualGatewayOrigin/readyz"
if ($LASTEXITCODE -ne 0 -or $invalid -notin @('401','403')) { throw 'Invalid-token denial not demonstrated' }
```

Both exact revisions must be Ready (container/TCP startup), images/limits/identities/network/volume references match rendered values, ingress/IAM enforced, no public inherited members, no surprise tagged/old enabled revision. **TCP Ready is not processing readiness.** Bootstrap config can reject a valid actual-audience token because its audience is inert; disabled decoder's empty/expired JWKS intentionally yields no readiness. Do not report that as successful Google auth. Recheck deployment unchanged before each probe.

[Current replace/dry-run CLI](https://docs.cloud.google.com/sdk/gcloud/reference/run/services/replace) verified2026-11-02, supersedes F11 uncertainty about flag support in current docs, not a claim about installed owner's SDK. JSON is a YAML subset; local renderer is not API schema validation. [Service-to-service authentication](https://docs.cloud.google.com/run/docs/authenticating/service-to-service).

## 8. Minimal synthetic acceptance checklist

Record UTC, exact service/revision/config/image subject, status/counter observation and PASS/FAIL/INCONCLUSIVE per row. No cloud checks executed here. Fixed maximum: one baseline, one progressive and one orientation-6 fixture, one invocation each (no automatic retry); start with no customer media, preserve all journals/quota/R2. Do not upload to Meta or public storage. The first three rows are disabled-scaffold acceptance; later rows require a separately approved processor-only canary and existing prerequisites, not F12 execution permission.

| Check | Required outcome / stop condition | Current state |
| --- | --- | --- |
| S1 identity/config | Exact reviewed digests/revisions, distinct roleless decoder SA, IAM required, all/internal ingress, 1CPU/512Mi/concurrency1/min0/max1, required gateway mounts/no grant, no decoder secrets, all flags false. Run TCP startup Ready. | Local render tests PASS; cloud NOT RUN |
| S2 denial/disabled | Missing/invalid gateway token401/403, no normalization. No public invocation policy. Decoder external-laptop404 may be ingress denial, **not proof of IAM or intended VPC reachability**. | Local auth/container PASS; cloud NOT RUN |
| S3 rollback/privacy/bounds | Known compatible disabled revision or recorded first-bootstrap baseline, no real bytes/tokens in logs, bounded requests/cost; main/issuer/authority/egress/publishing/Cron unchanged/off. | Review plan ready; cloud NOT RUN |
| S4 real two-hop auth/F2 | Through existing reviewed issuer->STS->IAM, exact invoker token reaches gateway with intact signature; with disabled config exact auth yields503, not204. After separately approved canary config, gateway metadata token reaches internal decoder, exact signature/audience/sub/email validated. Wrong audience/identity denied. Redacted signature is fail-closed **NO-GO**, not permission to trust unsigned claims. | Hard prerequisite for processing; cloud NOT RUN |
| S5 deployed isolation | Native child cannot reach prohibited external IPv4/IPv6/DNS/metadata credentials/authority/storage; resources, scratch, child cancellation/timeout/shutdown observed on exact artifact. Docker flags alone insufficient. | Cloud NOT RUN; isolation unaccepted |
| S6 three fixture JPEGs | One baseline/progressive/orientation-6 each, valid JPEG/hash/orientation/metadata policy; assurance unaccepted, publishEligible=false, no accepted evidence, no rawAsset exposure; malformed bytes fail closed. | Actual local corpus PASS; cloud NOT RUN |
| S7 replay/tenant/revocation | Shared D1 exact-grant replay rejected before second decode; other tenant/owner mismatch denied; revocation/cancel/stale lease cannot authorize late output. Need acknowledged deterministic canary pause for during-decode test, not a guessed sleep. | Focused local23/23; cloud NOT RUN |
| S8 failure/recovery | Disabled processor/absent decoder fail closed; timeout/restart/uncertain late R2 write retains quota and history, no original deletion, no publishEligible. Stop further fixtures on any ambiguity. | Actual local writer-race PASS; cloud NOT RUN |

Future S4 uses a reviewed operator harness keeping Google tokens only in memory (never gcloud user-token substitution, shell arguments, transcript or diagnostic body). Gateway-to-internal-decoder must be tested from the actual gateway VPC path; desktop curl cannot establish it. Do not grant owner token-creator just to make an ad hoc probe work. Missing probe/identity setup is a focused authentication-acceptance blocker. Default diagnostics false; a bounded aggregate-only F2 diagnostic config needs separate reviewed change. No fake successful service replies or enabled fixture JWKS in cloud.

For S6-S8, existing main/authority/issuer must already be correctly configured with shared migrated D1/private R2 and exact key references; absent -> stop for separately authorized work. F12 does not mutate Cloudflare, apply migrations or enable features. Existing scripts/processor-staging-canary.mjs default command only outputs NOT_RUN; candidate mode writes data and remains outside this approval. Full AC/DC matrix in F11 is retained for later independent acceptance; this minimal list does not declare all 26 tests passed.

Observe only aggregate auth/F2/STS/IAM/replay/Run401/403/429/5xx/decoder failures, lease age, held quota, latency and usage. Never raw body/header/token logs. Failure, secret exposure, unexpected external access, accepted evidence/publishEligible or unbounded cost -> stop admission, retain data, rollback. Comprehensive QA still deferred, not waived for activation or production.

## 9. Owner-executable rollback (future separately authorized session)

F12 rollout never enables processing. On failed disabled rollout keep main/issuer/authority and all processing/egress/publishing/Cron flags off. Stop probes. Do not change IAM/secrets as part of this rollback. If those or a processor flag have changed outside this plan, stop and invoke separately authorized incident/kill-switch procedure from F11.

Only route to a previously reviewed **compatible, disabled, unexpired** revision. Existing traffic tags can still address old revisions: verify none bypasses the intended disabled state; this command is not a universal termination/kill switch.

```powershell
$gatewayRollback = Read-Host 'Recorded compatible disabled gateway revision (not LATEST)'
$decoderRollback = Read-Host 'Recorded compatible disabled decoder revision (not LATEST)'
if (-not $gatewayRollback.StartsWith('webc-processor-staging-') -or -not $decoderRollback.StartsWith('webc-decoder-staging-')) { throw 'Use exact reviewed rollback revisions' }
Invoke-StagingGcloud -CommandArgs @('run','revisions','describe',$gatewayRollback,'--region=asia-south1','--format=json(metadata.name,spec.containers.image,status.conditions)')
Invoke-StagingGcloud -CommandArgs @('run','revisions','describe',$decoderRollback,'--region=asia-south1','--format=json(metadata.name,spec.containers.image,status.conditions)')
# Verify recorded disabled configuration/key lifetime before either traffic command.
Invoke-StagingGcloud -CommandArgs @('run','services','update-traffic',$gateway,'--region=asia-south1',"--to-revisions=$gatewayRollback=100")
Invoke-StagingGcloud -CommandArgs @('run','services','update-traffic',$decoder,'--region=asia-south1',"--to-revisions=$decoderRollback=100")
foreach ($service in @($gateway,$decoder)) {
 Invoke-StagingGcloud -CommandArgs @('run','services','describe',$service,'--region=asia-south1','--format=json(status.latestReadyRevisionName,status.traffic,status.conditions)')
}
```

If first deployment has no prior revision, do **not** invent a rollback target or delete services/data automatically. Leave verified disabled state/min0/max1, stop admission/probes, record fault and obtain owner recovery direction. If gateway startup fails, do not manufacture a new secret or extend an expired key silently. [Traffic rollback](https://docs.cloud.google.com/sdk/gcloud/reference/run/services/update-traffic).

Preserve registry images/secret versions for rollback evidence, D1/R2/originals/derivatives/history/replay/tombstones and held quota. No automatic historical DB restore, migration reversal, media deletion or quota release. Traffic rollback/process exit does not conclusively stop earlier R2 writers; account for in-flight operations before any manual reconciliation.

## 10. Local verification, inventory and handoff

Original F12 commands actually run on 2026-11-02 (historical, all offline/local Docker):

```powershell
npm run check
npm run check:boundaries
node --experimental-strip-types --test tests/cloud-run-staging-preparation.test.mjs tests/processor-release-preflight.test.mjs tests/processor-staging-preflight.test.mjs tests/processor-activation-prep.test.mjs
node --experimental-strip-types --test --test-concurrency=2 tests/processor-app.test.ts tests/processor-authority.test.ts tests/processor-decoder.test.ts tests/processor-gateway.test.ts tests/processor-writer-race.test.ts
node scripts/processor-decoder-container-test.mjs
node scripts/processor-gateway-container-test.mjs
node scripts/processor-release-preflight.mjs
node scripts/prepare-cloud-run-staging.mjs
git diff --check
```

Original F12 results (2026-11-02; not F12B reruns): npm run check PASS exit0, 411/411 tests, zero failures/cancellations/skips; boundaries/typecheck/Worker and web builds PASS. Preparation20/20, focused F9/F10/writer23/23, decoder container12/12, gateway container2/2 PASS. F11 offline preflight still PASS with activationReady=false; F12 default is offline-plan/remoteVerified=false. Final command syntax, renderer output/no-overwrite and diff checks: PASS (JavaScript syntax, all 7 PowerShell blocks parsed without execution, local rendered JSON/config validators, exclusive-output code review and git diff --check). Logs work/m3-f12/. No cloud acceptance, upload, authentication, dry-run API call or deployment executed. Earlier F11 UI27/27/Studio13/13/Linux17 results are historical, not new F12 runs; no UI/runtime behavior changed, those suites were not repeated.

New files: this runbook; infra/processor/staging/f12-owner-inputs.example.json; scripts/prepare-cloud-run-staging.mjs; tests/cloud-run-staging-preparation.test.mjs. Updated: docs/agent-handoff/CURRENT_STATE.md, TASK_TRACKER.md, DECISIONS.md. Preserved all existing F11 work, .gitignore, .vscode/settings.json, private Wrangler/secrets and other owner changes. HEAD unchanged, no commit/push.

**Final: GO preparation review; CONDITIONAL GO disabled scaffold once concrete prerequisites verified and owner approves; NO-GO execution now/processing-enabled canary.** Remaining immediate blockers are unverified existing identities/network/secret/config/SDK/permissions and owner approval, not comprehensive supply-chain work. Positive JPEG execution additionally needs real two-hop auth/F2 and host-isolation evidence plus existing authority/replay/data prerequisites. Stop here for owner review; no deployment/upload/IAM/DNS/Cloudflare/secret/billing/remote migration/activation/Meta/egress/publishing/Cron action.


## 11. F12B implementation and verification (2026-11-04)

Fixes first-deployment circular dependency without changing gateway/decoder runtime, images or architecture. Phase one generates schema-valid disabled public config without an existing config-secret version. Phase two requires pinned ENABLED owner metadata plus exact downloaded public bytes and unchanged inputs before manifests. Current channel expiry remains unchanged and is rechecked in both phases. The renderer cannot verify cloud state, IAM or channel bytes; remoteVerified=false and activationReady=false remain explicit.

Changed-file inventory for F12B: scripts/prepare-cloud-run-staging.mjs; tests/cloud-run-staging-preparation.test.mjs; this runbook; docs/agent-handoff/CURRENT_STATE.md; TASK_TRACKER.md; DECISIONS.md. No template, application runtime, image, dependency, private Wrangler, .gitignore or .vscode edit. Existing F11/F12/owner changes preserved. Local logs: work/m3-f12b/. Temporary filesystem tests use synthetic public values only; no owner configuration or cloud evidence was generated.

Fresh focused verification: preparation25/25 PASS (nine F12/F12B tests and sixteen existing preparation regressions), actual runtime validators, null-version bootstrap, wrong/mutable/disabled secret reference, public-payload mismatch, public-input/expiry drift, missing evidence, and two-phase filesystem no-overwrite. JS syntax/default offline plan and F11 offline preflight PASS; all11 PowerShell blocks parse without execution. Required npm run check PASS exit0: 411/411 tests, zero failures/cancellations/skips; boundary checks, TypeScript, local Worker dry-run bundle and web build PASS. Test duration1523.284s. git diff --check and changed untracked source/doc whitespace/conflict-marker checks PASS. Container/cloud tests not rerun: no runtime/image changes, no actual cloud acceptance claimed.

Next owner command after filling verified public fields in work/m3-f12/owner-inputs.json with gatewayConfigVersion=null:

```powershell
node --experimental-strip-types scripts/prepare-cloud-run-staging.mjs --prepare-config
```

GO for local configuration preparation. NO-GO for cloud execution under this task. Later config-secret creation needs explicit owner approval and permissions; disabled Cloud Run deployment remains conditional on its existing prerequisites and separate approval. Real auth/F2/isolation/independent QA and retained-quota writer limitations remain as recorded in F12; this bootstrap fix does not waive them. No deployment, image upload, owner/cloud secret or key creation/access, IAM/billing/production change, remote migration, processing/egress/publishing/Cron activation, commit or push performed. Repository cryptographic tests use their existing synthetic fixtures; no owner key material was inspected.


## 12. F12C - network-tag schema correction and preserved regeneration

Owner reports that real Google Cloud Run dry-run rejected the decoder's network interface annotation. The renderer, staging JSON templates, older YAML templates and F11 preflight expectation all used a scalar tags value. Correct form is a JSON-encoded array of interface objects, each with string network/subnetwork and **tags as an array of strings**:

```json
[{"network":"VERIFIED_NETWORK","subnetwork":"VERIFIED_SUBNET","tags":["webc-decoder-deny-egress"]}]
```

Gateway uses ["webc-gateway-staging"]. The annotation itself remains a string containing JSON. The [Google NetworkInterface schema](https://docs.cloud.google.com/run/docs/reference/rest/v2/VpcAccess#NetworkInterface), checked2026-11-04, agrees with the owner's real validator error. Some guide YAML examples still show scalar tags; those examples do not override the API schema or real validation result. No network, firewall, identity, ingress, VPC-egress or trust-policy change is involved.

### Preserved files and current corrected output

F12C generated work/m3-f12/owner-review-f12c-01/ locally from the existing manifest-inputs.json and existing phase-one/public-version evidence. All11 existing public input/evidence/artifact files retain their original SHA256. Both old manifests were compared against the new ones: **only the tags representation changed**. Exact image digests, caller/runtime identities, channel expiry, config/channel secret versions, revision names, traffic, ingress, limits and disabled flags are unchanged. gateway-config-required.json, decoder-config.json and summary.json are byte-identical to the earlier outputs. The old owner-review/ remains intact as evidence of the rejected attempt.

No new configuration upload or secret version is needed for this annotation-only correction. No private key or owner credential was read. Google dry-run of these corrected files is NOT RUN here, and remoteVerified=false remains correct. Evidence: work/m3-f12c/owner-artifact-hashes-before.json, owner-preservation-verification.json, owner-regeneration.log. These are local evidence only.

### Safe local regeneration procedure

The CLI accepts --review-id only with --prepare-disabled. It is a path-free label matching ^[a-z][a-z0-9-]{0,31}$, selecting work/m3-f12/owner-review-LABEL/. Both directory creation and file writes remain exclusive. Default owner-review behavior is unchanged. Existing output, bad/path-like labels, stale expiry, missing evidence, config/reference mismatch or changed public inputs still fail closed. The label changes only the output directory, never revision names or reviewed inputs.

The f12c-01 output already exists from this task. Use it for owner validation. If another local render is needed, choose a fresh unused label, for example f12c-02:

```powershell
# LOCAL ONLY, repository root. Reuses existing inputs/evidence without modifying them.
$reviewId = 'f12c-02'
$reviewDir = "work/m3-f12/owner-review-$reviewId"
if (Test-Path -LiteralPath $reviewDir) { throw 'Preserve existing review; choose a fresh unused label' }
node --experimental-strip-types scripts/prepare-cloud-run-staging.mjs --prepare-disabled --review-id $reviewId
if ($LASTEXITCODE -ne 0) { throw 'Regeneration rejected; preserve all prior evidence and do not bypass checks' }
```

Never rename/delete owner-review, edit old outputs in place, rerun phase one to bypass a hash rejection, manufacture new expiry or use a force/overwrite flag. Preserve partial outputs if a write fails. A stale key or changed evidence needs the existing owner review/lifecycle process, not a bypass in this fix.

### Next owner commands - Google dry-run only

Use the already corrected f12c-01 directory (or explicitly set reviewDir to a later successfully reviewed directory). Run in the established authorized owner session; do not change account/project defaults or log in as part of this step. These commands contact Google but do not deploy. They have NOT been executed by Codex.

```powershell
$ErrorActionPreference = 'Stop'
$reviewDir = 'work/m3-f12/owner-review-f12c-01'
$ownerAccount = Read-Host 'Expected already authorized Google account email'
gcloud run services replace "$reviewDir/decoder.json" --project=aiwebc-processor-staging --region=asia-south1 --account=$ownerAccount --dry-run
if ($LASTEXITCODE -ne 0) { throw 'Decoder dry-run rejected; stop and preserve sanitized error evidence' }
gcloud run services replace "$reviewDir/gateway.json" --project=aiwebc-processor-staging --region=asia-south1 --account=$ownerAccount --dry-run
if ($LASTEXITCODE -ne 0) { throw 'Gateway dry-run rejected; stop and preserve sanitized error evidence' }
```

Keep --dry-run on both commands. Passing dry-run is API configuration validation, not a successful deployment, IAM authentication, startup, isolation or processing acceptance. Any new validation error is a focused blocker for review; do not broaden ingress, permissions, network access or key lifetime to silence it. Deployment still needs its separate owner decision and current prerequisite verification.

### F12C changed files and verification

Exact source/document changes:

- scripts/prepare-cloud-run-staging.mjs - array tags and restricted exclusive review-ID output selection.
- scripts/processor-release-preflight.mjs - expect array tags in both service templates.
- infra/processor/staging/gateway.service.example.json
- infra/processor/staging/decoder.service.example.json
- infra/processor/cloud-run.activation.example.yaml
- infra/processor/cloud-run.decoder.example.yaml
- tests/cloud-run-staging-preparation.test.mjs - both generated annotations, unchanged non-tag fields, preservation, stale/mismatched evidence and output/path rejection.
- tests/processor-release-preflight.test.mjs - both JSON/YAML templates and scalar/nonstring/null/empty-tag rejection.
- docs/M3_F12_STAGING_DEPLOYMENT_RUNBOOK.md
- docs/agent-handoff/CURRENT_STATE.md
- docs/agent-handoff/TASK_TRACKER.md
- docs/agent-handoff/DECISIONS.md

New ignored generated files only: owner-review-f12c-01/{gateway,decoder,gateway-config-required,decoder-config,summary}.json and work/m3-f12c/ evidence/logs. All pre-existing owner files, .gitignore, .vscode, private Wrangler and secrets preserved. No runtime/image/dependency change, deployment/cloud mutation, IAM/secret/billing/DNS change, processing/egress/publishing/Cron activation, commit or push.

Fresh focused preparation28/28 PASS; offline F11 preflight and JS syntax PASS. Real local regeneration/old-versus-new comparison and SHA256 preservation11/11 PASS. Required npm run check PASS exit0:411/411 tests, zero failures/cancellations/skips, boundaries/typecheck/local Worker dry-run bundle/web build PASS (test duration932.675s). All13 PowerShell blocks parse; git diff --check and changed untracked source/doc whitespace/conflict checks PASS. Final11/11 original public-file hashes unchanged and original expiry still has more than ten minutes remaining. Logs in work/m3-f12c/. No container/Linux/full UI or real-cloud acceptance run claimed for F12C.

Status: GO for owner-executed Google dry-run of the corrected disabled files, subject to still-valid existing prerequisites. Corrected real-cloud validation remains pending; a positive result is not claimed. Prior activation blockers (actual auth/F2, isolation, independent QA and retained-quota all-writer limitations) remain unchanged. No deployment or activation authorized by this task.
