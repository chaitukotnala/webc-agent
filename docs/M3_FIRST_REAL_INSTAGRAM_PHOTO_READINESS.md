# First real Instagram photo readiness

Checkpoint M3-FINAL-FIVE, 27 October 2026. **NO-GO for a real post.** This is a readiness/runbook deliverable; no real publishing request or account change was made.

## Observed state

Read-only staging SQL reports 22 applied migrations, one verified publishing grant with unexpired timestamp and instagram_business_content_publish scope, and zero trusted media verifications. This is stored application evidence, not a fresh Meta token/introspection validation. No credential bytes, account identifiers or tokens were retrieved. R2 r2.dev is disabled and no custom domain is attached. Deployed safety flags and exact version are recorded in the evidence bundle. Existing OAuth identity was preserved.

## Proposed single-photo approval

Use the original synthetic quadrant JPEG at tests/fixtures/jpeg/normalized-srgb.jpg, generated and decoded locally. It contains no personal photo or embedded metadata. Candidate integrity hash and pixel dimensions are in the processor receipt and final evidence. **Prepared does not mean owner-approved or trusted in staging.** Proposed caption: “AIWebC controlled staging test — synthetic image.” Obtain approval for this exact asset hash, exact caption, existing target account, one-photo maximum, time window and spending/request limits. No carousel, Reel, tags or scheduled recurring operation.

## Controlled sequence, only after all gates

1. Approve and deploy the isolated processing runtime and reviewed broker without publishing. Re-upload the original ICC-tagged source through the accepted pipeline; normalize before metadata stripping, persist a NEW private asset and exact durable attestation. Do not rewrite old R2 objects or reuse an old approval.
2. Independently inspect/re-decode the candidate, confirm hash/sRGB/privacy, authenticate the owner and verify active membership, professional account, actual provider permissions, account binding and token expiry without changing identity.
3. Confirm signing-key provenance, no raw URL/body/token logging, private R2, callback/Cron state, exact app/API version and current Meta limits. Run the approved crawler retrieval acceptance with synthetic media before authorizing publication.
4. Record exact owner consent and approval digest including bytes/hash, caption, account generation, asset ID, due time and expiry. Enqueue one durable idempotency key and reserve budget/pin. Repeated submission must recover the same job.
5. With a separately approved short activation window, claim the job lease, recheck all fences, issue the job-bound URL, journal create intent, then perform one container creation through the fixed Meta adapter. Persist the returned container ID before progressing.
6. Poll known container state within bounded read/time budgets. A timeout or lost create response is uncertain: keep pins and reconcile; never recreate blindly. Expired URL/approval requires review, not automatic replay.
7. After FINISHED and another authorization/budget/lease check, journal publish intent and perform media_publish once for that container. Persist the publication ID. On a lost response, retain publish_unknown and reconcile; never assume failure means no post.
8. Confirm the returned Meta publication ID by retrieval and verify account/media details against approved intent. Record sanitized immutable evidence and the owner's visible-post check. A 200 response, container ID alone, mock ID or URL alone is NOT success.
9. Disable publishing and media egress after acceptance; retire delivery capability. Retain journal/pins for uncertain outcomes and release only on a proven terminal state.

## Emergency disable and rollback

Owner disables publishing and egress first and stops dispatch. Revoke/retire a compromised capability or signing key through the reviewed runbook. Do not disconnect the OAuth account as a routine recovery action. Preserve job/container/publication IDs and unresolved pins. Code rollback retains the forward schema and history. D1 restore cannot undo an Instagram publication and can erase idempotency evidence; do not restore a database to retry a post. Deletion of an actual post is a separate explicit owner decision.

## Required owner decisions

- Approve isolated runtime architecture, platform/deployment artifact, resource budget and paid provisioning (if chosen).
- Accept dependency provenance, native vulnerability/license review, containment tests and independent review of the new processor/H3 integration.
- Approve raw-source ingestion, new-asset persistence and exact evidence orchestration; this proof of concept is not currently a trusted staging upload path.
- Verify current official Meta guide/API compatibility and approve controlled public capability retrieval tests, logging policy and actual delay/retry envelope.
- Approve the exact target account, candidate hash/caption, one-post budget/window and emergency operator.
- Separately approve deployment, limited egress and the real post. None is authorized by this checkpoint.

M4 may be planned separately, but this checkpoint does not declare live M3 publication complete.
