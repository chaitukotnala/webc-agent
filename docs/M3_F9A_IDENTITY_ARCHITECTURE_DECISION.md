# M3-F9A-IDP — Cloudflare-to-Google Workload Identity Architecture Decision

Checkpoint **F9A-IDP-01**, 2026-11-02 (Asia/Calcutta), GitHub Copilot. Branch `m3-ai-content-studio`, HEAD `d5b3576` (owner commit "feat: M3-F9A Cloud processor integration (QA pending)", in sync with origin).
**Status: PROPOSED — requires owner approval.** This is a review-only architecture decision. No code, template, IAM, billing, secret, deployment, migration or Git change was made. Instagram media egress and publishing remain disabled.

Inputs reviewed: F6, F7 and F9A reports; the F9 preparation runbook; `processor-cloud-auth.ts`, `processor-staging-client.ts`, `processor-shared-authority.ts`, `processor-authority-worker.ts`, `apps/processor-gateway/*`, `infra/processor/*`; decisions D054–D057. Official documentation verified 2026-11-02 is listed in [Sources](#sources).

## 1. Decision summary

**Recommended: Option A — a dedicated, route-less Cloudflare issuer Worker signs short-lived ES256 subject tokens. Its public JWKS is uploaded directly to a Google Workload Identity Federation (WIF) OIDC provider. One exact federated subject may obtain only ID tokens for one invoker service account. That account may invoke only the one Cloud Run service.**

Cloudflare does **not** provide a platform-signed workload identity token for Workers; no official Cloudflare documentation describes one. AIWebC must therefore operate its own issuer. Option A does this with the smallest public surface:

- no public OIDC discovery endpoint;
- no Google service-account key;
- no third-party identity provider;
- one private signing key, held by one Worker that has no public route.

Cloudflare Containers **would materially simplify the architecture and would not weaken security**; on several points it is stronger (Section 10). It is not selected now because it requires Workers Paid, does not pin execution to the owner's chosen Mumbai region, and replaces the approved D054–D057 hosting path. It would need a fresh architecture approval and fresh isolation acceptance. Re-evaluate it if the owner moves to Workers Paid for another reason or does not need `asia-south1` placement.

### Findings that change the existing F9A plan (all require owner-approved follow-up)

| # | Finding | Evidence | Required change |
|---|---|---|---|
| F1 | `cloud-run.gateway.yaml` sets `run.googleapis.com/ingress: internal`. Internal ingress rejects requests from the internet, including Cloudflare Workers. | Cloud Run ingress documentation | Use ingress `all` with IAM required (`invoker-iam-disabled: false`). The alternative is an external Application Load Balancer, which has a fixed monthly cost (Section 9). |
| F2 | Cloud Run documents removing the token signature for `X-Serverless-Authorization`, and redacting signatures (`SIGNATURE_REMOVED_BY_GOOGLE`) for gcloud-generated user tokens on private services. Behavior for service-account ID tokens in `Authorization` is not documented. The gateway re-verifies the signature locally. | Cloud Run service-to-service and troubleshooting pages | Canary acceptance test AC4. If the signature is redacted, the gateway's local JWT check fails closed (availability, not security). The owner must then choose a fallback explicitly (Section 7, R3). |
| F3 | The F9 preparation runbook grants `roles/iam.workloadIdentityUser`, which includes **both** `getAccessToken` and `getOpenIdToken`. The design needs only ID tokens. | IAM service-account roles page | Grant `roles/iam.serviceAccountOpenIdTokenCreator` (contains only `iam.serviceAccounts.getOpenIdToken`) to the exact federated principal. Use the broader role only if acceptance testing proves it is required. |
| F4 | The subject token's `aud` must be `https://iam.googleapis.com/projects/NUMBER/locations/global/workloadIdentityPools/POOL/providers/PROVIDER`. The STS request `audience` parameter uses the `//iam.googleapis.com/...` form, which existing code already validates. | WIF OIDC token requirements | The issuer must emit the `https:` form; the transport keeps the `//` form. Mixing them causes rejection. |
| F5 | Cloud Run calls the D1 authority Worker over HTTPS, but `wrangler.authority.json` has `workers_dev:false` and no route. | Repository template | Needs an owner-approved staging hostname. It must not be a production hostname, route or rule. |
| F6 | One symmetric grant HMAC key is held by the main Worker, the authority Worker and the Cloud Run gateway (imported with `sign`+`verify`). A compromised gateway could forge grants. Forged grants work only for jobs that already have a live D1 lease and the exact owner and source hash. | `apps/processor-gateway/main.ts`, `processor-shared-authority.ts` | Accept as a staging residual risk, or schedule a key split (separate response key or asymmetric grants) before production. No change in F9A-IDP. |

## 2. Options compared

| Option | Description | Security | Operations and cost | Verdict |
|---|---|---|---|---|
| **A. Dedicated issuer Worker + uploaded JWKS** | Route-less Worker holds an ES256 private key and signs fixed-claim tokens with a 5-minute lifetime. Public JWK uploaded with `--jwk-json-path` (up to 8 keys). | Private key is the root credential; it is reachable only through a service binding. No public discovery surface. Every exchange is logged in Google audit logs. | Free-plan compatible; owner-run JWKS rotation via gcloud | **Recommended** |
| B. Issuer Worker + public OIDC discovery | Same key, but serves `/.well-known/openid-configuration` and a JWKS on a public route | Adds a public endpoint and DNS dependency; rotation is picked up automatically | Needs an approved hostname; small availability dependency | Acceptable fallback if uploaded-JWKS management is unworkable |
| C. Third-party IdP machine credentials (Auth0, Okta, etc.) | Worker stores a client secret and obtains a JWT from the vendor | Static client secret remains in the Worker; adds a vendor trust root and outage path. Clerk must not be reused: user identity ≠ workload identity. | Possible vendor cost and a second admin console | Rejected |
| D. Google service-account JSON key in a Worker secret | Worker signs Google JWT assertions directly | Long-lived Google credential with broad blast radius. Forbidden by D055 and staging-prep `staticServiceAccountKeys:false`. | Simplest | **Rejected** |
| E. Cloudflare Access / Cloudflare One OIDC | Uses Access JWTs or Access-for-SaaS | User-oriented. No documented Worker-runtime workload token; service tokens are static ID+secret pairs. | n/a | Rejected — not a workload identity |
| F. Cloudflare Containers | Decoder container behind a Durable Object; no cross-cloud identity | Removes bearer tokens and public processor/authority endpoints. Firecracker microVM per instance; `enableInternet=false` egress denial. | Workers Paid ($5/month baseline); location not pinned; hosting rework | Strong alternative (Section 10) |

## 3. Recommended architecture and trust boundaries

```mermaid
flowchart LR
  subgraph CF["Cloudflare account (staging)"]
    App["webc-agent-staging Worker\n(RawMediaProcessing, grant HMAC key)"]
    Iss["webc-processor-issuer-staging Worker\nNO routes / workers_dev=false\nES256 private key (secret)"]
    Auth["webc-processor-authority-staging Worker\nHTTPS staging route\nD1 binding, grant HMAC key"]
    D1[("Staging D1\njobs, leases, replay claims")]
    R2[("Private R2")]
    App -- "service binding only" --> Iss
    App --> D1
    App --> R2
    Auth --> D1
  end
  subgraph G["Google Cloud project aiwebc-processor-staging (asia-south1)"]
    STS["Security Token Service\n(WIF pool/provider, uploaded JWKS,\nexact sub+env condition)"]
    IAMC["IAM Credentials\ngenerateIdToken"]
    Inv["SA webc-processor-invoker\n(no keys, no project roles)"]
    Run["Cloud Run webc-processor-staging\ningress=all, IAM required\nmax 1 instance, concurrency 1"]
    GW["Gateway + broker\n(runtime SA: secret access only)"]
    Dec["Decoder sandbox\n(no credentials, no network)"]
    Run --> GW --> Dec
  end
  App -- "1. subject JWT (5 min)" --> STS
  App -- "2. federated token" --> IAMC
  IAMC -. impersonates .-> Inv
  App -- "3. Google ID token + signed grant + bytes" --> Run
  GW -- "4. consume / recheck (HMAC grant + challenge)" --> Auth
```

Trust boundaries (each crossing re-authenticates):

1. **Main Worker → issuer Worker.** Service binding only; the issuer has no public route. The issuer accepts no caller-supplied claims, so the main Worker cannot choose `sub`, `aud`, lifetime or `kid`. The main Worker can request tokens but can never read the private key.
2. **Cloudflare → Google STS.** Google verifies the ES256 signature against the uploaded JWKS, the default provider audience, `exp`/`iat`, and the attribute condition on exact `sub` and `env`.
3. **Federated principal → invoker service account.** IAM allows only `getOpenIdToken`, for the exact `principal://…/subject/<SUB>`, on one service account.
4. **Internet → Cloud Run.** The Cloud Run front end requires a Google ID token with the service URL as audience, and `roles/run.invoker` on that service. The gateway then re-checks issuer, audience, numeric subject and email (AC4).
5. **Gateway → D1 authority (internet, HTTPS).** HMAC-signed grant, single-use D1 nonce, live job/lease/owner/source-hash check, and a challenge-bound HMAC proof. This happens before decoding and is rechecked after.
6. **Broker → decoder.** Bytes only: no credentials, no network, a separate process or sandbox (F7 Linux acceptance is still outstanding).

Google ID tokens prove **which caller** is invoking. They never authorize **which tenant's media** may be processed; that remains the D1 authority's job.

## 4. Runtime authentication sequence

1. `RawMediaProcessing.process` claims a D1 lease for an owner-authorized job (existing F6/F7).
2. `stagingProcessorClient` → `CloudRunProcessorTransport` calls the injected `SubjectTokenIssuer`, which wraps `env.PROCESSOR_ISSUER.fetch(...)` with no claim input. **This adapter is not yet implemented.**
3. The issuer Worker returns a compact JWS with:
   - header `{alg:"ES256", kid:"<current-kid>", typ:"JWT"}`;
   - `iss` = the fixed HTTPS issuer identifier;
   - `sub` = `cf-worker:webc-agent-staging:media-processor`;
   - `aud` = the `https://iam.googleapis.com/projects/NUMBER/.../providers/PROVIDER` form;
   - `env:"staging"`, `iat=now`, `exp=now+300`, random `jti`.

   It keeps no log of the token.
4. `POST https://sts.googleapis.com/v1/token` (already implemented) returns a federated access token. The response is bounded, redirects are manual, and `expires_in` must be 30–3600 seconds.
5. `POST https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/<invoker>:generateIdToken` with `audience=https://<service>.a.run.app` and `includeEmail=true` (already implemented). The claims are sanity-checked.
6. `POST https://<service>.a.run.app/v1/jpeg/normalize` with `Authorization: Bearer <ID token>`, the signed grant headers and at most 2,000,000 bytes, within a 10-second deadline.
7. The Cloud Run front end verifies the token and `run.invoker`. The gateway re-verifies the token (subject to F2), checks body bounds, and enforces single-flight.
8. The broker calls the authority `/v1/consume`: the D1 nonce is claimed atomically and job/lease/owner/source-hash/key checks pass, or the request fails closed before any decode.
9. The isolated decoder runs, then the broker calls the authority `/v1/recheck`. On cancellation or revocation the output is withheld.
10. The gateway returns the output with a response MAC. The main Worker verifies it and stores an `unaccepted`, `publishEligible:false` derivative.

Tokens exist only in memory. They are never logged, persisted in D1 or R2, or exposed to the browser or the model.

## 5. Exact Google Cloud IAM requirements

Project `aiwebc-processor-staging`, region `asia-south1`. Bracketed values are owner-chosen. **None of these commands were run; each needs separate owner approval.**

| Resource | Exact configuration |
|---|---|
| Workload identity pool | `[webc-staging-pool]`, global, staging only |
| OIDC provider | `[cf-worker-issuer]`<br>`--issuer-uri=https://[issuer-id].webc-staging.aiwebc.in` (AIWebC-owned identifier; with an uploaded JWKS it is an identifier, not a fetched endpoint — confirm when creating)<br>`--jwk-json-path=<public JWKS only>`<br>default allowed audience (omit `--allowed-audiences`)<br>`--attribute-mapping=google.subject=assertion.sub,attribute.env=assertion.env`<br>`--attribute-condition="assertion.sub=='cf-worker:webc-agent-staging:media-processor' && assertion.env=='staging'"` |
| Invoker service account | `webc-processor-invoker@aiwebc-processor-staging.iam.gserviceaccount.com`. No project-level roles, no keys. Record the numeric unique ID for `serviceAccountSubject`. |
| Impersonation binding (on that service account only) | role `roles/iam.serviceAccountOpenIdTokenCreator`; member `principal://iam.googleapis.com/projects/[PROJECT_NUMBER]/locations/global/workloadIdentityPools/[webc-staging-pool]/subject/cf-worker:webc-agent-staging:media-processor` |
| Cloud Run invoker binding (on the service only) | role `roles/run.invoker`; member `serviceAccount:webc-processor-invoker@…` |
| Cloud Run runtime service account | `webc-processor-runtime@…`: `roles/secretmanager.secretAccessor` on exactly the gateway config secret and the grant-key secret. Nothing else; it is never an invoker. |
| Cloud Run service | `webc-processor-staging`:<br>ingress **`all`**, `invoker-iam-disabled: false`<br>default `run.app` URL retained (code requires it); no domain mapping<br>min 0 / max 1 instances, concurrency 1, 10 s timeout<br>immutable image digest; gen2 |
| Prohibited | `allUsers`, `allAuthenticatedUsers`, `principalSet://` covering the whole pool, project-wide Editor/Owner/Token Creator, service-account key creation |
| Recommended guards | Org policy `iam.disableServiceAccountKeyCreation`, if the project is in an organization. Data Access audit logs for STS and IAM Credentials. Budget alerts (owner reports these are already configured). |

## 6. Exact Cloudflare requirements

| Component | Requirement |
|---|---|
| **New** `webc-processor-issuer-staging` Worker | No routes, no custom domain, `workers_dev:false`, `preview_urls:false`.<br>Secret `PROCESSOR_ISSUER_PRIVATE_JWK` (ES256, imported non-extractable).<br>Non-secret vars: `ISSUER`, `KID`, `SUBJECT`, `AUDIENCE`, `ENV=staging`, `ENABLED=false`.<br>Accepts only a fixed internal request from the binding; returns 503 when disabled.<br>No logging of tokens; observability off or redacted. |
| Main `webc-agent-staging` Worker | Service binding `PROCESSOR_ISSUER` → issuer Worker.<br>Non-secret vars: `providerAudience` (`//` form), invoker email, numeric subject, service origin.<br>Existing grant key secret.<br>Processor composition stays disabled until activation approval. |
| `webc-processor-authority-staging` Worker | Requires an **owner-approved staging HTTPS route** (F5) under the staging subdomain; never production hostnames or Meta callback paths.<br>D1 binding to the staging database only; grant-key secret; `PROCESSOR_AUTHORITY_ENABLED=false` until approved.<br>Optional Free-plan rate-limiting rule scoped to that hostname only. |
| Plan | Option A works on Workers Free. ES256 signing and JSON handling are well under 10 ms CPU, and network waiting is not CPU time. Measure the subrequest count per processing request (limit 50 on Free). |
| Not required | Cloudflare Access, Zero Trust, public OIDC discovery, R2 public access, Cron |

## 7. Security risks and mitigations

| ID | Risk | Mitigation | Residual risk |
|---|---|---|---|
| R1 | Issuer private key theft lets an attacker mint subject tokens and reach Cloud Run | Key only in the route-less issuer Worker. Generated offline by the owner and entered through stdin (`wrangler secret put`), never in files, argv or history. Rotate every 90 days or on incident. Revoke instantly by removing the `kid` from the WIF JWKS. | Anyone with Cloudflare account deploy rights could read or replace it. Protect the account with MFA and minimal members. Reaching Cloud Run alone still cannot process media without a valid grant and a live D1 job (R6). |
| R2 | Main Worker compromise lets an attacker request tokens through the binding | Issuer has fixed claims, a 5-minute lifetime and optional per-isolate rate limiting. Google audit logs record every exchange. | Same blast radius as the existing grant HMAC key in the main Worker; no escalation beyond it. |
| R3 | Cloud Run redacts the ID-token signature, so gateway verification always fails | AC4 canary. If redacted, the owner must choose one of: (a) rely on Cloud Run IAM as the authenticator and keep the gateway's claim checks without signature verification; or (b) revert the gateway expectation explicitly. Either needs a recorded decision; no silent weakening. | Availability only; the system fails closed. |
| R4 | Captured Google ID token (valid up to 1 hour) or federated token is replayed | Both reach only the gateway. Processing still requires a fresh HMAC grant whose nonce is consumed atomically in D1, plus a live lease, owner and source hash. | Wasted Cloud Run invocations, bounded by max 1 instance and concurrency 1. |
| R5 | Over-broad federation (pool-wide `principalSet`, missing condition) | Exact `sub`+`env` attribute condition, single-subject `principal://` binding, default provider audience | None if acceptance tests AC1 and AC2 pass |
| R6 | Shared grant HMAC key across three components (F6) | D1 authority enforces job/lease/owner/source-hash; nonce is single-use | Gateway compromise can forge grants for in-flight jobs only. Split keys before production. |
| R7 | Public `run.app` endpoint draws scans and cost | IAM rejects unauthenticated requests at the front end (not billed as container time). Max 1 instance and budget alerts. | Front-end request noise only |
| R8 | Data residency: customer photos cross to Google `asia-south1` | TLS end to end; private R2 source; derivative returned directly; no Google-side persistence. Gateway has no storage writes. | Owner privacy notice and retention decision required before real customers |
| R9 | Clock skew or long cold starts cause spurious expiry | Subject token 300 s; Google ID token validated at 0 s skew; 10-second transport deadline; leases and bounded retries | Measure cold start in canary (AC9) |
| R10 | Issuer key rotation mistakes cause an outage | Overlapping JWKS (old + new `kid`); documented drill (AC8) | Brief fail-closed processing outage |

### Outage, revocation and replay behavior

- **Outage.** Failure of the issuer Worker, STS, IAM Credentials, Cloud Run, the authority or D1 fails closed with no decode. The F7 lease and three-attempt bounds govern retries; existing tests cover consumed-nonce non-refund.
- **Revocation, fastest first:**
  1. issuer `ENABLED=false`, or authority `PROCESSOR_AUTHORITY_ENABLED=false` (stops all processing);
  2. remove the `kid` from the WIF JWKS (stops new exchanges);
  3. disable the provider or pool;
  4. remove `run.invoker` (stops requests that present existing ID tokens);
  5. scale Cloud Run to 0 or delete the service.

  IAM changes propagate within minutes; measure in AC7. Issued Google ID tokens cannot be revoked individually, which is why the invoker binding and the authority kill switches matter.
- **Replay.** WIF does not enforce `jti` single use, so the subject-token lifetime is kept to 300 s. Application-level replay protection remains the D1 nonce (already tested in F9A).

## 8. Secrets and ownership

| Secret | Holder(s) | Owner action | Rotation |
|---|---|---|---|
| `PROCESSOR_ISSUER_PRIVATE_JWK` (ES256 P-256) | Issuer Worker secret only | Generate offline on a trusted machine and enter via stdin. Upload only the **public** JWK to WIF. Destroy local copies. | 90 days; on incident remove the `kid` immediately |
| `STAGING_PROCESSOR_GRANT_KEY` (32 random bytes; existing F7 design) | Main Worker, authority Worker, Cloud Run gateway (Secret Manager) | Generate fresh for staging; never reuse Clerk or OAuth secrets | Overlapping `keyId` window per F7 |
| Gateway config JSON (non-secret, mounted from Secret Manager for immutability) | Cloud Run | Reviewed values only | Per deploy |
| Google STS, federated and ID tokens | In memory, per request | None (ephemeral) | ≤ 1 hour, automatic |
| **Not used** | Google service-account JSON keys, third-party client secrets, Cloudflare API tokens in runtime | — | — |

Non-secret identifiers live in vars or config: issuer identifier, `kid`, subject, provider audience, invoker email and numeric ID, service URL, project number.

## 9. Cost and operational tradeoffs

Estimates are USD and must be confirmed on the current pricing pages; free-tier eligibility for this billing account was not inspected.

| Item | Option A (recommended) | Option F (Containers) |
|---|---|---|
| Base plan | Workers Free remains sufficient | Workers Paid **$5/month** (official Containers pricing) |
| Compute | Cloud Run request-based; ~$0 at staging volume within allowances (F6 estimate; confirm `asia-south1` tier) | Included 25 GiB-hours, 375 vCPU-minutes and 200 GB-hours of disk per month; then per-second rates |
| Identity | STS and IAM Credentials: no separately listed charge known (verify); the issuer Worker is a Free-plan request | None |
| Secrets | Secret Manager: two active versions, a few cents per month (verify) | Worker secrets, no charge |
| Network | Cloud Run egress for derivatives (≈0.5 MB/image); ingress free | Container egress included up to 500 GB per month in "everywhere else" regions |
| Optional private ingress | External Application Load Balancer plus Cloud Armor: fixed forwarding-rule charge (roughly $18+/month, verify). **Not recommended for staging.** | Not applicable: no public endpoint |
| Maintenance | Two consoles; JWKS rotation via gcloud; IAM drift review; audit-log review; cross-cloud debugging | One console; Wrangler deploys; image rollouts; isolation acceptance on Cloudflare |

## 10. Cloudflare Containers assessment (question 9)

**Material simplification: yes.** The Worker or Durable Object would call the container through a binding. Authorization, D1 nonce consumption and recheck would run in the Worker with the existing `ProcessorAuthorization` and D1 replay store. The container would receive bytes only. This removes:

- the issuer key and WIF provider;
- STS and IAM calls;
- the public `run.app` endpoint;
- the public authority route (F5);
- the cross-cloud grant-key copy (F6);
- the signature-redaction question (F2).

**Security: not weaker, and on balance stronger.** Official documentation states:

- each container instance runs in its own Firecracker microVM with its own kernel;
- requests reach a container only through a Worker and Durable Object, with no public ingress;
- `enableInternet=false` plus allow-lists provide deny-by-default egress.

The F7 decoder requirements (bounded resources, no credentials, termination and reaping, executed probes) still need acceptance on that platform.

**Why it is not the recommendation today:**

1. Requires Workers Paid, which is a billing change.
2. Container placement is not pinned. Instances may start in any location with a prefetched image, which conflicts with the owner's `asia-south1` planning choice if residency matters.
3. Replaces the approved Cloud Run hosting composition (D054–D057), so it needs a new architecture proposal and approval.
4. Image build is still required, though Docker is not needed at deploy time if a registry image is used (official deploy guide). Local Docker remains unavailable here.

**Switch criterion:** if the owner accepts Workers Paid and unpinned placement, prefer Containers; most of Sections 5–8 would then be retired.

## 11. Owner configuration checklist (do not execute without per-action approval)

1. [ ] Approve this decision (Option A), or select Containers (Option F) for a new proposal.
2. [ ] Approve the template corrections: ingress `all` (F1) and the `serviceAccountOpenIdTokenCreator` binding (F3).
3. [ ] Approve implementation of the issuer Worker and the `SubjectTokenIssuer` service-binding adapter, with tests (not yet implemented).
4. [ ] Approve a staging hostname for the authority Worker route (F5); confirm it does not touch production DNS or Meta callbacks.
5. [ ] Record the project number; create the pool, provider (uploaded JWKS, condition) and invoker service account; record its numeric ID.
6. [ ] Generate the issuer ES256 key offline; upload the public JWK; set the issuer secret through stdin.
7. [ ] Create the runtime service account and Secret Manager secrets; grant per-secret accessor only.
8. [ ] Build the reviewed gateway image; record its digest. The decoder adapter and Linux isolation (F7) remain required.
9. [ ] Deploy Cloud Run with `--no-traffic`, then bind `run.invoker`. Keep the authority and processor composition disabled.
10. [ ] Run acceptance tests AC1–AC13 with synthetic media only, then record results in the handoff documents.
11. [ ] Schedule independent F8 review before any activation.

## 12. Blockers and explicit acceptance criteria

**Blockers:**

- owner approval of this decision;
- issuer Worker and adapter implementation;
- template corrections (F1, F3) and the authority route (F5);
- accepted decoder adapter and F7 Linux isolation evidence;
- F8 independent QA;
- every cloud action needs its own approval.

Media egress, live publishing, the first Instagram photo and M4 remain **NO-GO**.

**Acceptance criteria. All must pass with observed evidence; synthetic local tests alone are insufficient.**

| ID | Criterion |
|---|---|
| AC1 | STS rejects tokens with wrong `sub`, wrong `env`, wrong `aud` (including the `//` form in the token), unknown `kid`, expired or future `iat`, `alg:none` or HS256, and an `exp−iat` beyond policy. No federated token is issued. |
| AC2 | `generateIdToken` succeeds only for the exact principal and invoker service account. `generateAccessToken` is denied. Another subject is denied. |
| AC3 | Cloud Run returns 401/403 at the front end for no token, an access token, a token for another audience, and a token from another service account. Only the invoker reaches the gateway. |
| AC4 | Signature-redaction behavior observed and documented. Gateway identity verification outcome recorded, with the owner's decision if R3 applies. |
| AC5 | Authority route reachable over HTTPS from Cloud Run. Forged, redirected or replayed proofs rejected (repeats the existing local F9A tests against deployed components). |
| AC6 | Reusing a captured ID token or grant cannot cause a second decode; the D1 nonce is rejected in the deployed staging database. |
| AC7 | Revocation timings measured for each kill switch in Section 7. |
| AC8 | Rotation drill: add a new `kid`, switch the issuer, remove the old `kid`; old-key tokens rejected afterwards. |
| AC9 | Each dependency outage (issuer, STS, IAM, Cloud Run, authority, D1) fails closed with no decode and bounded retries. Cold-start time measured against the 10-second deadline. |
| AC10 | No tokens, keys, grants or image bytes appear in Workers logs, Cloud Logging or audit-log payloads. |
| AC11 | F7 decoder isolation probes pass on the exact deployed image digest. |
| AC12 | Budget alerts fire on a test threshold; max instances is 1; no `allUsers` or `allAuthenticatedUsers` in any policy. |
| AC13 | Independent F8 security review accepts the deployed configuration. |

## Sources

Retrieved 2026-11-02:

- Google Cloud, [Workload Identity Federation with other identity providers](https://docs.cloud.google.com/iam/docs/workload-identity-federation-with-other-providers): RS256 or ES256; default `https://iam.googleapis.com/...` audience; `exp−iat` ≤ 24 h; `--jwk-json-path` upload of at most 8 keys when metadata is not public.
- Google Cloud, [Cloud Run ingress](https://docs.cloud.google.com/run/docs/securing/ingress): `internal` blocks internet sources; `all` permits them, with IAM still applied.
- Google Cloud, [Cloud Run service-to-service authentication](https://docs.cloud.google.com/run/docs/authenticating/service-to-service): WIF from outside Google, `generateIdToken`, the `X-Serverless-Authorization` signature-removal note.
- Google Cloud, [Cloud Run troubleshooting](https://docs.cloud.google.com/run/docs/troubleshooting): `SIGNATURE_REMOVED_BY_GOOGLE` for gcloud-generated user tokens.
- Google Cloud, [Service account roles](https://docs.cloud.google.com/iam/docs/service-account-permissions): `workloadIdentityUser` includes `getAccessToken` and `getOpenIdToken`; `serviceAccountOpenIdTokenCreator` includes only `getOpenIdToken`. A web-search summary claiming otherwise was contradicted by this official page.
- Cloudflare, [Containers lifecycle](https://developers.cloudflare.com/containers/concepts/architecture/) (Firecracker microVM per instance; placement not guaranteed), [outbound traffic](https://developers.cloudflare.com/containers/configuration/outbound-traffic/) (`enableInternet=false`), [limits](https://developers.cloudflare.com/containers/platform/limits/), [pricing](https://developers.cloudflare.com/containers/platform/pricing/) (Workers Paid $5), [deploy](https://developers.cloudflare.com/containers/guides/deploy/) (registry images need no local Docker).
- Cloudflare, [Workers limits](https://developers.cloudflare.com/workers/platform/limits/): Free plan 10 ms CPU, 50 subrequests.
- No official Cloudflare documentation of a platform-signed Workers workload identity token was found. A community thread requesting one is not treated as authoritative.

## F9B implementation status (2026-11-02)

Local implementation of this design is in [M3_F9B_STAGING_IDENTITY_RUNBOOK.md](M3_F9B_STAGING_IDENTITY_RUNBOOK.md) (D059). F1 template corrected; F2 instrumented (still fails closed, owner decision after canary); F3 runbook corrected; F4 enforced in code; F5 exact-origin authority template; F6 resolved for Cloud Run by separate grant and channel keys. Cloud acceptance AC1�AC13 and independent F8 QA remain outstanding.

