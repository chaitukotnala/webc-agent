# D3 — Instagram single-photo transport

Checkpoint: D3. Date: 2026-10-26 (Asia/Calcutta). Developer: Codex. Branch `m3-ai-content-studio`; baseline `c3449c83e64bd5a1cb04bf695b67d846d02c54da`. Owner attachment authorizes this local implementation. Independent QA and live acceptance are separate gates.

**Real publishing remains disabled.** No live fetch is composed, no provider route or scheduler is enabled, and `publishEligible:false` / `dispatchEnabled:false` remain unchanged. Source can exercise the Meta wire contract through injected local responses. Synthetic JPEG validation is test evidence only, never trusted JPEG/sRGB acceptance.

## Scope and architecture clarification

Reuse H028-B1 verified grants and purpose-separated encryption, B2 immutable manifests/approvals/jobs/pins/budgets, B3 intent/result journal and CAS leases, H026 verified private R2 reads, and H031 signed, persisted media capabilities. No OAuth, approval, storage or scheduler redesign.

Master-review C8 prohibits disguising a future Meta transport as mock. The shared state machine now records `mock` or `meta` explicitly and rejects cross-mode stepping. The original `MockPhotoDispatcher` wrapper still rejects Meta providers. A Meta journal mode identifies the protocol family; it does **not** claim actual network activity. D3 composes it only with injected simulated responses; safe status still says dispatch disabled. There is no environment switch from simulation to live fetch.

The internal `createSimulatedMetaPhotoDispatcher` boundary accepts server stores, verified identity and exact organization/job, never browser-selected credentials, caption, account, URL or endpoints. D4 can reuse the state machine and broker under a separately reviewed runtime composition. `realPhotoReadiness` always returns disabled; flags cannot manufacture H031 or OAuth acceptance. No HTTP endpoint exposes this constructor.

## Files

| File | Change |
| --- | --- |
| `packages/integrations/src/instagram-photo.ts` | Shared mock/Meta protocol transport; mandatory internal request authorization in Meta mode; bounded Retry-After seconds/date; fixed v25.0 host; existing bounded parser/error behavior retained. |
| `apps/mcp-server/src/photo-dispatcher.ts` | Shared dispatcher plus compatible mock wrapper; persisted mode, mode/schema checks, internal lease context, read Retry-After propagation. Existing state machine/cleanup retained. |
| `apps/mcp-server/src/meta-photo-dispatch.ts` | Job-bound protocol composition, final authorization fence, explicit inactive server readiness boundary. No global fetch fallback. |
| `apps/mcp-server/src/media-delivery.ts` | Internal validation of an already issued URL against signer, hash ledger, job, actor, manifest, validator and current policy; no new public route or minting API. |
| `migrations/0017_meta_photo_transport.sql` | Copy-preserving extension of the execution-mode CHECK constraint; marker/index/terminal triggers. |
| `tests/helpers/meta-photo-fixtures.ts` | Isolated D1/private R2, encrypted synthetic grants, real approvals/jobs and explicitly synthetic media verifier. |
| `tests/meta-photo-transport.test.ts` | Protocol, dispatcher, authorization, recovery, migration and disabled-activation regressions; deny real Meta network in the test process. |
| This report and all three `docs/agent-handoff` files | Current evidence, limitations and next tasks. |

Owner `.gitignore` and `.vscode/settings.json` changes are preserved. No dependencies, credentials, cloud bindings or earlier migrations changed. No commits, pushes, merges, deploys, remote migrations, R2 changes or real provider operations performed.

## Meta contracts and research evidence

Retain approved **v25.0**, `https://graph.instagram.com/v25.0/`, Instagram API with Instagram Login, Instagram User access token in a Bearer header. The internal broker requires the verified Professional publishing identity and both `instagram_business_basic` and `instagram_business_content_publish`. Basic profile access alone cannot authorize any operation. Facebook Login's Page token/permission/host examples are not substituted.

Official documentation was checked on 2026-10-26. Direct Meta guide/reference requests were inaccessible or returned HTTP 429. Context7's indexed official Meta content-publishing requirements and publishing-limit requirements explicitly distinguish Instagram Login's host/token/two scopes from Facebook Login; its official publish reference confirms the existing-container `creation_id` flow. The quota reference supplies `data[].quota_usage`, `config.quota_total`, `config.quota_duration`. This is indexed documentation evidence, **not** live Meta validation. No real API request was made. Some indexed examples still show Facebook Login; those examples did not change this implementation.

| Operation | Fixed contract implemented |
| --- | --- |
| Quota | `GET /{verified-account}/content_publishing_limit?fields=config,quota_usage`; one data entry; nonnegative usage, positive total, 86,400-second duration. Use returned total, not a hardcoded advertised quota. |
| Create photo | `POST /{verified-account}/media`, form body `image_url`, `caption`; no `media_type`, user tags, arbitrary metadata or video support. URL must be the exact issued H031 capability for this immutable job. Numeric container ID required. |
| Status | `GET /{persisted-container}?fields=status_code`; exact `IN_PROGRESS`, `FINISHED`, `ERROR`, `EXPIRED`, `PUBLISHED` enum; no invented fallback. |
| Publish | `POST /{verified-account}/media_publish`, form `creation_id` equal to persisted container. Numeric media ID required. |
| Verify | `GET /{persisted-media}?fields=id,owner,media_type`; require exact returned ID, `IMAGE` and `owner.id` equal to verified Professional account ID. Missing/different evidence retains unresolved state. |

Create/status/verification field behavior retains the approved B3 contract. Direct current documentation retrieval did **not** establish every response variant or `owner.id` namespace for Instagram Login. Independent contract review and a separately authorized live acceptance test must confirm those variants before activation; no permissive fallback was introduced. `PUBLISHED` container status without a known media ID cannot safely discover the resulting post, so it retains `published_reference_pending` rather than guessing from captions or timestamps.

Sources: [official content publishing](https://developers.facebook.com/documentation/instagram-platform/content-publishing), [publishing limit reference](https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user/content_publishing_limit), [publish reference](https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user/media_publish), [IG Media reference](https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-media), [Instagram Login](https://developers.facebook.com/docs/instagram-platform/instagram-api-with-instagram-login/). The latter direct links identify required acceptance sources; inaccessible pages are not claimed as freshly read.

Single JPEG only. WebC retains its stricter 2,000,000-byte, approved derivative/hash/dimensions policy. Structural JPEG parsing is insufficient to prove entropy decoding, canonical sRGB or safe provider consumption. The trusted verifier remains null. Current Meta image-size/aspect/color and container-lifetime constraints must be reconfirmed in the external acceptance review; this checkpoint does not relax existing constraints, add a decoder or claim a newly verified limit from inaccessible documentation.

## Security, state and recovery

1. The original dispatcher verifies live owner/tenant, current exact approval/draft/media/grant/generation/expiry, due time, held quota/pin and lease, then persists intent before transport.
2. Meta-mode authorization repeats proof after asynchronous capability verification. Its final SQL fence binds the exact lease, active job/approval, current scopes/ciphertext, media identity, pin, budget and lack of invalidation/cancellation. Outbound account/token must match the decrypted verified publishing proof; caption must match its immutable manifest. Container/media IDs must match the execution row. No browser body reaches this broker.
3. Create uses the existing H031 issuer; the adapter cannot supply an arbitrary URL. Capability signature/hash, purpose, organization/job/asset/generation, actor, validator and manifest are checked. R2 stays private. No public retrieval is activated, and no extra retrieval quota is consumed by the broker's internal URL check.
4. Fixed host/version, validated IDs, manual redirect handling, 10-second deadline across authorization/network/body, 65,536-byte response ceiling, bounded form input and string-preserving numeric-ID parsing remain enforced. Late authorization after timeout cannot start fetch. No raw errors, tokens, captions or signed URLs enter dispatcher audit/status output.
5. Structured 4xx errors and 429 are classified into permission/rate/invalid-request; malformed responses, redirects, 5xx and transport loss are unknown. Retry-After delta-seconds and HTTP dates are bounded to 1 second–24 hours; invalid values use 60 seconds. Rate-limited read retries use durable `next_at`. Mutations rejected definitively end conservatively; unknown mutations are not replayed.
6. Default processing wait remains 60 seconds; persisted execution budget is at most 20 provider operations. There are no polling loops. Approval remains valid only through its original due time plus 15-minute grace, without silent extension.
7. Unknown create or interrupted create intent becomes `create_unknown`; retain pin/history and require investigation. Unknown publish becomes `publish_unknown`, allowing only safe status reconciliation. A known media ID must pass identity verification before `published` and terminal cleanup. Missing verified ID stays unresolved. Cancellation, disconnect and revocation cannot erase uncertainty or release its references.
8. D1 is not atomic with Meta. Pre-effect batch failure prevents egress; result-write failure leaves durable intent recoverable after lease expiry. Lease expiry cannot cancel an already sent external request. CAS prevents another worker from issuing the same mutation; it does not claim exactly-once delivery at Meta. A revocation committed after the last database fence but after network dispatch cannot retract the in-flight request.

## Migration 0017

0016 was the latest existing migration. SQLite cannot extend the mode CHECK in place, so 0017 creates an identical replacement execution table with `mock`/`meta`, copies every column, drops/renames inside the migration transaction, then recreates the due index and both terminal triggers. No table has an incoming foreign key to `photo_executions`; jobs and immutable events retain their original tables and references. A separate version-1 marker gates Meta mode.

The local test applies 0001–0016, seeds organizations/users, basic/publishing ciphertext, legacy H022 approvals/jobs/audit, H026 media/recovery data, B2 approvals/jobs and an execution/event, then applies 0017 in a D1 batch. It compares **every pre-existing table's rows** before/after and checks foreign keys, invalid-mode rejection, terminal pin cleanup, immutable terminal execution/events and the due index. This preserves history and existing mock defaults.

No remote application is authorized. Eventual rollout must apply migration before mode-aware code is used, with all live gates off. Older B3 code does not enforce mode isolation: do not roll back to an older dispatcher that might claim Meta rows. Disable dispatch and preserve unresolved records; do not down-migrate or erase journals. Independent migration review remains required before any remote rollout.

## Actual developer verification

Evidence logs: `work/d3/` (ignored local artifacts).

| Command / scope | Result |
| --- | --- |
| Initial focused run | 16 executed, 15 passed, 1 failed. New owner fixture violated last-active-owner safeguard before dispatch. Corrected by establishing a second owner before removing the original; no existing regression changed. |
| `npm run typecheck` | PASS after implementation and expanded test additions. |
| `node --experimental-strip-types --test tests/meta-photo-transport.test.ts` | 20/20 PASS, zero failed/skipped/canceled, 77.34s. Includes protocol matrices, lease/timeout fences, claim/intent/result database failures, uncertainty, mode/URL substitution, migration preservation. |
| Initial `npm run check` | 259 executed, 258 passed, 1 failed: legacy rejection-message assertion for unsupported `kind:live`. Restored the original safe error message; existing test unchanged. Build correctly did not run after test failure. |
| Final `npm run check` | **259/259 PASS**, zero failures/skips/cancellations, test duration 175.17s. Boundaries, strict typecheck, Worker dry-run bundle and Vite build PASS. Includes all 20 D3 tests with the Meta-network denial hook. |
| `node scripts/ui-test.mjs` | **26/26 PASS**, no uncaught browser errors or external provider activity. |
| `node scripts/local-studio-test.mjs` | **9/9 PASS**, standard unmodified command; real local Worker/D1/private R2, restart and one-job response-loss recovery, authorization and uncertainty. Zero provider outbound requests. |
| `node scripts/smoke-synthetic.mjs` | PASS; modern/legacy MCP discovery, tenant filtering and preview against ephemeral local Worker. |
| `npm run staging:prepare` | PASS, dry-run only; publishing, media egress, OAuth and callback switches remain false in the template. |
| Standalone D3 browser-target bundle | PASS using the repository's existing esbuild, `platform:browser`, ES2023/ESM, output `work/d3/meta-photo-worker.mjs`; no Node-only dependency in the D3 runtime import graph. |
| `git diff --check` | PASS after final documentation update. |

Full-suite coverage also retains existing B1/B2/B3/H031 adversarial tests unchanged. A synthetic verifier and local in-process fetch are explicitly injected; this is not a working Instagram account, real JPEG acceptance, provider approval or production readiness.

## Independent QA and remaining work

**D3 independent QA:** inspect the broker and lease fence for cross-job/tenant/account substitutions, exact caption/hash matching and refresh/revocation races; reproduce uncertainty and result-write failures, lost capability response, deadline and response-size bounds, mode marker and migration rollback; verify all runtime routes remain unable to select a real transport. Audit mock/Meta status semantics and unsupported provider evidence. Review provider error classification against current official contracts.

**H031 remains blocked:** select and license-review a Worker-compatible trusted JPEG/color decoder; prove bounds and canonical approved bytes without substituting an image; independently accept capability route, key rotation, revocation and access-log redaction. Do not expose private R2 or enable the egress flag to work around this blocker.

**D4 boundary:** reuse the dispatcher with a scoped service principal and bounded durable scheduling; add a reviewed, separately enabled real transport composition only after gates pass. No fake interactive owner identity. Plan migration order, service authorization, queues/leases/backoff, monitoring/operator reconciliation, and budgets. Keep immediate and scheduled approvals unchanged. D4 is not implemented here.

**Owner-side future configuration (no changes made):** Instagram Login app with exact HTTPS OAuth redirect and callback verification; both scopes positively granted for the same eligible Professional account; role/tester or appropriate Standard/Advanced Access and App Review. Explicit staging origin/audience and owner allowlist; encrypted publishing credentials/key IDs; private existing R2 binding; D1 migrations reviewed locally first; dedicated capability signing keys/rotation; exact v25.0 provider endpoint and separate switches. Production/preview remain denied. Dashboard “Ready for testing” is not a verified grant.

Even after those dependencies, live OAuth acceptance and a one-photo canary require a separate owner authorization naming account, exact image/caption, budget and time window. No configuration is needed from the owner to finish local D3 verification.

**Developer-complete for the specified local simulated transport scope. GO to independent D3 QA**; **NO-GO for real publishing or media-delivery activation**.
