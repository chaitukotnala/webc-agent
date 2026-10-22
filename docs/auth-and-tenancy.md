# Authentication and tenancy
Status: design plus unit-tested policy fixtures; real sign-in is not implemented.

## Three distinct authorizations
1. Customer sign-in: OIDC or a reviewed identity provider establishes a subject and session.
2. MCP client access: a token issued for this MCP resource authorizes client calls.
3. Provider connection: a separate provider OAuth grant permits a specific LinkedIn/Instagram capability.

No token may substitute for another. Never forward an inbound MCP bearer token to a provider.

## Principal construction
Verify signature, allowlisted algorithm, issuer, exact intended audience, expiry and not-before;
support key rotation with a bounded JWKS cache and fail closed on verification errors.
For opaque tokens, use an authorized introspection path instead of decoding them as JWTs.
Resolve active tenant membership from authoritative server storage on every sensitive operation.
A selected tenant is a request, not proof of membership. Ignore role/tenant assertions in model arguments
and untrusted headers. A principal carries subject, tenantId, role and effective scopes.

Browser sessions use Secure, HttpOnly cookies, appropriate SameSite, session rotation and CSRF protection.
Keep browser sessions separate from MCP bearer authentication. Do not use a universal admin API key.

## Proposed roles
| Role | Allowed actions after consent |
| --- | --- |
| Viewer | Read authorized connection summaries and audit records |
| Editor | Read and prepare drafts; request publishing approval |
| Admin | Manage tenant memberships/connections and approve actions under policy |

A tenant administrator cannot cross tenant boundaries. Service jobs carry narrow internal capabilities,
not an administrator's long-lived session. Model claims such as “user approved” are not approval records.

## Data model to implement
- tenants(id); users(id, identityIssuer, identitySubject)
- memberships(tenantId, userId, role, status), unique (tenantId, userId)
- connections(tenantId, id, provider, providerAccountId, grantedScopes, status, tokenReference)
- oauth_transactions(stateHash, tenantId, userId, provider, redirectUri, verifierReference, expiresAt)
- drafts(tenantId, id, connectionId, contentVersion, contentHash)
- approvals(tenantId, id, actorId, actionHash, connectionId, expiresAt, status)
- runs/jobs(tenantId, id, actionHash, idempotencyKey, status, budget)
- audit_events(tenantId, id, actorId, action, resourceId, decision, requestId, timestamp)

All child-resource foreign keys include tenantId alongside the object ID.
All reads, joins, writes, cache entries and exports use tenantId. Centralize scoped repositories;
a globally unique object ID does not replace authorization.
For Postgres, add tested RLS as defense in depth. For D1, enforce predicates and composite keys in application SQL.
Test list, detail, update, delete, exports, queues and cache lookups with at least two tenants.

## Prototype limits
localPrincipal always returns demo-tenant. HTTP headers cannot select a different identity.
The in-memory OAuth transaction fixture tests binding, expiry and single use; it is not a random state
generator, PKCE implementation, durable store or callback endpoint. Real OAuth remains disabled.
