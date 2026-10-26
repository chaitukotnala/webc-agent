# D4 - Durable scheduled execution

Date: 2026-10-26 (Asia/Calcutta). Developer: Codex. Branch `m3-ai-content-studio`, baseline `6cb7fe5525673c900d0ca54b4a991abac159e2ea`. Checkpoints b2f22a9, c3449c8 and 6cb7fe5 verified. Owner combined D4/D5 attachment authorizes local implementation; no live or Git actions.

## Implemented boundary

The Worker has an async `scheduled` handler that calls the existing B3 dispatcher through `runMockPublishingSchedule`. No Cron expression was added to any Wrangler manifest. The entry point requires explicit `PUBLISHING_SCHEDULER_MOCK=true`, local synthetic Studio issuer/configuration, private durable R2, configured synthetic cipher, D1/schema and real publishing disabled. Default, staging, preview and production are denied. There is no provider-network fallback.

Due discovery uses authoritative persisted UTC `due_at`, `next_at` and expired/null leases. One invocation selects at most three jobs by default (hard cap five); it stops starting additional jobs after twenty seconds. Each selected job takes one existing dispatcher step; there is no sleep/polling loop. Existing 30-second CAS execution leases and intent/result journals prevent overlapping invocations from duplicating effects. Provider/read deadlines, per-execution operation budgets and D1 next-at times remain authoritative. An in-progress step must still finish its bounded proof/storage calls; twenty seconds is a stop-starting-work budget, not cancellation of already running I/O.

Scheduler authorization is an explicit persisted service delegation. `publishing_scheduler_runs` records service name, exact organization/job, approving owner, start, one-minute delegation expiry and immutable completion outcome. `Identity.execution` marks this internal identity as scheduled, not an authenticated browser session. The original owner's *current* active membership and immutable job remain required. The data layer checks the persisted run, scope and expiry; final dispatch SQL repeats the delegation fence. Scheduled identities cannot preview unrelated content, approve, enqueue, list workspace jobs, cancel jobs or release/expire approvals; their publishing-store authority is the delegated job proof/status. These interactive methods reject before any mutation. No Clerk JWT is fabricated or accepted from job data. The authorizing owner remains the existing audit actor, while the immutable service-run journal records the actual executor.

Expired approval or removed owner/organization authority creates an immutable existing authorization-invalidation tombstone. Existing triggers cancel only never-dispatched jobs. Known claimed/processing executions with expired leases may be blocked with safe terminal cleanup. Creating/publishing/unknown/reference-pending executions retain pins and budget; invalidated uncertainty is deferred for operator review rather than replayed. Grant expiry/revocation, generation changes, missing media/pins and changed content are still checked by B2/B3 before provider operations. A token refresh alone does not manufacture a new approval.

The scheduler never extends the seven-day scheduling horizon or due-plus-fifteen-minute approval grace. It uses server time, not a caller-supplied Cron timestamp to fast-forward authorization. Only the existing explicit local synthetic clock is injectable for tests. Cancellation, quota/rate backoff and unknown outcomes retain existing semantics. No exactly-once external guarantee is claimed.

## Files and migration

- New `apps/mcp-server/src/publishing-scheduler.ts`, `migrations/0018_scheduled_execution.sql`, `tests/publishing-scheduler.test.ts`.
- `apps/mcp-server/src/index.ts`: inert-by-default scheduled event entry.
- `packages/identity/src/index.ts`, `packages/data/src/index.ts`, `packages/data/src/photo-publishing.ts`: internal persisted execution scope and final authorization fence.
- `scripts/local-studio-harness.mjs`: isolated synthetic scheduler enablement, scheduled-event forwarding and local tick helper. No owner configuration is loaded.
- `apps/mcp-server/src/api.ts` and PublishingModal: truthful local scheduler availability display; no public scheduler trigger.
- Combined report/handoff files; shared dispatcher and local provider extensions are detailed in the D5 report.

0018 is additive: immutable scoped service-run journal, due-discovery index and version marker. Existing jobs, grants, credentials, approvals, execution rows and audit tables are unchanged. 0019, described in D5, extends the shared execution ceiling while leaving single-photo runtime limits unchanged. Migration tests apply 0018-0019 over populated 0017 history and compare every old table and foreign keys. Remote migrations are not performed.

## Verification

Logs: `work/d4-d5/`. Focused D4 **4/4 PASS**, zero failures/skips/cancellations, 30.19s. Covers future-due rejection, concurrent invocation, persisted restart, single publish, revoked owner/expired approval cleanup, scoped/expired delegation, denied approval creation, denied environments, missing marker, rate-limit backoff and unknown-creation retention. Existing B1/B2/B3/D3 security regressions remain unchanged.

Combined verification completed so far:

| Check | Actual result |
| --- | --- |
| Initial combined `npm run check` | 273/273 PASS; boundaries, typecheck and Worker/Vite builds PASS, 230.01s tests. |
| Supplemental migration and child-progress crash tests | 2/2 PASS, including populated legacy H022 and 0017 audit/execution data, 27.19s. |
| `node scripts/ui-test.mjs` | 26/26 PASS, including rerun after the mobile CSS correction. |
| `node scripts/local-studio-test.mjs` | 11/11 PASS: real local Worker/D1/R2, future-due carousel does not execute early, scheduled handler completes exactly one simulated publication, restart preserves outcome, zero provider outbound requests/browser exceptions. |
| `node scripts/smoke-synthetic.mjs` | PASS, ephemeral local modern/legacy MCP paths. |
| `npm run staging:prepare` | PASS, dry-run only, no active Cron or publishing flags. |
| Final typecheck and build after CSS changes | PASS. |
| `git diff --check` | PASS at final handoff. |
| Final `npm run check` after delegated-method hardening | **274/274 PASS**, zero failures/skips/cancellations, 273.89s tests; boundaries, strict typecheck, Worker dry-run and Vite builds PASS. |

The first integrated attempt found a real 390px header/history overflow, corrected with wrapping/min-width rules. Subsequent harness fixes scoped the datetime input to the dialog and waited for the actual enqueue response instead of an old job heading. These failed attempts are retained in logs; the final unmodified assertion set passed. A final authorization review also added explicit denials for interactive methods under scheduler delegation; its regression is included in the final full check.

## Remaining gates and owner requirements

**D4 is developer-complete for the authorized local mock scope. GO to independent QA; NO-GO for live scheduling/publishing.** This is local developer evidence, not independent QA or real scheduled Instagram publishing. H031 trusted JPEG/sRGB, H031/D3 security acceptance, live OAuth acceptance, account/owner allowlisting and a separately approved live canary remain blocked. D4 does not compose D3 with native fetch. Real service-principal deployment policy, Cron cadence, monitoring/alerts, retention of service-run evidence, operational reconciliation and cost review are future approval requirements. Existing unresolved outcomes remain pinned for operator investigation.

Local demonstration uses an isolated Miniflare scheduled event, not a deployed trigger. A future Cron cadence must account for the fifteen-minute approval window, carousel processing steps and bounded batch throughput; do not assume every due job can finish under unlimited backlog. No settings need changing in the owner's live Meta/Cloudflare accounts to test this checkpoint.

Official Cloudflare documentation checked through indexed official sources on 2026-10-26: [scheduled handler](https://developers.cloudflare.com/workers/runtime-apis/handlers/scheduled/), [Cron Trigger local testing](https://developers.cloudflare.com/workers/configuration/cron-triggers/), [Miniflare scheduled events](https://developers.cloudflare.com/workers/testing/miniflare/core/scheduled/). No Cloudflare remote API was invoked.

Operational limit for independent QA: earliest-due bounded selection is not a fairness guarantee. Repeated pre-claim grant/key/proof failures record sanitized unavailable outcomes and can occupy batches until approval expiry. Review retry-selection fairness, alerting and throughput before any live scheduling activation. Interrupted service-run rows remain durable audit evidence; delegation expiry prevents reuse, and retention/reconciliation maintenance is not implemented here.
