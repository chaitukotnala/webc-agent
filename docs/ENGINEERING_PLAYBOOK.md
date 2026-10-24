# WebC Agent — Engineering Playbook

**Status:** Proposed engineering standard  
**Architecture owner:** Astra  
**Applies to:** All AI coding agents and human developers  
**Project:** WebC Agent — AIWebC Technologies

## 1. Core Principle

**Architecture first. Implementation second. Verification always.**

No agent should begin a major feature, infrastructure change, database migration, authentication change, or security-sensitive implementation without first understanding the existing system and the approved design.

Every agent must follow the same architectural patterns regardless of which model or development tool performs the work.

## 2. Architecture Ownership

Astra serves as the Lead Architect and primary technical decision-maker.

Responsibilities:

- Analyze requirements and identify the actual problem.
- Review existing code and architectural decisions.
- Evaluate implementation options and trade-offs.
- Propose a secure, maintainable, cost-conscious solution.
- Define interfaces, components, schemas and API contracts.
- Identify cloud dependencies, permissions and operational risks.
- Define unit tests, integration tests and acceptance criteria.
- Document the approved approach before substantial implementation.

Astra's architecture proposals require project-owner approval before major changes are implemented.

Other agents may identify defects or suggest improvements, but must not silently replace an approved design.

When Astra is unavailable, a designated developer may continue implementation from the latest approved specification. Material architecture changes must be documented and reviewed.

## 3. Mandatory Pre-Development Review

Before modifying code, every developer must:

1. Read `AGENTS.md` and this playbook.
2. Read the current milestone implementation brief.
3. Review `CURRENT_STATE.md`, `TASK_TRACKER.md` and `DECISIONS.md`.
4. Inspect the active Git branch, HEAD, working tree and recent commits.
5. Identify relevant existing modules and tests.
6. Check potential effects on M1, M2 and completed M3 checkpoints.
7. Confirm that the planned changes are within the assigned scope.

Do not overwrite unrelated or uncommitted user changes.

## 4. Architecture Proposal Requirements

For significant tasks, the architect must provide:

- Problem statement and confirmed requirements.
- Current implementation and relevant constraints.
- Root cause, if correcting an existing defect.
- At least one viable solution and relevant alternatives.
- Recommended approach and supporting rationale.
- Module-level implementation plan.
- API contracts and database changes.
- Authentication, authorization and tenant-isolation implications.
- Data lifecycle, failure handling and recovery strategy.
- Performance, resource consumption and cost implications.
- Security threats and mitigations.
- Unit, integration, regression and acceptance test plan.
- Rollback strategy and explicit owner approvals required.

The design must distinguish verified facts, assumptions and unresolved questions.

For small fixes that do not change architecture or security contracts, a focused root-cause analysis and regression test may be sufficient.

## 5. Development Standards

All implementation agents must:

- Follow approved architecture and repository conventions.
- Reuse existing modules and abstractions where appropriate.
- Prefer focused, typed and maintainable code.
- Avoid duplicate business logic and unnecessary dependencies.
- Preserve backwards compatibility unless changes are approved.
- Keep tenant boundaries explicit.
- Enforce authorization on the server.
- Validate untrusted input.
- Use bounded requests, retries and resource consumption.
- Handle failures without disclosing secrets.
- Preserve transactional consistency and audit requirements.
- Avoid unrelated refactoring.
- Write meaningful tests alongside implementation.

Do not weaken existing security controls merely to make tests pass.

## 6. Database and Storage Standards

Schema changes must be reviewed for:

- Migration compatibility and data preservation.
- Tenant isolation and referential integrity.
- Atomicity and concurrency.
- Backward compatibility.
- Indexing and performance.
- Data retention and deletion.
- Backup and recovery.
- Cost and storage growth.

Images and videos should use approved object storage rather than placing large binary content directly inside D1.

Production and remote staging migrations require explicit owner authorization.

## 7. External Integrations

Cloudflare, Meta Instagram, Clerk and AI providers must use documented interfaces and versioned contracts.

Requirements:

- Never expose credentials or access tokens.
- Use least-privilege permissions.
- Separate mock and live provider implementations.
- Fail closed when configuration or permissions are incomplete.
- Prevent duplicate external side effects.
- Verify external API outcomes.
- Record sanitized diagnostic information.
- Apply bounded retries and backoff.
- Respect quotas and budgets.
- Require explicit authorization for real posting or other consequential actions.

A successful simulated operation must never be presented as a real provider action.

## 8. Testing and Quality Gates

Developers own unit and integration tests for the changes they implement.

After implementation, the assigned validation agent independently reviews functionality and runs the appropriate checks.

Standard validation includes:

- TypeScript type checking.
- Repository boundary checks.
- Unit and integration tests.
- Database migration tests when applicable.
- Multi-tenant and permission tests.
- Concurrency and failure-path tests.
- Playwright browser regression tests.
- Responsive UI and accessibility checks.
- Synthetic smoke tests.
- Git diff and security review.

Record actual command outputs and distinguish new passes from earlier reports.

A test failure must be investigated rather than hidden or skipped.

## 9. Frontend Standards

Frontend changes must:

- Follow the established WebC branding and design system.
- Preserve light and dark themes.
- Support mobile, tablet and desktop layouts.
- Provide accessible keyboard and screen-reader interactions.
- Explain validation and provider errors clearly.
- Distinguish mock functionality from real functionality.
- Preserve existing workflow behavior.
- Avoid leaking sensitive information into the browser.

Major UI redesigns require review before replacing established components.

## 10. Git and Collaboration

Use a dedicated branch for active milestone development.

Before editing, inspect the current branch and uncommitted changes.

Avoid simultaneous edits to the same files by multiple agents.

Use focused commits with descriptive messages.

Never commit credentials, private environment files, generated secrets or real customer media.

Commits, pushes, merges and deployments require the authorization specified by the current project workflow.

Do not rewrite or reset shared history without explicit approval.

## 11. Checkpoint Handoff

At the end of every implementation checkpoint, update:

- `docs/agent-handoff/CURRENT_STATE.md`
- `docs/agent-handoff/TASK_TRACKER.md`
- `docs/agent-handoff/DECISIONS.md` when an architectural decision changes

Every handoff report must include:

1. Branch and commit information.
2. Current working-tree status.
3. Completed functionality.
4. Exact files modified.
5. Exact checks and current results, including failures, skipped checks and evidence paths.
6. Unverified assumptions, operational risks and unresolved provider outcomes.
7. Authorization used and actions still requiring approval.
8. The next stable task ID, its dependencies and acceptance criteria.

## 12. Decision records and contract control

Record material decisions append-only in `docs/agent-handoff/DECISIONS.md`; use a dedicated ADR under `docs/adrs/` when the rationale needs substantial detail. Every record includes date, status (proposed/accepted/superseded), accountable reviewer, context, alternatives, decision, consequences, sources and acceptance evidence. An author's proposal is not owner approval. Link the superseding decision rather than rewriting history.

Implementers use the approved interface, schema, state machine and failure contract. If code evidence contradicts a handoff claim, record the actual file/behavior and a corrective task; do not silently treat historical text as verified truth. A material deviation requires a revised reviewable proposal. Routine implementation details within an approved contract may proceed under the existing task authorization.

## 13. Approval and deployment boundaries

Scope authority comes from the current owner instruction and persists through the task. Do not repeatedly seek approval for already authorized inspection, documentation, local tests or reversible fixes within that scope. Finish the concrete design/change and evidence before requesting a final approval. Read-only investigation can continue while a separate live action is gated.

Major architecture, authentication/security changes, migrations and integrations require the owner-approved proposal specified above. Commits, pushes, merges, deployments, remote migrations, cloud provisioning, real provider side effects and paid-provider activation require their applicable explicit authorization. Approval of architecture does not itself authorize deployment or publishing. A staging publish approval names destination account, exact content, budget and test window. Preserve existing credentials and connectivity; never disconnect or reauthorize incidentally.

For H025, only governance and design are authorized. H025-A/B implementation and all remote mutations remain pending. Keep flags off by default. A local simulation pass cannot establish live acceptance, tenant isolation in an untested path, absence of orphan objects or absence of provider side effects.

## 14. Required implementation checklist

### Security and data contracts

- Derive tenant/actor from verified identity; never trust a body tenant ID. Check current membership and the minimum role at service entry and in conditional mutations. Test two tenants, stale membership and cross-tenant references.
- Keep secrets in the credential boundary; never expose them to models, browser payloads, logs or handoff files. Fixed provider hosts, redirect rejection, bounded payloads/timeouts and URL-fetch allowlists prevent arbitrary egress and SSRF.
- Bind approval to immutable content, media hashes, account generation and schedule. Authorization and provider permission are separate checks. Revocation invalidates queued effects.
- Treat uploaded bytes and model output as untrusted. Client validation is UX; server checks are authoritative. Define byte/pixel/CPU limits, retention, deletion and hash-integrity behavior.

### Migrations and external consistency

- Use the next unused migration; preserve previously applied files. Test old rows and constraints through forward migration. Specify rollout order and compatibility with old workers. Prefer additive changes; use explicit copy/verify rebuilds where SQLite constraints require them.
- D1 batches can coordinate D1 state; they do not atomically commit R2 or Meta effects. Persist intent before an external mutation, stable operation identities, conditional claims and reconciliation. Document every crash boundary and ambiguous outcome.
- Never equate lease expiry with canceled network traffic. Do not promise exactly-once external effects without provider guarantees. Keep recovery records across rollback.

### Cloud and cost design

- Separate local mocks, staging and production by explicit configuration and credentials. Missing bindings/schema/capabilities fail closed. No silent memory fallback in durable environments.
- Propose least-privilege bindings, private storage, reference-safe lifecycle, quotas, request/CPU budgets, alert thresholds and rollback before changing resources. Document monthly cost formulas and current official pricing links; free-tier eligibility is not a permanent guarantee.
- Maintenance runs under a scoped service principal with bounded work, durable retry state and audited actions. No fabricated interactive owner identities.

### Verification and user experience

- Cover pure invariants with unit tests, persistence/adapter interactions with integration tests, changed failures with regression tests and complete local routes with synthetic smoke tests. Fault-inject timeouts, response loss, restart, concurrent writes and authorization changes when effects cross services.
- Use official documentation for external contracts, record date/version and distinguish directly retrieved, indexed and live-tested evidence. Resolve discrepancies explicitly and fail closed where a capability cannot be verified.
- Run repository-mandated `npm run check` before handoff. Run browser/smoke checks when relevant; record exact command and result. Do not describe dry-run builds as deployment or mock UI tests as real account acceptance.
- Preserve responsive layouts, branding, keyboard access, visible focus, labels, screen-reader status, contrast and both themes. Preview final content and explain validation/retry/cancellation states without exposing internals. Test mobile overflow and modal focus recovery.

## 15. H025 contract index

- [Review and dependency plan](H025_ARCHITECTURE_REVIEW.md)
- [H025-A private R2 media](H025_A_R2_ARCHITECTURE.md)
- [H025-B Instagram publishing](H025_B_INSTAGRAM_PUBLISHING_ARCHITECTURE.md)
- [Full M3 product brief](M3_IMPLEMENTATION_BRIEF.md)

The original owner-provided playbook sections above are preserved. This completion establishes the reviewable governance draft; feature proposals remain proposed until owner acceptance is recorded.
