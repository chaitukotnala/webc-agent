# Staged milestones
Advance only after the exit criteria are met. Local work may continue without a deployment.

| Stage | Deliverable | Exit criteria |
| --- | --- | --- |
| M0 — current scaffold | Isolated workspace, instructions, SDK v2 mock MCP tools, security design | Original M0 checks retained; mocks remain local and non-publishing |
| M1 — in progress | Clerk development JWT verification, D1 membership storage, authenticated API/MCP routes, local workspace UI | Automated token and two-tenant CRUD/role/audit tests pass; manual Clerk development login and browser acceptance still required; no dev principal reachable remotely |
| M2 — in progress | Instagram Login foundation, encrypted D1 credentials and local disconnect tested synthetically; live routes disabled | Approved app permissions; state/PKCE/mix-up tests; refresh/revoke tests; secrets absent from logs and responses |
| M3 — approved writes | Draft UI, exact-content approvals, idempotent job worker, audit history | Changed/expired/replayed approvals rejected; duplicate and uncertain-response tests; provider rate-limit behavior |
| M4 — agent orchestration | Model-independent bounded plans with shared tool policy | Prompt-injection tests; cancellation; token/tool/cost budgets; no model-triggered approval escalation |
| M5 — optional Code Mode | Reviewed isolated runtime and broker | Sandbox adversarial suite and cleanup verified; network/secrets denied; disabled by default until approved |
| M6 — private pilot | Isolated staging, operational dashboards, backups and limited tenants | Provider review, license review, privacy/retention, incident/rollback rehearsal and approved deployment manifest |

## M1 implementation status

Clerk was selected for identity; D1 is the local authoritative store for users, organizations,
memberships, drafts and audit events. The Worker verifies Clerk session JWT signatures and checks issuer,
audience, authorized party, expiry, subject and token-ID claims. Every tenant data operation checks live membership.
The web UI and MCP tools use these server-authorized routes. M1 is **not complete** until the project
owner supplies a Clerk development instance and manually verifies sign-in, session expiry and browser
flows. No production Clerk, Cloudflare or social-provider resources are configured.

The M1 acceptance scope is identity and tenancy only. Provider OAuth, credentials, queues, cache isolation,
publishing and Code Mode execution remain out of scope.

## Test plan
Current automated tests: local route restrictions, malformed/oversized requests, MCP initialization,
tenant filtering, missing scopes, preview validation, OAuth transaction binding/replay, disabled
Code Mode, generated-RSA Clerk token rejection (missing/malformed/signature/issuer/audience/expiry), and
Miniflare D1 tests for tenant isolation, revoked membership, member/admin/owner permissions, last-owner
protection, cross-tenant foreign keys and atomic audit behavior. These use synthetic identities and a
local in-memory database.

Manual M1 acceptance still required: Clerk dashboard JWT template and issuer setup, real development
sign-in/sign-out, browser session expiry, workspace creation, member onboarding, MCP-host token provisioning,
tool discovery and responsive/accessibility review. Networkless public-key verification requires
operator-managed key rotation.

M2 adds provider OAuth, transaction replay, provider errors, refresh races, deauthorization webhooks and
credential redaction.

M3 adds concurrent approval consumption, idempotent queue redelivery, approval-content hash changes,
connection disconnect after enqueue, provider 429 handling and timeout reconciliation.

M5 tests the actual runtime rather than mocking its security properties.
M6 requires staging end-to-end tests, accessibility checks for the customer interface, restore exercises
and a permissioned security review. Passing M0 does not mark later stages complete.

## M2-06 local preparation

Prepared isolated same-origin staging and an owner canary setup guide (M2_06_OWNER_SETUP.md).
The Meta app's creation is owner-reported; deployment, credentials and live acceptance are still gated.
Do not mark M2-06 or M2 complete on synthetic results. In particular both callback signature/ID mappings,
real connect/profile/disconnect, deletion and eligible refresh need observed evidence. Rotation/scheduled
refresh remain M2-04R follow-ups; published-post analysis/multilingual generation remain later milestones.
