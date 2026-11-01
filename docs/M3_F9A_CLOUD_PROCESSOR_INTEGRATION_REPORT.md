# M3-F9A Cloud Processor Integration — Local Completion Report

Checkpoint **F9A-LOCAL-02**, 2026-11-02 (Asia/Calcutta), GitHub Copilot.
Branch `m3-ai-content-studio`; HEAD `e827654` (`feat: M3-F7 processor security and F9 staging preparation (QA pending)`).
The implementation and report are uncommitted. No deployment, remote migration, cloud resource creation, billing, secret installation, commit, push, media egress or Instagram publishing occurred.

## Result

**Local F9A integration: DONE (developer verification). Cloud activation: BLOCKED.**

F9A connects the existing processor broker to an explicit Cloud Run HTTP gateway and a separate Cloudflare D1 authorization/replay authority. The new path remains opt-in by dependency injection and is not wired into the main Worker route. The Cloud Run config example is disabled, the authority template is disabled, and the reviewed decoder adapter is absent. `trusted` media acceptance is not conferred by this integration; outputs remain `assurance: 'unaccepted'` and `publishEligible: false`.

## Implemented path

1. `stagingProcessorClient` composes `CloudRunProcessorTransport` with the existing signed `RemoteBrokeredJpegProcessor`. It is an explicit server-side factory, not a feature flag or application route.
2. The caller's `SubjectTokenIssuer` is injected. The transport exchanges its subject token with fixed Google STS and requests an ID token through Google IAM Credentials. Redirects are manual, requests/responses are bounded and deadline-limited, and returned claims are sanity-checked. No static Google service-account key or anonymous fallback is present.
3. `processorHttpServer` exposes the Node HTTP gateway. The gateway requires a Google-signed Bearer ID token before readiness checks or request-body consumption; it checks issuer, audience, numeric service-account subject, email, verified email and token times against configured expected values.
4. The gateway accepts only the fixed JPEG normalization endpoint, limits body/response bytes, serializes work to one in-flight request, and forwards only to the fixed private broker binding URL. It rejects browser-origin/cookie requests and the untrusted serverless-authorization header. It has request deadlines, an enable/ready gate and shutdown state.
5. The broker consumes signed authorization against the D1-backed shared authority **before** decoding. After decode it rechecks the current job, lease, owner membership, source hash, key validity and durable nonce claim before returning output. Cancellation and revocation during decode prevent success.
6. `sharedProcessorAuthority` is a dedicated Worker entrypoint. It uses tenant-scoped D1 state and a unique durable replay claim, and requires staging environment, an explicit enable flag, D1 and a valid grant-key configuration. It is not added to the application API.

## Changed implementation and tests

| File(s) | Change |
|---|---|
| `apps/mcp-server/src/processor-authorization.ts` | Split validation from replay consumption and add post-decode authorization recheck |
| `apps/mcp-server/src/processor-broker.ts` | Recheck authority and cancellation after decoder return |
| `apps/mcp-server/src/processor-authority-worker.ts` | Dedicated fail-closed D1 authority Worker entrypoint |
| `apps/mcp-server/src/processor-shared-authority.ts` | HTTP consume/recheck RPC and remote authority client with challenge-bound HMAC acknowledgement |
| `apps/mcp-server/src/processor-http-utils.ts` | Shared body-size and deadline helpers |
| `apps/mcp-server/src/processor-staging-client.ts` | Explicit staging processor client composition |
| `apps/processor-gateway/*.ts` | Google identity verification, configuration, bounded gateway and Node HTTP server |
| `infra/processor/Dockerfile.gateway`, `cloud-run.gateway.yaml`, `gateway-config.example.json`, `wrangler.authority.json` | Inert Cloud Run/authority templates; all owner-supplied values remain placeholders |
| `scripts/build-processor-gateway.mjs` | Local-only gateway bundle preparation; rejects command-line arguments and does not deploy |
| `apps/mcp-server/package.json`, `package-lock.json` | Add pinned runtime `jose` 6.2.13 for Google JWT signature verification |
| `tests/processor-gateway.test.ts`, `tests/processor-authority.test.ts` | Seven F9A regressions covering identity failures, JWKS bounds/cache/outage, listener readiness/shutdown, replay races/restart/rotation, forged responses/redirects, inactive config, full synthetic transport, and revocation during decode |

No schema change was introduced by F9A. This implementation uses the existing F7 migrations and replay model.

## Verification actually run

Logs are in `work/m3-f9a/`.

| Command | Result |
|---|---|
| `node --experimental-strip-types --test tests/processor-gateway.test.ts tests/processor-authority.test.ts` | **7/7 PASS**, 0 failures/skips/cancellations |
| `npm run check` | **PASS**, exit 0: boundaries, typecheck, **377/377 tests**, 0 failures/skips/cancellations, Worker and Vite builds |
| `node scripts/ui-test.mjs` | **26/26 PASS**, exit 0 |
| `node scripts/local-studio-test.mjs` | **13/13 PASS**, exit 0; real local Worker/D1/R2, zero outbound provider calls |
| `node scripts/smoke-synthetic.mjs` | **PASS**, exit 0 |
| `npm run staging:prepare` | **PASS**, exit 0; dry-run only |
| `git diff --check` | **PASS**, exit 0; only Git line-ending notices |

The full check took approximately 20 minutes because the existing integration suite includes long-running failure/recovery cases. No implementation failures were observed.

## Inactive staging and safety evidence

Verified from the repository's non-secret templates and local composition:

- `infra/processor/gateway-config.example.json`: `enabled: false`; placeholder key expiry is `1` and therefore expired.
- `infra/processor/wrangler.authority.json`: `PROCESSOR_AUTHORITY_ENABLED: "false"`, `workers_dev: false`, `preview_urls: false`, all-zero placeholder D1 ID, and no grant-key value.
- `infra/cloudflare/wrangler.staging.json`: `INSTAGRAM_MEDIA_EGRESS_ENABLED: "false"` and `INSTAGRAM_PUBLISHING_ENABLED: "false"`.
- `apps/processor-gateway/main.ts`: requires mounted config and a valid mounted grant key; no accepted decoder module ships with the template, so readiness and processing fail closed.
- `stagingProcessorClient` has no runtime call site in the main Worker. No real network, Google identity, Cloudflare authority, remote D1 or Cloud Run service was contacted.

This verifies the checked-in templates and local composition only. **It does not prove the currently deployed staging environment's state.** No remote inspection was performed or authorized.

## Unresolved external OIDC issuer

`CloudRunProcessorTransport` deliberately accepts an injected `SubjectTokenIssuer`; F9A does not implement or configure that issuer. The seven F9A tests use synthetic tokens and injected STS/IAM responses. They do not prove that the deployed Cloudflare Worker can obtain a subject token accepted by Google Workload Identity Federation.

Before activation, the owner must select and approve a real issuer and configure/test, without static service-account keys:

- exact issuer URL and signing-key/JWKS rotation and availability;
- subject-token audience and exact subject/attribute mapping;
- Google Workload Identity Pool/provider trust conditions and service-account impersonation binding;
- least-privilege Cloud Run invoker identity, service audience and internal ingress reachability from the chosen caller;
- token expiry, key rotation, outage and revocation behavior end-to-end.

Until that evidence exists, no issuer callback is supplied and the transport cannot be treated as operational. Do not replace the missing issuer with a browser token, arbitrary JWT, anonymous service, or long-lived key.

## Linux isolation and decoder acceptance requirements

The Cloud Run gateway is not the decoder sandbox. `Dockerfile.gateway` expects an owner-approved immutable Node 24 base image digest and copies only a prepared gateway bundle; it runs as UID `65532`. The Cloud Run template caps scale/concurrency/resources and mounts separate configuration/grant-key volumes. It explicitly says it does **not** establish decoder isolation. The code dynamically imports `accepted-decoder.mjs`, which is intentionally absent; no in-process/native decoder fallback exists.

Before accepting any real processor:

1. Provide an approved Linux/Docker-compatible execution environment and a pinned, reviewed broker image digest; run the F7 adversarial probes on that exact artifact.
2. Keep the decoder in a separate disposable, unprivileged process/container with no credentials, no network binding, bounded CPU/memory/PIDs/time/output, read-only root filesystem and only bounded scratch storage.
3. Verify effective Linux namespace/capability/seccomp and filesystem/network restrictions at runtime, termination/reaping after timeout, no surviving child or writer, and absence of broker/IAM secrets from decoder mounts/environment/logs.
4. Record image SBOM, source and wheel/native-library hashes, license review, resource measurements, malformed-image corpus results and independent security acceptance.
5. Prove a durable barrier fences every raw and output writer before releasing any raw-media quota; a request timeout, lease expiry or CLI termination is not proof of quiescence.

Windows tests and synthetic decoder output do not satisfy these Linux or cloud acceptance conditions. Docker/Podman execution and deployed Cloud Run/Google IAM/D1 acceptance were **not run** in this task.

## Remaining blockers and next task

- **M3-F7 remains IN_PROGRESS overall:** actual Linux sandbox execution, independent F8 review, real Google IAM/WIF acceptance, deployed shared-D1 replay/recovery, and the all-writer quiescence barrier remain outstanding.
- **M3-F9A cloud activation remains BLOCKED:** no approved external OIDC issuer, Cloud Run identity/ingress, image digest, live config, cloud resource, remote migration or owner action authorization.
- Existing staging review/deployment gate and owner-specific configuration are not replaced by this report.
- `acceptedMediaProviders` remains empty; processor output remains unaccepted. **Media egress, live publishing, first Instagram photo and M4 remain NO-GO.**

Exact next step: owner reviews this report and chooses whether to authorize a separate OIDC/IAM architecture and Linux artifact acceptance plan. Then complete independent F8 and Linux probes before requesting any per-action approval for staging identity, migrations or deployment. No activation is implied by these passing local checks.

## Git and owner state

HEAD remains `e827654` on `m3-ai-content-studio`; no staged files. The owner's `.gitignore` modification and untracked `.vscode/settings.json` were preserved and not edited. All F9A implementation and handoff changes remain local and uncommitted.
