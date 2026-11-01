# M3-F9B — Cloud Run Identity Federation and Secure Staging Preparation

Checkpoint **F9B-LOCAL-02**, 2026-11-02 (Asia/Calcutta), GitHub Copilot. Branch `m3-ai-content-studio`, base HEAD `d5b3576`.
Implements the proposed D058 design from [M3_F9A_IDENTITY_ARCHITECTURE_DECISION.md](M3_F9A_IDENTITY_ARCHITECTURE_DECISION.md) and addresses findings F1–F6 locally.

**Local implementation only.** No cloud deployment, IAM change, secret creation, remote migration, billing change, commit, push or publishing activation occurred. Every command in Section 6 is **NOT EXECUTED** and needs its own owner approval. Instagram media egress and publishing remain disabled.

## 1. Result

| Area | Status |
|---|---|
| Route-less ES256 issuer Worker, fixed claims, two-key rotation | **DONE (local)** |
| Issuer integration with the F9A Google STS/IAM client | **DONE (local)** |
| F1 Cloud Run ingress | **Corrected in template** (`all`, IAM required) |
| F2 ID-token signature redaction | **Instrumented** (counter only; still fails closed). Owner decision pending canary evidence. |
| F3 least-privilege impersonation | **Corrected in runbook** (`roles/iam.serviceAccountOpenIdTokenCreator`) |
| F4 subject-token audience form | **Enforced** in issuer config, client and composition |
| F5 staging authority endpoint | **Configured** as a single exact-origin custom-domain template; refused on other origins |
| F6 shared grant key | **Removed for Cloud Run:** separate grant and channel keys; the gateway holds only the channel key |
| Security tests | **14 new tests PASS**; existing processor suites unchanged and passing (Section 5) |
| Cloud acceptance (AC1–AC13) | **BLOCKED**: requires owner-executed configuration |
| Independent QA (F8) | **NOT PERFORMED**: still required |

## 2. Implementation

### New issuer

- `apps/mcp-server/src/processor-issuer.ts` — validates configuration and signs tokens.
  - Requires `APP_ENV=staging`, `PROCESSOR_ISSUER_ENABLED=true`, an HTTPS issuer identifier, exact subject format and `https://iam.googleapis.com/projects/N/locations/global/workloadIdentityPools/P/providers/X` audience.
  - The secret `{"keys":[…]}` holds one or two P-256 private JWKs. Unknown members, duplicate kids or duplicate keys, wrong curve or algorithm, and missing `d` are rejected.
  - The active `kid` selects the signer, which is imported as non-extractable.
  - Each token carries `iss`, `sub`, `aud`, `env:"staging"`, `iat`, `exp=iat+300` and a random `jti`, under header `{alg:ES256, typ:JWT, kid}`.
- `apps/mcp-server/src/processor-issuer-handler.ts` — accepts only `POST https://processor-issuer.internal/v1/subject-token`:
  - no body, no query string;
  - the header `x-webc-issuer-purpose: processor-subject-v1`;
  - no `origin`, `cookie`, `authorization`, `cf-connecting-ip`, `x-forwarded-for`, `x-real-ip`, `true-client-ip` or `cf-ray` headers.

  It enforces a per-isolate limit of 30 tokens per minute and responds `no-store`. Misconfiguration returns 503 and wrong requests return 404.
- `apps/mcp-server/src/processor-issuer-worker.ts` — entry module that exports only the default handler. workerd rejects non-handler named exports; a regression test caught this and it was fixed.
- `infra/processor/wrangler.issuer.json` — template with no routes, `workers_dev:false`, `preview_urls:false`, observability off, `PROCESSOR_ISSUER_ENABLED:"false"`, placeholder project number `0…`. No secret appears in vars.
- `scripts/processor-issuer-keys.mjs` — owner tooling with three commands:
  - `generate` creates a key and refuses private output inside the repository;
  - `bundle` builds the issuer secret from at most two keys;
  - `jwks` builds a public-only JWKS from at most eight keys.

  It writes with exclusive-create (no overwrite), makes no network calls and never prints key material.

### Integration

- `apps/mcp-server/src/processor-issuer-client.ts` — `serviceBindingSubjectIssuer` calls the issuer over a service binding with manual redirects, a 4 KiB bound and the caller's abort signal. It sanity-checks the header and exact claims, the 300-second lifetime and freshness within ±30 s. Signature verification remains Google STS's job. `subjectAudienceFor` converts the STS `//iam…` form to the `https:` form (F4).
- `apps/mcp-server/src/processor-staging-client.ts` — `stagingProcessorClientWithIssuer` composes issuer, STS/IAM transport and distinct grant/channel keys. The existing `stagingProcessorClient` keeps its F9A signature; its new optional `responseKey` defaults to the grant key.
- `processor-broker-transport.ts` — `RemoteBrokeredJpegProcessor` verifies response MACs with an optional distinct channel key.
- `processor-shared-authority.ts` — optional `proofKeys` sign acknowledgements; they default to the grant keys (F9A-compatible).
- `processor-staging-keys.ts` — strict canonical base64 32-byte import. Grant and channel keys must differ. Exact staging authority origin validation rejects `aiwebc.in`, `www.aiwebc.in`, `*.workers.dev`, ports, paths, loopback and HTTP.
- `processor-authority-handler.ts` / `processor-authority-worker.ts` — the authority now requires `PROCESSOR_AUTHORITY_ORIGIN` and `PROCESSOR_CHANNEL_KEY`, and refuses requests arriving on any other origin (404). The entry module exports only the default handler.
- `apps/processor-gateway/gateway.ts` adds the `signatureRedacted` diagnostic counter (F2 evidence; still 401). `main.ts` mounts only `/var/run/secrets/processor-channel/key`.
- `infra/processor/cloud-run.gateway.yaml`: ingress `all`, `invoker-iam-disabled: 'false'`, channel-key volume only.
- `infra/processor/wrangler.authority.json`: single exact custom-domain route placeholder matching `PROCESSOR_AUTHORITY_ORIGIN`; disabled.
- `docs/M3_F9_STAGING_PROCESSOR_ACTIVATION_PREP.md` IAM, provider and ingress commands corrected and marked superseded by this runbook.

The main staging Worker template (`infra/cloudflare/wrangler.staging.json`) and the owner's private Wrangler files are **not** changed. The processor client is still not wired into any application route; no migration was added.

## 3. Key and trust model after F9B

| Key / credential | Holders | Purpose |
|---|---|---|
| Issuer ES256 private keys (≤ 2) | Issuer Worker secret `PROCESSOR_ISSUER_PRIVATE_KEYS` only | Sign 5-minute subject tokens |
| Issuer public JWKS (≤ 8) | Google WIF provider (uploaded) | Verify subject tokens |
| Grant HMAC key `PROCESSOR_GRANT_KEY` | Main staging Worker, authority Worker | Sign and verify processing grants |
| Channel HMAC key `PROCESSOR_CHANNEL_KEY` | Main staging Worker, authority Worker, Cloud Run gateway (Secret Manager) | Authority proofs and gateway response MACs |
| Google federated, STS and ID tokens | Memory only, per request | Reach Cloud Run as the invoker service account |

A compromised Cloud Run gateway can no longer forge a processing grant; this is tested. It can still return arbitrary output bytes, which remain `unaccepted` and `publishEligible:false`.

## 4. Security tests (synthetic; not cloud acceptance)

`tests/processor-issuer.test.ts` (10) and `tests/processor-identity-federation.test.ts` (4) cover:

- **Signing:** exact claim set and header; 300-second lifetime; unique `jti`; no private key material in responses.
- **Request shape:** method, URL, query, body, missing purpose header and proxy/browser headers are all refused; callers cannot alter claims.
- **Disabled state and misconfiguration (22 variants)** return 503 and the factory rejects them. Variants include: disabled or missing flag; production environment; HTTP, loopback or query issuer; `//`-form or foreign audience; wildcard or extra-segment subject; missing or invalid kid; missing or malformed secret; three keys; duplicate kid or duplicate key; missing `d`; HS256 alg; extra member; P-384 key; extra top-level field. A 31st request per minute returns 429.
- **Rotation:** an overlap JWKS accepts both kids; after the old kid is removed its tokens are rejected; tokens are rejected after expiry.
- **Forgery against an STS-equivalent verifier** (local simulation of Google's documented rules, not Google): altered `sub`, `alg:none`, HS256 signed with the public `x` coordinate, attacker key using the same kid, wrong subject (attribute condition), lifetime over 24 h, wrong `env`.
- **Client:** disabled issuer, wrong subject, issuer or audience project, stale clock, aborted signal, redirect, 500, oversize, wrong content type, malformed JWT, binding failure, and invalid expectations are all rejected.
- **End to end with Miniflare D1:** issuer → simulated STS (JWKS + condition) → IAM → Google-signed (synthetic RS256) gateway verification → split-key authority → single decode → unaccepted evidence. Then:
  - replaying the exact gateway request does not decode again;
  - a disabled issuer stops before STS;
  - an attribute-condition mismatch, a disabled authority and owner revocation during decode all fail closed with no additional evidence.
- **F6:** a grant signed with the channel key is rejected by the authority; an acknowledgement checked with only the grant key is rejected.
- **Authority:** shared, short, non-canonical or expired keys are rejected; production, `workers.dev`, port, path, loopback and HTTP origins are refused; requests on a `workers.dev` origin return 404; seven misconfiguration variants return 503.
- **workerd runtime:** the bundled issuer Worker runs in workerd behind a real service binding and its token verifies; a request carrying `cf-connecting-ip` is refused inside workerd; the authority Worker entry starts in workerd and fails closed.
- **Templates:** issuer route-less and disabled; authority single exact route matching its origin; Cloud Run `ingress: all`, IAM required, no `allUsers`, no grant-key mount; main staging template unchanged with egress and publishing false.
- **Key tooling:** private output inside the repository refused; overwrite refused; invalid kid and duplicate kid refused; JWKS contains no `d`; a bundled secret drives the issuer and its token verifies against the generated JWKS.

## 5. Verification results

Logs are in `work/m3-f9b/`. See Section 9 for the final full-run results.

| Command | Result |
|---|---|
| Focused F9B, first run | 11/12. One failure was my test matching `allUsers` inside a YAML comment; the assertion now ignores comments. |
| Processor suites (F9B + F9A + F7) | **35/35 PASS** |
| `npx tsc --noEmit`, first run | **FAIL**: `exactOptionalPropertyTypes` and a `Uint8Array<ArrayBuffer>` typing. Types fixed; rerun **PASS**. |
| workerd issuer test, first run | **FAIL**: workerd rejected the string named export `ISSUER_REQUEST_PURPOSE` from the Worker entry. Real defect; fixed by splitting handler and entry modules for both Workers. |
| Focused F9B after fixes | **14/14 PASS** |
| `wrangler deploy --dry-run` for issuer and authority templates (local bundle only) | **PASS**: 6.77 KiB and 13.36 KiB; vars disabled; no secrets |

## 6. Final Google Cloud and Cloudflare configuration checklist (owner execution; NOT EXECUTED)

Fixed staging values (owner may rename consistently):

```powershell
$projectId='aiwebc-processor-staging'; $region='asia-south1'
$projectNumber='<REQUIRED: gcloud projects describe $projectId --format="value(projectNumber)">'
$pool='webc-staging-pool'; $provider='cf-worker-issuer'
$subject='cf-worker:webc-agent-staging:media-processor'
$issuerUri='https://processor-issuer.webc-staging.aiwebc.in'   # identifier only; not served (uploaded JWKS)
$invoker='webc-processor-invoker'; $invokerEmail="$invoker@$projectId.iam.gserviceaccount.com"
$runtime='webc-processor-runtime'; $runtimeEmail="$runtime@$projectId.iam.gserviceaccount.com"
$service='webc-processor-staging'
$principal="principal://iam.googleapis.com/projects/$projectNumber/locations/global/workloadIdentityPools/$pool/subject/$subject"
$subjectAudience="https://iam.googleapis.com/projects/$projectNumber/locations/global/workloadIdentityPools/$pool/providers/$provider"
$keyDir='<REQUIRED: private folder OUTSIDE the repository, e.g. an encrypted user directory>'
```

Approve and execute each step separately. Record actor, time, resource and sanitized result in the handoff documents.

**A. Preconditions (no changes)**

1. [ ] D058 approved. F7 Linux decoder isolation evidence and an accepted decoder adapter exist; without them the gateway's readiness is false by design.
2. [ ] Confirm the budget alerts, the project number and that no Cloud Run service or IAM policy already grants `allUsers` or `allAuthenticatedUsers`. If the project is in an organization, consider the `iam.disableServiceAccountKeyCreation` policy.

**B. Issuer keys (local, owner machine)**

3. [ ] `node scripts/processor-issuer-keys.mjs generate --kid 2026-11-a --private-out "$keyDir\2026-11-a.private.json" --public-out "$keyDir\2026-11-a.public.json"`
4. [ ] `node scripts/processor-issuer-keys.mjs bundle --in "$keyDir\2026-11-a.private.json" --private-out "$keyDir\issuer-secret.json"`
5. [ ] `node scripts/processor-issuer-keys.mjs jwks --in "$keyDir\2026-11-a.private.json" --public-out "$keyDir\provider-jwks.json"`

**C. Google identity (each line separately approved)**

6. [ ] `gcloud iam workload-identity-pools create $pool --project $projectId --location global --display-name "WebC staging"`
7. [ ] `gcloud iam workload-identity-pools providers create-oidc $provider --project $projectId --location global --workload-identity-pool $pool --issuer-uri $issuerUri --jwk-json-path "$keyDir\provider-jwks.json" --attribute-mapping "google.subject=assertion.sub,attribute.env=assertion.env" --attribute-condition "assertion.sub == '$subject' && assertion.env == 'staging'"` (omit `--allowed-audiences` to keep the default `$subjectAudience`)
8. [ ] `gcloud iam service-accounts create $invoker --project $projectId --display-name "WebC processor invoker (staging)"` — no project roles, no keys. Record `uniqueId` (numeric) for `serviceAccountSubject`.
9. [ ] `gcloud iam service-accounts add-iam-policy-binding $invokerEmail --project $projectId --role roles/iam.serviceAccountOpenIdTokenCreator --member $principal`
10. [ ] Enable Data Access audit logs for `sts.googleapis.com` and `iamcredentials.googleapis.com` (review logging cost first).

**D. Secrets and runtime identity**

11. [ ] `gcloud iam service-accounts create $runtime --project $projectId` — no project roles.
12. [ ] Generate a fresh 32-byte **channel** key and a different 32-byte **grant** key on the owner machine, outside the repository. Never reuse Clerk, OAuth or Instagram secrets.
13. [ ] `gcloud secrets create webc-processor-channel --project $projectId --replication-policy user-managed --locations $region --data-file <raw 32-byte channel key file>`; then `gcloud secrets add-iam-policy-binding webc-processor-channel --project $projectId --role roles/secretmanager.secretAccessor --member "serviceAccount:$runtimeEmail"`. Repeat for the reviewed gateway config secret. The **grant key is not stored in Google**.

**E. Cloud Run (only after an accepted image digest exists)**

14. [ ] Deploy the reviewed `cloud-run.gateway.yaml` values, or `gcloud run deploy $service --project $projectId --region $region --image <approved@sha256> --service-account $runtimeEmail --no-allow-unauthenticated --ingress all --min-instances 0 --max-instances 1 --concurrency 1 --cpu 1 --memory 512Mi --timeout 10s --no-traffic`, with the channel and config secrets mounted at the template paths.
15. [ ] `gcloud run services add-iam-policy-binding $service --project $projectId --region $region --member "serviceAccount:$invokerEmail" --role roles/run.invoker`
16. [ ] `gcloud run services get-iam-policy $service --project $projectId --region $region`: exactly one `run.invoker` member; no public members.

**F. Cloudflare (owner config copies under the ignored `work/owner-config/`; never edit committed templates with real values)**

17. [ ] Issuer Worker: copy `infra/processor/wrangler.issuer.json`, set `PROCESSOR_ISSUER_URI=$issuerUri`, `PROCESSOR_ISSUER_AUDIENCE=$subjectAudience` and `PROCESSOR_ISSUER_ACTIVE_KID=2026-11-a`; keep `PROCESSOR_ISSUER_ENABLED=false`. Set the secret through stdin: `Get-Content "$keyDir\issuer-secret.json" -Raw | npx wrangler secret put PROCESSOR_ISSUER_PRIVATE_KEYS --config <owner copy>`. Deploy only with separate approval; confirm no route or `workers.dev`.
18. [ ] Authority Worker: approve hostname `processor-authority.webc-staging.aiwebc.in` (staging subdomain only; no production or Meta callback paths). Set the route and `PROCESSOR_AUTHORITY_ORIGIN`, the real staging D1 ID, secrets `PROCESSOR_GRANT_KEY` and `PROCESSOR_CHANNEL_KEY` (canonical base64 of 32 bytes, distinct), `PROCESSOR_GRANT_KEY_ID` and `PROCESSOR_GRANT_KEY_NOT_AFTER`. Keep `PROCESSOR_AUTHORITY_ENABLED=false`.
19. [ ] Main staging Worker: a separate reviewed code and config change is still required to add the `PROCESSOR_ISSUER` service binding and to compose `stagingProcessorClientWithIssuer` behind a disabled flag. **Not implemented in F9B; requires approval.**
20. [ ] Remote migrations 0023 and 0024 follow the existing F9 runbook procedure under separate approval.

**G. Acceptance (synthetic media only; record evidence)**

21. [ ] AC1–AC13 from the D058 report. These include:
    - STS negative cases;
    - ID-token-only impersonation (`generateAccessToken` denied);
    - Cloud Run front-end denials;
    - the F2 redaction check: read the gateway `signatureRedacted` counter and decide R3 explicitly;
    - authority route and replay checks;
    - revocation timings;
    - a rotation drill;
    - outage behavior;
    - log redaction;
    - F7 probes on the exact digest;
    - budget behavior;
    - independent F8 review.

### Rotation procedure (90 days or on incident)

1. `generate --kid 2026-02-b …`.
2. `jwks --in old.private.json --in new.private.json --public-out provider-jwks.json`, then `gcloud iam workload-identity-pools providers update-oidc $provider … --jwk-json-path provider-jwks.json`.
3. `bundle --in old --in new --private-out issuer-secret.json`, then update the Cloudflare secret and set `PROCESSOR_ISSUER_ACTIVE_KID` to the new kid.
4. After at least 10 minutes (twice the 300-second token lifetime), `jwks --in new …`, then `update-oidc`; then `bundle --in new …` and update the secret.
5. Destroy the old private key files.

**Emergency:** remove the compromised kid from the provider JWKS immediately, set `PROCESSOR_ISSUER_ENABLED=false`, and rotate.

## 7. Remaining blockers and risks

- **Independent QA (F8) has not been performed** on F7, F9A or F9B. Developer tests are not acceptance.
- No real Google STS, IAM, Cloud Run or Cloudflare deployment was exercised; the STS behavior shown is a local simulation of documented rules.
- F2 is unresolved until canary evidence exists. If Cloud Run redacts the signature, the gateway fails closed and the owner must choose a recorded fallback.
- The main staging Worker composition (step 19) is not implemented.
- The F7 Linux decoder isolation, accepted decoder adapter and image digest are absent; gateway readiness stays false.
- The all-writer quiescence barrier remains unresolved; raw quota stays held.
- A compromised main staging Worker can still request tokens and sign grants, the same blast radius as before. Cloudflare account security (MFA, minimal members) protects the issuer secret.
- The per-isolate issuer rate limit is not global; Google audit logs are the authoritative record.
- Media egress, live publishing, the first Instagram photo and M4 remain **NO-GO**.

## 8. Rollback

All changes are local and uncommitted. To revert:

1. Restore the modified tracked files from `d5b3576`.
2. Delete the new files:
   - `processor-issuer*.ts`
   - `processor-staging-keys.ts`
   - `processor-authority-handler.ts`
   - `wrangler.issuer.json`
   - `processor-issuer-keys.mjs`
   - the two new tests and the helper fixture
   - this report

No data or remote state is affected.

## 9. Final verification (2026-11-02)

| Command | Result |
|---|---|
| `npm run check` | **PASS**, exit 0: boundaries, typecheck, **391/391 tests** (377 previous + 14 F9B), 0 failed/skipped/cancelled, Worker and Vite builds |
| `node scripts/ui-test.mjs` | **26/26 PASS** |
| `node scripts/local-studio-test.mjs` | **13/13 PASS** (real local Worker/D1/R2; zero outbound provider requests) |
| `node scripts/smoke-synthetic.mjs` | **PASS** |
| `npm run staging:prepare` | **PASS** dry-run; `INSTAGRAM_MEDIA_EGRESS_ENABLED` and `INSTAGRAM_PUBLISHING_ENABLED` remain `"false"` |
| `node scripts/processor-staging-preflight.mjs` / `node --test tests/processor-staging-preflight.test.mjs` | **PASS** / **5/5 PASS** |
| `git diff --check` | **PASS** (line-ending notices only) |

No stray key files were left by the tests; private-output refusal was verified. Logs: `work/m3-f9b/`.
