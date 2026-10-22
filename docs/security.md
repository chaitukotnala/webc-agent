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

## Implemented
Exact local URL allowlist, Origin/Host checks, no wildcard CORS, body limit of 16 KiB even without a
Content-Length header, JSON content type, no caller-selected identity, strict preview schema,
tenant-scoped fixture listing, role/scope checks, disabled publication, disabled code execution.
Errors do not include request bodies or provider data. Code Mode broker snapshots principal capabilities
and counts every attempted tool invocation against its call budget.
Instruction parity and configuration checks reduce accidental changes; they are not security scanners.

## Required before real users
Transport authentication, database isolation, protected resource metadata and challenge handling,
secure sessions, durable OAuth state, vault/key management, audits, approval/idempotency state machines,
rate limits, quotas, request deadlines and abuse monitoring. Implement log redaction and verify failure
paths. Keep audit metadata separate from sensitive content and define retention/deletion policies.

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
