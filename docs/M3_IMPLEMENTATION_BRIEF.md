# M3 implementation brief — AI content studio and approved Instagram publishing

**For:** Astra review and subsequent local implementation planning  
**Date:** 2026-10-23, Asia/Calcutta  
**Repository:** `C:\my apps\AIwebC\webc-agent`  
**Branch / inspected HEAD:** `m2-instagram-oauth` / `190b335`  
**Status:** Design and implementation brief; M3 functionality is NOT implemented by this document.  
**Checkpoint:** H021

## 1. Objective and authorization boundary

Extend the working WebC studio into this workflow:

**Choose workspace/account → generate ideas/captions/hashtags → upload media → validate and preview → human approval → publish now or schedule → inspect outcome and audit history.**

The immediate deliverable is a complete, locally testable M3 implementation using synthetic accounts, a mock model, mock media storage and a mock Instagram publishing adapter. Real Instagram publishing is a separately gated activation after the owner reviews and approves M3. A successful local milestone does not authorize deployment or a real post.

For this assignment and the local implementation phase:

- Preserve the existing connected account, working OAuth, mobile layout, themes and branding.
- Do not disconnect, refresh, reauthorize or inspect real credentials merely to prepare or test M3.
- Do not commit, push, merge, deploy, create cloud storage/queues, change DNS/Meta settings or open a public tunnel.
- Do not modify aiwebc.in or other production resources. No production publishing implementation or activation is authorized here.
- Keep generated-code execution disabled. Use typed services with server authorization; no autonomous agent loop is required.
- Do not send real account content or uploaded images to a model without a separate data-use choice and an approved provider configuration.

This brief brings bounded, user-requested content assistance into M3. The broader autonomous orchestration milestone remains M4; Code Mode remains M5. It does not silently merge those milestones into M3.

## 2. Findings from the current repository

Read for this brief: `AGENTS.md`, README, M2 implementation brief, M2 owner setup, architecture, security, auth/tenancy, OAuth integration, milestones, M2 implementation notes and all three agent-handoff files. Inspected the adapter, service, credential/schema boundaries and local check scripts.

| Area | Observed baseline | M3 consequence |
| --- | --- | --- |
| Working tree | HEAD is `190b335`; initial local change was the owner's `.gitignore` edit | Preserve that edit. H020's claim that responsive work is uncommitted is historical; do not revert it. |
| Connection | Owner reports a real Instagram account connected; tracker M2-503 records this | Treat connection success as owner-reported, not as evidence of publishing access or completed lifecycle acceptance. No live account was queried for this brief. |
| Identity | Clerk verification plus live D1 user, organization and membership predicates | Reuse these checks for every media, draft, approval and job operation. |
| Provider scopes | `INSTAGRAM_SCOPE` is exactly `instagram_business_basic` | Existing access is read-only in WebC; it cannot authorize publishing. |
| Storage | Migration 0002 and store predicates constrain scope to basic and consent to `profile-v1` | Scope expansion needs an additive, data-preserving schema/service design; changing only an OAuth string will fail or misrepresent grants. |
| Grant parsing | M2 accepts a missing `permissions` field for compatibility with basic-profile login | Never infer a new publishing grant from that fallback. Unknown publish permission must remain unavailable. |
| Provider operations | Typed read adapter supports authorization, exchange, long-lived token, refresh, profile | Design a separate publishing capability; preserve the read path and runtime compatibility. |
| MCP | `connections_list` and `posts_preview` are synthetic | Do not label mock tools as real publishing. Any new tools must use the same policy services as the UI. |
| Security | Browser-bound state, tenant/connection-bound AES-GCM, token expiry and refresh leases | Preserve them. This is not an integrated production KMS or proof of full production hardening. |
| Missing capabilities | No real media library, model generation, exact-content approval, durable publishing job or scheduler | Build these as explicit phases with synthetic acceptance evidence. |
| M2 follow-ups | Callback ID/signing-context acceptance, numeric callback-ID handling, key rotation and scheduled refresh remain relevant | Carry forward; do not mark M2 complete simply because connect succeeds. |

Older README/architecture/setup notes describe earlier local-only stages. Latest code, Git state, dated checkpoints and owner reports must be distinguished. Do not rewrite historical evidence into claims of live verification.

## 3. Meta requirements: evidence and remaining uncertainty

### 3.1 Verification record

Checked on **2026-10-23**. Direct Meta documentation requests returned inaccessible responses and HTTP 429. Meta-authored documentation was retrieved through Context7's official-documentation index, and Meta's official Postman collection was retrieved through web search. These are useful specification checks; their indexing freshness and this app's dashboard configuration were not independently verified. No live Meta API calls were made.

| Source | Evidence retrieved / use |
| --- | --- |
| [Meta content publishing](https://developers.facebook.com/documentation/instagram-platform/content-publishing) | Indexed requirements, carousel rules, container statuses and polling guidance. |
| [IG User media reference](https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user/media) | Indexed image/Reel/caption specifications, container expiry and creation limit. |
| [IG Container reference](https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-container) | Indexed status fields and Instagram Login permission/host requirements. |
| [Media publish reference](https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user/media_publish) | Indexed creation-ID publishing operation; some examples use Facebook Login, so do not copy their host/token family. |
| [Publishing limit reference](https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user/content_publishing_limit) | Indexed Instagram Login requirements, quota usage/configuration and a documented 50-post quota. |
| [Meta Instagram Login collection](https://www.postman.com/meta/instagram/folder/6raa77c/instagram-api-with-instagram-login) | Professional accounts, no linked Facebook Page requirement, current scope names, ads/tagging limitations. |
| [Meta API collection](https://www.postman.com/meta/instagram/documentation/6yqw8pt/instagram-api?entity=request-23987686-3fe78620-2258-44b6-893f-42d76c7200d7) | Publicly retrievable video URL, create/status/publish pattern; its Facebook Login Reel example lists 1 GB, conflicting with the indexed media reference's 300 MB. |
| [Overview](https://developers.facebook.com/documentation/instagram-platform/overview), [App Review](https://developers.facebook.com/documentation/instagram-platform/app-review), [Business Login](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login/business-login) | Existing M2 official-source findings retained. Direct current retrieval was unavailable; exact dashboard access/review requirements must be reconfirmed before activation. |

Do not present the index as proof that all current requirements are settled. Maintain a dated provider capability manifest with login type, pinned version, verified source, constraints and unresolved items. Existing profile code uses `v25.0`; this brief does not claim it is the latest version or authorize changing it.

### 3.2 Permission and account boundaries

| Capability | Required boundary |
| --- | --- |
| Current connected profile | `instagram_business_basic` plus existing `profile-v1` consent. Keep working as read-only. |
| Photo/carousel/Reel publishing | Instagram Login requires **both** `instagram_business_basic` and **`instagram_business_content_publish`**, with an Instagram User access token on `graph.instagram.com`. [Publishing requirements](https://developers.facebook.com/documentation/instagram-platform/content-publishing) |
| AI generation | A separate WebC data-use choice, role and budget; a Meta permission does not authorize transmitting data to a model. |
| Published-content analysis | Separate opt-in, selected posts/fields and endpoint-specific permissions. Profile consent alone is insufficient. |
| Scheduling | WebC execution authorization for an exact approved action/time. Scheduling is not an additional OAuth scope. |

Business and Creator accounts are eligible Professional accounts; do not promise Personal-account support. Instagram Login does not require a Facebook Page. Do not mix in Facebook Login's `instagram_basic`, `instagram_content_publish`, Page tokens or Pages scopes. Do not use deprecated `business_*` scope names. [Meta Instagram Login collection](https://www.postman.com/meta/instagram/folder/6raa77c/instagram-api-with-instagram-login)

For later activation, present an explicit **Enable publishing** upgrade. Explain the account, workspace, requested permission and effects before redirect. Bind the requested capability/consent version to OAuth state. Store requested permissions separately from verified granted permissions, including verification time/source and connection/account identity. Cancellation or a partial grant keeps basic access usable; it does not create a publish capability. An undocumented permission-inspection endpoint must not be invented. If the selected official flow cannot establish the publishing grant, keep it `unknown` and block writes pending a documented verification method.

Standard Access covers the appropriate owned/managed/app-role development scenario; unrelated customer accounts require Advanced Access and App Review, with applicable business verification. This is the M2-recorded policy, to be rechecked in the actual app dashboard. App mode, permission access level and the user's granted token scopes are separate gates; an app marked Live is not sufficient evidence of all three.

Prepare, without submitting, an App Review package: exact publishing use case; least-privilege scope justification; reviewer instructions; owned test-account setup through approved secure channels; a demonstration of login, media upload, preview, approval and publish result; privacy/data-deletion documentation; retention policy; and any required successful test-call evidence. Confirm current dashboard requirements for verification and ongoing compliance. No customer onboarding while these remain unresolved.

### 3.3 Media constraints and feature caveats

The following summarizes the indexed [media reference](https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user/media); recheck before enabling real traffic.

| Type | Retrieved specification |
| --- | --- |
| Photo | JPEG, at most 8 MB, sRGB, aspect ratio 4:5 through 1.91:1; width 320–1440 px. |
| Reel | MOV/MP4; H.264/HEVC, progressive closed GOP, 4:2:0; 23–60 fps; width at most 1920; ratio 0.01:1–10:1, with 9:16 recommended; 3 seconds–15 minutes; 300 MB. |
| Reel encoding | No edit lists; front-loaded moov atom; VBR video up to 25 Mbps; AAC audio, at most 48 kHz, mono/stereo, 128 kbps. |
| Reel cover | JPEG, at most 8 MB, sRGB; 9:16 recommended; other ratios and feed presentation can crop. |
| Caption | At most 2,200 characters, 30 hashtags and 20 mentions in the retrieved reference; child carousel captions are unsupported. |

Carousels support up to 10 images/videos, including mixed media; cropping follows the first image, with a square default. Set a WebC minimum of two items for a carousel; route a single image to photo mode. Do not copy the consumer app's carousel limit into this API. [Publishing guide](https://developers.facebook.com/documentation/instagram-platform/content-publishing)

**Conservative WebC choices, not claims about Meta:** start with JPEG photos and image carousels; generate at most five suggested hashtags; require explicit approval of crop/transcoding; use at most 300 MB for Reel ingestion until the 300 MB versus 1 GB source conflict is resolved. Define MB-to-byte interpretation explicitly and choose a conservative decimal limit. Retain Unicode without silently splitting emoji or Telugu text; test server/provider counting differences at boundaries.

Video carousels require their own verified video specification and adapter tests. Do not assume Reel constraints or `REELS` child containers apply. Keep mixed/video carousels visibly unavailable until that matrix is verified. Reel cover and `share_to_feed` support also require version/account evidence. Photo/carousel preview must show the crop actually approved.

Stories are out of the M3 default scope. Meta's Facebook Login collection describes a Business-only Stories caveat; do not infer Instagram Login/Creator support from that example. Ads, shopping/branded tags, collaborators, music-library selection, interactive stickers, filters and arbitrary tagging are not promised. The Instagram Login collection specifically limits ads/tagging. Any future feature needs its own capability check, rights review and consent. Text-only feed posts are not supported by this proposed workflow; require valid media.

**Quota uncertainty:** the retrieved publishing-limit reference and indexed carousel section say 50 per rolling 24 hours; search surfaced reports of a 100-post guide value, but that portion was not independently retrieved from Meta. Do not hard-code either as a guaranteed allowance. At later live execution, query the supported `content_publishing_limit` edge, use returned quota configuration/usage and provider errors, then apply the stricter WebC budget. Unknown quota blocks live publishing. A carousel counts as one published post, but its children consume creation requests. The indexed media reference separately lists 400 containers per rolling 24 hours and 24-hour expiry. [Limit reference](https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user/content_publishing_limit)

## 4. Product scope and user experience

### Content assistance

- Generate bounded sets of ideas, hooks, captions, calls to action and relevant hashtags from a user brief and optional approved brand context.
- Inputs: selected language, audience, objective, tone, length, supplied facts and optional selected media. Support English and evaluate Telugu before claiming Telugu quality; allow explicit language override.
- Offer variants, rewrite/shorten/translate, and regenerate a chosen variant. Preserve user edits; generation must never replace a draft silently.
- Separate factual inputs from suggestions. Flag unsupported claims; do not fabricate prices, offers, testimonials, analytics or trending-hashtag evidence.
- Return a validated structured result with bounded lengths. Save only selected outputs as a versioned draft. Record model/prompt-policy version, usage and synthetic/live mode without logging raw prompts.
- Mock model by default. Later real model use is an explicit data-recipient/cost choice. No publishing token, signed media URL, credential or unrelated workspace data enters model context.
- AI image generation is an optional later extension, not necessary for uploading/publishing user images. It needs separate cost, rights and moderation gates.

### Media library and composer

- Upload/select/reorder/replace/remove images and supported videos; show progress, cancellation, validation errors, thumbnails, byte/dimension/duration details and usage references.
- Keep originals and approved derivatives distinct. Offer crop/resize/compression only with a visible preview; every derivative has an immutable version/hash. Never alter approved bytes in place.
- Preview target account, format, final caption/hashtags/mentions, media order/crop, Reel cover/audio and schedule timezone. Explain that Meta may recompress/crop; preview is an approximation.
- Permit alt text authoring locally; send it only where the pinned endpoint documents support. Do not advertise inaccessible fields as successfully published.
- Show clear states: draft, validating, needs changes, awaiting approval, approved, scheduled, preparing, publishing, reconciling, published, failed, canceled and needs attention.
- Provide actionable errors without raw provider payloads. A mock success says **Simulated publish**, with no fabricated Instagram permalink.
- Preserve light/dark themes, keyboard focus, screen-reader announcements and 320/375/390/430 px layouts; include drag-free media ordering and accessible confirmations.

### Explicit human control

The final review shows account identity, complete caption, ordered media, transformations, time and timezone. Approval authorizes one exact action. A model may prepare a draft or request review; it cannot approve its own content, change roles or enable live mode. Bulk approval and recurring autonomous campaigns are deferred.

## 5. Architecture and implementation map

Retain the existing Worker/API and MCP boundaries; `apps/control-api` is currently reserved, not a separate working backend. Add focused modules rather than rebuilding authentication or OAuth.

```text
Web studio / constrained MCP tools
  -> verified identity + live D1 membership
  -> draft / media / generation / approval service
  -> atomic approval consumption + job/outbox + budget reservation
  -> local dispatcher and durable job state
  -> execution-time policy and connection checks
  -> typed mock publishing adapter
  -> status / reconciliation / redacted audit
```

| Location | Proposed work |
| --- | --- |
| `apps/web/src` | Composer, media library, idea/caption controls, previews, approvals, schedule/job views. Preserve current App/theme structure while extracting focused components as needed. |
| `apps/mcp-server/src` | Authenticated routes and orchestration services; no token exposure; separate local publish-mode capability from OAuth flags. |
| `packages/integrations/src` | Publishing contract, deterministic mock, typed errors/capability manifest; document future fixed Meta endpoints. Keep the read adapter intact. |
| `packages/data/src` | Tenant-scoped media/draft-version/approval/job repositories and atomic transitions. |
| `packages/security/src` | Content canonicalization/hash binding, approval checks, upload capabilities and narrow execution context. |
| `migrations` | Next unused additive migrations after existing 0001–0006; preserve all existing rows and constraints through tested table rebuilds where necessary. |
| `tests`, `scripts` | Synthetic provider/media/model fixtures, fake clock, D1 concurrency/runtime tests and UI regressions. |

Proposed interfaces: `ContentGenerationAdapter.generate`, `MediaStore.beginUpload/finalize/read/delete`, `InstagramPublishingAdapter.createPhoto/createCarouselChild/createCarousel/createReel/getContainerStatus/publish/getPublishingLimit`. Inputs are validated typed records; adapters do not accept arbitrary destinations, caller-supplied tokens or privileged contexts.

Conceptual API resources under `/api/organizations/:org`: media upload intents/finalization/list/delete; draft versions and preview; generation requests; approval requests/decisions; publish jobs; schedule/cancel/status. Exact paths are implementation choices. All JSON mutations retain existing content-type guards. Large media requires a separate bounded binary upload path; do not raise the existing global 16 KiB JSON limit or embed base64 media in drafts/MCP calls.

MCP can expose draft generation, preview, approval-request creation and job status through shared services. Actual approval remains in authenticated human UI for M3. Any future enqueue tool requires an already-approved immutable action and the same server checks; tool annotations are not authorization.

## 6. Data model, tenant isolation and permissions

Proposed logical records (final names chosen during design review):

| Record | Required fields/invariants |
| --- | --- |
| Media asset/version | organization, asset/version IDs, owner, storage key, hash, byte count, detected type, dimensions/duration, validation/policy version, lifecycle state, reference count and deletion deadline. |
| Draft/version | organization, draft/version IDs, immutable final text, ordered media versions/hashes, format, connection/account binding, cover/options, creator and optimistic concurrency version. |
| Connection capability | requested/granted permissions, consent version, verification source/time, account identity, capability generation; separate from rotating token version. |
| Approval | exact canonical action digest, approver, draft version, account/connection generation, action, schedule/timezone, expiry, policy version, state and consume reference. |
| Job/outbox | organization, operation ID, unique idempotency key, approval, due time, deadline, state, attempts, next attempt, lease/fencing generation and cancel flag. |
| Provider attempt | job/attempt/phase, child/parent container IDs, started/completed times, safe error classification, publish-result ID and reconciliation state. |
| Budget/audit | reserved/actual usage, bounded event metadata, correlation ID, actor or delegated executor, state transition, reason and retention deadline. |

Every query, blob access, cache key, upload capability, queue payload and status lookup is tenant-scoped. Use composite keys/foreign keys and current membership predicates; D1 does not provide Postgres RLS. Never accept an organization/role from a prompt, header or model as authority. Guessed cross-tenant IDs return the same unavailable response. Avoid cross-tenant content-hash deduplication because it can leak existence.

Proposed local role policy: member may read permitted drafts/previews/status; admin may generate, upload and edit; owner may additionally approve, schedule/publish and configure budgets/delegation. This deliberately adds no publishing authority to all existing admins. If owner-approved admin publishing is desired, model an explicit capability grant. All applicable grants and the approver's membership are rechecked at execution.

Scheduled work uses a narrow server-created execution mandate: tenant, original requester/approver, approved digest, exact connection, allowed operation, due window and expiry. Do not store a browser JWT for later use or invent an all-powerful cron user. The dispatcher loads the job from trusted storage and rechecks membership/capabilities. Revoked approvers/requesters, removed members, suspended organizations or changed account bindings block execution.

## 7. Media validation, hosting and lifecycle

### Upload and validation pipeline

1. Authenticate and reserve tenant storage/upload budget. Issue an opaque short-lived upload intent bound to organization, actor, asset, expected size/type and maximum bytes.
2. Stream to quarantine with enforced byte/time limits. Ignore filenames/extensions as proof; sniff signatures, decode/probe and reject mismatches, truncated files, polyglots and decompression bombs.
3. Enforce dimensions, pixel count, duration, tracks/codecs and container constraints. Reject active content such as HTML/SVG and unsupported archives. Handle HEIC/PNG/WebP only through an explicitly supported safe conversion path; otherwise explain the accepted formats.
4. Strip location/EXIF and unnecessary metadata from approved publish derivatives. Use bounded, isolated trusted media processing; never pass model-supplied shell commands or arguments to a decoder/transcoder. Scan/quarantine policy must fail closed when required processing is unavailable.
5. Finalize an immutable version with server-computed hash and validation record. Interrupted or stale upload intents cannot become publishable by calling finalize again.
6. Render previews from authorized media reads. Recheck the exact bytes/version before creating a publish job and before provider submission.

For the first local slice use synthetic JPEG/video fixtures and a filesystem/in-memory adapter under ignored test storage; no real bucket or tunnel. An emulator may be added only if it keeps existing cloud-binding boundary assertions intact. Do not weaken those assertions for convenience.

### Future secure Meta retrieval design

The URL-fetch publishing flow requires Meta to retrieve media without a WebC session. Private originals remain private. After approval, issue a narrowly scoped HTTPS retrieval capability for only the immutable publish derivative. Use a short-lived signed URL or opaque proxy token, with expiry long enough for the processing/retry window plus bounded grace; create it just before submission, not when a post is scheduled weeks ahead.

This URL is a bearer capability: anyone possessing it may fetch until expiry. Do not claim it is private to Meta merely because it is unguessable. Do not return it to the model, analytics, audit logs or ordinary UI; redact queries/paths at the platform/CDN layer. It must support the required GET/HEAD/range behavior without login, captcha, cookies or redirect chains. Disable listing and unintended caching; never publish an entire bucket. Host immutable bytes with correct content type and test expiry, range retrieval and cache invalidation.

The application should submit only URLs it minted for owned media. Arbitrary remote-URL import is deferred. If later enabled, enforce HTTPS allowlists, DNS/IP checks on every redirect, private/link-local/metadata-network denial, bounded bytes/time and DNS-rebinding defenses. Never forward credentials to an upload URL or redirected host.

Do not provision this hosting now. Local tests must mock Meta retrieval, including expired URL, unauthorized access, wrong MIME, range requests, timeout and checksum mismatch. A public-network retrieval canary is a later owner-approved test.

### Retention proposal for review

| Category | Proposed default, configurable before live use |
| --- | --- |
| Incomplete/quarantined uploads | Clean within 24 hours; rejected bytes removed promptly after a bounded diagnostic interval. |
| Unreferenced draft assets | 30 days with visible expiry and user deletion. |
| Scheduled/reconciling assets | Pin exact versions through the job's bounded deadline/reconciliation period; no indefinite retention. |
| Published transport copies | Revoke retrieval capability after confirmed ingestion/outcome and bounded grace; delete temporary derivatives within 24 hours after terminal resolution unless still used by a draft. |
| Original user media | User-visible library policy, proposed 30 days after last reference; deletion can be requested earlier. |
| Audit/job metadata | Proposed 90 days, minimal/redacted; confirm contractual/legal needs before launch. |

These are product proposals, not legal requirements. Cleanup is idempotent and tenant-scoped, with reference checks and orphan/multipart cleanup. Delete requests cancel pending jobs, revoke media capabilities and enqueue erasure; show pending versus completed honestly. Do not delete bytes required by an unresolved publish without recording the resulting limitation.

Disconnect immediately disables future execution and removes credential access. Distinguish disconnect from deleting a user's independently uploaded library and from deleting Instagram posts. Provider data-deletion callbacks must now account for new Meta-derived records and selected analysis data; M2's old assumption that deleting credentials removes all Meta data will no longer suffice. Preserve callback signature/namespace/replay protections. Backups and restores need tombstones so deleted grants/assets/jobs do not silently reappear. Removing local media cannot retract an already published Instagram post; document manual provider-side remediation unless a separately verified delete feature exists.

## 8. Approval and publish execution protocol

Canonicalize a complete approved manifest: tenant, immutable account/connection generation, draft version, exact Unicode text, ordered media hashes, cover hash, format/options, scheduled UTC instant plus user timezone, policy version and operation ID. Hash a deterministic encoding. Do not approve mutable storage URLs; bind the media hashes and let transport capabilities rotate without changing content.

Any text, media/order/crop/cover, account, format, publish-option or schedule change creates a new version and invalidates approval. A normal token refresh need not invalidate content approval if the account, capabilities and consent generation remain unchanged. Approval has a configurable expiry appropriate to the scheduled due window; expired/replayed approvals fail closed.

Atomically consume the approval, reserve the unique idempotency key and budget, and insert the job/outbox event. Test conditional writes in D1; do not rely on a read-then-write check or in-memory lock. If an external queue is later used, an outbox bridges DB/queue delivery; do not claim a transaction spanning Meta and D1.

Proposed state progression:

`draft → validated → awaiting_approval → approved → queued/scheduled → preparing → ready → publishing → published`

Branches include `blocked_permission`, `blocked_budget`, `retry_wait`, `reconciling`, `needs_attention`, `failed`, `canceled`, `expired`. Every transition has allowed predecessors and a compare-and-swap version. Persist the outcome before acknowledging a delivery.

### Meta flow to model locally and verify before later activation

Use the Instagram Login host and a pinned, supported version. Server-only credentials never enter job payloads or browser responses.

1. At execution, recheck flags, mandate, live membership, approval binding, connection/account identity, consent/scopes, token expiry, media integrity and budgets/quota.
2. Mint retrieval URLs only for approved media versions; record sanitized attempt intent before egress.
3. Photo: create a container with `POST /{ig-user-id}/media`, approved image URL and caption.
4. Carousel: create ordered child containers using the appropriate `is_carousel_item` contract; wait for children as required; create a `CAROUSEL` parent with their IDs and the parent caption. Never publish children individually. A failed child prevents parent publication.
5. Reel: create `media_type=REELS` with approved video URL and only verified options. Poll processing rather than assuming creation means upload completion.
6. Persist returned container IDs immediately. Read `GET /{container-id}?fields=status_code,status`; `FINISHED` is readiness, not publication. `IN_PROGRESS` waits; `ERROR` is classified; `EXPIRED` needs a controlled recovery; `PUBLISHED` forbids another blind publish.
7. Immediately before the irreversible call, recheck cancellation, mandate and connection. Invoke `POST /{ig-user-id}/media_publish` with the saved `creation_id`.
8. Save returned media ID and terminal outcome atomically with audit. Retrieve a permalink only through a verified supported read and permission; otherwise show confirmed status without fabricating a link.

Container states and the recommendation to poll roughly once a minute for up to five minutes come from [Meta's indexed publishing guide](https://developers.facebook.com/documentation/instagram-platform/content-publishing). Treat that as an initial polling budget, then enter bounded reconciliation/attention rather than declaring an in-progress video permanently failed. Pending containers expire after 24 hours. Schedule content in WebC and create containers close to the due time; do not create them weeks in advance or assume a native `scheduled_publish_time` parameter exists.

## 9. Reliability, cancellation and scheduling

**At-most-one intended publish, not an exactly-once provider guarantee:** a local idempotency key deduplicates requests/deliveries but does not make Meta's external side effect transactional.

| Failure | Required behavior |
| --- | --- |
| Repeated click / same idempotency key | Return the existing operation. Same key with different payload is a conflict. |
| Duplicate queue delivery / two workers | Conditional lease plus fencing generation; one execution owner. A stale worker cannot commit state. |
| Crash before provider call | Recover from durable intent if no request could have escaped. |
| Create-container timeout | Record uncertain creation; avoid container storms. Reconcile where possible; any replacement is bounded and must not bypass a possible publish. |
| Publish timeout, lost response or crash after Meta success | Enter `reconciling`; query the saved container. Never create and publish a replacement blindly. |
| Published status without returned media ID | Record published outcome with unresolved reference; recover only through verified APIs/manual evidence. Do not mark failed and repost. |
| Unknown outcome cannot be resolved | `needs_attention`; no automatic repost. Operator review must establish what happened. |
| 429 or provider throttle | Respect retry guidance, exponential backoff with jitter and per-account concurrency; preserve schedule deadline. |
| 5xx/network failure | Retry safe reads with bounds; mutating calls require phase-specific reconciliation first. |
| Invalid media / missing permission / revoked token | No generic retry loop. Show correction or reconnect requirement and stop future attempts. |
| Expired container | Recreate only after confirming no publication, valid unchanged approval and due window, with bounded attempts; otherwise request review. |
| Budget/store/audit failure | Fail before new side effects. If side effect may already have occurred, persist/reconcile the uncertainty and stop further writes. |

Suggested local policy: one active publish per account; at most three transient request retries per phase, capped backoff and an absolute job deadline. Treat those as configurable WebC limits, not Meta requirements. Read usage headers only if documented for the chosen flow. Distinguish container-creation quota, publish quota, general API limits and WebC budgets. The same provider account connected in multiple organizations shares provider quotas; coordinate internally by an opaque account key without disclosing other tenants' activity.

Lease expiry does not prove an external request finished. A successor seeing an in-flight publish intent reconciles instead of sending another publish; fencing alone cannot stop a stale network request already sent.

Scheduling stores UTC and an IANA timezone; default to the user's selected zone (Asia/Kolkata for this owner), never the server's local zone. Show the converted date/time before approval. Test DST gaps/folds, clock skew and timezone changes. Reordering/rescheduling requires new approval. Proposed late policy: publish only within an approved grace window, initially 15 minutes; after that mark missed/needs review. A backlog must not burst-post after restart.

The local scheduler works only while the local process runs. Persist due jobs and safely resume after restart; communicate that a sleeping/offline laptop cannot guarantee on-time delivery. Reliable hosted scheduling is a later separately approved deployment decision, not something local tests can certify.

Cancel atomically before provider submission when possible. If publish is already in flight, report cancellation requested/outcome pending; finish reconciliation and report a published result honestly. Neither cancel nor rollback promises to undo an Instagram post. Disconnect, consent withdrawal, role removal and kill switches stop new egress and pending jobs. Safe status reconciliation may require a separately authorized narrow read; after token deletion, unresolved outcomes may need owner inspection in Instagram.

## 10. Safety, audit and operational controls

- Treat prompts, captions, OCR, filenames and provider errors as untrusted data. Content cannot grant permissions, select a credential, approve a post or change tool policy.
- Require rights to images/video/audio and consent for identifiable people where applicable. Flag risky personal information, impersonation, unsupported regulated claims and obvious abuse for human review; avoid spam and unsolicited mass mentions.
- Separate content safety checks from authorization. Passing moderation is not permission to publish. Fail closed if a required validator is unavailable.
- Keep provider credentials encrypted and server-only; preserve fixed endpoints, bounded response reads, timeout controls, exact ID strings and `redirect: manual` plus explicit redirect rejection for workerd.
- Use independent global/tenant/account publishing kill switches and a mock-only runtime default. OAuth being enabled must not enable publishing. Test misconfiguration and deployment environment combinations.
- Avoid broad origin/CSP exceptions for uploads; scope media origins and tokenized retrieval paths. Existing in-memory ingress throttles are defense-in-depth, not a durable global cost limiter.
- Audit upload/finalize/delete, generation request/result, draft version, approval/rejection/expiry, enqueue/cancel, attempts/retries, reconciliation, publication, permission changes and cleanup. Include actor, tenant, operation ID, policy/digest reference, timestamps and fixed result categories.
- Do not put raw prompts, captions, media bytes, tokens, authorization codes, cookies, signed URLs or raw provider responses in logs/audits. Content hashes remain tenant-scoped sensitive metadata; use restricted references where possible.
- Make audit and job status visible only to authorized users; add bounded filtering by draft/job/date/outcome. Track queue age, failures, retries, unknown outcomes, storage usage and estimated/actual spend without external telemetry by default.
- Document incident actions: disable publishing, prevent new jobs, reconcile in-flight outcomes, revoke compromised access through approved means, rotate keys, purge capabilities, notify the owner and preserve minimal evidence. Do not claim append-only application audits are tamper-proof against database administrators.

## 11. Costs and budgets

Local acceptance has **zero paid provider calls**. Do not enable billing, buy credits, upgrade a plan or assume existing free tiers cover the future system. Current vendor prices were not verified for this brief; price selection is an activation task.

Cost model: model input/output tokens + image/vision processing if enabled + media decoding/transcoding compute + storage GB-month + object PUT/GET and retrieval/egress + Worker/queue execution + database reads/writes + retained logs/backups. Retries, polls, thumbnails and abandoned uploads count too.

Use versioned price configuration and currency; estimate before work, atomically reserve a maximum allowance, then settle actual usage/release unused reservation. Unknown model prices block paid execution. Handle failures and crash recovery without creating free unlimited retries or charging a reservation twice.

Proposed local defaults for tests: three generation variants/request; five suggested hashtags; ten generation requests/tenant/day; ten simulated posts/account/day; one active publish/account; 1 GB media/tenant; a ten-minute generation/media-processing deadline. Byte limits per format still apply. These are reviewable product defaults, not provider limits. Paid spending cap starts at zero; owner selects tenant and global currency budgets before a real model is used. Enforce limits on the server, with an 80% warning and a hard cap; never silently upgrade or fall back to a more expensive model.

## 12. Phased plan and acceptance criteria

All phases below begin NOT_STARTED. The documentation task alone can be DONE. Priorities assume local mocks and existing packages; no delivery-date promise depends on external App Review.

| Task / phase | Dependencies and deliverables | Acceptance evidence |
| --- | --- | --- |
| M3-00 — Baseline and contracts | Re-read handoff/Git; review this brief; inventory current routes; choose capability/permission and migration designs; retain M2 open gates. | Boundary/type/test/build baseline recorded; API, schema, state machine and constraint manifest reviewed; no live flag enabled. |
| M3-01 — Media foundation | M3-00; quarantine/upload intents, immutable versions, validation, library UI, cleanup and local storage adapter. | Good/bad images, oversize/decode bombs, canceled uploads, tenant isolation, safe previews and reference-aware deletion pass. |
| M3-02 — AI drafting | M3-00; bounded model interface/mock, ideas/captions/hashtags, language selection, generation consent and cost ledger. | Deterministic outputs; malformed/injection responses rejected; user edits preserved; language/Unicode tests; no paid/network calls. |
| M3-03 — Composer and exact approval | M3-01/02; final preview, revision hash, owner approval and optimistic concurrency. | Every content/account/media/schedule change invalidates approval; expired/replayed/cross-tenant approvals denied; accessible mobile UI passes. |
| M3-04 — Photo publishing simulation | M3-03; job/outbox, mock photo container/status/publish adapter, idempotency and audit. | Double-click/concurrent workers/crash checkpoints produce one intended simulated publish; ambiguous outcomes never repost automatically. |
| M3-05 — Scheduling and recovery | M3-04; durable due times, delegated execution policy, cancellation, quotas/backoff and restart recovery. | Fake-clock due/DST/missed-time tests; role removal/disconnect blocks egress; 429 and uncertain-result recovery proven. |
| M3-06 — Image carousel and Reel simulation | M3-01/04/05; ordered carousel children/parent, video validation/probing, Reel cover and processing states. | Partial child failure prevents publish; order/hash retained; video status/expiry/codec boundaries pass. Mixed/video carousel remains capability-gated until separately verified. |
| M3-07 — Security, lifecycle and review pack | All preceding phases; full two-tenant matrix, cleanup/deletion/restore, budget exhaustion, responsive UX, runbooks and updated docs. | Required checks pass; synthetic full journey demonstrated; sources/uncertainties and residual M2 risks documented; owner can review a concrete M3 candidate. |
| M3-LIVE — Separate activation, not authorized | Owner approves M3 and then the specific staging resources, publishing permission upgrade, real test account/content and test actions. | Current official constraints/dashboard verified; grants established; media retrieval canary and approved real photo/carousel/Reel tests succeed; unknown outcomes and stop procedure checked. No production rollout implied. |

### Required test matrix for local implementation

- Two tenants, same actor in different roles, removed member, suspended organization, guessed media/draft/approval/job IDs, cross-tenant blob/queue/cache access.
- Existing profile-only connection remains read-only; missing/partial/unknown publishing grants; upgrade denial; scope withdrawal; token refresh and account replacement races.
- Upload intent replay, MIME spoofing, excessive pixels/bytes/duration, interrupted streams, corrupt metadata, path traversal, unauthorized download, stale signed URL and deletion during processing.
- Approval hash changes for emoji/Telugu/newlines/media order/crop/cover/account/time; simultaneous approval/enqueue/cancel; stale version conflict.
- Crash before/after each durable write and external request, including Meta success before local persistence; duplicate delivery; lease takeover; audit/store outage; provider malformed/oversized/redirect responses.
- Container statuses `IN_PROGRESS`, `FINISHED`, `ERROR`, `EXPIRED`, `PUBLISHED`; carousel partial success; quota exhaustion; polling/retry ceilings; uncertain publish without media ID.
- Prompt injection embedded in text/image metadata, unauthorized model inputs, malformed generated JSON, model timeout, cost reservation races, tenant budget exhaustion and no credential leakage.
- Fake-clock scheduling, process restart, missed deadlines, cancellation races, deauthorization/data-deletion propagation and tombstone-safe restore.
- Browser full journey with synthetic Clerk/API data in light/dark themes, mobile widths and keyboard/screen-reader behavior. Separate mocked browser tests from integrated local D1/Worker tests.

Use generated identities, synthetic media and fake tokens. Tests must fail on any unintended real model/Meta egress. Run runtime-specific provider transport tests in Miniflare/workerd; Node-only success is insufficient. Use invariant/mutation tests for duplicate prevention and approval guards rather than tests that merely copy implementation.

Required repository check: `npm run check`. After relevant UI/integration work run `node scripts/ui-test.mjs` and `node scripts/smoke-synthetic.mjs`; the latter supplies synthetic authentication locally. Migration rehearsals use isolated test databases only. No public callback/tunnel is needed. Record actual commands/results; do not relabel older passes as new results.

## 13. Definition of done and Astra's first action

**M3 local complete** means a user can create AI-assisted drafts with mock generation, manage validated media, preview, approve exact content, simulate immediate/scheduled photos/image carousels/Reels, cancel safely and inspect a coherent audit trail. All negative/security/reliability cases above have evidence; media lifecycle and budget enforcement work; existing M2 behavior is preserved. Unsupported features remain clearly gated. No live publish capability is enabled merely to demonstrate completion.

**Live acceptance** is a separate record, after explicit owner approval. It requires the permission upgrade, account/version capabilities, retrieval hosting, quota behavior, reviewed token/callback lifecycle, price/retention choices and controlled real outcomes. M2 lifecycle gaps and external customer App Review cannot be declared complete using mocks.

**Astra: start with M3-00.** Review the proposed role policy, grant-verification method, exact approval manifest, D1 transaction/outbox design and media storage boundary. Then build the smallest vertical local slice: JPEG upload → caption draft → preview → owner approval → one mock photo publish with durable result. Add scheduling/recovery before broadening formats. Keep the current connected account untouched throughout local development.

For each increment update `CURRENT_STATE.md` and `TASK_TRACKER.md` with the same checkpoint, append decisions, list files changed and actual checks, and identify the next local task. Present unresolved provider questions as activation blockers while continuing independent mock work. Never request deployment merely to finish a local acceptance test.

## 14. Findings that must remain visible at handoff

1. Connected/basic-profile access does not equal publishing permission.
2. Existing DB CHECK constraints and `profile-v1` predicates need a deliberate migration path.
3. M2's missing-permissions fallback cannot establish new write authority.
4. Direct current Meta documentation was rate-limited; indexed official specifications and the official collection disagree on Reel size. Quota values also require runtime confirmation.
5. Callback namespace/signing context and lifecycle acceptance remain separate from successful OAuth.
6. Local scheduling cannot guarantee execution while the machine is asleep/offline.
7. An ambiguous publish outcome is a reconciliation problem, never permission to repost blindly.
8. All implementation phases and live tests remain pending; this file is the reviewable plan.

## 15. Checks performed while preparing this brief

- `npm run check`: PASS — boundary/instruction parity checks, TypeScript, 61 tests (0 failed/skipped), Worker dry-run bundle and Vite build. No deployment occurred.
- `git diff --check`: PASS for tracked documentation changes at review; new brief also checked separately before delivery.
- UI and smoke suites: NOT RUN for this documentation-only change; their earlier results were not reused as current evidence.
- Live Meta/model/storage tests: NOT RUN. No credentials, account settings or cloud resources were changed.
- Implementation/source/configuration files were not edited. The pre-existing `.gitignore` change was preserved.

## H025 architecture checkpoint — 2026-10-24

The current baseline is m3-ai-content-studio at 0eb1308, containing H022-H024. See [H025 review and dependency plan](H025_ARCHITECTURE_REVIEW.md), [R2 proposal](H025_A_R2_ARCHITECTURE.md), [Instagram publishing proposal](H025_B_INSTAGRAM_PUBLISHING_ARCHITECTURE.md) and [engineering playbook](ENGINEERING_PLAYBOOK.md). These dated findings supersede older readiness claims where they differ. Existing local media and synthetic publishing are partial foundations; durable R2, real grants, publishing and scheduling remain pending. H025 makes no feature or cloud changes. Owner design review precedes implementation; live actions require separate authorization.