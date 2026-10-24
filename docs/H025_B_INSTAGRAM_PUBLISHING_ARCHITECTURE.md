# H025-B — Approved Instagram photo publishing

Status: **PROPOSED; implementation and live testing require separate owner authorization.** Date: 2026-10-24. Architecture owner: Astra. Depends on H025-A storage/retrieval acceptance and the validation prerequisites identified there. H025 governance installs no publishing routes, migrations, credentials or scheduler.

## 1. Capability boundary and official requirements

Use **Instagram API with Instagram Login**. Instagram Professional Business and Creator accounts are supported by this API family; a linked Facebook Page is not required for this login flow. Consumer accounts are ineligible. Do not substitute the Facebook Login permission names or `graph.facebook.com` examples into this integration. The owner reports an accepted tester invitation and `instagram_business_content_publish` ready for testing; App Review remains unsubmitted. These facts do not establish that the stored token has publishing permission.

| Capability | Required evidence | Current state |
| --- | --- | --- |
| Basic profile access | Valid `instagram_business_basic` credential and existing M2 profile path | Existing integration; preserve |
| Publishing eligibility | Positively verified `instagram_business_basic` **and** `instagram_business_content_publish`, valid professional account identity, unexpired token and allowed app/test account | Not established by current credential |
| App-role/tester canary | App dashboard configuration, account/app role eligibility, accepted invitation, explicit exact-post authorization | Owner reports setup partially ready; no live verification in H025 |
| External customer access | Appropriate Advanced Access/App Review and any business verification/use-case requirements shown in the current dashboard | Unsubmitted; blocked for rollout |

The current adapter returns a literal basic scope and can accept an exchange response without a permissions list. That compatibility behavior must not grant publishing. Existing D1 credential scope/consent constraints are also basic-only. Requesting a scope, displaying a dashboard permission, or refreshing an old token is not proof of a new grant.

Official-source check on 2026-10-24: direct Meta documentation requests were rate-limited/unavailable; relevant Meta-authored documentation was retrieved through the documentation index, supplemented by the official Meta Postman collection previously checked for the M3 brief. This is document verification, not a live token/account check. Recheck pinned API-version support and unresolved constraints before live enablement.

## 2. OAuth upgrade without breaking M2

Use a separate publishing credential/grant record associated with the existing connection and generation. Keep the basic credential intact until a publishing grant is positively verified, and retain read-only access if upgrade is denied or fails. This avoids silently widening the meaning of the legacy basic-only row. Both credentials remain encrypted server-side with purpose-specific authenticated encryption context; neither enters the UI, model context, logs or MCP arguments.

New OAuth state purpose `instagram_publish_upgrade` binds tenant, initiating actor/browser, existing connection/generation, exact requested scopes, consent version and expiry. Reuse M2 state sealing, CSRF/browser binding, fixed redirect and one-time completion protections. Dispatch completion by verified state purpose; never infer purpose from untrusted query input. No account disconnect or reauthorization is performed in H025.

Exchange authorization code through Meta's documented multipart token endpoint. Parse the returned permissions as an explicit normalized set; missing/malformed/insufficient permission evidence means `grant_unknown` or `missing_permission`, never publish-ready. Keep code/token exchange and response sizes/timeouts bounded, reject redirects and sanitize diagnostics. Preserve current working authorization endpoint unless official evidence and tests justify a change.

Verify professional account identity with the documented profile endpoint and fields for the pinned Instagram Login API version. Store separate typed identifiers for exchange/app-scoped user, professional publishing user and callback identity namespace. **Do not assume `/me` ID, exchange `user_id`, and deauthorize callback ID are interchangeable.** A confirmed account mismatch blocks activation without replacing the old connection. Verify Business/Creator account-type enum values against the pinned endpoint before admitting them; do not guess Creator enum strings. Basic profile success alone is insufficient capability evidence.

Proposed publishing grant states: `pending`, `verified`, `missing_permission`, `expired`, `revoked`, `identity_unverified`. Store normalized granted scopes, verification method/time, provider version, account type, publishing ID, connection generation, token version/expiry and encrypted credential reference. Activation is a conditional transaction against the still-current connection generation. Disconnect, callback revocation and data deletion must invalidate/purge both credential purposes and cancel undispatched jobs. Extend existing callback namespace protections; live callback/exchange mapping remains a separate M2 acceptance dependency.

Refresh uses the existing single-flight/versioned pattern with publishing-specific credentials and eligibility. Refresh does not manufacture a scope upgrade. Token expiry or revoked scope pauses dispatch, exposes an actionable reconnect state, and never retries authorization indefinitely. Design scheduled maintenance with an explicit service principal; a timer must not impersonate an owner.

## 3. Modules and interfaces

| Module | Responsibility |
| --- | --- |
| `packages/integrations` publishing provider (new) | Fixed-host, versioned Meta requests; strict schemas, safe errors, bounded response/timeouts; no tenant policy |
| Credential broker/service | Resolve verified tenant/account grant immediately before an effect; token stays private |
| `packages/data` publishing service/store (new) | Immutable approval manifests, jobs, attempts, quota reservations, leases, pins and audit |
| `apps/mcp-server` publishing routes (new) | Trusted-session authorization and DTOs; feature/environment gates |
| Existing studio/media UI | Exact preview, explicit owner approval, schedule display, statuses and recovery guidance |
| Dispatcher/reconciler (new) | Durable due-job claims and provider outcome reconciliation; local manual trigger first |

```ts
type PhotoManifest = {
  schemaVersion: 1; kind: 'PHOTO'; orgId: string; draftId: string;
  draftVersion: number; connectionId: string; connectionGeneration: number;
  publishingAccountId: string; grantVersion: number;
  assetId: string; assetSha256: string; caption: string;
  dueAtUtc: string | null; displayTimeZone: string; consentVersion: string;
};
type ProviderOutcome<T> =
  | { kind: 'success'; value: T }
  | { kind: 'definitive_rejection'; reason: string; retryAfter?: number }
  | { kind: 'unknown'; reason: string };
interface InstagramPublisher {
  quota(context: VerifiedPublishingContext): Promise<QuotaSnapshot>;
  createPhoto(context: VerifiedPublishingContext, input: {
    imageUrl: string; caption: string;
  }): Promise<ProviderOutcome<{ containerId: string }>>;
  container(context: VerifiedPublishingContext, id: string): Promise<ContainerStatus>;
  publish(context: VerifiedPublishingContext, id: string): Promise<ProviderOutcome<{ mediaId: string }>>;
  verifyMedia(context: VerifiedPublishingContext, id: string): Promise<PublishedMediaEvidence>;
}
```

`VerifiedPublishingContext` is an internal broker-produced opaque value; clients cannot submit it. Caption and exact media form the canonical, versioned SHA-256 manifest. Normalization occurs before preview, never after approval. If alt text is added, verify the field's endpoint/version support and bind its exact value into a new manifest schema. Agent-generated ideas/captions cannot call approval or publishing effects autonomously.

Proposed routes under a new `/api/instagram/publishing` namespace:

| Route | Contract |
| --- | --- |
| `GET /capability?connectionId=...` | Authorized tenant capability/reasons; no tokens/provider bodies |
| `POST /upgrade` | Owner, exact connection; starts explicit consent flow only when enabled |
| `POST /previews` | Authorized editor submits draft version/asset/connection/schedule; returns canonical manifest/hash and validation issues |
| `POST /approvals` | Owner confirms exact server-generated manifest hash; returns expiring approval ID |
| `POST /jobs` | Owner supplies approval ID + idempotency key; enqueue once or return existing job for same fingerprint |
| `GET /jobs/:id` | Tenant-authorized safe progress and verified result |
| `POST /jobs/:id/cancel` | Owner; cancel undispatched job atomically; in-flight cancellation becomes best-effort request with uncertainty shown |
| Local dispatcher/reconciler trigger | Loopback/local/test only; never reused as an internet-accessible unauthenticated cron route |

Keep existing H022 simulation tables/routes/UI distinct. They bind synthetic asset/account IDs and have no external-effect recovery semantics. Do not convert mock approvals to real approvals or relax mock staging gates. Shared pure manifest helpers are reusable only with explicit schema/version separation.

## 4. Persistent schema and approval invariants

Next migration after H025-A (expected `0010`; verify next free number before implementation) adds publishing grants, approval manifests, jobs, attempts and quota reservations. No migration file is created at this checkpoint. All relationships carry organization IDs with composite constraints. Use unique `(org_id,idempotency_key)` plus stored request fingerprint; key reuse with a different request is conflict. Consume approval and create job/media reference atomically. At most one job per approval. Bind exact account/connection generation, asset hash, caption, due time and timezone interpretation. Changes invalidate approval.

Approval validity must cover the approved scheduled instant plus a bounded dispatch grace; an expired approval cannot be extended silently. Initial proposal: schedules at most 7 days ahead, 15-minute overdue grace, then `needs_reapproval`. Display local time, IANA timezone and resolved UTC; reject nonexistent DST times and require explicit choice for ambiguous times. Store UTC, preserve the user's timezone label. Scheduler executes at due time; Instagram does not become the source of scheduling truth. Create containers near dispatch, not days in advance.

Persist an attempt ID, lease token, request fingerprint, operation kind, started time, safe error class, container/media IDs and outcome before/after every external mutation. Do not log raw captions, signed media URLs, credentials or Meta response bodies. Maintain append-only actor/service-principal audit events for preview/approval/queue/claim/retry/revocation/cancel/reconciliation/result, with safe reason codes and correlation IDs.

## 5. Provider sequence and failure semantics

1. Claim one due job with an expiring lease and compare-and-set. Recheck owner membership/policy, approval, connection generation, positively verified scopes, token validity, exact ready media identity, pins, quota and budget. Any mismatch blocks before egress.
2. Persist create intent and mint H025-A media capability. `POST https://graph.instagram.com/{version}/{ig-user-id}/media` with `image_url` and exact caption. Validate and durably store returned container ID before proceeding. Version selection begins with existing v25.0 integration but must be confirmed supported before live acceptance.
3. `GET /{container-id}?fields=status_code,status`. Recognize `IN_PROGRESS`, `FINISHED`, `ERROR`, `EXPIRED`, `PUBLISHED`; unknown values fail closed. Initial polling policy: once per minute up to five initial checks, then defer bounded reconciliation instead of busy-looping. Provider deadlines and retry hints constrain further checks.
4. Only `FINISHED` can enter publish intent. Recheck authorization, approval generation, quota and job lease; persist intent. `POST /{ig-user-id}/media_publish` with `creation_id`. Persist returned media ID. Containers expire after approximately 24 hours according to Meta docs; do not keep attempting expired containers.
5. Retrieve the returned media's supported identity/permalink/status fields with the same verified account context. Record verified publication separately from HTTP success. Surface a link only when verified; do not fabricate a permalink.

State progression: `queued -> claimed -> creating -> processing -> publishing -> published`. Additional states: `blocked`, `failed`, `canceled`, `create_unknown`, `publish_unknown`, `published_reference_pending`. These distinguish definitive failure from uncertain external effects.

| Failure | Required response |
| --- | --- |
| Lost create response | Record `create_unknown`. Creation alone does not publish, but may consume container quota. Reconcile if an ID exists; otherwise defer/operator review or explicitly bounded replacement after the old attempt is abandoned. Never auto-publish two candidates |
| Lost publish response / crash after intent | `publish_unknown`; poll known container and retrieve reliable result evidence. Never blindly replay `media_publish` or create another post |
| Container reports PUBLISHED but media ID unknown | `published_reference_pending`; treat publication as having happened, block repeat publish, reconcile result reference |
| Definitive invalid media, permission loss or expiry | Block/fail with safe reason; new consent/asset/approval as needed, no transport retry loop |
| Rate limit / safe read transport failure | Honor Retry-After, exponential backoff with jitter, finite attempts and wall-clock deadline; persist next due time |
| Lease expires during remote call | New worker reconciles existing intent; a lease cannot fence an already-sent Meta request |
| Cancel/revoke while publish is in flight | Stop new effects and show uncertain/already-published outcome; cannot promise remote rollback or automatic deletion |

Exactly-once remote publication is not guaranteed. Local uniqueness prevents duplicate enqueue; durable intent plus conservative reconciliation reduces duplicate remote effects. An HTTP 5xx or timeout is not proof of no side effect. Retry mutations only when a documented provider rejection proves no effect, or after an explicitly reviewed recovery policy. A local idempotency key is not assumed to be a Meta-supported idempotency header.

## 6. Limits, account caveats and future formats

For photos, Meta's indexed official media reference specifies JPEG, maximum 8 MB, width 320–1440, aspect ratio 4:5 through 1.91:1 and sRGB. WebC intentionally imposes a stricter **2,000,000-byte** derivative limit and bounded pixel/height limits. Ready local media with tolerance outside 0.80–1.91 is not publish-ready. Validate captions/hashtags against the pinned endpoint's current documented limits and readable Unicode semantics; show counters in preview. Use the M3 brief's 2,200-character/30-hashtag ceilings as provisional upper bounds only, and recheck before enabling live publication because policy/product limits can change.

Meta documentation is internally inconsistent on daily publishing quota: the indexed content-publishing guide says **100 API-published posts per rolling 24 hours**, while the indexed `content_publishing_limit` reference describes a current `quota_total` of **50**. Carousel counts as one post in the guide. Do not encode either as the universal provider allowance. Read the account's documented quota endpoint/configuration, use provider errors as authoritative enforcement and retain a stricter application budget. If quota/configuration is unavailable or malformed, fail closed for live dispatch. Quota reads are advisory and other apps may publish concurrently. Coordinate WebC quotas by a protected account identity across tenants without disclosing other tenants' activity.

Initial WebC proposal: 1 post for the first staging canary, then owner-approved expansion up to 10/day per organization/account, bounded outstanding containers and a global daily spend/request cap. Distinguish post, container, read and scheduling quotas. No paid AI provider activation is part of this design checkpoint.

H025-B enables **PHOTO only**. Future format discriminants reserve `CAROUSEL` and `REEL` but return explicit unsupported errors until their own acceptance gates pass. Carousel requires ordered child containers, child readiness, parent creation and one parent publish; bind all ordered hashes/child types into approval. Reels require validated codec/container, duration, dimensions/aspect, frame rate, bitrate, audio rights, cover and share-to-feed decisions plus asynchronous processing. Reverify every numeric carousel/video constraint from the exact Instagram Login endpoint/version before enabling; consumer-app limits and Facebook Login examples are not contracts. Stories, shopping/product tags, collaboration, music libraries, ads and unsupported tagging are outside H025-B. Business/Creator feature availability may differ; use server capability flags, not promises based on account connection alone.

## 7. Safety, tests and rollout gates

AI generation remains draft-only: tenant-scoped brand context, opt-in provider use, bounded tokens/variants/spend, prompt-injection-resistant tool boundaries and no credential/media capability exposure. Human owner approval confirms rights to image/audio, truthful content and the exact destination. Safety validation blocks prohibited content and impersonation/scam patterns according to the application policy; model output never supplies authorization. Preserve draft/version provenance and permit user edits, which invalidate approval.

Local tests inject Meta responses and a fake clock: missing scopes, malformed grants, wrong identity namespace, denied upgrade preserving basic connection, callback purge of both credentials, account swap, scope revocation, expired token, refresh races, cross-tenant IDs, changed manifest, duplicate concurrent jobs, DST schedules, quota races, every container status, lost create/publish responses, crashed leases, PUBLISHED without media ID, cancel/revoke in flight, signed URL expiry/redaction, reference retention and bounded retries. Assert no real Meta egress in tests. Existing M2 routes/consent constraints and H022 mocks must pass unchanged. Add schema preservation fixtures from pre-H025 state.

Local acceptance: exact manifest binding, safe recovery, zero duplicate local enqueue, no unverified grant effects, durable pin lifecycle, all failure fixtures and baseline checks pass. Then a separate owner approval must name account, exact media/caption, test window, one-post budget and permitted staging action. Runtime additionally requires staging environment, allowlisted owner/account, validated grant, private media retrieval readiness and server flags defaulting off. No production enablement or App Review submission is implied.

Rollout sequence: schema/flags disabled -> code -> local verification -> review -> owner-approved staging deployment/configuration -> separately approved OAuth upgrade -> separately approved single-photo canary -> reconcile audit/storage/provider result. Rollback disables new dispatch/capability minting and preserves pending intents for reconciliation. Do not delete credentials or records needed to resolve uncertain outcomes. Disable affected UI actions with truthful status while keeping basic profile access intact.

## Official references

- [Instagram Login business login](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login/business-login): exchange and explicit returned permissions.
- [Meta's Instagram Login collection](https://www.postman.com/meta/instagram/folder/6raa77c/instagram-api-with-instagram-login): login-family capabilities and required publishing scopes.
- [Content publishing guide](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login/content-publishing): container/publish flow and 100-post statement.
- [Media container creation reference](https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user/media): JPEG and format constraints; confirm login-family applicability per field.
- [Container reference](https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-container): processing states and expiry.
- [Publishing quota reference](https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user/content_publishing_limit): quota configuration and conflicting 50-post statement.
- [Profile reference](https://developers.facebook.com/documentation/instagram-platform/reference/me): professional identity/account-type evidence.

Unverified live prerequisites are intentional release gates, not claims that current user configuration is broken. H025 requires no configuration changes from the owner to complete the documentation.
