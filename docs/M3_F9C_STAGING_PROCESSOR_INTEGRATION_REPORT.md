# M3-F9C — Staging processor integration

Checkpoint **F9C-LOCAL-01**, 2026-11-02 (Asia/Calcutta), Codex. Branch `m3-ai-content-studio`, baseline `34cb11a6fbd864a36d08d01d80799aa4652898dd`.

## Outcome and activation decision

Local application integration implemented using the existing F6/F7/F9A/F9B components. **Staging activation: NO-GO.** Checked-in trusted processing stays disabled. Candidate evidence remains `assurance=unaccepted`; every response keeps `publishEligible=false`. No accepted publishing provider or attestation was introduced.

Owner F9C instructions authorize this local continuation of the existing design; no replacement identity, replay, decoder or storage architecture was introduced. No deployment, Google/Meta call, IAM modification, cloud secret, remote migration, remote activation, Cron, publishing, commit or push occurred. Official Cloudflare documentation retrieval was read-only. Synthetic credentials are generated only for tests.

Preserved pre-existing owner changes: `.gitignore`, `.vscode/settings.json`, `infra/processor/cloud-run.gateway.yaml`, and untracked `docs/M4_ARCHITECTURE_AND_TASK_PLAN.md`. Owner-private Wrangler files were not read or changed. HEAD unchanged.

## Application wiring

```mermaid
flowchart TD
  UI[Owner media library] --> W[Main staging Worker: Clerk and current D1 membership]
  W --> F{TRUSTED_MEDIA_PROCESSING_ENABLED}
  F -->|false or absent| OLD[Existing private upload and local workflows]
  F -->|true: explicit processing routes| CONFIG[Validate staging config, bindings and split keys]
  CONFIG --> RAW[RawMediaProcessing: private raw R2 and D1 job/lease]
  RAW --> CLIENT[stagingProcessorClientWithIssuer]
  CLIENT -->|service binding only| ISS[Existing ES256 issuer Worker]
  ISS --> STS[Existing Google STS/IAM transport]
  STS --> RUN[Existing IAM Cloud Run gateway]
  RUN --> AUTH[Existing exact-origin D1 authority and durable replay]
  AUTH --> DEC[Existing isolated decoder interface: cloud acceptance blocked]
  DEC --> CHECK[Response MAC/hash/shape/privacy and current authorization checks]
  CHECK --> DERIV[Separate private derivative and immutable D1 evidence]
  DERIV --> HOLD[Unaccepted; publishing unavailable]
```

The main app declares issuer and authority service bindings. The issuer binding is used to mint subject tokens. The authority binding is a required composition dependency; the main app does not consume a grant through it, which would prematurely consume the nonce. The gateway continues to call the existing HTTPS authority RPC for consume/recheck. A present binding is not a health or shared-database proof.

## Flag and configuration contract

`TRUSTED_MEDIA_PROCESSING_ENABLED` absent or exactly `false`: no processor construction or call; existing uploads keep working. Exactly `true`: processing endpoints require `APP_ENV=staging`, available durable private R2 storage and D1, both service bindings, distinct canonical 32-byte grant/channel secrets, valid key ID and future expiry, issuer URI/subject, WIF audience, invoker email/numeric subject, Cloud Run origin and processor version. Other flag values and incomplete configuration fail closed. Production/test environments cannot activate the staging composition. There is no synthetic decoder or memory-storage fallback in the enabled staging path.

`loadAppProcessor` is server composition, not a browser-selected normalizer. `ApiOptions.processorTransport` is a server-only test seam, never populated from requests. Default application transport is `fetch`. No new dependencies or migrations.

Main staging template bindings:

| Binding | Target |
|---|---|
| `PROCESSOR_ISSUER` | `webc-processor-issuer-staging` |
| `PROCESSOR_AUTHORITY` | `webc-processor-authority-staging` |
| `DB` | Existing placeholder staging database |
| `MEDIA_BUCKET` | Existing private staging bucket |

Public settings are the `PROCESSOR_*` identity/origin/version/key-ID/expiry vars in `infra/cloudflare/wrangler.staging.json`. Only `PROCESSOR_GRANT_KEY` and `PROCESSOR_CHANNEL_KEY` are secret inputs to the main app; neither is in template vars. The ES256 private issuer secret remains solely in the issuer. The gateway receives only the channel key under F9B.

**Hostname limitation:** F9B supplies `https://processor-authority.webc-staging.example.invalid`, a deliberately unusable staging placeholder, not an approved live hostname. F9C pins that exact template origin; it does not invent a replacement. A future owner-reviewed change must replace the pin and matching authority/gateway configuration together. Actual routing and shared D1 acceptance remain blocked. Issuer route-less/preview-disabled template is unchanged.

`npm run staging:prepare` now allowlists only the new public settings and refuses any enabled trusted-processing flag, including in an owner-provided configuration. Secret vars remain refused. Existing egress/publishing false assertions and Cron prohibition remain. No owner configuration was edited. The preparer is deliberately not an activation command.

## API and user behavior

All paths are below authenticated `/api/organizations/:org/media`. Identity is server-verified and every job operation uses current owner membership and actor/tenant predicates.

| Request | Behavior |
|---|---|
| `GET /media` | Existing asset list plus boolean processing capability; no secrets |
| `POST /intent` | Existing private JPEG reservation |
| `POST /processing/upload?intent=…` | Bounded JPEG binary ingress, raw preserved without stripping; returns job ID, `rawAsset:null` (raw is not a media asset), unaccepted/non-publishable markers |
| `GET /processing/:job` | Owner job state, lease/attempts, conservative writer/recovery diagnostics |
| `POST /processing/:job/process` | Explicit synchronous processing; returns separate sanitized `derivative`, job ID, candidate state and non-publishable markers |
| `POST /processing/:job/cancel` | Durable completion fence; exhausts attempts, clears lease and leaves state `failed` |

Processing upload participates in the main Worker's binary size/content-type gate; other APIs retain their existing JSON contract. The safe request preserves the abort signal. Processing adds abort checks before execution, after decoding, before output finalization and before evidence commit. An ordinary transport failure returns sanitized recovery errors; diagnostics preserve the durable job state. Duplicate completed processing returns the existing derivative/evidence identity and does not decode again.

The owner sees **Process original JPEG** only when the staging flag is enabled. This separate explicit action sends original JPEG bytes without the legacy browser transformation, shows upload/processing status, candidate derivative identity, failure and status-check actions, and cancellation while a known job is processing. It never creates a post, approval, delivery capability or publishing attestation. Existing photo/video/mock controls remain. Raw objects are intentionally not exposed via a browser retrieval URL.

A successful response proves only the existing candidate protocol checks. The private derivative may exist after a lost response or failed D1 evidence transaction; it remains private and unaccepted. The original is retained. An HTTP disconnect is not proof of storage or decoder termination.

## Failure verification

`tests/processor-app.test.ts` uses real local Miniflare D1/R2, the existing ES256 issuer, signed fixture Google identities, existing gateway and split-key authority; Google STS/IAM and decoder output are local simulations. A separate test traverses the real main Worker authentication/binary ingress with a signed synthetic Clerk session. This distinguishes full application-API composition evidence from live cloud acceptance.

| Failure / case | Local evidence |
|---|---|
| Issuer unavailable / disabled | Application API rejects; disabled issuer stops before STS |
| STS failure / attribute mismatch | Application API rejects before decoder |
| IAM token failure | Application API rejects |
| Authority unavailable/disabled | Gateway denies; no decode/evidence |
| Replay rejection | Replaying exact signed gateway request denied, no extra decode |
| Cloud Run unavailable | Application API rejects |
| Decoder failure | Application API rejects |
| D1 evidence failure | Fault targets evidence INSERT in actual batch; transaction cannot complete |
| R2 derivative write failure | Faulted local bucket `put`; no new evidence |
| Cancel during decode / request abort | Durable lease fence / abort checks prevent completion |
| Stale lease | Expiry injected during decoder await; recheck refuses output |
| Duplicate request | Same completed job returns same derivative, one decode |
| Cross tenant | Foreign job lookup returns 404 |
| Owner revocation during decode | Post-decode authority recheck refuses output |
| Missing config / bindings / shared keys / foreign origin | 503 without trusted processing |
| Disabled flag | No processor call, ordinary private upload still succeeds through main Worker |

Every injected failure leaves evidence count unchanged from the single successful candidate and media non-publishable. Existing F6/F7 regression tests also exercise uncertain writes, restart, replay, quota and immutable-evidence constraints. These are developer tests, not independent QA.

## Quiescence and recovery

**Full all-writer quiescence remains BLOCKED.** No quota-release authority or endpoint was added. Existing `releaseDiscardedQuota` still requires an injected durable barrier and no application runtime supplies one. Raw quota remains held without proof.

Local improvement: authenticated diagnostics identify raw pending/possibly-active writes, output operation journal state, active lease and attempts, and explicitly report `quiescenceProven:false` / `quotaReleaseBlocked:true` with recovery guidance. The new cancel action persistently clears the matching job lease and exhausts retries; all existing conditional transitions, authority rechecks and final evidence predicates fence that stale computation. Request aborts also withhold evidence.

These fences prevent a stale completion from being accepted; they do **not** physically revoke a previously issued R2 operation or enumerate every remote writer. An output write can race cancellation after its last pre-write check. Late raw/output objects may appear after timeout, lease expiry or cleanup. Repeated cleanup and the existing journal remain necessary. Never release retained raw quota based on these diagnostics, a timer, or a decoder-only shutdown. A durable admission barrier covering raw and derivative writes across old/new Worker versions, confirmed drain of all admitted writes and storage reconciliation still needs architecture/operational acceptance.

## Files changed

- `apps/mcp-server/src/processor-app-config.ts` (new): disabled-by-default strict staging composition.
- `apps/mcp-server/src/{index,api,media-routes}.ts`: authenticated app integration, binary ingress, explicit processing routes and sanitized responses.
- `apps/mcp-server/src/raw-media-processing.ts`: cancellation fence, abort checks and conservative writer/recovery diagnostics.
- `apps/web/src/MediaLibrary.tsx`: explicit original-processing action/status/failure/candidate UX.
- `infra/cloudflare/wrangler.staging.json`: inert public settings and staging service bindings.
- `scripts/{staging,check-boundaries}.mjs`: configuration safety assertions.
- `tests/processor-app.test.ts` (new), `tests/processor-issuer.test.ts`: app integration/fault matrix and updated inert binding expectations.
- `scripts/ui-test.mjs`: enabled/disabled, success/failure/recovery browser regression.
- This report and all three `docs/agent-handoff/` files.

## Verification results

All final commands exited 0. Logs: `work/m3-f9c/`.

| Command | Final result |
|---|---|
| `node --experimental-strip-types --test --test-concurrency=2 tests/processor-app.test.ts tests/processor-issuer.test.ts tests/raw-media-processing.test.ts tests/processor-broker.test.ts` | **26/26 PASS**, zero failures/skips/cancellations (`focused.log`) |
| `npm run check` | **394/394 PASS**, zero failures/skips/cancellations; boundaries, typecheck, Worker dry-run bundle and Vite build PASS (`check.log`, exit 0; test duration 1,138,037.931 ms) |
| `node scripts/ui-test.mjs` | **27/27 PASS**, synthetic browser API fixtures; no browser exceptions/provider requests (`ui.log`, `work/ui-test/results.json`) |
| `node scripts/local-studio-test.mjs` | **13/13 PASS**, real local Worker/D1/R2, synthetic identity/providers (`studio.log`) |
| `node scripts/smoke-synthetic.mjs` | **PASS**, modern and legacy local MCP discovery/tenant/preview modes (`smoke.log`) |
| `npm run staging:prepare` | **PASS**, final disabled template and synthetic build, Wrangler `--dry-run` only (`staging.log`) |
| `node --experimental-strip-types --test --test-name-pattern='infrastructure templates' tests/processor-issuer.test.ts` | **1/1 PASS**, aligned issuer subject/audience/origin assertions; also included in final full suite |
| `npm run typecheck` | **PASS**, final new staging Worker test included; full check also passed |
| `git diff --check` | **PASS** |

The first expanded scoped run was 24/25 and the first run including the new staging-Worker fixture was 25/26. Corrected final scoped run is 26/26. No failed run was counted as passing. The final full run passed on its first invocation; the fixture corrections were saved before that runner reached the new test file.

Initial failures are not acceptance evidence: expanded app fixtures initially exhausted the normal pending-intent limit (fixed by advancing only the synthetic clock to expire unused reservations); the first D1 fault hook did not actually intercept the batch (replaced with an actual failing evidence SQL target); new main-Worker session fixture initially violated the staging user-ID shape and omitted JWT `typ` (fixed); an assert overload caused a TypeScript error (fixed). Browser test initially targeted the wrong navigation label and then failed to restore the workspace before the next scenario (test navigation corrected). Final template review also aligned the new subject/audience placeholders with F9B and added cross-template consistency assertions. No application limits or security gates were weakened.

## Remaining prerequisites and next step

1. Owner-approved real authority staging origin, same D1 binding across main/authority, private bucket and migration inventory, identity/key/version agreement; no placeholder can be considered activated.
2. F9B owner checklist and actual WIF/JWKS/attribute-condition/least-privilege IAM acceptance, including Cloud Run token-signature redaction canary and its pending owner decision.
3. Reviewed immutable Linux decoder artifact, genuine sandbox/isolation/resource/termination probes and accepted decoder adapter. No local synthetic decoder proves isolation.
4. Durable all-writer barrier and recovery/drain evidence before retained quota release.
5. Independent F8 QA of F6/F7/F9A/F9B/F9C, including enabled UI/API, cancellation and cross-service crash windows. QA remains deferred/not accepted.
6. Separate explicit owner authorization for each cloud action and eventual activation. Rehearse kill switches, key rotation, reconciliation and rollback with exact artifacts before activation.

**GO for local review; NO-GO for staging activation, Instagram media egress, publishing or first real photo.** F7 remains in progress overall. M4 was not started by this task. Rollback is to keep the trusted flag false and use the existing upload workflow; retain all D1 evidence/journals and quota reservations. Do not drop tables or release retained raw quota during rollback.

Sources: existing F9A report, F9A identity architecture decision, F9B runbook and D054–D059; official [Cloudflare service-binding configuration](https://developers.cloudflare.com/workers/wrangler/configuration/#service-bindings) and [workers.dev routing](https://developers.cloudflare.com/workers/configuration/routing/workers-dev/) retrieved through Context7 on 2026-11-02. Documentation lookup is not platform acceptance.
