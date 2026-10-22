# Security design and threat model
Milestone 0 protects a local mock demo; it is not production authentication or a sandbox certification.

## Trust boundaries
The browser, model output, retrieved pages, provider data, tool arguments and generated source are
untrusted. Trusted identity comes from verified server-side authentication and membership checks.
Provider credentials stay in a separate credential boundary. An approval is an authoritative record,
not text in a prompt or an MCP tool annotation.

| Threat | Control / acceptance evidence |
| --- | --- |
| Cross-tenant object access | Scoped repository APIs, composite keys, tenant-bound cache/queue keys, two-tenant negative tests |
| Confused deputy / token reuse | Separate session, MCP audience and provider grants; validate every audience and scope |
| Prompt injection | Untrusted content cannot select privileges or approve actions; tool policy executes outside model |
| OAuth login CSRF / mix-up | Random single-use state, user/tenant/provider binding, exact redirects, PKCE, issuer checks |
| Credential leakage | Envelope encryption, narrow decrypt capability, rotation, no tokens in responses/prompts/logs |
| SSRF / data exfiltration | Fixed provider endpoints, redirect policy, private-network denial, no raw fetch tool |
| Duplicate social posts | Approval-content binding, atomic idempotency, reconciliation after uncertain outcomes |
| Generated-code escape / abuse | Separate runtime, default-deny egress, no credentials, bounded capabilities and runtime limits |
| Denial of service / cost | Per-tenant ingress/body/runtime/tool budgets; queue concurrency and provider backoff |
| Supply-chain risk | Pinned lockfile, lifecycle scripts disabled, license inventory, reviewed dependency upgrades |
| Browser-origin attacks | Loopback binding and strict Host/Origin validation locally; production CORS/CSRF and TLS review |

## Implemented in the local prototype
Loopback-only Worker URL and Host checks, bounded 16 KiB request bodies, JSON content type, exact
development CORS origins, bearer-only Clerk signature/issuer/audience/party/time/session verification,
no caller-selected identity, D1 active-membership checks, parameterized tenant-scoped queries, role gates,
composite tenant foreign keys, database-level last-owner guards, draft/audit batching, strict preview
validation, disabled publication and disabled code execution. Automated tests use generated synthetic
keys, synthetic users and isolated local D1 databases.

These controls have not been deployed or externally security-tested. The local fixed principal can only
be enabled by the explicit test flag and is loopback-restricted. The Clerk browser flow still requires
manual setup and acceptance.

## Required before real users
Production host/origin/CORS policy, secrets and key rotation, backups and restore, migration operations,
rate limits, quotas, request deadlines, abuse monitoring, verified logging/redaction, retention/deletion
controls, incident runbooks, consent/approval/idempotency state machines for provider actions, and
external security review. Define and test deployment-specific transport authentication and failure paths.

For MCP, follow the current authorization specification and token security requirements. Keep issuer
discovery constrained and do not fetch arbitrary client metadata URLs without SSRF defenses.
[Official MCP authorization](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization)

## Local limits
A process on this computer can call the mock server; loopback and host checks are not user authentication.
Never tunnel or expose it. It has no real credentials or data. Response buffering is only suitable for
these small finite mock tools; streaming, cancellation and backpressure need a dedicated production design.
The in-memory OAuth fixture cannot provide distributed atomicity. No secret scanner or penetration test
has certified this scaffold. Future deployment requires the milestone gates, not just passing unit tests.

## Incident preparation
Define owners for credential revocation, tenant suspension, job cancellation and incident communication.
Test rollback and restore in isolated staging. Audit administrative access and membership changes.
Do not send logs or customer data to external systems without an explicit approved data policy.

## M2 local foundation — 2026-10-22

See [M2 security/readiness](m2-instagram.md). Current implementation adds conditional D1 OAuth state
consumption, profile-v1 consent, tenant-bound AES-GCM credentials, owner/admin gates, bounded official
endpoints, per-tenant attempt budgets and redacted audit intent. All provider tests use synthetic
responses. There are no live OAuth routes or configured provider credentials.

The threat table above is a target design, not a claim that PKCE, a KMS, rotation, provider revocation,
secure browser callbacks or production operations have been implemented. Those remain activation gates.

## Browser binding follow-up

The M2 service now requires a separate per-attempt browser proof, stored as a hash and checked
atomically with OAuth state. See docs/m2-instagram.md and agent-handoff/DECISIONS.md D004.
This is tested internal callback validation, not an enabled authenticated HTTPS callback, completed
PKCE/code-injection review, or live provider acceptance. No production or loopback policy was relaxed.

## M2-06 status (2026-10-23)

The current OAuth/browser/lifecycle/provider-route implementation supersedes the older foundation notes
above. It is tested synthetically, not live enabled. The staging template pins one HTTPS origin and
Clerk audience/party, denies local/test principals remotely, and gates API/MCP users before D1 access.
The existing D1 tenant/membership predicates, budgets, state/browser binding and encrypted tokens remain.
Provider callback HMAC uses an explicit callback secret. Until the owner confirms both callback ID paths,
observation mode returns 503 without deletion or a completed receipt. Callback verification survives the
OAuth kill switch. See D010 and M2_06_OWNER_SETUP.md for the exact operational procedure.
Residual risks: callback namespace/secret context, full Clerk CSP, edge limits, platform URL-log redaction,
TLS/real browser cookies, owner login, backup/restore, key rotation and scheduled refresh still require
acceptance. A synthetic pass does not certify these deployment controls. No PKCE support was verified
in the retrieved Instagram flow; browser-bound state must not be described as implemented PKCE.
