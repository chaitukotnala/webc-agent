# Staged milestones
Advance only after the exit criteria are met. Local work may continue without a deployment.

| Stage | Deliverable | Exit criteria |
| --- | --- | --- |
| M0 — current scaffold | Isolated workspace, instructions, SDK v2 mock MCP tools, security design | Typecheck, boundary tests, local bundle and live SDK smoke pass; no production changes |
| M1 — identity and tenancy | OIDC choice, membership storage, browser sessions, MCP resource authentication | Invalid issuer/audience/expiry rejected; cross-tenant CRUD/cache/queue tests; no dev principal reachable remotely |
| M2 — one provider read flow | LinkedIn or Instagram OAuth, encrypted credential store, disconnect | Approved app permissions; state/PKCE/mix-up tests; refresh/revoke tests; secrets absent from logs and responses |
| M3 — approved writes | Draft UI, exact-content approvals, idempotent job worker, audit history | Changed/expired/replayed approvals rejected; duplicate and uncertain-response tests; provider rate-limit behavior |
| M4 — agent orchestration | Model-independent bounded plans with shared tool policy | Prompt-injection tests; cancellation; token/tool/cost budgets; no model-triggered approval escalation |
| M5 — optional Code Mode | Reviewed isolated runtime and broker | Sandbox adversarial suite and cleanup verified; network/secrets denied; disabled by default until approved |
| M6 — private pilot | Isolated staging, operational dashboards, backups and limited tenants | Provider review, license review, privacy/retention, incident/rollback rehearsal and approved deployment manifest |

## Decisions for the next implementation
Select the identity provider, initial social provider and one supported action, database tenancy strategy,
and intended pilot participants. These decisions do not block M0. Do not promise arbitrary account management
or messaging until each provider's API capabilities and app access are confirmed.

## Test plan
Current tests: local route restrictions, malformed/oversized requests, tool discovery, actual local MCP
client/server exchange, tenant filtering, missing scopes, viewer permissions, strict preview inputs,
OAuth transaction binding/replay and disabled Code Mode/broker limits.

M1/M2 add real verifier tests (signature, algorithm, issuer, audience, JWKS rotation), revoked memberships,
composite foreign-key isolation, atomic OAuth consume across concurrent workers, provider errors,
refresh races, deauthorization webhooks and credential redaction.

M3 adds concurrent approval consumption, idempotent queue redelivery, approval-content hash changes,
connection disconnect after enqueue, provider 429 handling and timeout reconciliation.

M5 tests the actual runtime rather than mocking its security properties.
M6 requires staging end-to-end tests, accessibility checks for the customer interface, restore exercises
and a permissioned security review. Passing M0 does not mark later stages complete.
