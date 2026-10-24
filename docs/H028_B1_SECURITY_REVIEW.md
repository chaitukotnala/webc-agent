\# H028-B1 independent security and regression review

Date: 2026-10-24 (Asia/Calcutta). Reviewer: Codex. **Assessment: NO-GO for committing H028-B1.**

Reviewed Antigravity's uncommitted authorization implementation on `m3-ai-content-studio`, HEAD `c4729fa4b7a14e2349ee1c1ef9681e20c3a03615`. The existing suite passes but does not establish the approved security contract: ni\\ne new regressions fail. H028-B2 must wait for remediation and independent re-review.

Scope follows `AGENTS.md`, `ENGINEERING_PLAYBOOK.md`, `H025_B_INSTAGRAM_PUBLISHING_ARCHITECTURE.md`, the M2/M3 briefs and agent handoffs. Current owner instructions authorize this local review; historical proposal-only instructions do not supersede them. No production implementation, migration, credentials or configuration were changed by the reviewer. Only the new review tests, this report and three handoff files were changed. Existing implementation and owner changes are preserved.

## Severity-ranked findings

### F1 — HIGH: professional identity verification conflates namespaces and allows replacement

Locations: `packages/integrations/src/instagram.ts:285`, `apps/mcp-server/src/instagram-service.ts:210`, `packages/data/src/instagram.ts:283`.

`profilePublish` accepts `result.user_id ?? result.id`. Meta's Instagram Login documentation distinguishes professional `user_id` from app-scoped `id`; missing professional identity must not be repaired using the other namespace. Separately, completion checks the exchange identity against the basic credential hash but does not bind the returned professional identity to an already verified publishing identity. The upsert replaces that identity unconditionally.

Reproductions: a response without `user_id` but with `id` is accepted; a subsequent upgrade with unchanged exchange identity replaces verified professional ID `2222` with `9999`. These are controlled mock contract violations, not evidence of an observed live Meta account takeover. They demonstrate that the application does not reject inconsistent identity evidence.

Required correction: use explicit identifier namespaces, require the documented professional field, and verify the relationship to the connected account. Reject a conflicting professional identity without replacing the valid grant or basic connection. Do **not** fix this by equating exchange/app-scoped ID with professional ID; their values may legitimately differ. Document any required additional profile proof within the approved architecture.

### F2 — MEDIUM, commit blocker: credential version is treated as connection generation

Locations: `packages/data/src/instagram.ts:186`, `:246`, `:265`, `:283`, `:402`.

Upgrade state captures `instagram_credentials.version` as `connection_generation`; completion and capability compare the same field. Routine basic refresh increments this token version. An otherwise valid publishing grant becomes unusable, and refresh during consent causes completion to reject. Both failures are reproduced through the actual local service refresh path, not just a direct database version edit. An original implementation test treats this behavior as expected, so passing that test is insufficient.

Required correction: distinguish stable connection/account generation from credential/encryption version. Token refresh must only change the latter. Account replacement, disconnect or revocation must invalidate the appropriate generation. Preserve conditional authorization and identity checks during completion. Any additive schema correction needs migration preservation evidence; never rewrite an already applied migration.

### F3 — MEDIUM, commit blocker: an older failed upgrade erases a newer verified grant

Locations: `packages/data/src/instagram.ts:335`, `apps/mcp-server/src/instagram-service.ts:187` and `:213`.

`recordPublishingFailure` takes a connection and outcome without an attempt identity or expected grant version. Its conflict update clears ciphertext. The regression pauses an older completion, completes a newer successful upgrade, then lets the older attempt return missing permission. The valid newer ciphertext is erased and capability is downgraded.

Required correction: bind failure outcomes to their durable attempt and use conditional version/generation transitions. Retain newer verified credentials when older attempts fail. Test both stale failure and out-of-order successful completion; a one-time state protects one attempt, not competing attempts. Keep failure audit evidence without destructively overwriting unrelated successful state.

### F4 — MEDIUM, commit blocker: Creator account enum is inconsistent with official documentation

Location: `packages/integrations/src/instagram.ts:289`.

The parser uppercases provider account type but admits only `BUSINESS` or `CREATOR`. Meta's indexed Instagram Login get-started reference lists `Business` and `Media_Creator`. `Media_Creator` becomes `MEDIA_CREATOR` and is rejected by the implementation. The new regression reproduces this rejection.

Required correction: verify the pinned endpoint contract and explicitly normalize documented provider values to the application's internal `BUSINESS`/`CREATOR` representation. Unknown values must still fail closed. Existing tests using only `CREATOR` do not establish provider compatibility.

### F5 — MEDIUM: capability can claim readiness without complete proof or a readable credential

Locations: `packages/data/src/instagram.ts:354` and `:376`, `apps/mcp-server/src/instagram-service.ts:256`.

Capability selects state, type, identity, generation and expiry but does not validate both stored scopes, ciphertext or verification provenance. A row marked verified with empty scopes, null identity, null ciphertext, null expiry and null verification time reports `canPublish=true`. A grant encrypted under an unavailable old key also reports ready although decryption fails. These reproduce incomplete/corrupt persisted-state and key-rotation readiness problems; no attacker ability to write arbitrary database rows is asserted.

Required correction: positively validate both scopes, professional identity/type, verification evidence, non-null future expiry, current generation and credential usability at the credential boundary. Distinguish configured permissions, verified grant, usable credential and enabled publishing effects. Do not expose decrypted material in the capability DTO. A missing key must produce a safe unavailable reason, not readiness. Container publishing is absent in B1, so `canPublish` must not be interpreted as proof that real effects are enabled.

### F6 — LOW: malformed permissions evidence is silently repaired

Location: `packages/integrations/src/instagram.ts:262`.

The parser filters non-string entries before testing scope membership. A mixed array containing both required strings and an unexpected object is accepted. This violates the approved requirement that malformed evidence fail closed. Ordinary missing-scope checks do pass; this finding does not demonstrate that a token lacking both required strings is accepted.

Required correction: validate the complete supported permission representation before normalizing it. Unsupported shapes must produce unknown/missing permission without activating a grant. Add explicit valid/invalid shape fixtures based on the pinned official exchange contract.

## Official contract evidence

Checked on 2026-10-24 using Context7's indexed official Meta Instagram Platform documentation. The [Instagram Login get-started field table](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login/get-started) distinguishes app-scoped `id` from professional `user_id` and lists `Business` / `Media_Creator`. The [Instagram Login reference for me](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login/reference/me) documents the profile endpoint; the implementation pins `v25.0`. Direct retrieval of the get-started page was unavailable in this environment. This is indexed official documentation evidence, not live account/provider acceptance. Resolve endpoint-specific discrepancies explicitly before accepting provider compatibility.

## Security properties verified locally

- Basic and publishing credentials use separate AES-GCM authenticated purposes (`webc-instagram-v1` and `webc-instagram-publish-v1`); callback envelopes use a third purpose. Cross-purpose decryption is rejected by the original tests.
- Upgrade requests explicitly request `instagram_business_basic` and `instagram_business_content_publish`. Basic-only configured permission or old consent is not automatically upgraded. Missing either scope, entirely malformed permission evidence and exchange-account mismatch reject while retaining basic credentials. F1/F6 qualify the stronger identity/shape claims.
- Publishing state is bound to purpose, tenant, initiating actor, browser nonce, fixed redirect and expiry. Wrong browser, cross-tenant access, wrong redirect and wrong-purpose completion do not consume usable publishing state. Expiration and duplicate completion fail; concurrent use of one state invokes exchange once.
- Browser proof cookies use `__Host-`, Secure, HttpOnly, path `/`, SameSite=Lax and a 600-second lifetime. Sealed callback-result cookies have a shorter lifetime and Strict policy. Tampering/expiry are rejected. The return GET performs no provider exchange; authenticated POST completion is required. Existing route tests verify Origin/host and bearer authorization protections.
- Membership is checked at entry and conditional commit. Removing the initiating owner or disconnecting during token exchange prevents grant resurrection. Tenant resource requests fail closed. Upgrade requires owner; capability uses the existing authorized owner/admin gate, so the previous handoff's blanket “owner-only capability” description was too strong.
- Injected D1 state-consumption failure invokes no provider exchange. An audit insertion failure rolls back grant creation; the consumed state cannot be replayed and the basic credential survives.
- Capability/API responses and caught provider errors passed synthetic secret-marker checks. No real secrets were read for review. Fixed provider endpoints, redirect rejection, bounded request/response handling and sanitized errors remain in place. This is coverage of exercised paths and source review, not a proof about every possible diagnostic sink.
- Static inspection found OAuth/token/profile authorization operations, but no new media container creation, `media_publish`, scheduler dispatch or real publishing route. All test transports are synthetic. No real Meta call, reauthorization, remote migration, cloud operation, commit or push was performed.

## Migration preservation evidence

The local Miniflare fixture applies migration files `0001` through `0009` in order, then seeds representative existing state. The review test snapshots sixteen tables before applying `0010_instagram_publishing_grant.sql` and compares every existing row afterward:

`users`, `organizations`, `organization_memberships`, `content_drafts`, `audit_events`, `instagram_credentials`, `instagram_audit_events`, `m3_mock_approvals`, `m3_mock_jobs`, `media_assets`, `media_upload_intents`, `media_references`, `media_audit_events`, `media_object_operations`, `media_operation_events`, `media_quota_reservations`.

Evidence includes an encrypted basic credential, existing Instagram audit, a draft, mock approval/job, finalized durable-media metadata and a media reference. Snapshots are identical across 0010; `PRAGMA foreign_key_check` returns zero violations; stored media bytes remain readable and equal. Capability stays false without a grant. Other fixtures apply the entire 0001–0010 chain, and existing migration/storage/OAuth regressions remain passing.

This establishes forward-chain applicability and populated-0009-to-0010 preservation on synthetic local data. It is not a remote backup check or an exhaustive populated-data fixture at every historical migration boundary. Media object bytes in the new preservation test use the local memory storage adapter; no real R2 bucket was accessed. Historical 0009 quarantine behavior is not claimed to preserve legacy ready status unchanged.

## Actual checks

Evidence logs are local ignored artifacts under `work/h028-b1-review/`.

| Command | Completed result | Evidence |
| --- | --- | --- |
| `npm run check` before review tests | PASS: 101/101 tests; boundaries, typecheck, Worker dry-run and Vite build | `baseline-check.log` |
| `npm run check` with final review tests | **FAIL: 117 tests, 108 pass, 9 fail**; boundaries/typecheck pass; build not reached because tests fail | `final-check.log` |
| Focused publishing and existing OAuth command below | **FAIL: 47 tests, 38 pass, 9 fail** | `focused-final.log` |
| `node scripts/ui-test.mjs` | PASS: 19 checks | `ui.log` |
| `node scripts/smoke-synthetic.mjs` | PASS: modern and legacy local Worker scenarios | `smoke.log` |
| `npm run staging:prepare` | PASS: inert placeholder staging dry-run only | `staging.log` |
| Local migration preservation regression | PASS, including row equality, foreign keys and media bytes | Full and focused test logs |
| `git diff --check` | PASS at review completion; final evidence in handoff | `diff-check.log` |

Focused command:

```sh
node --experimental-strip-types --test tests/instagram-publishing-review.test.ts tests/instagram-publishing-grant.test.ts tests/instagram.test.ts tests/instagram-routes.test.ts tests/instagram-lifecycle.test.ts tests/instagram-provider-callbacks.test.ts tests/instagram-worker-runtime.test.ts
```

Sixteen review tests were added: seven pass and nine fail. F1 has two failures, F2 two, F3 one, F4 one, F5 two and F6 one. Failures are left active, not skipped or changed to accept the implementation. During test development a missing fixture runtime field caused a typecheck error, and a fixture discriminator typo caused one extra focused failure; both fixture errors were corrected before the final full run. The initial focused run was 37/47 passing and is superseded by the corrected final run. No product correction was made in this independent review.

## Limitations and next handoff

The backend flow is not yet integrated into a complete browser upgrade journey. The shared callback return currently reaches the existing basic callback handler in the SPA; the new tests explicitly invoke publishing completion. Complete purpose-aware dispatch from verified state and browser integration before calling this owner-ready end-to-end consent. Do not infer purpose from an untrusted query parameter. This is an integration limitation, distinct from the reproduced backend blockers.

Next task is **H028-B1-FIX**, not H028-B2:

1. Correct F1–F6 within the approved architecture; document any material schema/identity-contract adjustment for Astra review. Preserve basic credentials and the live staging connection.
2. Retain the independent regressions. Add proof for stale successful completions, the chosen stable-generation migration, exact provider enum/identifier mapping, and the capability key-unavailable path.
3. Independently rerun the full required command set and representative populated migration checks. Review source changes and actual completed logs; do not use the original 101-pass baseline as acceptance of the corrected implementation.
4. Only after a new GO assessment may the owner consider a commit. A GO is not approval to deploy, migrate remotely, reauthorize or publish.
5. H028-B2 may then implement the approved photo approval/manifest/job contracts under its own authorization: exact content/media/account-generation binding, immutable media references and tenant/owner gates. Container effects, schedules, remote access and live acceptance remain separately gated; none were started here.
