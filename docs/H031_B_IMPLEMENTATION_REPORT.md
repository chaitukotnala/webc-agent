# H031-B — private media capability implementation

Date: 2026-10-26 (Asia/Calcutta). Developer: Codex, owner-assigned implementation role. Branch: `m3-ai-content-studio`; starting HEAD: `6918515ffe1e6c2414a1e1672789917513fcb000`.

## Outcome and acceptance boundary

Implemented the signed capability broker, private-R2 delivery service, explicit Worker GET/HEAD ingress, durable issuance/request evidence, bounded request accounting and optional mock-dispatch integration. **Real delivery remains unavailable because no vetted Worker JPEG decoder/color validator is installed.** This is the explicit fail-closed dependency fallback authorized in the H031-B attachment, not a claim of completed trusted JPEG processing or staging readiness. `publishEligible:false` remains unchanged everywhere. No browser or environment flag can substitute a trusted validator.

The test-only verifier is explicitly `assurance:synthetic`, accepts a synthetic structural fixture, and is injected in local test composition. It is not shipped as the default validator, is rejected in staging composition, and does not prove entropy decoding, sRGB, ICC conversion or production resource bounds. The default Worker exports `createWorker()` with a null trusted verifier; even setting both feature flags true cannot serve media or enable real publishing.

Owner `.gitignore`, `.vscode/settings.json` and pre-existing local-integration documentation changes were preserved. No credentials were read from owner configuration or changed. No deployment, remote migration, public bucket change, Meta request, paid service activation, commit, push or merge occurred.

## Architecture clarifications under C1–C8

| Condition | Implemented resolution |
| --- | --- |
| C1 — consent lifetime | No reinterpretation of B2 expiry. Both issuance and retrieval require the original unexpired approval/job; token expiry is capped at that deadline. Existing due+15-minute mutation fences remain intact. Retrieval can outlive a 30-second dispatcher lease, never the approval deadline |
| C2 — states/revocation | Mint requires `claimed` with the exact active dispatcher lease. Retrieval allows only `creating`, `processing`, `create_unknown`. It checks `cancel_requested`, invalidations, completion, active owner/user/org, pins and held budget. Cancellation of an uncertain job revokes delivery without inventing a terminal outcome or releasing its pins |
| C3 — persistence | Additive migration `0016_media_delivery.sql`; stores token hashes, immutable bindings, validation implementation/assurance and separate delivery evidence. No changes to 0001–0015 and no unsupported 0014 `egress` event |
| C4 — trusted validation | No new decoder dependency or paid Images binding introduced. Existing structural checks remain necessary but insufficient. Missing trusted validation fails closed. The exact remaining decoder acceptance work is listed below |
| C5 — bounded reads | Reuses H026 `R2MediaStorageAdapter.readVerified` through tenant-authorized `MediaStore`; checksum, metadata, size and actual bytes verified before Response construction. HEAD performs the same checks, then omits the body. No streaming-before-hash or range implementation |
| C6 — budget evidence | Chooses the architecture's durable D1 accounting alternative, as permitted by the review conditions. Atomic 10 requests per 60-second window and 100 total per issuance, plus finite TTL; reserves before expensive reads. No new coordination/storage system |
| C7 — crypto/ingress | Purpose-separated HMAC-SHA256, canonical strict bounded token, active mint key vs verify-only rotation keys, persisted issuance hash, exact origin, mounted before Clerk/OAuth/SPA. No unauthenticated issuance endpoint |
| C8 — activation | Independent public delivery/publishing switch names default false in the inert staging template. Staging preparation rejects activation and signing keys in public vars. Reuses configured staging origin and private R2 binding; no new hostname/live transport |

## Files and integration

- `packages/security/src/media-capability.ts`: portable Web Crypto HMAC signer/verifier; 512-character token limit; canonical purpose, key ID, organization/job/asset/hash, connection generation, issued/expiry timestamps and random nonce. Unknown keys/malformed/noncanonical tokens return no authority. No claim that all rejection paths are constant-time.
- `apps/mcp-server/src/media-delivery.ts`: internal owner-authorized issuance and capability-scoped retrieval, live B1/B2 proof reuse, persisted hash matching, transactional budget/evidence, final authorization fence, bounded private storage and generic empty error responses.
- `apps/mcp-server/src/trusted-media.ts`: trusted-verifier contract, structural/dimension/hash/MIME preconditions, and explicit unavailable default. No client-derived eligibility or automatic transformation of an already approved hash.
- `apps/mcp-server/src/media-delivery-config.ts`: strict server-only key parsing, exact local/staging origin, private R2 and D1 requirements, credential-key usability, TTL bounds, staging owner allowlist and synthetic-verifier rejection outside local tests.
- `apps/mcp-server/src/index.ts`: exact `/media/egress/:token` GET/HEAD ingress before Clerk and SPA fallback. All existing application/session routes retain their authentication.
- `apps/mcp-server/src/photo-dispatcher.ts`: optional internal media-delivery dependency; issue before create intent, repeat authorization afterward. Existing default mock transport and synthetic `media.invalid` flow remain unchanged. The Meta adapter still rejects real image URLs and has no live fetch composition.
- `migrations/0016_media_delivery.sql`: additive issuance, event and completion-marker tables, foreign keys, unique constraints, expiry/history indexes and immutable binding/event triggers.
- `infra/cloudflare/wrangler.staging.json`, `scripts/staging.mjs`, `scripts/check-boundaries.mjs`: inert switches, public-variable validation and secret exclusions.
- `tests/media-delivery.test.ts`: synthetic crypto, Worker-handler, real local D1/R2, race, fault, lifecycle, mock-dispatch and migration regressions.
- Agent handoffs and this report.

## Authorization, failure and retention behavior

Issuance requires the authenticated initiating owner and exact dispatcher lease. It reuses `PhotoPublishingStore.dispatchProof` for canonical manifest, current draft, verified Professional account/grant/scopes/generation, usable purpose-encrypted credential and immutable media proof. The resulting capability delegates only retrieval for that persisted owner/job. Retrieval derives the actor from the signed-and-persisted issuance, never from a request tenant header, cookie or claimed user. That scoped principal is internal to this service; it cannot authenticate an API/MCP session. Live SQL membership/role and authorization are checked again after asynchronous validation.

Exactly one issuance is allowed per job. Only the token hash is stored; raw tokens, signatures, URLs, decrypted credentials and signing keys are absent from the audit tables. If issuance commits but its response is lost, a subsequent attempt fails closed instead of minting another URL. Since no create intent was recorded, the dispatcher may block safely; owner review/new explicit publishing authorization is needed. No replacement URL is issued for an uncertain container. This deliberately conservative availability limitation avoids storing a recoverable bearer URL or replaying external effects.

Reservation and its audit record are one D1 batch. A failed batch exposes no bytes and rolls back both. A crash after reservation consumes budget conservatively. A `verified` event records successful validation/authorization before response construction, **not proof the remote recipient received the complete body**. Delivery cancellation after that event or a lost response does not undo the record. Repeated authorized GET/HEAD is intentional for crawler retries, subject to the same live fences and durable budget.

The capability never creates another media reference: it uses the existing job pin. Terminal cleanup remains owned by B3; uncertain outcomes retain pins/budgets even after delivery expires or is revoked. The new ledger retains immutable evidence and has no automatic retention deletion. A separately reviewed retention policy is needed before sustained use; no historical data is deleted in this checkpoint.

Errors contain no body or diagnostic secrets. Successful responses have `image/jpeg`, exact length, `private, no-store, max-age=0`, `nosniff`, `no-referrer`, no CORS, no redirect, no ETag and `Accept-Ranges:none`. Query strings, path encodings outside the canonical token, ranges, wrong methods, wrong hosts/origins and tenant-selector headers are rejected. User-Agent/IP are not authorization. Anyone possessing a valid URL can use its remaining constrained access; this is a bearer capability, not proof of Meta identity.

## Migration and local verification

`0016` is the next unused migration after AI draft generation `0015`. It does not alter or rebuild existing tables, credentials, object operations, approvals, jobs or dispatcher constraints. New issuance rows reference the existing organization/job, organization/asset and organization/membership composite keys. Historical ciphertext and tables are compared before/after in an isolated 0001–0015 fixture upgraded to 0016, including populated H022 simulation history and durable media/grant/job records. Foreign-key integrity and indexes are checked. Missing schema or completion marker denies delivery.

Run from the repository, with no owner environment files:

```powershell
node --experimental-strip-types --test tests/media-delivery.test.ts tests/photo-dispatcher.test.ts tests/photo-dispatcher-review.test.ts
npm run check
node scripts/local-studio-test.mjs
node scripts/ui-test.mjs
node scripts/smoke-synthetic.mjs
npm run staging:prepare
git diff --check
```

Tests create ephemeral synthetic credentials and isolated Miniflare D1/R2. The capability tests execute the real Worker handler with an explicitly injected synthetic verifier and test the shipped default denying delivery. The Studio integrated test runs the built Worker and browser; its existing mock workflow remains separate from media capability delivery. A service reconstruction tests that access decisions/counters come from D1, not isolate-local maps.

Completed developer verification results:

| Check | Actual result |
| --- | --- |
| `npm run check` initial complete run | **236/236 PASS**, zero failed/canceled/skipped; boundaries, typecheck, tests and Worker/Vite builds complete; test duration 184.33s |
| `npm run check` final code | **236/236 PASS**, zero failed/canceled/skipped; boundaries, typecheck and both builds complete; test duration 180.60s; `check-final.log` |
| H031 focused cases within that full run | **22/22 PASS**; includes actual Miniflare R2/D1 and 0016 migration preservation |
| Existing B3 developer + independent regressions within full run | **33/33 PASS** |
| `node scripts/ui-test.mjs` | **21/21 PASS** |
| `node scripts/smoke-synthetic.mjs` | **PASS**, modern/legacy local Worker smoke |
| `npm run staging:prepare` | **PASS**, inert placeholder config, flags false, local dry-run only |
| Integrated local Studio | **9/9 PASS** via the identical test/harness copied under `work/h031-b/` with only import relocation and browser loopback host changed to IPv6 `localhost:5173` |
| `git diff --check` | **PASS** after removing extra trailing blank lines from new handoff entries; existing line-ending normalization warnings only |

The exact standard integrated command was attempted twice and failed **before browser checks** because an existing owner local-Studio session occupied IPv4 port 5173. That process was preserved. Inspection corrected the initial assumption that the separate UI suite occupied it (UI uses 5174). The isolated copies `work/h031-b/ipv6-harness.mjs` and `ipv6-studio-test.mjs` bind `::1` and open `http://localhost:5173`, already in the Worker's origin allowlist; no authentication, assertion or application-code changes were needed. `node work/h031-b/ipv6-studio-test.mjs` completed all nine checks against the built Worker. Standard scripts remain untouched.

Evidence logs are under ignored `work/h031-b/`. Initial focused run: 19/21 passed, two fixture failures (manual claim omitted persisted job attempts/lease); targeted reruns passed after correcting the fixture. A later populated legacy migration fixture had an INSERT arity error, corrected and rerun successfully. Assertions were retained. Final full rerun is specifically justified by a guard ensuring a future validator cannot mutate both bytes and metadata to substitute the approved hash; no new eligibility claim was introduced.

## Required owner-side configuration — documentation only

After decoder acceptance, independent capability-route QA and explicit staging approval:

1. Keep the existing `webc-agent-staging-media` bucket private. Use only native `MEDIA_BUCKET` binding with `MEDIA_STORAGE_MODE=r2`; no public R2 domain, S3 access keys or URL-fetch proxy. No actual bucket was accessed here.
2. Apply the additive migration through the separately approved remote migration process, with backup/preservation checks. Deploy old/new workers only with both switches false until schema and validator acceptance are complete. Rollback means disable delivery and retain journals, not delete/rewrite history.
3. Supply dedicated `MEDIA_EGRESS_KEYS` through the approved secret store: at most three entries with `kid`, a 32-byte random key encoded as base64, and `verifyUntil` (Unix seconds) for old verify-only keys. `MEDIA_EGRESS_ACTIVE_KID` is a nonsecret selector. Do not reuse the Instagram AES key or callback secret. No example real key is included.
4. Rotate by selecting a new active key, retaining the previous key as verify-only through outstanding tokens' maximum expiry (at most one hour), then remove it. Emergency key removal rejects all its tokens. Removing a key or reducing its verification deadline can interrupt a container fetch; never automatically recreate an uncertain container.
5. Retain the working credential key/key ID unchanged; the delivery service needs to positively verify the publishing grant. An OAuth flag, basic credential or dashboard “Ready for testing” label grants no publishing authority.
6. `MEDIA_EGRESS_TTL_SECONDS` defaults to `900`, configuration bounded `300..3600`; actual token life is further shortened by the original approval deadline. Use the existing configured HTTPS staging origin and allowlisted initiating owner. Production environment composition remains unsupported by this checkpoint.
7. Keep `INSTAGRAM_MEDIA_EGRESS_ENABLED=false` and `INSTAGRAM_PUBLISHING_ENABLED=false`. The latter names the independent future live-publishing gate; no live transport exists, so setting it true does not activate publishing. Existing mock dispatch remains usable with both false.
8. Review platform request/URL logging, tracing, error reporting, access logs, edge caching and ingress abuse controls before external activation. Application code never logs capability URLs, but platform logging/redaction was not remotely inspected. Keep observability off in the inert template; do not enable URL capture while capabilities are in use.

No configuration action above was performed remotely. The existing staging preparation command intentionally remains a dry-run and rejects enabled flags.

## Security limitations and next acceptance work

**Blocking dependency:** select and license-review a pinned Worker-compatible JPEG decoder/color implementation; prove full entropy decoding, accepted sRGB profile handling, canonical derivative output, metadata stripping, corruption/progressive/CMYK/profile rejection and total memory/CPU behavior using real image fixtures. Browser canvas, marker parsing or an `sRGB` string are not acceptable evidence. A supported-profile subset may be rejected explicitly rather than inventing an ICC engine. Cloudflare Images is another possible dependency, but no activation, remote processing or service assumption is authorized here. No decoder benchmark or trusted color acceptance is claimed.

Dependency investigation: the [jpeg-js maintainer documentation](https://github.com/jpeg-js/jpeg-js) documents synchronous CPU-blocking decoding, tolerant decoding enabled by default, and approximate memory/resolution controls. It does not establish the required Worker color-management and resource acceptance evidence. That is a candidate for a separately validated pipeline, not a safe drop-in sRGB attestation. Its decoder/encoder attribution requirements would also need a pinned provenance record before adoption. The jSquash JPEG source-page retrieval was unavailable in this session, so no compatibility or security claim is made for it. No dependency or lockfile was changed; this fallback means “no vetted pipeline available in this implementation,” not “no JPEG libraries exist.”

Independent QA must verify C1–C8, issuance/cancellation/credential races, scoped-principal confinement, immutable hash and manifest binding, routing and default-disable behavior, migration preservation, logs/headers, key rotation, D1 faults and restart recovery. In particular review the short unavoidable interval between the final D1 authorization decision and response transmission: cancellation cannot retract bytes already returned. Tests cover revocation during awaited validation, not an impossible atomic transaction across D1 and HTTP delivery.

Budget limitations: 10 requests per fixed 60-second window is not a rolling-window or concurrency semaphore; adjacent windows can permit a boundary burst. The 100 lifetime cap is durable and conservative, shared by HEAD/GET, and never reset by Worker reconstruction. Invalid signatures avoid D1/R2 but still consume Worker CPU/requests; valid rejected attempts still cost D1 reads. This is not global DDoS protection. Reusing B2 proof currently performs up to three bounded R2 reads per successful fetch; at the ceiling, at most 300 reads and 200 MB response bytes per issuance, excluding issuance validation reads. Decoder allocations remain unmeasured because no decoder is installed. Do not describe a 2 MB compressed-byte bound as a total Worker memory/CPU guarantee.

Capability rollout does not implement H028 live transport, new execution modes, publishing OAuth UI, automatic scheduling, carousels/Reels or extended consent. The next work is trusted-media dependency acceptance and independent H031 security QA, followed only by explicitly authorized staging configuration/live transport work. Existing synthetic Studio and mock-only dispatch are preserved.

Recommendation: **GO to independent review of the fail-closed capability foundation; NO-GO for trusted-media completion, external route activation or real publishing.** H031-B's decoder acceptance remains BLOCKED, and local synthetic success is not production readiness. Stop this checkpoint without cloud/Git/provider activation.

## Official documentation checked

Checked 2026-10-26; documentation reads only, no provider API calls. [Workers Web Crypto](https://developers.cloudflare.com/workers/runtime-apis/web-crypto/) and the [official signed-request example](https://developers.cloudflare.com/workers/examples/signing-requests/) support HMAC sign/verify. [Workers rate-limit documentation](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/) describes approximate per-location accounting, so it is not used as proof of a strict global cap. [Cloudflare Images binding](https://developers.cloudflare.com/images/optimization/binding/) documents a possible external image-processing integration; it is not an installed trusted validator in this repository. Existing H026 R2 semantics and B1/B2/B3 provider contracts are reused without changing provider endpoints.
