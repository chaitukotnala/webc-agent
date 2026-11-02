# M3-F8 Cloud Run Decoder-Hosting Proposal

**Status: PROPOSED — NOT APPROVED.** This is an architecture proposal only. It does not authorize implementation, IAM changes, billing, cloud resources, deployments, secrets, or activation.

## 1. Decision requested

Approve or reject adding a **separate, IAM-protected Cloud Run decoder service** behind the existing Cloud Run processor gateway. This preserves the F9A Cloudflare-to-Google identity architecture while placing untrusted JPEG parsing in a separate Cloud Run instance boundary.

Approval is conditional on independently accepting Cloud Run's platform-specific isolation controls. The local F9F Docker profile must not be represented as if its `--read-only`, `--network=none`, capability, PID, or custom container controls automatically transfer to Cloud Run.

If the acceptance requirements in Section 8 cannot be demonstrated on the exact deployed Cloud Run revision, the proposal is **NO-GO**. A hosting design with enforceable per-process/container controls, or a separately approved Cloudflare Containers design, must then be evaluated.

## 2. Context and constraints

- The existing F9A decision selects a route-less Cloudflare issuer and Google Workload Identity Federation for the Cloudflare Worker to invoke one Cloud Run gateway.
- The gateway code deliberately has no in-process decoder fallback. It imports `accepted-decoder.mjs`; readiness fails unless that adapter is present and reports ready ([`main.ts`](../apps/processor-gateway/main.ts#L19)).
- `IsolatedJpegDecoder` receives bytes and returns a `NormalizedCandidate`. The broker separately checks source hash, policy, processor version, unaccepted assurance, publication ineligibility, output hash, and current authorization ([`processor-broker.ts`](../apps/mcp-server/src/processor-broker.ts#L7)).
- The gateway must retain only the channel key. The decoder must receive no grant-signing key, channel key, D1 binding, R2 binding, provider token, or service credential.
- Instagram media egress, publishing, Cron, trusted processing, and real Meta actions remain disabled.
- The deployed decoder host and real cloud AC1–AC13 remain unverified. Local Docker/Linux acceptance is not cloud acceptance.

## 3. Proposed topology

```mermaid
flowchart LR
  subgraph CF["Cloudflare staging"]
    W["Main Worker\nowner/tenant checks, D1/R2"]
    I["Route-less issuer Worker\nES256 subject token"]
    A["Authority Worker\nD1 authorization and replay"]
    W -->|"service binding"| I
    W -->|"D1/R2 operations"| W
    W --> A
  end

  subgraph G["Google Cloud staging project"]
    STS["Google STS / WIF"]
    INV["Invoker service account"]
    GW["Processor gateway\nCloud Run service\nexisting channel key only"]
    GSA["Gateway runtime service account"]
    DEC["JPEG decoder\nseparate Cloud Run service\nno application secrets or roles"]
    DSA["Decoder runtime service account\nno project/resource roles"]
    STS --> INV
    INV --> GW
    GSA -->|"audience-bound ID token\nroles/run.invoker on decoder only"| DEC
    GW --> GSA
    DEC --> DSA
  end

  W -->|"WIF-authenticated gateway request"| GW
  GW -->|"authorization through existing authority"| A
  GW -->|"bounded bytes; private service invocation"| DEC
  DEC -->|"normalized candidate bytes and claims"| GW
  GW -->|"signed response; channel key"| W
```

The diagram is conceptual. The decoder service does not call D1, R2, the authority, Meta, or external endpoints. The gateway remains responsible for authorization, replay, response signing, and the final post-decode authorization check. The Worker remains responsible for D1/R2 state transitions and storage.

## 4. Options considered

| Option | Security and integration | Operations | Recommendation |
|---|---|---|---|
| Same-process decoder module in the gateway | Parser and gateway share one process and service boundary. Conflicts with the accepted-decoder gate and gives a parser compromise access to gateway state. | Simplest, but does not remediate the finding. | **Reject** |
| Decoder sidecar in the gateway Cloud Run instance | Separate process/container, but remains within the same Cloud Run instance boundary; Cloud Run documents that the container boundary is weaker than the instance boundary. Shared lifecycle and request cancellation also complicate isolation evidence. | Some deployment simplicity; insufficient separation for this threat model. | **Reject** |
| Separate IAM-protected Cloud Run decoder service | Distinct service and instance boundary, bounded service identity, independent scaling and deployment. Cloud Run provides its own sandbox layers, but its controls differ from the F9F Docker harness and must be independently tested. | One additional service, runtime identity, IAM binding, network policy, logs, budget, and canary. | **Recommend conditionally** |
| Cloud Run Job per decode | Separate execution lifecycle and no decoder HTTP listener, but introduces job-creation permissions, input/output staging, polling, retries, and uncertain completion handling. It is not a drop-in implementation of the synchronous decoder interface. | More orchestration and latency; new control-plane permissions and recovery states. | Defer unless the service model fails acceptance |
| Hardened VM/container host | Offers more direct control over filesystem, network, capabilities, PIDs, and process lifetime. | Requires host patching, runtime/daemon hardening, monitoring, availability, and ongoing operations. | Fallback if Cloud Run gates fail |
| Cloudflare Containers | Previously considered in F9A; changes hosting, placement, billing, and approved composition. Requires a separate decision and new isolation acceptance. | Workers Paid, placement/residency trade-off, rework. | Separate future proposal only |

## 5. Runtime sequence

1. The main Worker continues to authorize the verified owner/tenant and processing job, reserve quota, and create the existing signed grant.
2. The Worker obtains the F9A WIF-authenticated ID token and calls only the Cloud Run gateway. No Cloudflare credential or issuer private key is added to the decoder.
3. The gateway verifies the caller, consumes the grant through the existing authority, and obtains the source bytes through the existing authorized flow.
4. The gateway adapter obtains a Google ID token from its Cloud Run service identity for the exact decoder service audience. It calls the decoder over HTTPS. The token must contain no grant, tenant identity, or source bytes.
5. The decoder enforces bounded request and output sizes, decodes/normalizes the bytes under the approved policy, and returns a candidate plus source/output hashes, policy, processor version, and `assurance: "unaccepted"`, `publishEligible: false`.
6. The gateway verifies the response against the original input and policy, rechecks authorization with the authority, and creates the existing authenticated response. Invalid, stale, oversized, malformed, or timed-out responses fail closed.
7. The main Worker independently validates the response, checks the current job/lease, and performs storage/evidence transitions under the existing R2/D1 controls. The decoder cannot write storage or create accepted evidence.

An HTTP abort or timeout does **not** prove the remote decoder stopped. The adapter must discard late responses; authorization and lease checks remain mandatory. Reserved quota stays held while any storage write is uncertain. This proposal does not claim to solve the durable all-writer barrier.

## 6. IAM, identity, and network requirements

### Cloud Run gateway

- Keep the existing F9A WIF principal and gateway invoker boundary unchanged.
- Keep the gateway runtime service account separate from the WIF invoker service account.
- Grant the gateway runtime service account `roles/run.invoker` **on the decoder service resource only**.
- Do not grant project-wide Cloud Run Invoker, service-account key access, `roles/iam.serviceAccountTokenCreator`, or unrelated data roles for this call path.
- Use the Cloud Run metadata service identity to obtain an audience-bound decoder ID token; no downloaded service-account key.
- Retain only the existing channel key and its current authority permissions. Do not mount grant keys in the gateway or decoder.

### Decoder service

- Use a separate user-managed runtime service account with no project-level roles, no R2/D1 access, and no secret access.
- Do not configure `allUsers` or `allAuthenticatedUsers` as invokers.
- Prefer internal ingress and verify gateway-to-decoder invocation from the exact project, region, and network. If internal ingress cannot be used, a public endpoint is acceptable only with IAM required and a resource-level `roles/run.invoker` grant for the gateway runtime identity; prove unauthenticated and other-identity requests are rejected.
- Use an exact audience equal to the decoder service URL or explicitly configured custom audience. Validate service identity and authorization in a canary.
- The decoder must make no outbound internet requests. If network egress controls require Direct VPC egress, route **all** egress through the VPC and apply firewall deny rules; do not assume attaching a VPC by itself blocks internet egress.
- No decoder access to the authority, R2, D1, Meta, package registries, or telemetry endpoints that could receive media bytes.

### Workload limits

Candidate staging limits, subject to owner approval and observed acceptance:

- Minimum instances `0`, maximum instances `1`, request concurrency `1`.
- Request deadline no greater than the existing ten-second processing budget.
- CPU and memory bounded to the smallest values that pass the adversarial corpus; initially no higher than the existing gateway template's 1 CPU / 512 MiB without fresh budget approval.
- Enforce maximum input bytes, maximum decoded dimensions/pixels, maximum output bytes, and per-job invocation limits in application code.
- Use an explicitly size-limited in-memory volume for scratch. Cloud Run's documented container filesystem is writable, in-memory, and not size-limited by default; do not describe it as a read-only root filesystem.
- Run as the image's non-root UID, with no secrets or writable persistent storage. Verify effective runtime behavior rather than inferring it from Dockerfile metadata.

## 7. Cloud Run security model and limits

Google documents two layers of sandboxing for Cloud Run instances and documents different first- and second-generation environments. The current gateway template selects second generation. A separate decoder service would gain an instance boundary from the gateway; a sidecar would not.

Cloud Run is not a Docker host on which the F9F `docker run` flags can simply be replayed. In particular:

- The Cloud Run container filesystem is documented as writable and memory-backed; the default filesystem has no size limit. A dedicated in-memory volume can be size-limited, but this does not establish a read-only root filesystem.
- Network egress needs explicit configuration and firewall evidence; ordinary service deployment does not mean network-disabled.
- Container isolation, request termination, resource limits, and process cleanup must be measured on the deployed Cloud Run revision. A local Docker acceptance result is not proof.
- The decoder receives untrusted image bytes and may be compromised. Its service identity must have no useful permissions, and the gateway must treat every decoder response as untrusted until all existing hash, policy, authorization, and lease checks pass.

If the owner requires the exact F9F controls of a read-only root, no network, explicit PID/capability limits, and tested child reaping—and Cloud Run cannot enforce equivalent properties—do not weaken those requirements to fit the platform. Select a host that can enforce them, or return for a separate architecture decision.

## 8. Required acceptance evidence before a canary

All criteria are mandatory. A pass in a local test is insufficient for criteria involving the deployed Cloud Run revision.

| ID | Acceptance criterion |
|---|---|
| DC1 | Reviewed immutable gateway and decoder image digests, source provenance, SBOM, licenses, and CVE disposition are recorded; no mutable tags at deployment. |
| DC2 | Separate Cloud Run service and instance are verified; the approved execution environment is explicit. No in-process or same-instance fallback exists. |
| DC3 | Runtime identity inspection proves non-root decoder execution, no secrets, no useful IAM roles, and no D1/R2/authority access. |
| DC4 | IAM policy is least privilege: only gateway runtime identity can invoke decoder; no public invoker bindings; wrong identity and missing token are rejected. |
| DC5 | ID-token audience, issuer, signature, expiration, and caller identity are verified against actual deployed requests; no service-account key is used. |
| DC6 | Ingress is internal if supported by the selected topology. Otherwise IAM-required external ingress is proven to reject unauthenticated traffic. |
| DC7 | Egress probes prove denied DNS and external network access; if Direct VPC egress is used, all-traffic routing and firewall rules are reviewed and exercised. |
| DC8 | Resource exhaustion tests cover request bytes, output bytes, pixel/dimension bombs, memory, CPU, concurrency, timeout, malformed JPEG/ICC, and repeated requests. |
| DC9 | Cancellation, client timeout, Cloud Run shutdown, restart, late response, stale lease, and overlapping invocation tests prove no stale result can create accepted evidence or publishable media. Any uncertain R2 write retains quota until reconciliation/barrier. |
| DC10 | Decoder response is bound to the exact input hash, output hash, policy, processor version, and `publishEligible:false`; tampered, replayed, cross-job, or cross-tenant output is rejected. |
| DC11 | Logs and traces contain no source bytes, normalized bytes, tokens, grants, secret values, or raw request bodies. |
| DC12 | Budget ceiling, max instance count, alarms, kill switch, and rollback procedure are tested. Trusted processing, egress, publishing, and Cron remain disabled. |
| DC13 | Independent F8 security review accepts the exact deployed revision and the recovery boundary; cloud AC1–AC13 are completed separately. |

## 9. Cost and operational trade-offs

- A second Cloud Run service adds per-request compute, memory, request, and network costs. A minimum instance of zero avoids intentionally keeping a decoder warm, at the cost of cold-start latency.
- Direct VPC egress has no additional connector VM charge according to Google documentation, but network traffic and other applicable service costs remain. A Serverless VPC Access connector adds maintenance and VM costs.
- The one-instance ceiling and bounded request size control staging exposure but can reduce availability and cause queueing. Do not raise ceilings without owner budget approval.
- Operations now include two deployable services, two runtime identities, per-service IAM, separate health/readiness probes, independent image rollbacks, and paired gateway/decoder compatibility.
- No exact monthly estimate is supplied: it depends on region, request volume, CPU/memory allocation, cold starts, and egress. Owner must enter an approved budget ceiling before provisioning.

## 10. Rollback and incident response

1. Disable the existing trusted-processing feature flag at the main Worker; keep media egress, publishing, and Cron disabled.
2. Stop new decoder invocations by disabling gateway readiness/authorization using the approved kill switch.
3. Revoke the gateway service account's decoder `roles/run.invoker` binding and route decoder traffic away only after confirming the change does not affect unrelated services.
4. Preserve D1/R2 processing records, uncertain object references, and reserved quota. Do not delete raw or candidate media as an automatic rollback action.
5. Retain sanitized logs and image/config digests; investigate without collecting source bytes or credentials.
6. Restore only a previously reviewed digest and configuration after approval. Re-run the affected synthetic acceptance tests before re-enabling any local or staging processing.

## 11. Owner decisions required

- [ ] Approve the separate Cloud Run decoder-service topology, or reject it.
- [ ] Approve the platform-specific Cloud Run isolation acceptance criteria; explicitly decide whether writable ephemeral root storage is acceptable or requires a different host.
- [ ] Confirm `asia-south1`, staging project, budget ceiling, and max-instance/request limits.
- [ ] Approve internal ingress and the network design; if that is infeasible, approve IAM-required ingress with the same fail-closed tests.
- [ ] Approve the separate decoder runtime service account and resource-level invoker grant.
- [ ] Approve the immutable image build, SBOM/license/CVE review, and independent deployed-candidate review.
- [ ] Keep all feature flags and real external actions disabled until every criterion passes.

No implementation or cloud action is authorized by this proposal. After an explicit owner decision, update the architecture decision log with the selected design before implementation. If rejected, the adapter remains absent, gateway readiness remains fail-closed, and staging/trusted processing remain NO-GO.

## Sources

Official Google Cloud documentation consulted for platform behavior:

- [Cloud Run security overview](https://docs.cloud.google.com/run/docs/securing/security) — per-instance boundary, execution environments, and sandbox layers.
- [Cloud Run container contract](https://docs.cloud.google.com/run/docs/container-contract) — filesystem and lifecycle behavior.
- [Cloud Run service-to-service authentication](https://docs.cloud.google.com/run/docs/authenticating/service-to-service) — ID-token audience and `roles/run.invoker`.
- [Cloud Run VPC connectivity](https://docs.cloud.google.com/run/docs/configuring/connecting-vpc) — Direct VPC egress and VPC connector trade-offs.
- [M3-F9A identity architecture decision](./M3_F9A_IDENTITY_ARCHITECTURE_DECISION.md) — approved identity architecture and its owner gates.
- [M3-F9F Linux and recovery report](./M3_F9F_LINUX_AND_RECOVERY_ACCEPTANCE_REPORT.md) — exact local image and explicitly unaccepted hosting/recovery boundaries.
