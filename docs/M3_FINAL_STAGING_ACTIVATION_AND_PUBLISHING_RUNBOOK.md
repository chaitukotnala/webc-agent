# M3 FINAL ? staging activation and first-photo runbook

Checkpoint M3-FINAL-01, 2026-11-04. This is an ordered owner procedure, not authorization to execute it. No remote command below was run by the implementing agent. Existing deployment/IAM results are owner-reported. Local tests are not Google, Cloudflare, Meta or independent QA acceptance.

**GO: local review and read-only owner inventory. CONDITIONAL GO: separately approved exact-origin disabled revisions. NO-GO: processor activation, accepted media, real Instagram publishing and M3 completion.** No image rebuild/upload is needed for the disabled configuration or loopback auth tooling. Keep the reviewed images. Do not proceed past a STOP by toggling flags, changing assurance, editing database evidence or enabling a public issuer.

## Fixed release facts and evidence rules

| Item | Required value |
|---|---|
| Project / number / region | aiwebc-processor-staging / 103844758157 / asia-south1 |
| Gateway | webc-processor-staging; https://webc-processor-staging-obxarzjugq-el.a.run.app |
| Decoder | webc-decoder-staging; https://webc-decoder-staging-obxarzjugq-el.a.run.app |
| Invoker | webc-processor-invoker@aiwebc-processor-staging.iam.gserviceaccount.com; uniqueId 109157399586521244915 |
| Gateway runtime | webc-processor-runtime@aiwebc-processor-staging.iam.gserviceaccount.com; uniqueId 103681033275323287110 |
| Decoder runtime | webc-processor-decoder@aiwebc-processor-staging.iam.gserviceaccount.com; distinct, roleless |
| Gateway index | sha256:1c142a9491ea9bd0fb4a0ef6c3678603fe1518ea6ca71db52af4842666c9e600 |
| Decoder index | sha256:c36ab723db481a3cb783acdc75707ad5c35a72725b97b6c425ad4980b605ba2d |
| Network / subnet | webc-processor-staging-vpc / webc-processor-staging-subnet |
| Decoder tag | webc-decoder-deny-egress (array-form network tags) |
| WIF | webc-staging-pool / cf-worker-issuer; fixed sub cf-worker:webc-agent-staging:media-processor; ES256 kid 2026-11-a |
| Channel | webc-processor-channel version 1; key ID staging-2026-11-a; original notAfter 1801511492949 milliseconds |
| Configuration | preserve webc-processor-gateway-config version 1; use newly returned numeric version, never latest |

Numeric IDs and expiry were read only from the owner's existing public F12 plan. Reverify against Google before execution; never infer numeric IDs from email. WIF assertion audience is `https://iam.googleapis.com/projects/103844758157/locations/global/workloadIdentityPools/webc-staging-pool/providers/cf-worker-issuer`; STS audience uses the same string without `https:`. Cloud Run audiences are the exact service URLs above, without path or slash suffix. Issuer URI remains https://processor-issuer.webc-staging.aiwebc.in; authority https://processor-authority.webc-staging.aiwebc.in. Issuer URI is a claim, not permission to expose an issuer route.

Use fresh, exclusive evidence directories. Keep only public configuration, revision IDs, counts/status/timing and synthetic job identifiers. No token, key, signed grant, OAuth code, capability URL, request body or real photo in logs. Do not run PowerShell transcription, Wrangler inspector or verbose HTTP tracing during authenticated probes. Do not read private Wrangler files or channel/signing-key secret payloads for this procedure.

## 1. Inspect deployed disabled services

Owner approves read-only inventory on the named staging project. This contacts Google; requests/logging can incur small costs, but does not change service configuration. Start in the repository root. These helpers explicitly pin the project, fail on CLI errors and never overwrite a local file:

```powershell
$ErrorActionPreference = 'Stop'
$projectId = 'aiwebc-processor-staging'
$region = 'asia-south1'
$finalDir = 'work/m3-final/exact-origin-diagnostics'
$inventory = 'work/m3-final/owner-inventory-01'
if (Test-Path -LiteralPath $inventory) { throw 'Choose a fresh inventory label; preserve existing evidence' }
New-Item -ItemType Directory -Path $inventory | Out-Null
function Invoke-FinalGcloud {
 param([string[]]$CommandArgs)
 $result = & gcloud @CommandArgs "--project=$projectId"
 if ($LASTEXITCODE -ne 0) { throw 'Staging gcloud operation failed; stop and reconcile' }
 return $result
}
function Write-NewPublicFile {
 param([string]$Path,[string]$Text)
 $bytes = [Text.UTF8Encoding]::new($false).GetBytes($Text)
 $stream = [IO.File]::Open($Path,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write)
 try { $stream.Write($bytes,0,$bytes.Length) } finally { $stream.Dispose() }
}
foreach ($service in @('webc-processor-staging','webc-decoder-staging')) {
 $snapshot = Invoke-FinalGcloud -CommandArgs @('run','services','describe',$service,"--region=$region",'--format=json')
 Write-NewPublicFile -Path "$inventory/$service-before.json" -Text ($snapshot -join "`n")
}
```

Expected: Ready=True, stated actual URLs, intended immutable image (resolve platform digest against index if returned), 100% known disabled revision traffic; no enabled tagged revision. Inspect revision configs, not only service Ready. Gateway ingress all + IAM required; decoder internal + IAM required; both gen2, CPU1/RAM512Mi, concurrency1, min0/max1 at service/revision levels, request timeout10s gateway/8s decoder, no Cron. Gateway has only two pinned secret mounts; decoder has no secrets/grant/channel/R2/D1. Decoder all-traffic VPC egress and deny tag; gateway distinct tag. Capture previous compatible disabled revision names for checkpoint5 rollback. STOP on unknown or active revisions. Recovery: preserve snapshots, keep services disabled, reconcile with owner; do not replace anything yet.

## 2. Verify IAM, existing secrets, WIF and connectivity prerequisites

Separate owner permission for read-only effective-policy review; no IAM or secret changes. Read-only commands can incur audit-log costs.

```powershell
foreach ($sa in @('webc-processor-invoker','webc-processor-runtime','webc-processor-decoder')) {
 Invoke-FinalGcloud -CommandArgs @('iam','service-accounts','describe',"$sa@$projectId.iam.gserviceaccount.com",'--format=json(email,uniqueId,disabled)')
}
foreach ($service in @('webc-processor-staging','webc-decoder-staging')) {
 Invoke-FinalGcloud -CommandArgs @('run','services','get-iam-policy',$service,"--region=$region",'--format=json')
}
Invoke-FinalGcloud -CommandArgs @('projects','get-iam-policy',$projectId,'--format=json')
Invoke-FinalGcloud -CommandArgs @('iam','service-accounts','get-iam-policy',"webc-processor-invoker@$projectId.iam.gserviceaccount.com",'--format=json')
Invoke-FinalGcloud -CommandArgs @('iam','workload-identity-pools','providers','describe','cf-worker-issuer','--workload-identity-pool=webc-staging-pool','--location=global','--format=json')
foreach ($secret in @('webc-processor-channel','webc-processor-gateway-config')) {
 Invoke-FinalGcloud -CommandArgs @('secrets','versions','describe','1',"--secret=$secret",'--format=json(name,state)')
 Invoke-FinalGcloud -CommandArgs @('secrets','get-iam-policy',$secret,'--format=json')
}
Invoke-FinalGcloud -CommandArgs @('compute','networks','subnets','describe','webc-processor-staging-subnet',"--region=$region",'--format=json')
Invoke-FinalGcloud -CommandArgs @('compute','firewall-rules','list','--filter=network:webc-processor-staging-vpc','--format=json')
```

Expected: exact invoker on gateway only; gateway runtime on decoder only; WIF exact subject principal has `roles/iam.serviceAccountOpenIdTokenCreator` on that invoker only (not broad TokenCreator); issuer/subject/env/time conditions and uploaded public JWKS match F9A/B. No public/inherited broad invocation, static SA keys or decoder permissions; gateway runtime has secretAccessor only on required secrets. Review folder/org inherited policies and deny policies in Cloud Console; project policy alone is insufficient. Compare both numeric IDs. No key recreation/rotation.

Internal gateway-to-decoder calls must traverse the configured VPC with Private Google Access/routing for the run.app destination. Gateway also needs authority HTTPS and Google public cert retrieval; all-traffic routing without a usable route/NAT for these destinations can fail. Do not solve by enabling decoder egress. Decoder deny-all must cover IPv4/IPv6 with no higher-priority allow. Firewall rules do not prove metadata isolation. STOP on mismatches or unknown effective policy; ask for a separate narrowly scoped owner configuration change. Recovery: leave existing disabled services and data intact.

## 3. Review exact-origin disabled local configuration

Local only, no provider cost or remote permission needed. Already generated by this task:
`work/m3-final/exact-origin-diagnostics/{owner-inputs.json,config-review/gateway-config-required.json,config-review/summary.json}`.

```powershell
Get-Content -Raw -Encoding UTF8 "$finalDir/config-review/summary.json"
Get-FileHash -Algorithm SHA256 -LiteralPath "$finalDir/config-review/gateway-config-required.json"
node --experimental-strip-types scripts/prepare-m3-final.mjs
```

Expected config SHA256 `37312a08aaf80e7fa171ae634b7b256708eaa1ca01852bfa88d6c14ac445c5aa`; exact origins, invoker/runtime identities and original expiry above; enabled=false, diagnosticsEnabled=true (aggregate counters only), decoder.enabled=false, decoder.isolationAccepted=false. Actual gateway/decoder schema validators passed. Decoder public JWKS remains empty/expired, so even future flags alone cannot authorize it. Channel mount bytes/access are intentionally NOT verified locally.

On a fresh checkout without generated output, after restoring the unchanged verified F12 public inputs, run `node --experimental-strip-types scripts/prepare-m3-final.mjs --prepare-diagnostics-config`. It refuses an existing directory. Do not run it again here, remove evidence, modify old F12 inputs or extend key expiry. STOP on hash/identity drift or expiry within10minutes. Recovery is a separately reviewed new release workspace/ID; retain partial attempts. The renderer has no force/overwrite/activation operation.

## 4. Separate approval: add a public configuration secret version

**STOP for explicit owner approval of this one Secret Manager mutation and storage cost.** Approval includes aggregate-only authentication diagnostics; no processing enablement. No channel key read/change, no version1 overwrite/disable/delete, no deployment approval implied. After approval:

```powershell
$configPath = "$finalDir/config-review/gateway-config-required.json"
$receiptPath = "$finalDir/config-version-created.json"
if (Test-Path -LiteralPath $receiptPath) { throw 'Prior upload attempt exists; reconcile it, do not create another version' }
$plan = Get-Content -Raw -Encoding UTF8 "$finalDir/owner-inputs.json" | ConvertFrom-Json
if ($plan.channelKeyNotAfter -le [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()+600000) { throw 'Original key expires too soon; stop' }
if ((Get-FileHash -Algorithm SHA256 -LiteralPath $configPath).Hash.ToLowerInvariant() -cne '37312a08aaf80e7fa171ae634b7b256708eaa1ca01852bfa88d6c14ac445c5aa') { throw 'Reviewed public bytes changed' }
$created = Invoke-FinalGcloud -CommandArgs @('secrets','versions','add','webc-processor-gateway-config',"--data-file=$configPath",'--format=json(name,state)')
Write-NewPublicFile -Path $receiptPath -Text ($created -join "`n")
$record = ($created -join "`n") | ConvertFrom-Json
if ($record.name -cnotmatch '^projects/103844758157/secrets/webc-processor-gateway-config/versions/([1-9][0-9]*)$') { throw 'Unexpected version resource' }
$configVersion = $Matches[1]
if ($configVersion -eq '1' -or $record.state -cne 'ENABLED') { throw 'New enabled numeric version required' }
```

Expected newly allocated version (often2, never assume it). STOP on command failure or uncertain acknowledgement; a version may already exist. Owner inspects `gcloud secrets versions list webc-processor-gateway-config --project=aiwebc-processor-staging --format="table(name,state)"`, reconciles exact public bytes and creation time, records the actual new version; do not blindly retry add. Recovery: keep v1 in use; leave new unreferenced version intact pending owner decision. No rollback of data or automatic version destruction.

Now read **only public config** back, bind its exact bytes and ENABLED version to phase two:

```powershell
$verification = "$finalDir/config-verification"
if ((Test-Path -LiteralPath $verification) -or (Test-Path -LiteralPath "$finalDir/manifest-inputs.json")) { throw 'Preserve prior verification' }
New-Item -ItemType Directory -Path $verification | Out-Null
$versionJson = Invoke-FinalGcloud -CommandArgs @('secrets','versions','describe',$configVersion,'--secret=webc-processor-gateway-config','--format=json(name,state)')
Write-NewPublicFile -Path "$verification/version.json" -Text ($versionJson -join "`n")
$payload = "$verification/gateway-config-public.json"
if (Test-Path -LiteralPath $payload) { throw 'Preserve prior snapshot' }
Invoke-FinalGcloud -CommandArgs @('secrets','versions','access',$configVersion,'--secret=webc-processor-gateway-config',"--out-file=$payload")
if ((Get-FileHash -Algorithm SHA256 -LiteralPath $payload).Hash -cne (Get-FileHash -Algorithm SHA256 -LiteralPath $configPath).Hash) { throw 'Public config mismatch' }
$plan.gatewayConfigVersion = $configVersion
Write-NewPublicFile -Path "$finalDir/manifest-inputs.json" -Text ($plan | ConvertTo-Json -Depth 20)
node --experimental-strip-types scripts/prepare-m3-final.mjs --prepare-diagnostics-disabled
if ($LASTEXITCODE -ne 0) { throw 'Pinned evidence rejected; no deployment' }
```

Expected exclusive `owner-review/` manifests; pinned new numeric config version and channel1, immutable images, original expiry, all processing flags off. Local rendering makes no cloud call. STOP on any reference/hash/schema/input mismatch. Preserve failed outputs, never forge summaries.

## 5. Separate approval: replace only the disabled revisions

**STOP for separate approval of two exact reviewed disabled revisions, 100% traffic update and Cloud Run cost.** This is not processing approval. Before approval, review `owner-review/{gateway,decoder,summary}.json` against checkpoint1 and ensure the recorded rollback revisions remain disabled, available and compatible. No image upload or IAM change is needed.

```powershell
Invoke-FinalGcloud -CommandArgs @('run','services','replace',"$finalDir/owner-review/decoder.json","--region=$region",'--dry-run')
Invoke-FinalGcloud -CommandArgs @('run','services','replace',"$finalDir/owner-review/gateway.json","--region=$region",'--dry-run')
# Execute these two commands only AFTER the separate disabled-revision approval.
Invoke-FinalGcloud -CommandArgs @('run','services','replace',"$finalDir/owner-review/decoder.json","--region=$region")
Invoke-FinalGcloud -CommandArgs @('run','services','replace',"$finalDir/owner-review/gateway.json","--region=$region")
```

Expected real Google dry-run success then Ready=True with exact final revisions; application remains unavailable. STOP if either dry-run fails; never remove `--dry-run` to bypass a validator. If replacement partly succeeds, preserve evidence and revert traffic to the compatible checkpoint1 disabled revision, separately authorized as recovery:

```powershell
$beforeGateway = Get-Content -Raw -Encoding UTF8 "$inventory/webc-processor-staging-before.json" | ConvertFrom-Json
$beforeDecoder = Get-Content -Raw -Encoding UTF8 "$inventory/webc-decoder-staging-before.json" | ConvertFrom-Json
$gatewayRollback = $beforeGateway.status.latestReadyRevisionName
$decoderRollback = $beforeDecoder.status.latestReadyRevisionName
if (!$gatewayRollback -or !$decoderRollback) { throw 'No verified compatible disabled rollback revision' }
Invoke-FinalGcloud -CommandArgs @('run','services','update-traffic','webc-processor-staging',"--region=$region","--to-revisions=$gatewayRollback=100")
Invoke-FinalGcloud -CommandArgs @('run','services','update-traffic','webc-decoder-staging',"--region=$region","--to-revisions=$decoderRollback=100")
```

Do not use latestReadyRevision as a rollback target until you checked that revision's disabled config, expiry and schema. Traffic rollback does not stop already admitted work or revoke tokens. Preserve R2, D1, journals, quota, pins, version1 and newer data.

## 6. Reinspect actual revisions, flags and policies

Owner read-only verification approval, request/logging costs only. Repeat checkpoints1/2 into a fresh inventory label and run:

```powershell
Invoke-FinalGcloud -CommandArgs @('run','revisions','describe','webc-processor-staging-f12-final-diag-01',"--region=$region",'--format=json')
Invoke-FinalGcloud -CommandArgs @('run','revisions','describe','webc-decoder-staging-f12-final-diag-01',"--region=$region",'--format=json')
```

Expected exact digest/version/identity/network/limits and no unexpected traffic tags; owner confirms mounted public configuration equals reviewed bytes. Secret version state/access and expiry must still hold. Inspect existing budget alerts and delivery history in Billing console; alerts are not hard caps, no changes. No unnecessary service enablement. STOP on drift, pending cold-start failures or broad IAM. Recovery: checkpoint5 disabled rollback, no database down migration. Ready=True proves startup only.

## 7. Real non-media authentication (separate owner test approval)

The new loopback probe uses the **same service-binding client and WIF transport** as main staging: private issuer ? STS ? IAM generateIdToken ? gateway GET /readyz, then missing/invalid-token GETs. It never sends JPEGs, grants or tokens to the browser. It is an isolated diagnostic, **not proof that deployed main Worker bindings are correct**. Compare deployed main binding/config separately and later use checkpoint10 for actual main integration. It does not test gateway?decoder because disabled gateway short-circuits that call.

Prerequisites: existing issuer deployed privately and separately approved for short-lived token issuance, matching uploaded JWKS/subject/env/time condition; no routes/workers.dev/preview URLs, original kid2026-11-a, no rotation. If issuer remains disabled, expected probe failure is not acceptance. Owner verifies CF main binds PROCESSOR_ISSUER to webc-processor-issuer-staging and PROCESSOR_AUTHORITY to the reviewed authority; main processor flags remain false. Missing issuer configuration must be resolved through a separately approved existing F9B/C owner procedure, never by copying a private key into this tool.

Owner explicitly approves contacting remote binding/Google and any Wrangler remote-binding proxy session resource/cost. Never deploy this probe entrypoint. Use pinned installed Wrangler and bind loopback only; do not use --remote, inspector, tunnel or public listen address:

```powershell
node node_modules/wrangler/bin/wrangler.js dev --config infra/processor/wrangler.auth-probe.json --ip 127.0.0.1 --port 8791 --var OWNER_AUTH_PROBE_APPROVED:true
# Separate local terminal; no bearer token or browser session is supplied:
curl.exe --silent --show-error --max-time 40 --request POST --header "x-webc-owner-probe: non-media" http://127.0.0.1:8791/auth-check
```

Expected `{positiveStatus:503,negativeStatuses:[401 or403,401 or403],disabledStatusPattern:true,mediaSent:false,activationReady:false}` after exact config. STS/IAM error, redirects, timeouts or wrong claims fail with a sanitized503. Real status pattern alone is NOT F2 proof: correlate application `signatureVerified/authAccepted/unavailable` deltas with a controlled request and exclude platform startup503. Checkpoint3 explicitly selects the prepared diagnostics-only variant: aggregate counters on, every processing/isolation flag stillfalse. It requires the separate secret and disabled-revision approvals in4/5. The normal exact-origin variant remains preserved with diagnostics off; do not mix its config bytes/summaries with this variant. Review only the allowlisted aggregate fields in Cloud Logging for the exact revision and test window: event processor_gateway_aggregate, authAccepted, signatureVerified, unavailable, authRejected, signatureRedacted, signatureUnverified, completed, busy, stopping. Expected positive increments signatureVerified/authAccepted/unavailable, completed stays0; negative requests are denied by IAM or the application (app rejection counters change only if the request reaches the container). Until these observations exist, mark F2 NOT_RUN, never infer intact signature from a generic503. If signatureRedacted increments, STOP; no unsigned-claims fallback/X-Serverless workaround.

Negative acceptance beyond the tool: authorized wrong-audience/other-identity/expired Google tokens must be obtained through existing permitted test identities; never grant broader mint rights for convenience. Validly signed wrong issuer-sub/env/aud needs a separate reviewer-approved issuer test fixture; do not let callers select production issuer claims. Do not read private keys. Missing/invalid token checks do not cover these cases. Record them BLOCKED until that fixture/authority exists. Reusing a bearer token within its lifetime is allowed; issuer jti does not itself create Google STS single-use semantics. Durable grant replay, not JWT replay, is the media authorization boundary.

STOP on unexpected200/204, positive401/403, leaked tokens or missing signature evidence. Recovery: Ctrl-C loopback process; owner disables issuer if its test window ends, preserves original secret/JWKS. No processing flags were changed. No automatic cloud cleanup/IAM changes.


## 8. Decoder isolation and gateway-to-decoder authentication

Owner/reviewer manual review of exact deployed revisions, effective network policies and F11 DC1?DC13 matrix. **BLOCKED** until a reviewed way to observe the native child on the actual Cloud Run runtime is approved. The current immutable image exposes neither a shell nor a diagnostic execution endpoint; do not invent a `gcloud exec`, add a remote command route or claim Docker probes execute inside Cloud Run. No replacement image is authorized here. If instrumentation/rehosting is necessary, report the minimal image change and obtain owner approval before any remote replacement.

Local evidence can be independently reproduced without pulls or rebuilds (choose unused output labels):

```powershell
node scripts/processor-decoder-container-test.mjs decoder-review-02
node scripts/processor-gateway-container-test.mjs gateway-review-02
python tools/jpeg-processor/linux_acceptance.py sha256:6400c16af1ac290fbd99c21e81c6d20fea33ace336fe15a7a8732be289b20e8d work/m3-final/linux-review-02.json
```

The last command is the F9F reference image, not the deployed F10 service. Container harness config uses synthetic RSA public keys and local isolationAccepted=true **only inside network-none ephemeral Docker tests**, never in deployment files. F10 tests use the exact cached service images, actual JPEG decode and observed native child cancellation. No cloud mutation/cost; local compute only.

Real DC acceptance requires: non-root UID and effective filesystem/scratch limits; same exact image and native child; denied external DNS/IPv4/IPv6/literal-IP/authority/storage/API traffic; test metadata hostname/IP and identity/access-token endpoints recording booleans/status only, never returned credentials. Roleless decoder still may obtain platform identity tokens; VPC deny does not remove metadata access. Current native child has no per-child network namespace or seccomp setup in Cloud Run. **Metadata/native confinement is a security blocker, not production-only hardening.** If accessible, STOP and obtain a reviewed hosting/confinement decision; do not mark isolationAccepted.

For gateway?decoder, review metadata ID-token audience exact decoder URL, Google RS256 signature, issuer, numeric runtime sub/email, email_verified, expiry and bounded lifetimes. Decoder uses an offline public Google JWKS snapshot with bounded freshness, not live decoder egress. Empty/expired current snapshot must remain fail-closed. Before any later enabled revision, owner obtains/reviews Google **public** certs, binds kid/freshness to exact revision and approves offline refresh procedure; no signing keys needed. A reviewer-approved runtime harness must exercise correct token, missing token, wrong aud/sub/kid, expired signature, request nonce replay, stale deadline, oversize input and SIGTERM/disconnect. Current disabled services cannot produce positive readyz/decode evidence. This is an explicit prerequisite, not a command that flips isolationAccepted to pass a test.

Expected all required DC results with artifact/config/revision/time binding; no source or secrets in logs; no surviving child on cancel/timeout/shutdown. Decoder request-id replay cache is process-local and bounded; it does not claim durable restart replay. Authority D1 grant nonce is the durable boundary. STOP on any failure or absent observation. Recovery: keep disabled revisions; preserve images/evidence/quota; no automatic host redesign. Separate runtime diagnostic approval may incur Cloud Run cost; no cloud action occurs in the local commands above.

## 9. Separate approval for a bounded synthetic processing canary

**NO-GO until7/8 and independent security review permit the proposed test.** Owner must approve the exact window, one staging test owner + second tenant, fixed repository JPEG(s), request/byte count, total retained quota and rollback identities. This is distinct from issuer-only testing and disabled deployment. Approval must explicitly accept retained-quota bounded testing if all-writer proof remains unresolved; it cannot waive metadata/native isolation or grant trust to output.

Manual prerequisites: check AC1?AC13/DC1?DC13 ledger below; deploy approved CF main/issuer/authority versions with correct private bindings, original key expiry and authority hostname. Main/authority share the same staging D1 and private R2; verify ledger/checksums for0023/0024 plus existing M3 schemas. Existing F9D/F11 owner procedures prepare these changes; execute each only after its own cloud configuration/migration/secret approval. No guessed D1 ID or private config supplied here. Run local checksum preflight:

```powershell
node --experimental-strip-types scripts/processor-staging-preflight.mjs
node scripts/processor-staging-canary.mjs
```

Expected offline plan only, activationReady/cloudAcceptance false. Migrations pinned LF SHA256:0023 da9f15ea1fad5248a53cbe4b012220d62962ce473ad44154a72d9dc77f341582;0024 697b3dcda6ac5d2ecc1ab4ae0e9e2c75e3e675c7a7dfe02794f71f0be6ba9714. No remote migration command is authorized here. Owner read-only migration ledger review must precede any separately approved additive migration; preserve newer data/bookmark and never down-migrate automatically.

STOP if any required identity, JWKS freshness, runtime isolation, schema, authority HTTPS, expiry or independent review is missing. Recovery: leave main TRUSTED_MEDIA_PROCESSING_ENABLED=false, authority PROCESSOR_AUTHORITY_ENABLED=false, issuer PROCESSOR_ISSUER_ENABLED=false outside its auth window, Cloud Run enabled/isolationAccepted=false. Publishing/egress/Cron remain disabled throughout. Later enabled config/deployment manifests need review; these disabled renderers intentionally cannot produce them. Changes may incur cloud/storage costs and need individual approvals; this checkpoint does not execute them.

## 10. Execute controlled processing acceptance after approval

First use the existing **disabled** probe with a private staging owner session supplied through a secure owner environment (not typed into logs). Set WEBC_CANARY_ORIGIN to the verified main staging HTTPS origin, WEBC_CANARY_ORG to the dedicated test organization, WEBC_CANARY_SESSION to its verified session token; no test-identity bypass. Script reads these only with explicit execution flags. This is an owner manual credential entry, not permission for the agent to read credentials.

```powershell
node scripts/processor-staging-canary.mjs --execute-disabled
# ONLY in the separately approved processor-only canary window after all gates:
node scripts/processor-staging-canary.mjs --execute-candidate
```

Disabled expected processingEnabled=false and process503, no upload. Candidate uses tests/fixtures/jpeg/baseline.jpg, creates one intent/raw object/job, invokes the real main chain and checks separate derivative, assurance=unaccepted, publishEligible=false, stable duplicate processing ID and retained raw quota. Script always reports cloudAcceptance=false because it cannot accept all AC/DC requirements. It never publishes. Candidate creates D1/R2 state and incurs storage/compute/API costs; approval9 required. Do not rerun uncertain upload/process blindly: inspect the returned job ID and journals first. STOP on evidence marked accepted, eligible output, exposed rawAsset, cross-tenant read, deadline violation or unexpected provider request. Recovery: turn off main/authority/issuer with separately approved disabled versions, revert Run traffic under5, retain objects/quota and reconcile under11.

Additional controlled cases, each recorded with before/after counts: progressive/orientation/sRGB fixtures, malformed/truncated/appended/dimension/ICC inputs, expired grant, exact signed-grant replay, other tenant/job/policy/hash, cancellation, owner revocation during await, decoder unavailable and processor flag off. Use existing local fault tests to define expected behavior; real fault injection requires a reviewed staging-only harness. Do not add caller-selected issuer claims, forge accepted evidence, expose grant bytes or globally disable Google APIs. Candidate script covers only baseline + app idempotency; it does not cover all these cases.

## 11. Writer recovery and quota safety

Owner manually inspects the dedicated test job in Studio and authenticated GET `/api/organizations/{org}/media/processing/{jobId}`, plus media operations and owner-only organization operations views. Record IDs, states, lease timestamps, held quota, raw/output intent and acknowledgement state only. GETs do not mutate data; request costs possible. Cancellation POST `/api/organizations/{org}/media/processing/{jobId}/cancel` is an explicit owner job mutation and needs test-window approval. It is not storage deletion authorization.

Expected job/tenant/actor/state fences reject stale finalization after cancellation, lease loss or owner revocation; uncertain raw/output writes retain quota and originals. Existing D1 raw/source intent and derivative media_object_operations/output_intent journal survive restart. R2 accepted PUT can complete after local timeout/cancel/crash. HEAD absence, elapsed lease, killed container, maxInstances1 and empty request metrics do **not** prove all writers stopped. No automatic refund/delete/retry into the same key for uncertain work.

Durable all-writer proof remains unavailable in the existing storage interface. Safe closure requires durable writer admission/fencing plus terminal acknowledgement/reconciliation for every raw and derivative write, including prior worker generations. This requires a provider/architecture decision, not a new boolean. Until then, retained quota is the compensating control for explicitly bounded canaries; general processing activation/reclamation remains blocked. STOP if any uncertain operation releases quota or yields accepted/publishable output. Recovery: stop admission, preserve journals/R2/D1/pins/quota and request reviewer-led reconciliation. Never delete original media automatically or undo newer D1 data. Owner signoff cannot turn uncertainty into a false durable proof.

## 12. Instagram OAuth and delivery prerequisites

Owner reviews Meta app/account settings and existing M2 acceptance record. External prerequisite checklist: exact HTTPS staging origin and registered redirect URI; professional Business/Creator test account; approved app role/tester or required Advanced Access/App Review for the intended users; Instagram Login scopes instagram_business_basic and instagram_business_content_publish; allowed app mode and account permission consent; app/client secrets and credential encryption key configured server-only through separate secret approval; deauthorization/data-deletion callbacks and verified exchange-ID mapping; active unexpired connection, refresh/revocation handling and exact owner grant. Never put secrets in VITE variables or command logs. No OAuth credential or app-review state is marked verified here.

After separately approved OAuth-only configuration, manual action: sign in with the dedicated owner at the verified Studio HTTPS origin ? connect the professional account ? consent ? verify returned account ID/permissions/expiry ? refresh/read profile ? disconnect and verify invalidation ? reconnect for the eventual photo. Record only sanitized IDs/status/time. OAuth creates external account grants and incurs API requests; requires its own owner approval. STOP on wrong tenant/account, missing scope, stale token or callback mapping uncertainty. Recovery: revoke/disconnect through the supported lifecycle, retain audit evidence, keep publishing/egress off.

**Repository gate, not an external setup checkbox:** acceptedMediaProviders is empty, trustedJpegVerifier is null; processing output is unaccepted. Real photo readiness always returns enabled:false and publishing API routes are local/test-only. No environment setting, OAuth success or source JPEG can manufacture accepted media. Independent F8 must approve the exact provider/receipt and isolation contract before a reviewed server-side trusted-provider composition and live route/dispatcher activation change. That release must reuse existing per-job proof, approval digest, durable dispatch lease, budget and capability authorization; no direct curl-to-Meta bypass. This trust/activation decision is not made by this task.

Delivery acceptance after that reviewed change: private R2 stays private; exact approved derivative bytes/hash, strict JPEG envelope/dimensions/color/size, active connection/approval/pins, short-lived revocable job-bound capability URL; GET/HEAD semantics supported only within policy, malformed/expired/tampered capability and tenant mismatch denied. Owner verifies Meta can retrieve only the intended derivative during its authorized window. This is media egress and needs separate approval even before publication. Current gate should deny delivery, which is a negative test, not successful retrieval acceptance. Recovery: close media egress, revoke capability/job authorization, preserve pins and uncertain publication state.

## 13. Explicit approval of exactly one real photo

**BLOCKED until12's trusted-provider/live-route change has been independently reviewed, deployed with separate approval, and authenticated processing/delivery accepted.** Do not request approval of an unavailable UI action or claim toggles finish implementation.

Owner manual approval record must name one staging professional account, organization, immutable derivative asset/hash, final caption, draft version, canonical preview digest, due time/timezone, one approval ID, one job ID and idempotency key, maximum one publication, validity window and recovery operator. Use only a synthetic/test photo expressly approved for public visibility. Re-open the final preview; edits, changed media/account/time or expired consent require new approval. No carousel/Reel/bulk/Cron in this acceptance. Publication changes Meta state and may be publicly visible; needs explicit photo-specific approval distinct from processing, OAuth and media delivery approvals. STOP on missing/changed digest or any unresolved publish_unknown job. Recovery: cancel undispatched job; retain pins/budget for uncertain execution. No automatic delete of published media.

## 14. Execute once and reconcile

**Current build cannot execute this checkpoint:** staging photo routes return403 and real dispatcher is not composed. Exact current routes under `/api/organizations/{org}/instagram/publishing/{previews,approvals,jobs}` are local simulation only; do not use ALLOW_TEST_IDENTITY, APP_ENV=local, LOCAL_STUDIO_MOCK or direct provider calls to bypass this.

After the reviewed activation change in12, owner manual UI action is: select the one accepted photo/draft/account ? canonical preview ? approve exactly that digest ? enqueue once with recorded idempotency key ? manually advance the authorized job (Cron stays off) ? inspect persisted execution/history and result. The release reviewer must supply the actual live-route/UI command mapping before13; absent that, STOP. The existing provider protocol is `GET /{account}/content_publishing_limit`, `POST /{account}/media` (image_url/caption), bounded `GET /{container}?fields=status_code`, `POST /{account}/media_publish` (creation_id), then `GET /{media}?fields=id,owner,media_type` on graph.instagram.com/v25.0. These are protocol expectations, NOT unguarded shell commands.

Expected exactly one durable creation/publish attempt under the job fence; verified returned media ID belongs to approved account and is PHOTO, visible result checked by owner, job terminal published, sanitized audit and reconciled references/budget. Lost creation response ? create_unknown; lost publish response ? publish_unknown; do not blindly create/publish again. Reconcile existing container/media through authorized bounded reads. Concurrent clicks/restart/replay cannot duplicate. Revocation, expiry, cancellation and rate-limit tests must deny new egress; an in-flight provider mutation may remain uncertain. STOP on unknown result, wrong owner/type, duplicate or leaked credential. Recovery: disable new publishing/egress admission, retain job/pins/budget, reconcile with Meta evidence; no automatic rollback of external publication or newer data. This step incurs provider requests and public mutation; approval13 only for the named photo.

## 15. Independent M3 security/release review

Reviewer manually reruns applicable local checks against the final source/digests and assesses actual staging evidence, current effective IAM, key/JWKS lifetime, token signatures, metadata/native isolation, replay/tenant/writer races, OAuth/delivery/publish reconciliation and rollback. F8 prior review is not F10/FINAL acceptance; QA is deferred, not waived/passed. Record reviewer identity/date, exact source/tree and revisions, accepted narrowly scoped staging risks and unresolved findings. Do not require new production features or comprehensive supply-chain tooling to inspect a disabled scaffold; do require disposition of any known critical artifact/security issue before trusted execution.

Expected independent written signoff for each claimed boundary. STOP on missing real evidence or ambiguous trust promotion. Recovery: remain/revert disabled and retain evidence; no M4 implementation under this task. Local review has no cloud cost; reviewer cloud tests need scoped separate owner approvals. Existing SPDX/license evidence can be reviewed; no claim of fresh CVE clearance or complete license closure was made.

## 16. Record final GO/NO-GO

Owner/reviewer manually fill a fresh acceptance record with evidence references, not tokens. This is documentation only/no cloud cost. Distinguish five decisions: local engineering; disabled staging; authenticated processing; real Instagram; overall M3. Current recommendation: local tooling and simulated foundations ready for review; disabled exact-origin revisions CONDITIONAL GO after4/5; processing NO-GO pending7/8/9 and retained-quota decision; Instagram NO-GO pending trust/live composition/OAuth/delivery/one-photo acceptance; overall M3 NO-GO. Do not begin M4 on a claim of completed M3.

Expected all required real staging/publishing acceptance and independent QA evidence before overall GO. STOP if any required item is only mocked, planned, owner-reported or NOT_RUN. Recovery: update report honestly, keep kill switches off and hand the precise blocker to owner/reviewer. Documentation signoff does not itself enable anything.

## Acceptance ledger and rollback controls

All real AC/DC cases remain NOT_RUN by the agent. Owner-reported disabled deployment/negative auth evidence is useful context but does not fill the full ledger. Retain F11 matrix IDs; supersede historical claims that F10/Linux tooling is absent with the fresh local results in the completion report.

| Case | Required observation / current tool coverage |
|---|---|
| AC1 / AC2 | Private issuer?STS?generateIdToken positive via loopback probe; signed negative issuer variants and denied extra impersonation require reviewed fixture/authority; no fabricated pass |
| AC3 / AC4 | Probe no-token/invalid-token vs correct ID token; real wrong aud/sub/expiry and F2 aggregate signature observations still required |
| AC5 | Actual authority HTTPS, exact signed ack, no redirect/forgery; checkpoint10 positive plus reviewed negative harness |
| AC6 | Exact signed grant replay denied by shared D1; app duplicate only checks idempotency; decoder same-process request nonce tested locally |
| AC7 | Each kill switch, test-owner revocation and cancellation fence; account/role/IAM mutations separately approved |
| AC8 | Existing key validity and expiry fail-closed; no key rotation here; lifecycle drill deferred to separately authorized key exercise |
| AC9 | Issuer/STS/IAM/gateway/authority/D1/decoder failure bounded; isolated fault hooks, no broad provider outage |
| AC10 | Allowlisted logs only, no token/grant/photo/capability/secret disclosure |
| AC11 / DC1?DC12 | Exact artifact, native runtime, networking/IAM/signature/JWKS, corpus/resource/termination/recovery/privacy/cost and disabled rollback evidence under8/11 |
| AC12 | Actual min0/max1, concurrency1/CPU1/RAM512Mi, quota/latency/5xx, existing budget alerts; no billing changes |
| AC13 / DC13 | Independent F8 review of final exact artifacts and real test outcomes |

Rollback owner actions must be individually approved: stop main processing admission, disable authority and issuer through reviewed existing CF disabled versions, close publishing/media egress, revert Cloud Run to compatible disabled revisions; if necessary revoke only invoker?gateway roles/run.invoker binding with explicit IAM approval. Previously issued tokens and admitted writes can outlive toggles. Do not rotate keys or destroy secrets as automatic cleanup. No D1 down-migration, R2 delete, quota release or undo of newer data. Refer to F9D rollback catalog for print-only commands, and checkpoint5 for exact disabled traffic rollback.

Observability owner checklist: sanitized authAccepted/authRejected/signature counters, issuer/STS/IAM failure counts, shared replay rejection, Cloud Run401/403/5xx, decoder malformed/resource/deadline failures, stuck leases/uncertain writes/held quota, warm/cold processing latency, instance/request/storage/Google API quotas, existing budget alert delivery. Never enable payload logging for diagnosis.

## Documentation sources and limits

Reviewed Google [service-to-service authentication](https://docs.cloud.google.com/run/docs/authenticating/service-to-service) for exact audience, metadata ID token and header semantics; [private networking](https://docs.cloud.google.com/run/docs/securing/private-networking) and [firewall limitations](https://docs.cloud.google.com/firewall/docs/firewalls) for routing and the need to test metadata separately. These do not certify this deployment.

Cloudflare's [Workers SDK service-binding configuration](https://github.com/cloudflare/workers-sdk/blob/main/packages/workers-utils/src/config/environment.ts) documents remote:true local proxy binding. Its actual private issuer/header behavior is unverified until owner test7.

Meta's official [Instagram API collection](https://www.postman.com/meta/instagram/overview) and [Instagram Login publishing guide](https://developers.facebook.com/docs/instagram-platform/instagram-api-with-instagram-login/content-publishing/) are owner references. The live developer guide could not be retrieved in this session; recheck current permissions, API version support and account-specific App Review requirements in the Meta dashboard before approval. No API version upgrade or externally verified Meta claim is made here. Existing v25.0 adapter stays pinned.
