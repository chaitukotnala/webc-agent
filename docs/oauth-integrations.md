# OAuth and integration boundaries
Status: M2 Instagram read-only foundation implemented; application routes remain mock-only.
See [M2 implementation, official sources and activation gates](m2-instagram.md).
MCP compatibility is not provider permission.

## Capability decisions
| Provider | Planned initial capability | Gate before implementation |
| --- | --- | --- |
| LinkedIn | Read an authorized account identity, then separately approved publishing | Developer app product access, exact scopes, supported account type and platform review |
| Instagram | Professional-account connection and content drafts; publishing later | Select login route, confirm eligible account, requested permissions and app review |
| Additional services | One small capability at a time | Official API, consent model, terms and revocation support |

LinkedIn's authorization-code documentation ties available scopes to the app's approved products.
Programmatic refresh tokens are restricted to eligible partners, so support reauthorization rather than
assuming perpetual refresh. [Official LinkedIn flow](https://learn.microsoft.com/en-us/linkedin/shared/authentication/authorization-code-flow)

Meta has distinct Instagram Login and Facebook Login flows. Do not mix scope families or assume personal
accounts are eligible. The official Facebook Login collection describes professional accounts linked
to a Facebook Page. Direct Meta documentation returned HTTP 429 during this task; confirm the intended
Instagram Login flow and exact permissions before enabling live access. The current M2 foundation
selects Instagram Login with instagram_business_basic, verified against indexed official documentation;
see m2-instagram.md for the dated evidence and remaining live verification.
[Meta's official workspace](https://www.postman.com/meta/instagram/overview) ·
[Facebook Login collection](https://www.postman.com/meta/instagram/folder/u4g5a2a/instagram-api-with-facebook-login)

## Connection flow to implement
1. Authenticate the WebC user and verify permission to connect this tenant.
2. Create cryptographically random state; persist only its hash, with user, tenant, provider,
   fixed allowlisted redirect URI, expiry and selected scopes. Use PKCE S256 where the provider supports it;
   require PKCE for public MCP authorization clients. Document provider-specific exceptions.
3. Send the user to the official provider consent page. No password/cookie collection by WebC.
4. Callback validates state, authenticated user, tenant, provider/issuer, redirect and expiry.
   Consume state atomically once, including error callbacks. Reject unsolicited or mismatched responses.
5. Exchange the authorization code server-side with fixed provider endpoints and timeouts.
6. Verify returned account identity and granted scopes. Encrypt credentials using a reviewed vault/key
   service; bind ciphertext to tenant, connection and provider. Store references outside the agent context.
7. Record redacted connection/consent events. Rotate refresh tokens atomically where supported.
8. Disconnect revokes if supported, disables the local connection immediately, invalidates pending jobs,
   destroys retained tokens and follows the documented deletion/retention policy.

No generic proxy, user-specified token URL, arbitrary redirect destination, session-cookie extraction,
private API scraping or automated login fallback belongs in the supported adapter path.
Provider API rights and the license of a GitHub repository are separate questions.

## Action boundary
A connector returns typed data, never raw access tokens. A publish adapter receives a trusted context
and owned connection ID, validates granted scopes, then checks the server-side approval record.
Bind approval to exact tenant, user, provider account, action, content hash/version and expiry.
Editing content invalidates approval. Atomically consume approval and reserve an idempotency key.
Recheck authorization in the job worker; record errors without token or content leakage.

Implement verified webhook signatures with timestamp/replay defenses, rate-limit backoff, provider
deauthorization events and account reconciliation before public rollout.
