# H5 — operations and controlled activation runbook

2026-10-27. Local safeguards implemented; cloud configuration, trusted processors, independent QA and live acceptance remain blocked. No steps below authorize execution against cloud resources.

## Bounded operation

| Control | Implemented limit |
| --- | --- |
| Media | 2,000,000 bytes each; existing 50 assets / 100 MB per org; 5 pending uploads/actor, 10/org |
| Verification | Three attempts per evidence identity, 30-second lease, 10-second provider deadline, bounded exponential retry, 24-hour evidence validity |
| Scheduling | Default three / maximum five candidate jobs per call; stop starting work after 20 seconds; existing durable dispatcher lease and read budgets |
| Pre-claim fairness | Persistent reservation before attempt; unavailable work backs off from 60 seconds up to five minutes, capped failure counter; restart preserves backoff |
| Stale service runs | Reconcile at most 20 expired unfinished runs per invocation; record interrupted outcome, retain history |
| New delivery | Default 900-second TTL, max one hour, capped by consent/evidence expiry; ten retrieval attempts at most, 20 MB representation reservation budget |
| Owner maintenance | At most 20 stale verification/service records and expired capabilities per category; no deletion of immutable evidence or unknown-job pins |
| Existing R2 recovery | Ten journal operations per explicit maintenance call; tombstone/orphan handling remains H026's contract |

The 20-second scheduler bound is a start-work budget, not cancellation of running I/O. Verification timeout cannot kill a remote decoder; the eventual service must enforce its own process/resource limit. Stored provider request IDs make inspection retries identifiable. Stale third-attempt verification becomes blocked through owner maintenance. Terminal failures require explicit policy/provider remediation, not an unlimited automatic retry loop.

## Owner diagnostics and cleanup

Authenticated owners can GET `/api/organizations/:org/operations`. It returns counts of media recovery, pending/blocked verification, stale runs, backoff, unresolved publication and expired capabilities; no raw bodies, keys, capabilities or credentials. POST `/operations/maintain` is additionally limited to local/test loopback. It reconciles evidence and retirement only, not provider effects. Existing `/media/recover` handles R2 upload/tombstone reconciliation. These are explicit operator calls; no deployed Cron was configured.

Never delete an object merely because its upload or publication seems old. Check durable operation state, initiating authority, pins, quota and unresolved external intents. Retire expired delivery tokens without deleting history. Preserve unknown create/publish records and all referenced media until a trustworthy reconciliation establishes the outcome. No general remote bucket sweep is implemented; storage without a journal requires an approved inventory/reconciliation process.

## Platform and cost review

Official sources checked 2026-10-27: [Workers limits](https://developers.cloudflare.com/workers/platform/limits/) specify 128 MB per isolate shared by concurrent requests, with plan-dependent CPU/subrequest limits. [D1 limits](https://developers.cloudflare.com/d1/platform/limits/) list 50 queries/invocation on Free and 1000 on Paid. Repeated all-item authorization proofs may exceed free-plan budgets; do not assume local Miniflare proves deployability. [Images binding limits](https://developers.cloudflare.com/images/get-started/limits/) allow 20 MB input, but this application retains 2 MB and a narrower pixel profile.

At the checked date, [R2 Standard pricing](https://developers.cloudflare.com/r2/pricing/) lists $0.015/GB-month, $4.50/million Class A and $0.36/million Class B operations before allowances/rounding. [Images pricing](https://developers.cloudflare.com/images/pricing/) lists $0.50/1000 transformations beyond included usage. These are planning inputs, not account-specific quotes. No paid binding was activated.

Budget = R2 storage + immutable writes + all verification/proof/retrieval reads + D1 reads/writes + Worker CPU/requests + transformations + isolated video compute/scratch/transfer. Ten-image carousel delivery can re-read all references during each authorization proof; the 20 MB representation reservation does not cap total R2 I/O. Benchmark that multiplier, concurrent memory, query counts, retry storms and schema/index capacity before setting staging budgets. Set alerts on sustained backoff, blocked verification, stale runs, unknown outcomes, resource failures and unexpected egress. Never include token paths/media contents in diagnostic dimensions.

No production throughput is claimed. Local test timings are correctness evidence under concurrent test load, not a capacity benchmark. A dedicated staging load test with realistic clips and the actual processing service is required.

Observed local timing: the final run's ten-image carousel/scheduler/restart/overlap scenario took 219.93 seconds under parallel-suite load (`work/hardening-check-verified.log`). This includes fixture setup, repeated invocations and recovery checks; it is not one invocation's CPU time or a posts-per-second measurement. The variation from earlier runs makes these timings unsuitable for a cloud service-level promise. A trusted processor is unavailable, so no defensible end-to-end real-media throughput benchmark is possible in this checkpoint.

## Keys, incident response and emergency stop

Keep signing keys separate from OAuth encryption. Rotate by minting only with the new key and retaining up to two verify-only old keys with explicit deadlines covering existing capability expiry. Emergency retirement removes the compromised key; this deliberately interrupts outstanding fetches. Never reissue a capability for uncertain external creation without outcome reconciliation/new authorization.

On suspected compromise: disable both media-egress and publishing switches, stop deployed scheduling through an owner-approved configuration action, retire affected keys, preserve journals and pinned objects, revoke compromised provider/service credentials through approved procedures, inspect sanitized evidence, reconcile uncertain jobs, and require fresh owner approval before resuming. This implementation performs none of these cloud actions automatically.

## Controlled staging sequence and rollback

1. Obtain independent security acceptance and approve a narrow staging plan/account/data set.
2. Pin and audit real JPEG/video processing, validate color/privacy/resource corpus, regional retention and scratch deletion, then implement the accepted server composition. Candidate/synthetic/unaccepted providers cannot be promoted by an environment string.
3. Back up historical data; apply 0021 then 0022 in isolated fixtures and compare rows/FKs/indexes. Approve remote migration separately. Keep all activation flags off while applying schema before code. The new scheduler fails closed without 0021.
4. Configure private R2, isolated processor bindings, fixed HTTPS origin, signing/encryption keys, owner allowlists, current Meta Instagram Login permissions/account identity and app access. Never reuse Facebook Login credentials based on example endpoints.
5. Confirm platform logs redact capability URLs; test delayed fetch/range/HEAD, key retirement, disable switches and cancellation. Bound processing within original approval expiry; otherwise redesign/reapprove the consent window before live use.
6. After explicit owner authorization, run a single bounded staging canary with reconciliation and cost monitoring. This is not authorized by the current assignment.

Rollback: disable new dispatch/egress first; preserve schema and immutable records; revert code only after reviewing old-worker compatibility. Older workers ignore additive tables but must not resume jobs requiring new attestations/capabilities. Keep legacy/new evidence and all uncertain pins. Do not reverse migrations or erase rows to make rollback appear clean.
