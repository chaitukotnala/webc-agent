# H028-B1 security remediation

Date: 2026-10-24 (Asia/Calcutta). Implementer: Codex acting in the owner-assigned lead architecture/backend role. Scope: H028-B1 only. Branch `m3-ai-content-studio`, baseline HEAD `c4729fa4b7a14e2349ee1c1ef9681e20c3a03615`.

The owner explicitly authorized correction of review findings F1–F6. The approved H025-B architecture remains the contract. The independent review and its regression file are preserved as historical evidence; an implementer's passing checks do not substitute for fresh independent acceptance. H028-B2/B3 remain blocked.

## Root causes and corrections

| Finding | Root cause | Correction |
| --- | --- | --- |
| F1: identity | Professional `user_id` fell back to app-scoped `id`; upsert accepted a different professional identity | Request both explicit fields, require each, bind app-scoped profile ID to exchange identity and its existing basic credential hash. Verify both fields again with the long-lived token. Conditional grant upsert rejects a changed existing professional or app-scoped identity. |
| F2: refresh invalidation | Basic token `version` doubled as connection generation | Add independent `connection_generation`; capture/check it during upgrade and capability. Ordinary refresh increments token version only. Changing account hash or connection timestamp advances generation and cancels a refresh lease; deletion/revocation purges dependent grants/state. |
| F3: stale outcome overwrite | Failure upsert had no attempt fence and cleared ciphertext | Capture the existing verified grant version atomically when starting an attempt. Successful promotion uses compare-and-set against that version and current generation. Failures update their consumed attempt outcome and audit atomically; a failure cannot clear or downgrade a previously verified credential. |
| F4: Creator rejection | Parser admitted undocumented `CREATOR` provider spelling instead of documented `Media_Creator` | Normalize documented `Business`/`Media_Creator` case-insensitively to internal `BUSINESS`/`CREATOR`. Bare provider `CREATOR` and unknown types reject. |
| F5: false readiness | Capability trusted `state` without complete proof or decryptability | Validate both scopes, identifiers, account type, verification/issuance evidence, pinned provider version, expiry and generation. The credential service verifies app-scoped identity hash and purpose-specific decryption. Re-read grant/connection and live authorization after crypto awaits to reject concurrent changes. |
| F6: malformed permission evidence | Array filtering hid invalid elements | Validate the entire string-list representation; reject mixed types, empty/malformed entries, duplicates, absent permissions and missing scopes. Support the documented comma-separated response and a strictly validated string array. |

The existing basic OAuth parser, basic credential encryption purpose, UI, media storage, tenant gates and callback protection remain intact. No publishing operation or scheduler was implemented. `canPublish` remains a locally verified grant-usability snapshot; it does not mean publishing effects are enabled or prove unobserved provider revocation has not occurred.

## Architecture clarifications

### Connection and credential versions

`instagram_credentials.version` remains the basic refresh compare-and-set version. New `connection_generation` is the account/connection consent fence. Publishing grants have their own monotonically increasing `version`. New consent records capture both generation and the last verified grant version (`0` when no grant has ever been verified).

Two successful attempts begun from the same grant version race to one promotion: the first successful database commit wins, and the other must start a fresh consent attempt. Ordering is not inferred from clocks. A failed attempt does not advance the successful-grant version, so it cannot obstruct a competing valid consent flow. A failed renewal also does not invalidate an otherwise valid older grant; actual revocation/disconnection is a separate event, not inferred from declined additional consent.

### Identifier proof

The provider contract requires separate `id` and `user_id` fields on the same token-authenticated `/v25.0/me` response. The first binds to the existing exchange identity namespace; the second is the professional publishing identity. The stored long-lived token is checked against the same pair before storage. Existing identity bindings cannot be silently replaced by an upsert. Missing or inconsistent evidence rejects rather than guessing.

Official Meta indexed documentation was rechecked on 2026-10-24 through Context7:

- [Instagram Login get-started](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login/get-started): separate app-scoped `id`, professional `user_id`, and Business/Media_Creator fields.
- [Instagram Login business login](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login/business-login): multipart code exchange and explicit comma-separated permissions.
- [Me reference](https://developers.facebook.com/documentation/instagram-platform/reference/me): token-authenticated user lookup, with current indexed v25.0 examples.

This is indexed documentation verification, not a real Meta request. Exact live ID mapping, API-version availability and account/app eligibility still require separately authorized provider acceptance. A mismatch fails closed; it never falls back across namespaces. Dashboard “Ready for testing” is not permission evidence.

## Migration and compatibility

Migration **0010 is unchanged**. New **0011_instagram_publishing_authorization_fences.sql** adds:

1. `instagram_credentials.connection_generation`, initialized to 1 independently of existing token versions.
2. `instagram_publishing_oauth_transactions.expected_grant_version`, with legacy default `-1`, and a bounded outcome discriminator. Legacy consent attempts cannot be consumed by the corrected implementation because they lack the new fence.
3. An account-identity/timestamp change trigger that advances generation and clears refresh leases.
4. Conservative quarantine of pre-correction verified grants to `identity_unverified`. Their encrypted credential, identity, scopes and history remain stored. Migration does not manufacture corrected verification evidence.

The rollout order for any future authorized environment is backup/verification, migration 0010 if absent, migration 0011, then corrected code with publishing effects disabled. Do not deploy the old B1 implementation after the corrective schema and assume its weaker checks are safe. Do not roll back by dropping credential/history tables. No remote rollout or reauthorization was performed here.

The unchanged independent test applies 0001–0009, seeds representative existing data, applies 0010 and compares sixteen table snapshots, foreign keys and media bytes. The added 0011 test snapshots all application tables, verifies exact preservation apart from the documented added fields and quarantine state, preserves ciphertext, checks foreign keys and reads the same stored media bytes. Miniflare's protected internal metadata table is deliberately outside application-data snapshots. These are local synthetic tests, not a remote backup verification.

## Changed files

- `packages/data/src/instagram.ts`: generation, attempt and identity fences; non-destructive failed attempts; capability proof and post-await authorization.
- `packages/integrations/src/instagram.ts`: explicit profile namespaces, provider enum mapping and strict permissions.
- `apps/mcp-server/src/instagram-service.ts`: profile/exchange identity binding, long-token identity verification and capability decryption.
- `migrations/0011_instagram_publishing_authorization_fences.sql`: additive correction described above.
- `tests/instagram-publishing-remediation.test.ts`: extra race, identity, capability and populated migration coverage.
- `tests/instagram-publishing-grant.test.ts`: original fixture now returns both requested profile identifiers; old refresh-as-generation test now changes the actual connection generation. The independent refresh-success regressions are unchanged.
- This report and all three `docs/agent-handoff` files.

The independent `tests/instagram-publishing-review.test.ts`, migration 0010, owner's `.gitignore`, other existing changes, credentials/configuration and approved architecture are preserved. No dependencies were added.

## Verification record

Local evidence directory: `work/h028-b1-remediation/` (ignored).

Final local verification on 2026-10-24:

| Command/check | Result |
| --- | --- |
| Focused publishing/security/OAuth command: `node --experimental-strip-types --test tests/instagram-publishing-review.test.ts tests/instagram-publishing-remediation.test.ts tests/instagram-publishing-grant.test.ts tests/instagram.test.ts tests/instagram-routes.test.ts tests/instagram-lifecycle.test.ts tests/instagram-provider-callbacks.test.ts tests/instagram-worker-runtime.test.ts` | PASS 58/58; 0 failed, skipped or cancelled. All 16 independent review tests, including the nine prior failures, pass. |
| `npm run check` | PASS 128/128; boundaries, typecheck, Worker dry-run (903.73 KiB), Vite build; 0 failed/skipped/cancelled. |
| `node scripts/ui-test.mjs` | PASS 19 checks. |
| `node scripts/smoke-synthetic.mjs` | PASS; modern and legacy local Worker scenarios. |
| `npm run staging:prepare` | PASS; dry-run only, no upload. |
| `git diff --check` | PASS (exit 0; Git reported line-ending normalization warnings only). |
| Populated migration tests | PASS for 0001–0009 → 0010 and populated 0010 → 0011. Application-table snapshots, historical credential/ciphertext, audit, jobs, media metadata/bytes and foreign keys are verified; only documented additive fields/quarantine differ. Synthetic local data only. |

Earlier `work/h028-b1-review/` logs preserve the pre-remediation failures and a corrected test-harness issue; they are historical and are not the source of the current PASS results. The saved initial-hash manifest predates `tests/instagram-publishing-review.test.ts`, so no prior byte-for-byte hash is available for that newly created regression file; it was not edited during this verification.

Git remained on `m3-ai-content-studio` at `c4729fa`, with no staged changes. Implementation and test changes remain uncommitted. The owner’s `.gitignore` edit is preserved.

## Remaining limitations and review gate

- A fresh independent reviewer must inspect the corrective migration, ID proof, concurrency behavior and actual logs before restoring commit readiness. This verification recommends GO for that review only; it does not supersede D030 or approve H028-B1.
- Backend authorization is still not a complete browser publishing-consent journey; purpose-aware SPA completion remains an integration acceptance requirement. Existing basic browser behavior is preserved.
- Capability is based on locally stored verified evidence and known revocations; it does not poll Meta to discover silent revocation. Any future effects must recheck authorization and handle provider rejection. No effects exist in B1.
- Key rotation with a missing old key fails closed. A multi-key rotation/re-encryption operational workflow is not implemented here.
- Old B1 proof is quarantined intentionally. No real connection was reauthorized or disconnected; any future operator recovery needs its own authorization.
- No deployment, remote migration, Meta API call, R2 operation, real publishing, commit or push occurred. H028-B2/B3 were not started.
- The exchange `user_id` to profile app-scoped `id` mapping is supported by indexed official documentation and synthetic validation, not a live provider response. The fresh reviewer must assess this mapping, and the SPA publishing-consent journey remains incomplete.
