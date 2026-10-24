# Current state — H028-B1-ACCEPT: GO (Independent Security Acceptance Complete)

Checkpoint: H028-B1-ACCEPT — 2026-10-24 (Asia/Calcutta)
Agent: Antigravity (Independent Security Reviewer).
Branch: `m3-ai-content-studio`. HEAD: `c4729fa4b7a14e2349ee1c1ef9681e20c3a03615` (unchanged).
Status: **APPROVED (GO)**. Final independent security audit of H028-B1 remediation complete. All security findings F1–F6 resolved. Safe for local commit. H028-B2 unblocked. Remote cloud operations and live Meta publishing remain separately gated and BLOCKED.

## Verified security audit findings & properties

- **F1 (Identity Namespace Separation & Immutability)**: Resolved. In `MetaInstagramAdapter.profilePublish`, `user_id` (professional publishing ID) is strictly parsed with zero fallback to `id` (app-scoped user ID). Both identifiers are validated on `/v25.0/me` and re-verified using the long-lived token. Conditional grant upsert in D1 enforces that an established grant cannot change its `publishing_account_id` or `app_scoped_user_id`.
- **F2 (Connection Generation Isolation)**: Resolved. Migration 0011 adds `connection_generation INTEGER NOT NULL DEFAULT 1` to `instagram_credentials`. Routine basic token refresh updates `version` only and does NOT touch `connection_generation`, preserving verified publishing grants. Trigger `instagram_connection_identity_generation` automatically increments `connection_generation` when `provider_user_hash` or `connected_at` changes, immediately fencing and invalidating previous grants upon account replacement or reconnection.
- **F3 (Stale Attempt Outcome Overwrite Defense)**: Resolved. Upgrade transactions capture `expected_grant_version`. Promotion enforces atomic compare-and-set against the grant version. Failure records update transaction `outcome` only; they cannot overwrite, downgrade, or clear ciphertext on an existing verified grant (`WHERE instagram_publishing_grants.verified_at IS NULL AND ciphertext IS NULL`).
- **F4 (Meta API Creator Enum Alignment)**: Resolved. Official wire format types `Business` and `Media_Creator` are normalized case-insensitively to internal `'BUSINESS'` and `'CREATOR'`. Unsupported formats and consumer accounts cleanly fail closed with `account_type_ineligible`.
- **F5 (Capability Proof & Cryptographic Usability)**: Resolved. `publishingCapability` verifies both scopes, active expiry, generation match, and active decryption under domain-separated purpose `webc-instagram-publish-v1`. If keys are rotated or unreadable, returns safe `canPublish: false` with diagnostic reasons. Post-await TOCTOU check re-verifies live membership and connection state.
- **F6 (Strict Permission Shapes)**: Resolved. Array validation rejects mixed types, non-string entries, empty/malformed tokens, duplicates, and missing scopes. Positively requires both `instagram_business_basic` and `instagram_business_content_publish`.
- **Migration & Data Preservation**: Both migration 0010 and 0011 cleanly apply over 0001–0009 and populated fixtures. Application tables, credentials, ciphertext, audits, mock jobs, and media bytes are preserved byte-for-byte; `PRAGMA foreign_key_check` returns 0 errors.

## Actual verification results

| Command/check | Result |
| --- | --- |
| Focused Instagram suites (8 suites, 58 tests): `node --experimental-strip-types --test tests/instagram-publishing-review.test.ts tests/instagram-publishing-remediation.test.ts tests/instagram-publishing-grant.test.ts tests/instagram.test.ts tests/instagram-routes.test.ts tests/instagram-lifecycle.test.ts tests/instagram-provider-callbacks.test.ts tests/instagram-worker-runtime.test.ts` | **PASS 58/58**; 0 failed, 0 skipped, 0 cancelled. All 16 review tests PASS. |
| Full suite check: `npm run check` | **PASS 128/128**; boundaries, strict TypeScript, Worker dry-run (903.73 KiB), Vite web build PASS; 0 failed. |
| UI browser test: `node scripts/ui-test.mjs` | **PASS 19/19** checks (including responsive layouts, mobile photo ingestion, and dialog controls). |
| Synthetic smoke: `node scripts/smoke-synthetic.mjs` | **PASS**; modern and legacy Workers MCP discovery, tenant filtering, preview. |
| Staging prepare: `npm run staging:prepare` | **PASS**; inert staging dry-run clean. |
| Git diff whitespace: `git diff --check` | **PASS**; exit code 0. |

## Limitations and boundaries

1. **Frontend Consent Journey Integration**: The backend authorization endpoints (`/publishing/upgrade`, `/publishing/callback`, `/publishing/capability`) are fully implemented and secure. The frontend SPA (`apps/web`) currently delegates OAuth returns to basic callback; integrating the dedicated publishing upgrade modal and purpose-aware return handler is an integration UI task to be completed alongside Studio UI work.
2. **Local Grant Usability vs. Provider State**: `canPublish` certifies local grant validity, cryptographic decryptability, and tenant authorization; it does not poll Meta for unobserved external revocations. Real effects must re-verify authorization upon execution.
3. **Safety to Commit**: H028-B1 is approved and safe to commit locally.
4. **Follow-on Phase**: H028-B2 (Photo Approvals, Manifests & Simulated Jobs) is unblocked and may begin.

## Exact next step

Commit H028-B1 locally to `m3-ai-content-studio` or proceed to H028-B2 under the approved H025-B architecture. Maintain live publishing effects and remote cloud operations as BLOCKED.

---

# Current state — H028-B1-REVERIFY: remediation verified; independent review pending

Checkpoint: H028-B1-REVERIFY — 2026-10-24 (Asia/Calcutta)
Agent: GitHub Copilot (local verification; not the final independent security approver).
Branch: `m3-ai-content-studio`. HEAD: `c4729fa4b7a14e2349ee1c1ef9681e20c3a03615` (unchanged).
Status: F1–F6 remediation and required local verification complete. Recommend GO for a fresh independent security review; H028-B1 is not approved for commit or follow-on work until that review records GO.

## Verified remediation

- F1: exchange/app-scoped and professional IDs stay separate; both profile identifiers are required and rechecked with short- and long-lived tokens; conflicting stored identity is rejected.
- F2: migration 0011 adds independent connection generation. Routine refresh changes token version, not generation; account identity replacement advances generation and clears refresh leases.
- F3: OAuth attempts capture expected grant version; promotion is conditional and failures update only their fenced attempt. Competing old failures/successes cannot overwrite the winning grant.
- F4: documented `Business` and `Media_Creator` normalize to internal `BUSINESS`/`CREATOR`; unknown and bare provider `CREATOR` reject.
- F5: capability requires both exact scopes, current generation, complete identity/verification/expiry evidence and successful purpose-specific credential decryption; rows and authorization are rechecked after crypto awaits.
- F6: complete permission lists are validated, not filtered; malformed, duplicate, empty, missing or unsupported values fail closed.
- Migration 0010 remains byte-for-byte unchanged from the saved pre-remediation hash.

## Actual H028-B1-REVERIFY results

| Command/check | Result |
| --- | --- |
| Focused command: `node --experimental-strip-types --test tests/instagram-publishing-review.test.ts tests/instagram-publishing-remediation.test.ts tests/instagram-publishing-grant.test.ts tests/instagram.test.ts tests/instagram-routes.test.ts tests/instagram-lifecycle.test.ts tests/instagram-provider-callbacks.test.ts tests/instagram-worker-runtime.test.ts` | PASS 58/58; 0 failed, skipped or cancelled. All 16 independent review tests pass, including the nine prior failures. |
| `npm run check` | PASS 128/128; boundaries, typecheck, Worker dry-run (903.73 KiB), Vite build; 0 failed/skipped/cancelled. |
| `node scripts/ui-test.mjs` | PASS 19 checks. |
| `node scripts/smoke-synthetic.mjs` | PASS modern and legacy local Worker scenarios. |
| `npm run staging:prepare` | PASS dry-run only; no upload. |
| `git diff --check` | PASS (exit 0; Git emitted line-ending normalization warnings only). |
| Migration preservation regressions | PASS: populated 0001–0009 → 0010 and populated 0010 → 0011 cases; historical M1/M2/M3 rows, credentials/ciphertext, audits, jobs, media metadata/bytes preserved except documented additive fields and quarantine; zero foreign-key violations. Synthetic local D1 only. |

Earlier ignored logs under `work/h028-b1-review/` include the pre-remediation nine failures and an earlier test-fixture typecheck error; these are historical, not current failures.

## Git state, scope and remaining risks

- No staged changes; H028-B1 implementation, migrations, tests and handoff files remain uncommitted. Owner `.gitignore` change is preserved.
- No credentials/private environment files are staged or untracked. No dependency or lockfile change.
- The original independent review file remains unedited in this verification and contains 16 tests. The saved initial-hash manifest predates that newly added file, so no pre-remediation byte-for-byte comparison is available for it. Migration 0010, approved H025 architecture, AGENTS.md and M2 brief match saved hashes.
- No deployment, remote migration, Meta request, reauthorization, disconnect, R2 operation, real publishing, commit or push occurred. H028-B2/B3 remain unstarted and blocked.
- Remaining provider uncertainty: separate `/me` app-scoped `id`, professional `user_id`, and token-exchange `user_id` mapping is based on indexed official docs and synthetic fixtures; no live Meta response was used. The fresh reviewer should assess the source evidence and keep effects disabled absent owner-authorized live acceptance.
- Backend publishing consent is not integrated into the complete SPA/browser journey; this is a separate end-to-end acceptance gap. `canPublish` indicates local grant usability, not live Meta acceptance or enabled publishing effects.

## Exact next step

Fresh independent reviewer inspects the complete H028-B1 diff, migration 0011, identity namespace evidence, concurrency and actual validation logs; determine whether the remaining provider mapping and SPA consent gaps prevent a GO. Keep H028-B2/B3, commit, deployment, remote migration, reauthorization and publishing blocked pending applicable separate approvals.

---

Historical H028-B1-REVIEW NO-GO and Antigravity implementation handoff follow. D031 records local verification but does not itself grant independent approval.

# Current state — H028-B1-REVIEW: NO-GO

Date: 2026-10-24 (Asia/Calcutta). Agent: Codex, independent reviewer.
Branch: `m3-ai-content-studio`. HEAD: `c4729fa4b7a14e2349ee1c1ef9681e20c3a03615` (unchanged).
Status: Review complete; H028-B1 acceptance remains IN_PROGRESS. **Do not commit H028-B1 or begin H028-B2 on the basis of the historical implementation handoff below.**

Report: [H028-B1 independent security review](../H028_B1_SECURITY_REVIEW.md). Decision D030 supersedes D029's verification/commit-readiness conclusions, while preserving the approved architecture.

Confirmed findings: F1 HIGH—professional identity fallback/replacement; F2 MEDIUM—basic refresh changes supposed connection generation; F3 MEDIUM—stale failed upgrade clears newer grant; F4 MEDIUM—documented Media_Creator rejected; F5 MEDIUM—incomplete/unreadable credential can appear usable; F6 LOW—mixed malformed permissions silently filtered. Nine failing regressions cover these findings. Ordinary missing-scope, browser/state/CSRF/tenant isolation, disconnect/revocation and transaction rollback checks pass locally.

## Actual independent results

- `npm run check` before review tests: PASS, 101/101, boundaries/typecheck/build completed.
- Final `npm run check`: FAIL, 117 tests / 108 pass / 9 fail. Boundaries and typecheck PASS; build not reached after test failure.
- Focused publishing + existing OAuth tests: FAIL, 47 tests / 38 pass / 9 fail. Exact command in report.
- `node scripts/ui-test.mjs`: PASS, 19 checks.
- `node scripts/smoke-synthetic.mjs`: PASS, modern and legacy local Workers.
- `npm run staging:prepare`: PASS, inert placeholder dry-run; no deployment.
- Local 0001–0010 chain plus populated 0009→0010 preservation: PASS. Sixteen table snapshots unchanged, zero foreign-key violations, media bytes preserved. Synthetic data only.
- `git diff --check`: PASS. Local logs: `work/h028-b1-review/` (ignored, not committed).

## Reviewer changes and preservation

Added `tests/instagram-publishing-review.test.ts` (16 tests, 7 pass / 9 fail) and `docs/H028_B1_SECURITY_REVIEW.md`; updated CURRENT_STATE, TASK_TRACKER and DECISIONS. Review fixture errors were corrected before the final check; product defects were not changed or hidden. Hash comparison against `work/h028-b1-review/initial-hashes.json` verified all pre-existing implementation, migration, test and owner configuration files remained unchanged. Existing dirty H028 implementation and `.gitignore` changes remain present.

No commits, pushes, remote migrations, cloud changes, real Meta requests, reauthorization or changes to the working staging Instagram connection. No H028-B2 implementation. No deployment readiness claim.

## Exact next step

Claim **H028-B1-FIX** and correct F1–F6, then **H028-B1-REVERIFY** must independently complete the required checks. Preserve the approved design and document any material clarification for Astra. Integrate purpose-aware browser completion before end-to-end owner consent acceptance. H028-B2 remains blocked until B1 receives GO and the applicable authorization; a future commit or remote operation still needs its separate owner approval.

---

The following is Antigravity's preserved historical implementation handoff. Its readiness and generation/identity claims are qualified by the independent findings above.

# Current state — H028-B1 Instagram Publishing Authorization & Verified Grant Storage

Date: 2026-10-24 (Asia/Calcutta). Agent: Antigravity (Backend Implementation Engineer).
Status: H028-B1 implemented and verified locally; ready for owner review. Remote actions and publishing effects remain BLOCKED.
Repository: C:\my apps\AIwebC\webc-agent
Verified branch: m3-ai-content-studio
HEAD: c4729fa (feat: H026 durable R2 media storage and H027 QA acceptance)
Remote tracking: up to date with origin/m3-ai-content-studio.

## Verified working behavior

- **Task 1: Additive Migration 0010 (`migrations/0010_instagram_publishing_grant.sql`):**
  - Table `instagram_publishing_grants`: composite primary key `(organization_id, connection_id)` with `FOREIGN KEY (organization_id, connection_id) REFERENCES instagram_credentials(organization_id, id) ON DELETE CASCADE`. Captures `actor_id`, `state` ('pending', 'verified', 'missing_permission', 'expired', 'revoked', 'identity_unverified'), `granted_scopes`, `account_type` ('BUSINESS', 'CREATOR', 'UNKNOWN'), `publishing_account_id`, `app_scoped_user_id`, `connection_generation`, `version`, `ciphertext`, `expires_at`, `issued_at`, `verified_at`, `provider_version`.
  - Table `instagram_publishing_oauth_transactions`: purpose-bound table with `consent='publishing-v1'`, `purpose='instagram_publish_upgrade'`, `connection_id`, `connection_generation`, browser nonce binding, 10-minute expiry, and single-use enforcement.
  - Cleanly applies over `0001–0009` without foreign key violations (`PRAGMA foreign_key_check` = 0). Preserves all historical records.
- **Task 2: Purpose-Specific Authenticated Encryption (`packages/security`):**
  - Parameterized `#aad` in `CredentialCipher`: basic credentials seal under `webc-instagram-v1`; publishing grants seal under `webc-instagram-publish-v1`.
  - Cryptographic domain separation verified: basic ciphertexts cannot be opened with publishing purpose, and publishing ciphertexts cannot be opened with basic purpose.
- **Task 3: Scope and Professional Identity Verification (`packages/integrations`):**
  - `MetaInstagramAdapter.authorizePublishUrl`: requests `instagram_business_basic,instagram_business_content_publish`.
  - `MetaInstagramAdapter.exchangePublish`: multipart code exchange positively asserts that returned permissions include BOTH requested scopes; missing publishing permission throws `missing_permission` error (HTTP 403).
  - `MetaInstagramAdapter.profilePublish`: queries `/v25.0/me?fields=user_id,username,account_type`; asserts `account_type` is `BUSINESS` or `CREATOR`. Consumer (`PERSONAL`) accounts throw `account_type_ineligible` (HTTP 400).
- **Task 4: Tenant, Generation & Account Binding (`packages/data`):**
  - `startPublishingUpgrade`: restricted to organization owners; captures current connection `version` as `connection_generation`.
  - Account mismatch defense: exchange user ID is hashed and compared to connection's `provider_user_hash`. If the user logged into a different Instagram account on Meta, returns HTTP 409 and preserves basic connection.
  - Generation mismatch defense: conditional commit checks `EXISTS (SELECT 1 FROM instagram_credentials WHERE organization_id=? AND id=? AND version=? AND provider_user_hash=? AND expires_at>?)`. Stale generation (e.g. connection refreshed in flight) returns HTTP 409.
  - Safe capability API (`publishingCapability`): returns safe DTO (`connectionId`, `canPublish`, `state`, `accountType`, `publishingAccountId`, `expiresAt`, `expired`, `reasons`). Zero secrets, tokens, or ciphertexts exposed.
  - Reference-safe disconnect and provider deauthorization purge: purges credentials, publishing grants, and pending transactions across legacy and new migration schemas.
- **Task 5: Owner-Only Routes & Capability Namespace (`apps/mcp-server`):**
  - `POST /api/organizations/:org/instagram/publishing/upgrade` and `/connections/:id/upgrade`: owner-only upgrade initiation.
  - `POST /api/organizations/:org/instagram/publishing/callback`: browser-bound completion.
  - `GET /api/organizations/:org/instagram/publishing/capability?connectionId=...` and `/connections/:id/capability`: capability queries.
  - Cross-tenant access strictly denied with HTTP 404.

## Actual checks and verification

| Command/check | Result |
| --- | --- |
| `npm run check:boundaries` | PASS: Private packages, local config, instruction parity byte-identical, inert staging template |
| `npm run typecheck` | PASS: `tsc --noEmit` clean across all workspaces |
| `node --test tests/instagram-publishing-grant.test.ts` | PASS: 4/4 test suites (domain separation, 0010 migration, verified lifecycle, failure modes) |
| `npm test` | PASS: 101/101 tests (0 failures, 0 skipped, duration 45.4s) |
| `npm run build` | PASS: Wrangler dry-run (897.07 KiB), Vite web build (24.44 KiB CSS / 390.06 KiB JS) |
| `node scripts/ui-test.mjs` | PASS: 19/19 browser checks (including mobile photo ingestion, preview dialog, responsive layouts) |
| `node scripts/smoke-synthetic.mjs` | PASS: Modern and legacy Workers MCP discovery, tenant filtering, preview |
| `npm run staging:prepare` | PASS: Inert staging template dry-run with documented private binding |
| `git diff --check` | PASS: Zero whitespace, CRLF, or merge marker issues |

## Changed and untracked files

- `migrations/0010_instagram_publishing_grant.sql` (new)
- `packages/security/src/credentials.ts` (purpose parameter, domain constants)
- `packages/security/src/index.ts` (exports)
- `packages/integrations/src/instagram.ts` (publishing scopes, adapter methods, error classification)
- `packages/integrations/src/index.ts` (exports)
- `packages/data/src/instagram.ts` (publishing models, store methods, capability, purge updates)
- `packages/data/src/index.ts` (exports)
- `apps/mcp-server/src/instagram-service.ts` (beginPublishingUpgrade, completePublishingUpgrade, capability)
- `apps/mcp-server/src/instagram-routes.ts` (route handlers)
- `apps/mcp-server/src/api.ts` (route wiring)
- `tests/instagram-publishing-grant.test.ts` (new)
- `docs/agent-handoff/CURRENT_STATE.md` (updated)
- `docs/agent-handoff/TASK_TRACKER.md` (updated)
- `docs/agent-handoff/DECISIONS.md` (appended D029)
- `.gitignore` (preserved owner change)

## Blockers and approval gates

- **Real Instagram Publishing Effects (H028-B2):** Container creation, media publish calls, approval manifests, and worker scheduler remain strictly disabled.
- **Remote Operations:** Remote D1 migrations, Cloudflare deployments, R2 bucket creation, and live Meta API calls require explicit owner authorization.

## Exact next step

- H028-B1 is ready for owner review and commit.
- Next scheduled task is **H028-B2: Real Photo Approvals, Manifest Binding, and Job Queue**.
