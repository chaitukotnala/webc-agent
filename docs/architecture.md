# Architecture
Status: M0 is runnable; M1 identity and tenancy are implemented locally pending Clerk development-instance
acceptance. Nothing here is a production deployment.

MCP exposes typed tools; it does not grant access to LinkedIn or Instagram. WebC must separately
authenticate its own user, resolve their organization membership, obtain provider consent, and enforce policy.
A future model can suggest actions, but only server-side code can authorize them.

```mermaid
flowchart LR
  UI["Clerk customer web app (local M1)"] --> API["Authenticated Worker API + D1"]
  Host["MCP host"] --> Gateway["MCP gateway"]
  API --> Policy["D1 membership and role gates"]
  Gateway --> Policy
  Agent["Agent orchestrator (planned)"] --> Policy
  Agent -. optional .-> Sandbox["Isolated Code Mode (disabled)"]
  Sandbox --> Broker["Allowlisted tool broker"]
  Broker --> Policy
  Policy --> Approvals["Approval + audit + budgets (planned)"]
  Approvals --> Queue["Durable jobs + idempotency (planned)"]
  Queue --> Adapter["Provider adapter"]
  Adapter --> Vault["Scoped credential broker (planned)"]
  Adapter --> Provider["Official provider API (planned)"]
```

## Implemented local slice
One Worker accepts local POST requests at `/mcp` using MCP SDK 2.3.1's `createMcpHandler` and exposes
the `/api` organization, draft, membership and audit routes. Normal local requests require a Clerk
development bearer JWT verified with the pinned backend SDK. Each sensitive operation queries current
D1 membership. The MCP handler is stateless; identity is re-verified for each HTTP request and
organization membership is rechecked for each tool. The tools return mock data and cannot publish.
The M0 demo identity is available only with explicit loopback test-only configuration.

## Planned deployment boundaries
- Web app: session UX, connection state, drafts, explicit action approvals and audit history.
- Control API: OIDC/session verification, membership lookup, OAuth callbacks, credential lifecycle.
- MCP gateway: validate transport token audience and scopes, resolve tenant context, dispatch policy-checked tools.
- Orchestrator: build a bounded plan; tools stay available independently of the chosen model vendor.
- Integration packages: schemas and capability registry per provider; no general URL fetch tool.
- Job layer: execute approved actions with per-tenant quotas, provider rate limits and retry discipline.
- Credential broker: decrypt only for the selected tenant/connection/action. Tokens never enter model context.
- Local M1 data layer: D1 with explicit tenant predicates and composite keys; decide whether to keep D1
  or use managed Postgres for production in a separate ADR.
  D1 requires explicit tenant predicates; it must not be treated as if it provided Postgres RLS.
  Durable Objects may coordinate jobs and approval transitions. KV is not authoritative for atomic consumption.

## Request lifecycle
Authenticate -> resolve membership -> load tenant-scoped connection -> validate input ->
check consent/scopes/role -> reserve quota -> obtain action approval if needed ->
atomically enqueue -> worker rechecks permission/connection state -> provider call ->
record bounded result and audit event. Recheck on execution, not only when queued.

Provider responses are untrusted content. They cannot authorize new actions.
Cancellation, disconnect and membership removal stop queued work. Ambiguous provider timeouts enter
a reconciliation state instead of retrying a publish blindly.

## Ownership and scaling
Use immutable tenant IDs, connection IDs and request IDs. Key caches, queues, storage, rate limits and
deduplication by tenant. Enforce limits at ingress and execution. Cost accounting covers model tokens,
tool calls, storage and provider requests. Isolate staging resources from all production services.

## M2 foundation increment

The studio uses the existing AIWebC logo and accessible in-app forms. The internal Instagram service
uses additive D1 tables and typed fixed-endpoint adapters; it is deliberately not constructed by
application or MCP routes. The readiness endpoint is authenticated and owner/admin gated. All existing
M1 application routes and M0/M1 MCP behavior remain. See [M2 plan](m2-instagram.md) for implementation,
pending browser callback/credential lifecycle gates and the separate opt-in analysis design.

## M2-06 prepared staging boundary (supersedes earlier local-only wiring notes)

An explicit APP_ENV=staging and APP_ORIGIN allow a single HTTPS origin independently of OAuth.
Worker-first static assets share that origin with API/MCP/OAuth. Staging requires an exact Clerk
origin audience/authorized party plus a small owner-configured user allowlist; D1 still decides all
organization membership and roles. API/OAuth/MCP failures never fall through to the SPA.
OAuth credentials and callback signing credentials are separate configuration boundaries. Callbacks
can remain available when new OAuth is disabled. An unverified callback ID mapping is observation-only:
no destructive action, replay claim or completion receipt. Migration 0006 stores only two non-identifying
observations. See M2_06_OWNER_SETUP.md and decision D010; nothing has been deployed or live-tested.

## H025 architecture checkpoint — 2026-10-24

The current baseline is m3-ai-content-studio at 0eb1308, containing H022-H024. See [H025 review and dependency plan](H025_ARCHITECTURE_REVIEW.md), [R2 proposal](H025_A_R2_ARCHITECTURE.md), [Instagram publishing proposal](H025_B_INSTAGRAM_PUBLISHING_ARCHITECTURE.md) and [engineering playbook](ENGINEERING_PLAYBOOK.md). These dated findings supersede older readiness claims where they differ. Existing local media and synthetic publishing are partial foundations; durable R2, real grants, publishing and scheduling remain pending. H025 makes no feature or cloud changes. Owner design review precedes implementation; live actions require separate authorization.