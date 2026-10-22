# WebC Agent — Continue M2: Official Instagram Integration

## Project

**Product:** WebC Agent by AIWebC Technologies

**Repository:** `C:\my apps\AIwebC\webc-agent`

**Current state:**
- M0 MCP Foundation — completed.
- M1 Authentication and Tenant Isolation — implemented and locally demonstrated.
- M2 first increment — implemented, with 25 passing tests reported.
- Official Instagram OAuth routes — intentionally disabled.
- Real Instagram credentials — not configured.
- No production deployment.

## Objective

Continue the existing M2 implementation and complete a secure, official Instagram Professional account connection workflow.

Do not rebuild the project from scratch.

The intended workflow is:

Sign in → Select organization → Connect Instagram → Authorize through Meta → View basic account profile → Disconnect.

Publishing remains disabled.

## Phase 1 — Inspect Existing Work

Before changing anything:

1. Read `AGENTS.md` and `.github/copilot-instructions.md`.
2. Read `docs/milestones.md`, `docs/architecture.md`, and security/authentication documentation.
3. Inspect `git status`, current branch, existing M2 changes and tests.
4. Identify existing OAuth state management, encrypted token handling, connection budgets and profile adapters.
5. Inspect the updated React forms, logo integration, and mock preview.
6. Run `npm run check` and record the current baseline.

Preserve all current work.

Do not reset, clean, overwrite, commit, push or deploy without approval.

## Phase 2 — Verify Official Meta Requirements

Check current official Meta documentation for Instagram API with Instagram Login.

Verify:

- Eligible Instagram Business and Creator accounts.
- Required Meta Developer application configuration.
- `instagram_business_basic` permission availability and applicable access requirements.
- Redirect URI requirements, including HTTPS.
- OAuth authorization and token exchange flow.
- Token expiration and renewal requirements.
- App modes, test users, roles and production review requirements.
- API endpoints required for read-only profile information.
- Platform restrictions and current API versions.

Use official documentation rather than relying solely on repository examples.

If Meta documentation is inaccessible or ambiguous, report the uncertainty and keep the affected live feature disabled.

## Phase 3 — Finish OAuth Security

Build on the existing M2 OAuth foundation.

Implement and test:

- Secure authorization initiation.
- Cryptographically unpredictable OAuth state.
- Single-use state validation.
- State expiration.
- Organization and user binding.
- Callback CSRF protection.
- Secure authorization-code exchange.
- Callback replay protection.
- Correct redirect URI handling.
- Error and cancellation handling.
- Connection permission checks.

Prevent one organization's OAuth callback or credential from being attached to another organization.

For any intermediate browser callback state, use secure, appropriately scoped cookies or equivalent protections and validate the design against current OAuth guidance.

Do not expose authorization codes or access tokens in application logs.

## Phase 4 — Credential Lifecycle

Implement:

- Encryption of provider credentials at rest.
- Secure encryption-key management boundaries.
- Token expiration metadata.
- Supported token renewal or refresh.
- Expired-token handling.
- Disconnect workflow.
- Provider revocation where supported.
- Secure local credential deletion.
- Audit events for connection and disconnection.
- Retry and rate-limit handling.

Never return provider access tokens to the React frontend or MCP tools.

Do not expose encrypted credentials across organizations.

## Phase 5 — Read-Only Instagram Integration

For the first real Instagram integration, support only:

- Connect eligible Instagram Professional account.
- Retrieve authorized basic profile details.
- Display the connected username/account details.
- Show connection status.
- Disconnect account safely.

Keep publishing, messaging, commenting and follower automation disabled.

All provider operations must enforce Clerk identity and live D1 organization membership.

Use only the permissions actually granted by Meta.

## Phase 6 — Customer Dashboard

Preserve the new responsive WebC design, branding and accessible draft forms.

Add or refine an Instagram integration panel with:

- Connect Instagram
- Connection status
- Connected profile summary
- Permission information
- Reconnect where appropriate
- Disconnect confirmation
- Loading and error states

Display mock connections separately from real authorized accounts.

Never falsely display a mock account as connected.

## Phase 7 — Automated Tests

Test:

- OAuth state creation and expiration.
- Reused or invalid state rejection.
- Cross-organization OAuth binding attempts.
- Callback tampering.
- Token exchange failures.
- Credential encryption and decryption.
- Token expiration and renewal.
- Disconnect behavior.
- Unauthorized profile access.
- Invalid Clerk sessions.
- Member, admin and owner permissions.
- Cross-tenant data access.
- Provider rate limits and failures.
- Existing M0/M1 regression tests.
- React integration interface.
- MCP tool authorization.

Use synthetic credentials and mocked Meta API responses.

Do not run external API tests requiring credentials until the owner provides a development setup.

## Phase 8 — MCP and Code Mode

Preserve the existing modern MCP implementation.

Do not introduce unrestricted tool execution.

Keep generated-code execution disabled.

Any future Instagram MCP tools must enforce the same organization authorization and provider permission checks as the backend API.

Do not add posting tools during this milestone.

## Phase 9 — Security and Deployment Restrictions

- Never modify the existing aiwebc.in production website.
- Never deploy to Cloudflare production.
- Never use personal Instagram passwords.
- Never commit OAuth secrets or access tokens.
- Never expose the local Worker through an unapproved public tunnel.
- Never disable authentication for development convenience.
- Never bypass official provider API restrictions.
- Never push or merge code without approval.

If a public HTTPS callback is necessary for live OAuth testing, document the safest separate staging configuration and stop for owner approval before creating it.

## Phase 10 — Documentation and Acceptance

Update relevant M2 setup, architecture, security and milestone documentation.

Provide exact owner instructions for:

1. Creating the Meta Developer application.
2. Configuring Instagram Login.
3. Setting development redirect URIs.
4. Adding eligible test accounts or testers.
5. Configuring required environment variables.
6. Running local and staging tests.
7. Performing a controlled live Instagram authorization.
8. Disconnecting the test account.

Run all existing project checks.

## Completion Criteria

M2 must not be marked complete until:

- Secure OAuth callback handling is verified.
- Token storage and lifecycle are tested.
- Organization isolation tests pass.
- The dashboard displays genuine authorized profile information.
- A real eligible development/test Instagram account has been connected and disconnected successfully.
- Existing M0/M1 checks remain passing.
- All remaining production risks are documented.

## Final Report

Provide:

- Existing changes preserved.
- Newly implemented features.
- Files modified.
- Test counts and actual results.
- OAuth security findings.
- Remaining manual Meta setup.
- Live testing status.
- Known limitations.
- M2 readiness assessment.

Start by inspecting the repository and verifying the current implementation. Make incremental changes and preserve the functioning foundation.
