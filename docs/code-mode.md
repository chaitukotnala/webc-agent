# Optional Code Mode
Code Mode lets an agent compose approved tool calls in code. It is an execution strategy layered on
MCP/domain tools; it does not replace authentication, OAuth or policy.

## Current state
packages/code-mode exposes createToolBroker and executeCode.
The broker accepts only connections_list and posts_preview, validates inputs through the same domain
functions, snapshots host-owned permissions, and enforces a per-run call count.
executeCode always rejects. There is no execute MCP tool and no sandbox dependency or Worker Loader binding.

## Proposed Cloudflare adapter
Cloudflare documents @cloudflare/codemode and DynamicWorkerExecutor using a Worker Loader.
Its globalOutbound: null option blocks direct network access. Treat this as one isolation layer,
with authorization enforced again in each host-side broker call.
[Code Mode API](https://developers.cloudflare.com/agents/tools/codemode/api-reference/) ·
[Dynamic Workers](https://developers.cloudflare.com/dynamic-workers/)

A future adapter should use:
- A fresh isolated runtime per execution; globalOutbound explicitly null.
- No environment secrets, direct database/storage bindings, provider tokens, filesystem or arbitrary imports.
- A small broker capability set derived from verified subject/tenant/permissions; code cannot choose a tenant.
- Host-enforced wall time, CPU/memory/output limits, tool count, concurrency and monetary quotas.
- Structured, size-limited tool inputs/results and redacted logs.
- Approval checks at every side effect; code cannot approve itself or bypass the normal tool path.

Do not implement generated-code execution with eval, new Function, node:vm, a shell or a shared host process.
A Promise timeout alone does not terminate runaway code.

## Enablement gates
1. Pin the Code Mode package and inspect its current exports; verify runtime/plan availability,
   local tooling and limit controls for the exact Cloudflare account.
2. Wire an isolated staging Worker Loader and keep execution off by default.
3. Test fetch/connect egress denial, access to host secrets, dynamic imports, infinite loops, memory growth,
   excessive output, recursion/tool floods, cancellation and cross-tenant callback attempts.
4. Test that denied tools and expired/changed approvals still fail inside loops and parallel code.
5. Review resource termination and cleanup, per-tenant cost limits and audit completeness.
6. Obtain explicit approval before enabling a hosted execution path.

No paid Cloudflare feature or account eligibility was checked during local scaffolding.
The design is documented and the disabled boundary is tested; sandbox execution is not implemented or verified.
