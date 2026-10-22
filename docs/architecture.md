# Architecture
Status: milestone 0 is runnable. Everything labeled planned below is a design boundary.

MCP exposes typed tools; it does not grant access to LinkedIn or Instagram. WebC must separately
authenticate its own user, resolve their organization membership, obtain provider consent, and enforce policy.
A future model can suggest actions, but only server-side code can authorize them.

```mermaid
flowchart LR
  UI["Customer web app (planned)"] --> API["Identity / tenant / OAuth control API (planned)"]
  Host["MCP host"] --> Gateway["MCP gateway"]
  API --> Policy["Shared policy"]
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
One Worker accepts local POST requests at /mcp using MCP SDK 2.3.1's createMcpHandler.
It creates a fresh server per request, uses an immutable demo principal, and returns only mock data.
No cross-request transport session stores identity. The SDK's stateless compatibility supports older
clients as well as its current protocol. The local route intentionally does not expose long-lived SSE.
A health response identifies the service as local-mock.

## Planned deployment boundaries
- Web app: session UX, connection state, drafts, explicit action approvals and audit history.
- Control API: OIDC/session verification, membership lookup, OAuth callbacks, credential lifecycle.
- MCP gateway: validate transport token audience and scopes, resolve tenant context, dispatch policy-checked tools.
- Orchestrator: build a bounded plan; tools stay available independently of the chosen model vendor.
- Integration packages: schemas and capability registry per provider; no general URL fetch tool.
- Job layer: execute approved actions with per-tenant quotas, provider rate limits and retry discipline.
- Credential broker: decrypt only for the selected tenant/connection/action. Tokens never enter model context.
- Data layer: decide D1 versus managed Postgres in an ADR after tenancy/query requirements.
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
