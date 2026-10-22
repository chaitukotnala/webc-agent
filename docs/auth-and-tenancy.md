# Authentication and tenancy

Status: local M1 implementation, not a production deployment or security certification.

## Identity boundary

Clerk is the identity provider. The browser uses the pinned `@clerk/react` SDK for sign-in and sign-out.
For API and MCP requests it obtains a Clerk session JWT using the `webc-api` JWT template and sends it
as a bearer token. The Worker verifies the signature using Clerk's public PEM key with the pinned
`@clerk/backend` `verifyToken` API, and checks the configured issuer, audience, authorized party,
expiry, not-before time, subject, token ID (`jti`) and, when present, active session status, with a
5-second clock-skew allowance. Clerk JWT-template tokens do not carry `sid`, so the Worker does not
require it; sign-out does not revoke an already-issued template token before its short expiry
(template lifetime, default 60 seconds). The Worker never accepts an identity,
organization or role from a browser header, URL claim, prompt or token template claim.

The verifier is networkless: Clerk public key rotation requires an operator to update the configured
public key. Authentication fails closed with `503` when verifier configuration is absent, and returns
`401` for missing or invalid bearer credentials. No Clerk secret key is required by this Worker.

The web application obtains the expected audience token using the `webc-api` template. Configure its
audience to exactly match `CLERK_AUDIENCE`. The local dev values use
`http://127.0.0.1:8788`; do not reuse them for a deployed environment.

## Authoritative membership and roles

Cloudflare D1 is authoritative for users, organizations, active memberships and roles. The verified
Clerk subject is the user key. Organization IDs are selectors only: each read and mutation queries
the current active membership in the SQL operation. Removed membership rows remain for audit/history,
but immediately fail the active-membership predicate.

| Role | Allowed operations |
| --- | --- |
| `member` | Read authorized organization data and audit history; list mock connections; preview drafts |
| `admin` | Member capabilities plus create, update and delete drafts |
| `owner` | Admin capabilities plus list and manage organization memberships |

Owners may not be removed, demoted or deactivated if they are the last active owner. D1 triggers enforce
the last-owner rule even for a direct SQL update or deletion. Organization creation creates the first
owner in the same D1 batch. A user can only be added to a membership after their Clerk subject has
registered through the application API; invitations and email lookup are not implemented.

M0 tools use their existing `viewer`/`editor`/`admin` principal vocabulary after D1 has authorized the
M1 role: `member` receives preview/read capabilities, `admin` receives preview/read capabilities, and
`owner` maps to admin. Draft writes and membership operations are not authorized by this compatibility
mapping; they use the D1 role gate directly.

## Persistence and audit

`migrations/0001_identity_tenancy.sql` defines users, organizations, memberships, drafts and audit
events. Composite keys prevent a draft or audit actor from referencing a membership in another
organization. Draft mutation SQL repeats the role/membership condition, and D1 `batch()` groups each
mutation with its audit insert. An unsuccessful mutation does not produce an audit event.

All data access is parameterized. Organization and draft reads include the organization ID and live
membership predicate. There is no membership cache. A guessed resource ID returns the same unavailable
response as an unauthorized organization. D1 has no row-level security; this application-level
predicate and schema constraints are not a substitute for production isolation review.

## MCP and local-only behavior

`/mcp` requires the same verified bearer identity as the application APIs. M1 tool inputs include an
organization selector, but every tool resolves current membership in D1 before returning mock data.
`connections_list` and `posts_preview` remain synthetic/local-only; no provider credentials or publish
operation exist. The MCP SDK Streamable HTTP handler remains stateless and retains the existing
protocol implementation.

For this local milestone, a Clerk session JWT intended for the WebC API is also accepted by the MCP
endpoint. A dedicated MCP OAuth authorization-code flow, protected-resource metadata and interactive
VS Code token acquisition are not implemented. This local simplification is not a production MCP
authorization design, and the WebC token must never be forwarded to a provider.

The fixed M0 principal is available only when both `APP_ENV=test` and
`ALLOW_TEST_IDENTITY=true` are explicitly set, and only for loopback URLs. The checked-in Wrangler
configuration uses `APP_ENV=local`, not test mode. This test flag is not an authentication mechanism
and must never be used in a deployed Worker.

Browser sessions are provided by Clerk, not by a custom password system or an application-owned
cookie. API requests use a bearer token. CORS is restricted to the local UI origins and is not
configured for deployment.

## Local setup and manual acceptance

1. Create a Clerk **development** instance. Add the local Vite origins to its allowed origins.
2. Create a JWT template named `webc-api` with audience `http://127.0.0.1:8788`.
3. Set the development instance issuer, JWT public PEM key and audience in the ignored local
   `apps/mcp-server/.dev.vars` file (copy the placeholders from `.dev.vars.example`).
4. Set `VITE_CLERK_PUBLISHABLE_KEY` and the local API URL in ignored `apps/web/.env`.
5. Apply the D1 migration locally as described in `docs/local-setup.md`, then start the Worker and web
   app. Sign in, create a workspace, and verify the assigned owner role.
6. Create another Clerk development user and test owner-added membership, member read/preview,
   admin draft permissions, removal, sign-out and session expiry.

No real Clerk login was available during automated checks. End-to-end sign-in, actual Clerk JWT
template configuration, browser behavior and session expiry require this manual development-instance
acceptance. Do not describe these local checks as production authentication.

## Remaining controls before real users

Production-specific host/origin and CORS policy, secret/key rotation, staged D1 operations, quotas,
rate limits, request deadlines, incident procedures, log redaction, retention/deletion policy, backup
and restore, and external security review remain out of scope. This local prototype must not be exposed
through a tunnel or deployed.

## Staging addition (M2-06)

For the separate staging runtime only, the Clerk authorized-party list is exactly APP_ORIGIN (local
parties are not included), CLERK_AUDIENCE must equal that origin, and verified users must be in
STAGING_ALLOWED_USER_IDS before application/MCP access. This extra allowlist does not grant D1 roles.
The local audience/parties/test fixture behavior above is unchanged. See M2_06_OWNER_SETUP.md;
real staging sign-in and operational acceptance have not run.
