# M3-F9-PREP — Controlled staging processor activation preparation

Checkpoint F9-PREP-01, 2026-11-01 (Asia/Calcutta). Branch m3-ai-content-studio; unchanged HEAD bf651a66728e667e13d2896d7583652b263fa39e. Owner authorizes preparation only. All existing F7 and owner changes are preserved and uncommitted.

## Decision and deliverables

Preparation is implemented; staging activation is **NO-GO**. F7 remains IN_PROGRESS. F8 independent QA is explicitly **deferred by owner**, not accepted or waived. Linux isolation, deployed IAM/replay/recovery and the hosting adapter remain pending.

New inert plan: infra/processor/staging-prep.json. This is NOT a Wrangler, Cloud Run or Terraform deployment manifest and no runtime consumes it. It contains no credentials or actual resource IDs. New offline validator: scripts/processor-staging-preflight.mjs. It accepts no arguments, reads only this fixed tracked plan and migrations 0023/0024, and makes no network, SDK, child-process or credential/environment calls. Success means preparationValid=true and ALWAYS activationReady=false; it never certifies a remote schema or accepts QA. Unknown fields, secret-value substitutions, unsafe flags, fabricated gate acceptance and migration drift fail with sanitized errors.

New focused tests: tests/processor-staging-preflight.test.mjs. This .mjs suite is invoked explicitly; the existing npm test glob selects .test.ts and is unchanged.

## Architecture and unresolved composition

Preserve the F6/F7 chain: verified staging owner → RawMediaProcessing/current lease → signed F7 request → IAM-authenticated broker boundary → authoritative shared D1 nonce claim/current job authorization → isolated credential-free decoder → authenticated response → new private R2 derivative and immutable unaccepted D1 evidence. Original assets are never overwritten or deleted. No candidate becomes trusted publishing evidence.

Cloud Run remains a conditional hosting target, not an approved deployment. The current decoder-only image is a stdin/stdout program, NOT a Cloud Run HTTP server; the local F6 HTTP service rejects staging. Do not deploy either as a completed staging broker. F7's typed binding needs a reviewed private HTTP/IAM hosting adapter and bounded request parser. A Cloud Run process has no native Cloudflare D1 binding: the exact trusted Worker-to-broker/replay authorization composition must be implemented/reviewed before hosting can be accepted. Do not substitute per-instance SQLite, expose a browser replay route, or bypass the current-owner/lease checks. A Docker CLI sandbox cannot be assumed to exist inside Cloud Run.

No new architecture is selected here. If satisfying these missing adapters requires a material change to D054/D055, return to owner/architect review with a concrete proposal. Do not treat this document as approval of such a change.

## Required resources, identities and configuration

Reuse only the existing dedicated staging Worker, private R2 bucket and D1 database after later approved inventory confirms their IDs. Do not copy production IDs or alter working Instagram OAuth, Clerk or owner Wrangler configuration.

Conditional Google resources: approved project/billing/region; private artifact repository; dedicated workload identity pool/provider; staging invoker service account; separate broker runtime service account; IAM-protected broker service; dedicated secret versions and accepted isolated decoder execution facility. No resources are provisioned here. Zero minimum instances, one initial maximum instance and concurrency one are planning ceilings, not billing guarantees; registry/build/logging/network charges need approval.

| Plan field / runtime input | Requirement |
|---|---|
| kind/schemaVersion/environment | Fixed preparation discriminator, version 1, staging |
| activationEnabled; controls | False activation. Require authenticated invocation. Deny public IAM, static keys, public R2, Cron, Meta publishing, media egress, trusted evidence, publish eligibility and automatic quota release |
| cloud.projectId/projectNumber/region | Null until owner selection; staging-only scope, separate from production |
| providerAudience | Exact //iam.googleapis.com/projects/NUMBER/locations/global/workloadIdentityPools/POOL/providers/PROVIDER; must match projectNumber |
| serviceAccount/serviceAccountSubject | Dedicated invoker email and numeric immutable Google subject; not a user account or broker runtime identity |
| serviceOrigin | Exact audience/origin supported by existing F7 code: https://SERVICE.a.run.app, no path or trailing slash. Other URL forms require reviewed compatibility work |
| brokerImageDigest/decoderImageDigest | Separately reviewed immutable image@sha256 digests; broker adapter artifact does not exist yet |
| limits | Existing F7 2,000,000-byte input/output; 10-second transport; 60-second lease; three attempts. Cold-start/cleanup time must be measured, not hidden by increasing limits |
| secretReferences | Names only, not environment wiring or secret values; future composition must map them explicitly |
| gates | Pending infrastructure/hosting/owner authority; QA deferred. Changing them to accepted is rejected by this preparation validator |
| migrations | Ordered exact 0023 then 0024 names and LF-normalized SHA-256 pins |

STAGING_PROCESSOR_GRANT_KEY means a fresh staging-only 32-byte random HMAC key delivered through an approved secret mechanism to credential-holding components only. STAGING_PROCESSOR_GRANT_KEY_ID is a non-secret key selector; map to F7 keyId with an explicit notAfter deadline. Rotation overlaps only the bounded validity window, keeps shared replay claims, and tests old-key removal/expiry. Never reuse OAuth/Clerk secrets. Neither key values nor access tokens belong in this JSON, Wrangler vars, argv, logs, models or browser.

APPROVED_EXTERNAL_SUBJECT_TOKEN_ISSUER names the required injected short-lived JWT issuer capability, not a static token environment variable. Approve issuer URL/JWKS, audience and exact staging workload subject. No issuer is implemented/provisioned by this prep. No Google service-account JSON keys.

IAM (superseded in detail by D058/D059 and M3_F9B_STAGING_IDENTITY_RUNBOOK.md): exact external principal gets roles/iam.serviceAccountOpenIdTokenCreator (ID tokens only) on the invoker SA only; invoker SA gets roles/run.invoker on the intended service only. Broker runtime identity receives only explicitly necessary secret-version access; no project-wide editor/owner or blanket token-creator role. Decoder receives no IAM/HMAC/storage credentials and cannot reach metadata. Never bind allUsers or allAuthenticatedUsers. Publicly reachable ingress with IAM authentication is not private network ingress; approve the networking choice explicitly.

## Offline preflight and migration plan

Safe commands implemented and run locally:

```powershell
node scripts/processor-staging-preflight.mjs
node --test tests/processor-staging-preflight.test.mjs
git diff --check
```

The validator pins source contents after CRLF→LF normalization; it does not apply SQL or inspect remote migration history. Hashes are in the tracked plan and independently enforced by the validator. Any other SQL change requires review and renewed preservation tests before pins change.

Activation sequence: approved inventory → recovery bookmark and retention check → local preservation rehearsal on representative synthetic 0022 data → review exact pending migration list → separate migration approval → 0023 then 0024 → integrity checks → disabled broker/Worker composition → explicit private canary approval. Never assume remote 0023/0024 were applied.

0023 adds raw processing jobs/events/evidence. 0024 adds shared nonce consumption and the permanent deletion tombstone. Retain existing tables, ciphertext, grants, references and evidence. The migrations are not one cross-file atomic transaction: 0023 can succeed while 0024 fails. Stop and reconcile the actual schema/history after any failure; do not reapply files blindly or delete records.

Wrangler migrations apply executes ALL pending files. Proceed only when reviewed pending files are exactly the approved subset of 0023/0024 and earlier schema is accounted for. If both already exist, verify their schema/constraints rather than executing again. If only 0024 remains, verify 0023 first. If history and schema disagree or unrelated migrations appear, stop. Even migrations list may initialize its tracking table; treat it as an approved remote operation, not a guaranteed read-only command.

## Owner-only future commands — NOT EXECUTED

All commands below require per-action approval naming target/account, intended effect, budget where applicable, rollback and evidence. Variable values are deliberately not supplied. Do not run as an unattended block. Pin the installed repository Wrangler; avoid npx downloading another version.

After approval to inspect the exact staging database and owner configuration:

```powershell
node node_modules/wrangler/bin/wrangler.js d1 migrations list webc-agent-staging --remote --config infra/cloudflare/wrangler.staging.owner.json
node node_modules/wrangler/bin/wrangler.js d1 time-travel info webc-agent-staging --json --config infra/cloudflare/wrangler.staging.owner.json
```

Store the recovery bookmark in the restricted operator record, not a public issue. Confirm restore availability/window and a maintenance plan. Then obtain separate approval for the reviewed pending set:

```powershell
node node_modules/wrangler/bin/wrangler.js d1 migrations apply webc-agent-staging --remote --config infra/cloudflare/wrangler.staging.owner.json
node node_modules/wrangler/bin/wrangler.js d1 execute webc-agent-staging --remote --command "PRAGMA foreign_key_check;" --config infra/cloudflare/wrangler.staging.owner.json
```

Keep processing disabled; verify schema objects and immutable/tombstone behavior with approved synthetic staging records. Do not send existing customer media.

Google commands are conditional examples for the approved hosting design, NOT runnable deployment instructions for the current decoder image. Assign approved non-secret variables first. Recheck current CLI help at execution; approve EACH creation/binding/deployment separately:

```powershell
# SUPERSEDED by docs/M3_F9B_STAGING_IDENTITY_RUNBOOK.md (D058/D059): uploaded JWKS, exact sub+env condition,
# ID-token-only role. Do not use roles/iam.workloadIdentityUser (it also grants access tokens).
gcloud iam service-accounts create $invokerName --project $projectId
gcloud iam workload-identity-pools create $pool --project $projectId --location global
gcloud iam workload-identity-pools providers create-oidc $provider --project $projectId --location global --workload-identity-pool $pool --issuer-uri $issuerUri --jwk-json-path $publicJwksPath --attribute-mapping "google.subject=assertion.sub,attribute.env=assertion.env" --attribute-condition "assertion.sub == '$workloadSubject' && assertion.env == 'staging'"
gcloud iam service-accounts add-iam-policy-binding $invokerEmail --project $projectId --role roles/iam.serviceAccountOpenIdTokenCreator --member $exactFederatedPrincipal
```

Use an exact principal of form principal://iam.googleapis.com/projects/NUMBER/locations/global/workloadIdentityPools/POOL/subject/SUBJECT, correctly encoded. No pool-wide wildcard. Runtime-SA creation, secret provisioning and artifact publishing require separate scoped approvals; secret values must use an approved manager, not pasted command examples.

Only AFTER accepted HTTP broker, decoder isolation, QA and secret-distribution artifacts exist, and owner approves this exact image/service/network/budget:

```powershell
gcloud run deploy $service --project $projectId --region $region --image $approvedBrokerDigest --service-account $runtimeServiceAccount --no-allow-unauthenticated --ingress all --min-instances 0 --max-instances 1 --concurrency 1 --cpu 1 --memory 512Mi --timeout 10s --no-traffic
gcloud run services add-iam-policy-binding $service --project $projectId --region $region --member "serviceAccount:$invokerEmail" --role roles/run.invoker
```

This is a hosting command outline, not a complete service configuration: accepted sandbox/replay/secret bindings must be incorporated into a reviewed service manifest before execution. No-traffic is NOT an authorization boundary; tagged/revision URLs and existing service IAM must be reviewed. Existing public IAM bindings must be rejected/remediated under separate approval. An initial service deployment has different routing behavior from a revision update; do not infer inaccessibility from this flag.

No Worker deploy/enable command is prescribed yet: there is no accepted staging processor composition to deploy. The current owner Wrangler file must not be repurposed or replaced by the prep JSON. Later activation needs a reviewed exact Worker diff and a separately approved deployment command. No secrets, flags or routes change automatically.

## Verification and operational acceptance checklist

For EVERY external item below record distinct owner approval before execution, actor/time, exact resource/revision, synthetic fixture IDs, expected result, actual sanitized result and abort/rollback decision. A previous approval to prepare does not authorize any item.

1. [ ] Approve resource inventory and budget/data residency; verify staging IDs, R2 privacy, egress/publishing/Cron disabled and existing OAuth unchanged without printing credentials.
2. [ ] Supply approved Linux runtime; build/scan/pin decoder artifact and run F7 container_probe.py plus malformed corpus. Prove non-root, read-only, metadata/network denial, resource limits, credential absence and process termination. Windows tests do not satisfy this.
3. [ ] Complete/review hosting, shared replay authority and issuer adapters; independent F8 QA remains deferred until owner schedules it. Do not waive QA implicitly.
4. [ ] Approve each IAM/resource/secret action; test missing/invalid token, wrong audience/subject, old key, revoked principal and expired JWT rejected before decode. Valid invocation still requires F7 grant/job authorization.
5. [ ] Approve migration inventory/bookmark and each reviewed migration batch. Verify preservation and constraints before any processing.
6. [ ] Approve private synthetic canary: two processor replicas race one nonce → exactly one decode; restart and replay → denial; unavailable D1 or lost claim acknowledgement → no execution; new nonce still needs valid current lease.
7. [ ] Test two tenants/owners, revoked membership, stale lease, changed source/policy/version, cancellation during claim and output tampering. No unauthorized read/write or trusted attestation.
8. [ ] Verify raw original remains private/unchanged, derivative uses a new key, evidence immutable/unaccepted and publishEligible=false. No public R2 domain or Meta retrieval test.
9. [ ] Inject uncertain R2 acknowledgement and D1 completion failure; reconcile exact journaled bytes, retain quota/pins/evidence. Confirm an actual all-writer barrier before testing quota release; without it keep quota. Never treat lease expiry or container removal alone as all-writer quiescence.
10. [ ] Confirm anonymous health/diagnostic access denied. Use existing offline health.py and owner diagnostics only; no new public endpoint. Readiness must cover IAM/replay/decoder capability, not merely an HTTP 200.
11. [ ] Approve rollback rehearsal and controlled traffic change separately. Recheck disabled publishing/egress/Cron and OAuth preservation after every deployment.
12. [ ] Owner reviews recorded evidence and explicitly authorizes staging-only processing. F10 publication requires separate content/account/time approval; M4 remains out of scope.

Monitoring proposal (not provisioned): aggregate auth/replay rejection rates, D1 claim outages, decode duration/timeout/OOM, lease-expired/uncertain job counts, retained quota and hash mismatch. Page operator on any integrity mismatch or replay-store outage; stop new processing, not fail open. Alert on rising 503/timeouts and stuck jobs after the lease/recovery window. Agree numeric thresholds and retention/budget before enabling telemetry.

Allowlist fixed error categories and anonymous aggregate counts. Never log request bodies, grants/HMAC, JWTs, authorization headers, object keys, customer images or raw provider errors. Broker platform access logs must also be reviewed. Cloud IAM 401/403 versus application 422/503 are separate diagnostic categories; neither authorizes retry with relaxed checks.

## Rollback and incident handling

Owner approval precedes each remote rollback, key/IAM change, traffic change or cleanup. Stop new processing at the reviewed composition gate; retain journals and in-flight uncertainty. Restore the last accepted Worker/broker revision without changing OAuth or publishing controls. Revoke the dedicated invocation permission/rotate dedicated keys if compromise is suspected, after scoped approval. Confirm workers stopped; preserve forensic evidence and replay claims through validity windows.

Keep additive 0023/0024 schema, immutable evidence and tombstones on code rollback. Never drop tables, clear nonce storage, release quota merely because of timeout, delete original R2 media or restore an old database over later valid writes. Database Time Travel restore is a separate potentially destructive recovery decision, not the default rollback. Document current writes and RPO/RTO before any restore approval. Cleanup requires exact unreferenced derivative/raw-copy identities and confirmed all-writer quiescence.

## Evidence and file inventory

- Offline preflight PASS: preparationValid=true, activationReady=false, remoteState=not-inspected. Evidence: work/m3-f9-prep/preflight.json.
- Focused preparation tests PASS 5/5, no failures/skips/cancellations: node --test tests/processor-staging-preflight.test.mjs. Log: work/m3-f9-prep/focused.log.
- Scoped compatibility regression PASS 26/26, no failures/skips/cancellations, 32.90 seconds. Command:
  node --experimental-strip-types --test --test-concurrency=2 tests/processor-authorization.test.ts tests/processor-broker.test.ts tests/processor-cloud-auth.test.ts tests/processor-replay.test.ts tests/processor-replay-persistence.test.ts tests/raw-media-processing.test.ts tests/staging-build.test.ts
  Log: work/m3-f9-prep/regression.log.
- npm run check:boundaries and npm run typecheck PASS.
- git diff --check PASS.
- Full 370-test suite, UI, Studio and native processor suites NOT rerun: no runtime/application changes, and owner explicitly requests focused preparation verification. F7's recorded 370/370, UI 26/26, Studio 13/13, Python 20/20 and integration 6/6 are historical evidence, not new F9 results.
- No cloud command from this document was executed. No remote state/secrets were inspected, migrated or changed. No Git commit/push/merge, deployment, resource provisioning, publishing/egress/Cron activation, or M4 work.

New: infra/processor/staging-prep.json; scripts/processor-staging-preflight.mjs; tests/processor-staging-preflight.test.mjs; this document.
Updated: docs/agent-handoff/CURRENT_STATE.md, TASK_TRACKER.md, DECISIONS.md.
No F6/F7 application code, SQL, owner settings, package/lockfile, OAuth configuration or cloud resources changed in this checkpoint. Earlier uncommitted files remain as found.

Sources reviewed 2026-11-01: [D1 migrations](https://developers.cloudflare.com/d1/reference/migrations/), [Cloud Run authentication](https://docs.cloud.google.com/run/docs/authenticating/service-to-service), [WIF configuration](https://docs.cloud.google.com/iam/docs/workload-identity-federation-with-other-providers). Wrangler list/apply/bookmark semantics also checked against official workers-sdk source via Context7. These sources define preparation contracts, not proof of this account's infrastructure.
