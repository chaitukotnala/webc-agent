# H028-B3: photo adapter and durable mock dispatch

Date: 2026-10-25. Baseline: m3-ai-content-studio, 5b92ccf. Owner explicitly confirms B1/B2 acceptance and authorizes B3. Historical handoff statements blocking B3 are superseded by that instruction. Only .gitignore was initially dirty and is preserved.

## Implementation clarifications

Follow approved H025-B without rebuilding B2 history: migration 0014 adds one execution record per tenant/job and append-only provider attempt/result events. Existing photo_jobs remains the immutable enqueue/history and pin anchor. Execution status is a separate, explicitly mock status. This avoids rewriting the B2 state CHECK or historical records. Dispatch is a local owner-triggered library operation, with no Worker route, timer or fabricated service identity.

The official wire adapter requires an explicitly injected mock transport, has no default fetch, and is not composed by application routes. The dispatcher accepts only mock mode and uses a reserved .invalid synthetic media URL. This exercises approved bytes/authorization and provider protocol without making private media eligible or minting a delivery capability. No live mode, public media route or paid service is added.

Durable compare-and-set claims and intents precede mutations. A crashed create intent becomes create_unknown; a crashed publish intent becomes publish_unknown. Neither mutation is replayed. Known containers may be polled with bounded reads; PUBLISHED without a returned media ID becomes published_reference_pending. Lease expiry never proves that a request stopped. Uncertain jobs retain media and budget references. Current owner authorization is required for all mock recovery, so revoked credentials/owners require a future reviewed recovery principal rather than impersonation.

## Official documentation evidence

Checked 2026-10-25 using the Meta-authored Instagram Platform documentation index (Context7 /llmstxt/developers_facebook_instagram-platform_llms_txt). Direct Meta and Postman pages were unavailable through the browser; no API call or live token was used. Indexed sources distinguish documented contracts from live acceptance:

- [Content publishing](https://developers.facebook.com/documentation/instagram-platform/content-publishing): Instagram Login graph.instagram.com, versioned user media and media_publish, image_url/caption and creation_id; publication returns media ID.
- [Quota reference](https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user/content_publishing_limit): request fields=config,quota_usage. Require explicit numeric quota configuration; do not assume the conflicting 50/100 prose is an account allowance. Unsupported configuration fails closed.
- [Media reference](https://developers.facebook.com/documentation/instagram-platform/reference/instagram-media): positive owner.id, id and IMAGE evidence. Missing owner evidence fails verification.
- [Image constraints](https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user/media): JPEG, 8 MB provider ceiling, 320–1440 width, aspect 0.8–1.91, sRGB. WebC retains its stricter 2,000,000-byte ceiling and publishEligible=false.

Version v25.0 matches existing B1 and indexed examples. Endpoint/version applicability, quota response shape and identity mapping must be rechecked during separately authorized live acceptance. No claim of production readiness.

## Completed B3 Implementation Details

### 1. Provider Adapter: `MetaInstagramPhotoAdapter` (`packages/integrations/src/instagram-photo.ts`)
- Pinned to official Meta Graph API v25.0 format: `https://graph.instagram.com/v25.0/`.
- Wire requirements: injected mock fetch only (`kind: 'mock'`), zero default/global fetch.
- Protocol defenses:
  - Strict URL validation rejecting non-synthetic URLs: requires `/^https:\/\/media\.invalid\/photo\/[a-f0-9-]+$/`.
  - Caption length bounded: max 2,200 characters; hashtag count bounded: max 30.
  - Manual redirect rejection: `redirect: 'manual'` handles Cloudflare Workers `opaqueredirect` and 3xx status codes, failing closed as `unknown`.
  - Bounded payload reader: streams max 65,536 bytes; cancels reader if limit exceeded.
  - 10-second per-request abort controller timeout.
  - Precision-preserving 64-bit integer ID reviver: preserves full numeric wire IDs for `id`, `creation_id`, and `media_id` as exact strings.
  - Safe error categorization:
    - 4xx with structured JSON error code: maps codes 4, 9, 17, 32, 613 and HTTP 429 to `{ kind: 'rejected', reason: 'rate_limit', retryAfter }`; codes 10, 190, 200 to `{ kind: 'rejected', reason: 'permission' }`; other 4xx to `{ kind: 'rejected', reason: 'invalid_request' }`.
    - 5xx, network drops, malformed JSON, and timeouts map to `{ kind: 'unknown', reason: 'transport' }`.

### 2. Additive Schema Migration: `0014_photo_dispatch.sql`
- Introduces `photo_executions`:
  - 11 explicit states: `claimed`, `creating`, `processing`, `publishing`, `published`, `failed`, `blocked`, `canceled`, `create_unknown`, `publish_unknown`, `published_reference_pending`.
  - Bounded lease token, lease expiry timestamp, `next_at` backoff schedule, read counter constrained `CHECK(reads >= 0 AND reads <= 20)`.
  - Cancellation intent flag `cancel_requested IN (0, 1)`.
- Introduces `photo_dispatch_events`:
  - Append-only event journal tracking attempt, phase (`claim`, `intent`, `result`, `recovery`, `cancel`), operation (`claim`, `create`, `container`, `publish`, `verify`, `quota`, `cancel`, `recover`), deterministic SHA-256 fingerprint, and outcome.
  - Immutable triggers `photo_dispatch_event_no_update` and `photo_dispatch_event_no_delete` reject direct modification or deletion.
- Terminal Trigger `photo_execution_terminal`:
  - Fires only on transitions to `published`, `failed`, `blocked`, `canceled`.
  - Automatically deletes job media reference in `media_references`, releases budget reservation in `photo_budget_reservations`, updates `photo_jobs.completed_at = NEW.updated_at`, and marks `photo_jobs.state = 'canceled'` if canceled.
- Terminal Immutability Trigger `photo_execution_terminal_immutable`:
  - Prevents updates on executions already in terminal states.
- Schema marker `photo_dispatch_schema` with version 1 ensures fail-closed runtime checks.

### 3. Dispatcher State Machine: `MockPhotoDispatcher` (`apps/mcp-server/src/photo-dispatcher.ts`)
- Role authorization: strictly requires verified owner membership (`Store.principal(org, 'manage')`).
- Schema validation: asserts `photo_dispatch_schema` exists before executing any method, throwing HTTP 503 if missing.
- Multi-worker atomic lease claims: 30-second lease with compare-and-set query.
- Cryptographic fence: evaluates manifest digest, active connection generation, grant verification, unexpired credentials, and active media pin before every step.
- Intent-before-mutation logging: updates state to `creating`/`publishing` and inserts intent event in D1 before invoking the provider.
- Failure recovery semantics:
  - Crashed create intent transitions to `create_unknown` with reason `interrupted_intent` and 24-hour backoff (`operator_review`).
  - Crashed publish intent transitions to `publish_unknown` with reason `interrupted_intent`.
  - Ambiguous publish outcomes poll container status; if container returns `PUBLISHED`, transitions to `published_reference_pending`.
  - Uncertain outcomes (`create_unknown`, `publish_unknown`, `published_reference_pending`) retain media pins and budget reservations.
  - Bounded reads: at 20 reads without resolution, transitions non-uncertain executions to `blocked` (`read_budget`).
- Rate limiting: quota checked immediately prior to mutations; 429 responses honor `Retry-After`.

## Verification Evidence

1. **Focused B3 Test Suite (`tests/photo-dispatcher.test.ts`)**:
   - 18 / 18 tests PASS (0 failures, 0 skipped).
   - Scenarios verified:
     - Scenario 1: Successful simulated lifecycle through published state, terminal triggers, media release, and append-only event immutability.
     - Scenario 2: Container creation 4xx invalid request rejection -> failed -> terminal cleanup.
     - Scenario 3: Container polling IN_PROGRESS delays and 20-read budget bounding -> blocked -> terminal cleanup.
     - Scenario 4: Account identity mismatch in verifyMedia retains published_reference_pending without releasing pins.
     - Scenario 5: Revoked or expired grant in dispatchProof -> blocked -> terminal cleanup.
     - Scenario 6: Revoked owner membership blocks dispatcher execution (fail-closed Resource unavailable).
     - Scenario 7: Credential expiry fails dispatchProof -> blocked.
     - Scenario 8: Corrupted/missing media asset fails dispatchProof -> rejected.
     - Scenario 9: Duplicate dispatch respects next_at delay and active lease without provider calls.
     - Scenario 10: Concurrent worker claims fail when active lease is held.
     - Scenario 11: Lost provider responses on create -> create_unknown; on publish -> publish_unknown (retaining pins).
     - Scenario 12: Lease expiry and worker restart: interrupted creating/publishing intents reclaim lease and transition to create_unknown / publish_unknown without replay.
     - Scenario 13: Cancellation on active execution sets cancel_requested and cancels at next step; credential deletion triggers cascade cancellation.
     - Scenario 14: Provider quota exhaustion delays next attempt without mutation; 429 rate limit respects Retry-After.
     - Scenario 15: D1 write failure in call() aborts intent before provider call.
     - Scenario 16: Reconciliation: container status PUBLISHED transitions publish_unknown to published_reference_pending.
     - Scenario 17: Non-mock transport, non-mock dispatcher, and non-synthetic URLs strictly rejected.
     - Scenario 18: Populated migration 0001–0013 -> 0014 preserves all historical tables, foreign keys pass, media bytes intact, schema marker installed.

2. **Full Check Suite**:
   - `npm run check:boundaries`: PASS (private packages, local config, instruction parity verified).
   - `npm run typecheck`: PASS (`tsc --noEmit` clean).
   - `npm test`: PASS (183 / 183 tests pass, 0 failures, 0 skipped).
   - `npm run build`: PASS (Wrangler deploy dry-run 922.48 KiB, Vite production build 390.06 KiB).
   - `node scripts/ui-test.mjs`: PASS (19 / 19 checks pass).
   - `node scripts/smoke-synthetic.mjs`: PASS (modern & legacy Workers MCP discovery, preview).
   - `npm run staging:prepare`: PASS (inert staging dry-run).
   - `git diff --check`: PASS (zero whitespace or conflict errors).

## Independent QA Checklist for H029

- [ ] Confirm `publishEligible: false` remains hardcoded in all manifests and previews.
- [ ] Verify that no publishing endpoints, routes, crons, or background workers are exposed to the public internet or staging Workers.
- [ ] Audit that no real Meta Graph API calls can be dispatched from the codebase.
- [ ] Verify migration 0014 triggers fail closed on direct SQL attempts to mutate append-only events.
- [ ] Confirm terminal trigger `photo_execution_terminal` releases media references only on definitive outcomes (`published`, `failed`, `blocked`, `canceled`).
- [ ] Verify that uncertain outcomes (`create_unknown`, `publish_unknown`, `published_reference_pending`) retain media pins and budget reservations until explicit operator reconciliation.
- [ ] Confirm exact byte-for-byte instruction parity between `AGENTS.md` and `.github/copilot-instructions.md`.
- [ ] Verify owner's uncommitted `.gitignore` modification (`/infra/cloudflare/.staging.env`) is preserved.
