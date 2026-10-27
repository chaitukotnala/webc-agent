# M3 staging private media upload readiness

Checkpoint STAGING-UPLOAD-READY, 2026-10-27 (Asia/Calcutta), GitHub Copilot. Branch `m3-ai-content-studio`, HEAD `fea1af1`. Changes are local and uncommitted. No deployment, remote D1 migration, R2/Cloudflare change, Meta request, reauthorization, disconnect, publishing, commit or push occurred. Owner `.gitignore`, `.vscode/settings.json`, `infra/cloudflare/wrangler.staging.owner.json` and secrets were not modified.

**Recommendation: CONDITIONAL GO** for controlled, private photo (JPEG) uploads in staging only, after the owner completes the configuration and verification steps below. This does **not** authorize media egress, Instagram publishing, video in staging or production use.

## 1. Confirmed root cause

"Uploads unavailable" ([MediaLibrary.tsx:397](../apps/web/src/MediaLibrary.tsx)) renders when `GET /api/organizations/:org/media` returns `uploadsEnabled: false` ([MediaLibrary.tsx:88](../apps/web/src/MediaLibrary.tsx)). The server value is `storageAvailable` ([media-routes.ts:34, 43](../apps/mcp-server/src/media-routes.ts)), which requires both:

1. `mediaStorageConfig(env).available` ([api.ts:173](../apps/mcp-server/src/api.ts)). In staging this is true only when `MEDIA_STORAGE_MODE=r2` **and** `MEDIA_UPLOADS_ENABLED === 'true'` **and** the `MEDIA_BUCKET` binding exists ([media-config.ts:17](../apps/mcp-server/src/media-config.ts)).
2. `MediaStore.schemaReady()` — D1 tables `media_object_operations`, `media_quota_reservations` and row `media_storage_schema.version=1` from migration 0009 ([media-store.ts:61–65](../packages/data/src/media-store.ts)).

Classification:

| Candidate cause | Finding |
|---|---|
| 1. Missing feature flag | **Confirmed primary cause.** `MEDIA_UPLOADS_ENABLED` is absent from the owner configuration (non-secret probe; storage mode `r2` and bucket binding are present). |
| 2. Explicit staging prohibition | **Confirmed secondary cause.** `scripts/staging.mjs:51` asserted `MEDIA_UPLOADS_ENABLED !== 'true'`, so no staging build could be prepared with uploads enabled. Replaced by an owner-only gate (below). |
| 3. Missing backend capability | No. Intent/upload/read/delete for JPEG are implemented on durable R2. Video intents are deliberately local/test-only ([media-routes.ts:87](../apps/mcp-server/src/media-routes.ts)); recovery trigger is local-only ([media-routes.ts:65](../apps/mcp-server/src/media-routes.ts)). |
| 4. Schema/storage failure | Not observed locally. Remote schema (0009 through 0022) is owner-reported as applied; it was **not** verified remotely by this session. If missing, the API still reports unavailable (fail closed). |
| 5. Authorization/membership | No. Listing requires `read`; mutation requires `write`/`manage` through D1 membership gates; staging also requires the `STAGING_ALLOWED_USER_IDS` allowlist. |
| 6. Other | Two readiness defects found and fixed (Section 2). |

Setting the flag alone was insufficient: the build script rejected it, and staging testing would have hit the quota defect below.

## 2. Files changed

| File | Change |
|---|---|
| `packages/data/src/media-store.ts` | **Defect fix.** In staging, a rejected or abandoned upload intent kept its quota reservation (`held`) forever, because the only release path (`cleanup`) is the local-only recovery trigger. Fifty rejected uploads (each reserving 2 MB) exhaust the 50-asset/100 MB organization quota. `createIntent` now releases, in the same tenant-gated D1 batch, reservations whose intent is expired, unconsumed and has no object operation. Reproduced first (test failed with 409), then fixed. |
| `apps/mcp-server/src/media-routes.ts` | `GET /media` also returns `videoUploadsEnabled` (true only for local/test with available storage), mirroring the existing server-side MP4 restriction. |
| `apps/web/src/MediaLibrary.tsx` | The Reel video uploader renders only when `videoUploadsEnabled` is true, so enabling staging photo uploads does not expose a control that always fails with 403. |
| `scripts/staging-build-config.ts` | New `validateStagingMediaUploads`: `MEDIA_UPLOADS_ENABLED` must be `"true"`/`"false"`/absent; `"true"` requires the owner configuration, `MEDIA_STORAGE_MODE=r2`, exactly the private `MEDIA_BUCKET → webc-agent-staging-media` binding, `INSTAGRAM_MEDIA_EGRESS_ENABLED="false"`, `INSTAGRAM_PUBLISHING_ENABLED="false"` and no Cron triggers. |
| `scripts/staging.mjs` | Replaces the unconditional prohibition with that gate. The committed synthetic template still cannot enable uploads. |
| `tests/media-durable.test.ts` | Quota-release regression; staging capability test (photo only, MP4 403, recovery 403, cross-tenant denial). |
| `tests/staging-build.test.ts` | Gate accepts only the safe owner shape; rejects synthetic config, malformed flag, non-R2, other buckets, egress on, missing publishing flag and Cron. |
| `scripts/ui-test.mjs` | Media mock returns the staging-shaped capability; asserts the video uploader is hidden. |

## 3. Required owner configuration

Not applied by this session. In the ignored `infra/cloudflare/wrangler.staging.owner.json`, add exactly:

```json
"MEDIA_UPLOADS_ENABLED": "true"
```

Keep `MEDIA_STORAGE_MODE: "r2"`, the single `MEDIA_BUCKET → webc-agent-staging-media` binding, `INSTAGRAM_MEDIA_EGRESS_ENABLED: "false"`, `INSTAGRAM_PUBLISHING_ENABLED: "false"`, `INSTAGRAM_CALLBACKS_ENABLED: "false"`, `INSTAGRAM_OAUTH_ENABLED: "true"` and `triggers.crons: []`. No secret is required. Then run `npm run staging:prepare -- --owner-config infra/cloudflare/wrangler.staging.owner.json` (with the owner's Clerk publishable key in the environment, as before) and deploy only after separate approval.

An in-memory probe of the current owner file returned `false` (disabled) and `true` (accepted) when the flag was set in memory; the file itself was unchanged.

## 4. D1 and R2 prerequisites

- D1: migration 0009 (`media_object_operations`, `media_quota_reservations`, `media_storage_schema` v1) plus later media migrations through 0022, owner-reported as applied remotely. Not re-verified remotely. Optional owner read-only check: `SELECT version FROM media_storage_schema` returns `1`.
- R2: `webc-agent-staging-media` must remain private. The owner should confirm in the Cloudflare dashboard that public access, the `r2.dev` URL and custom domains are disabled on that bucket. This session did not query Cloudflare.
- No CORS rule on the bucket is needed. The browser never contacts R2; all bytes pass through the authenticated Worker.

## 5. Security invariants preserved

- **Private storage:** bytes are written only through the Worker binding using a hashed tenant key; responses omit `storage_key`/`actor_id`. File reads require authentication, D1 membership, and return `private, no-store`, `nosniff`.
- **Authorization:** Clerk verification, staging allowlist, explicit tenant path plus D1 role gates (`read`/`write`/`manage`) on each statement, rechecked after storage awaits. Cross-tenant listing/intent creation is denied by test.
- **Bounds:** 2,000,000-byte ingress limit before parsing and in-route; per-org 50 assets/100 MB; 5 pending intents per actor, 10 per organization; 15-minute intents; staging rate limit `api_mcp` 120/min per IP.
- **Fail-closed validation:** strict structural JPEG validation, metadata stripping, decompression limits; bad files return 400 without creating objects. Conditional immutable R2 writes with checksum verification.
- **Deletion:** referenced assets cannot be deleted (409); deletion is `manage`-gated and tombstoned; reserved pins on uncertain jobs remain.
- **Retries:** same-intent retries are idempotent (fingerprint), leased, backoff-limited and capped at 8 attempts.
- **No publication eligibility:** DTOs always return `publishEligible: false`; staging photo publishing preparation is local-only; media delivery requires a trusted verifier and `INSTAGRAM_MEDIA_EGRESS_ENABLED=true` ([media-delivery-config.ts:28, 44](../apps/mcp-server/src/media-delivery-config.ts)), so no public or capability media URL is issued.
- **Provider isolation:** egress, publishing, provider callbacks and Cron stay disabled and are now required by the build gate when uploads are on. Clerk and Instagram OAuth configuration are unchanged.

## 6. Tests executed (actual results)

| Command | Result |
|---|---|
| `node --experimental-strip-types --test tests/staging-build.test.ts tests/media-durable.test.ts tests/media.test.ts` | Reproduction failed first (409, as expected); after fix **34/34 PASS** |
| `npm run check` | First run **FAILED** typecheck (new test passed `undefined` under `exactOptionalPropertyTypes`); fixed test. Rerun **337/337 PASS**, 0 failed/skipped/cancelled, exit 0; boundaries, typecheck, Worker dry-run, Vite build pass |
| `node scripts/ui-test.mjs` | **26/26 PASS**, exit 0 |
| `node scripts/local-studio-test.mjs` | **13/13 PASS**, exit 0; local photo, carousel and Reel MP4 flows intact; zero outbound provider requests |
| `node scripts/smoke-synthetic.mjs` | **PASS**, exit 0 |
| `npm run staging:prepare` | **PASS**, exit 0, synthetic dry-run only |
| `git diff --check` | **PASS**, exit 0 (CRLF normalization warnings only) |

Not run: owner-config staging build (requires the owner's Clerk key), any remote check.

## 7. Remaining H1/H2 blockers (unchanged)

- H1: trusted JPEG decoding, sRGB/color, orientation and privacy acceptance remain **BLOCKED**; uploaded staging photos are structural-only and never publish-eligible.
- H2: full video verification/privacy remains **BLOCKED**; video uploads stay disabled outside local/test.
- H3 delivery, current Meta acceptance, operational budgets and independent QA remain prerequisites for any publishing.

## 8. Safe staging verification steps (after approval to deploy)

1. Confirm the bucket is private (Section 4) and the build gate passes with the owner configuration.
2. As an allowlisted owner, open Media library: upload button shows "Upload photo"; no Reel uploader appears.
3. Upload a small synthetic JPEG (no personal or customer data); confirm the card shows "Cleaned" and the image renders.
4. Upload an invalid file and a file over 2 MB; both are rejected with no new card.
5. Delete the test asset; confirm it disappears. Optionally confirm a referenced asset returns 409.
6. Confirm no public URL exists: the file endpoint returns 401/403 without a session token.
7. Confirm egress/publishing remain off and Worker logs contain no media bytes, keys or tokens.

## 9. Rollback

Remove `MEDIA_UPLOADS_ENABLED` (or set `"false"`) in the owner configuration, rebuild and redeploy after approval. The API immediately reports uploads unavailable and all media routes except listing return 503; D1 and R2 data are preserved. Source changes can be reverted with `git restore` on the eight changed files; the intent-release change requires no migration rollback. Do not delete R2 objects or D1 rows during rollback.

## 10. Recommendation

**CONDITIONAL GO** for controlled private staging photo uploads, conditional on: owner adding `MEDIA_UPLOADS_ENABLED="true"`, confirming bucket privacy, confirming remote media schema, and separate approval to deploy. Abandoned uploads that reach `uncertain` after intent expiry still require manual owner maintenance (local recovery only); this is bounded by quota and acceptable for controlled testing. **NO-GO** for media egress, video in staging, live Instagram publishing and production.
