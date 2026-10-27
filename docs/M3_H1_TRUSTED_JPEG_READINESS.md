# M3 H1 — Trusted JPEG Processing Readiness and Security Hardening

Checkpoint **H1-READINESS**, 2026-10-27 (Asia/Calcutta), GitHub Copilot.
Branch `m3-ai-content-studio`, base HEAD `4e613c1` ("JPEG uploads"), in sync with `origin/m3-ai-content-studio`.
All changes below are **uncommitted**. Nothing deployed, no remote D1/R2/Cloudflare change, no Meta call, no publishing, no commit or push.
The owner's `.gitignore` modification and untracked `.vscode/settings.json` are preserved untouched.

## 1. Summary

| Item | Result |
|---|---|
| H1 trusted JPEG processing | **PARTIAL / BLOCKED** — structural hardening improved; full decode, sRGB and orientation proof still absent |
| R2 `application/octet-stream` | **Explained and fixed for new uploads** (existing objects deliberately unchanged) |
| New privacy defect found | **Fixed** — metadata between progressive scans and inside appended data reached private R2 |
| Automated verification | `npm run check` 341/341 PASS; UI 26/26; Studio 13/13; smoke, staging dry-run, diff check PASS |
| Private staging uploads | Remain **CONDITIONAL GO** (D050), now with stronger stripping |
| First real Instagram photo | **NO-GO** |

## 2. Photo pipeline audit (as implemented)

1. **Browser (untrusted UX only)** — `apps/web/src/MediaLibrary.tsx` decodes with `new Image()` (browser default EXIF orientation), checks dimensions/aspect, offers crop/fit, redraws on a white canvas and re-encodes JPEG at quality 0.90 → 0.50 to stay ≤ 2 MB. A direct API caller can bypass every step, so none of it is a security control.
2. **Intent** — `MediaStore.createIntent` (tenant/role gated, quota-reserved, `expected_mime` fixed server-side).
3. **Finalize** — `MediaStore.finalizeUpload` (`packages/data/src/media-store.ts:114`): byte limits → `validateJpeg` (structural: SOI/EOI, single SOF0/SOF2, 8-bit, 1 or 3 components, derivative bounds, pixel bound, polyglot scan) → `stripJpegMetadata` → SHA-256 → journaled `createOnce` to private R2 → re-read verification → `ready`.
4. **Read** — authenticated file route sets `Content-Type` from `asset.mime_type`, `Cache-Control: private, no-store`, `nosniff`.
5. **Delivery / publishing** — `trustedJpegVerifier = null` (`apps/mcp-server/src/trusted-media.ts`); delivery and Meta photo dispatch require `assurance === 'trusted'`; DTOs always return `publishEligible:false`.

## 3. R2 MIME root cause and fix

**Root cause:** `packages/data/src/r2-media-storage.ts` (pre-fix lines 36–40) deliberately wrote every object with `httpMetadata.contentType = 'application/octet-stream'` (comment: "storage is content-neutral"). It was a design choice, not a validation failure. The bucket is private and the authenticated route already served the correct type, so there was no exposure, but the R2 dashboard and any future signed-delivery layer saw a generic type.

**Fix (new uploads only):**

- `packages/data/src/media-storage.ts:10` — `storedObjectContentType()` allowlists exactly `image/jpeg` and `video/mp4`; anything else (including `text/html`, `image/svg+xml`, parameters, case variants, empty, null) falls back to `application/octet-stream`.
- `DurableMediaStorage.createOnce(object, bytes, contentType?)` — optional, server-derived argument.
- `packages/data/src/r2-media-storage.ts:41` — writes the allowlisted type, keeps `cacheControl: 'private, no-store'`.
- `packages/data/src/media-store.ts:166` — passes `'video/mp4'` only when MP4 inspection succeeded for a `video/mp4` intent, otherwise `'image/jpeg'` after JPEG validation and stripping. Never taken from the request.

**Existing objects:** not rewritten. R2 writes are conditional (`etagDoesNotMatch: '*'`), and idempotent retries return `already_matching` without changing metadata (tested). Objects uploaded before this change keep `application/octet-stream`; this is harmless because the authenticated route sets the response type. They can be replaced only by re-uploading. Metadata does not affect bucket privacy.

## 4. Privacy defect found and fixed

**Reproduced before the fix** (`work/h1/repro-before.log`): `stripJpegMetadata` parsed segments only up to the **first** SOS and then copied everything verbatim up to the **last** `FFD9`. Consequently:

- APP1 EXIF/GPS and COM segments placed **between progressive scans** survived;
- a **second JPEG appended** after the first EOI (with its own EXIF) survived;
- a JFIF APP0 carrying an **embedded thumbnail** survived;
- `validateJpeg` reported `hasExif:false` for these files, so the UI "Cleaned" badge was inaccurate.

The stored R2 object for such an upload contained `Exif` and `camera serial` bytes (test failure: `actual: ['Exif','camera serial']`). Exposure was limited to the private bucket and authenticated owners because delivery is fail-closed, but it contradicted the stated privacy property.

**Fix:** `packages/security/src/media-validation.ts:443` now rebuilds the file from an allowlist across the **entire** marker stream:

- retains SOF0, SOF2, DHT, DQT, DRI, SOS + entropy data, and only canonical 16-byte JFIF APP0 with zero thumbnail;
- drops APP0 (non-canonical), APP1–APP15 and COM wherever they occur;
- walks entropy data honouring byte stuffing (`FF00`) and RST markers;
- stops at the first EOI after at least one scan, discarding all trailing bytes;
- fails closed on unknown markers (DAC, DNL, SOF1/3/5–15, JPGn…), junk between segments, missing scan, missing EOI, truncated segments, >4096 segments or >2 MB.

`finalizeUpload` now runs stripping inside the validation `try`, so a rejection is HTTP 400, not 500 (`media-store.ts:124`). Output is idempotent and passes the existing `assertPrivateJpegEnvelope`.

**Fixture correction:** the legacy `makeSyntheticJpeg` EXIF segment in `tests/media.test.ts` declared length 22 but carried 20 bytes, overrunning into DQT. The old stripper silently resynchronised; the strict one rejects it. Length corrected to 20; no assertion was weakened.

## 5. Validation coverage after H1 changes

| Threat | Control | Evidence |
|---|---|---|
| EXIF/GPS, XMP, ICC, COM anywhere | allowlist stripping | H1 test 1, test 3 (R2 bytes) |
| JFIF thumbnail | canonical-JFIF only | H1 test 1 |
| Appended / trailing data, second JPEG | stop at first EOI | H1 test 1 |
| CMYK/YCCK (4 components) | `UNSUPPORTED_COLOR_SPACE` | H1 test 2 |
| SOF1/SOF3/SOF9, 12-bit | `UNSUPPORTED_ENCODING` / `UNSUPPORTED_PRECISION` | H1 test 2 |
| Pixel bomb, bad width, aspect | `DECOMPRESSION_BOMB`, `INVALID_WIDTH`, `INVALID_ASPECT_RATIO` | H1 test 2, media.test.ts |
| DAC/DNL/unknown markers, junk, no scan, truncation | strip rejects | H1 test 2 |
| Polyglot active content | `ACTIVE_CONTENT` | H1 test 2, media.test.ts |
| Hostile content-type metadata | allowlist fallback | H1 test 4 |
| Idempotent retry mutating objects | conditional write, `already_matching` | H1 tests 3–4 |
| Promotion to delivery without trusted verifier | `verifyDeliveryMedia(..., null) === false` | H1 test 3 |
| Cross-tenant, quota, references, recovery | unchanged | existing media/durable suites |

## 6. What is still not proven

The server does not perform entropy decoding. It therefore cannot prove:

- the scan data decodes to a valid image of the declared size (a structurally valid but undecodable or malicious entropy stream is accepted into private storage);
- the colour space is sRGB — removing an ICC APP2 profile from a Display-P3 or Adobe RGB source silently changes how its colours are interpreted;
- orientation — EXIF orientation is removed, not applied. Browser uploads are already re-encoded upright by the canvas; direct API uploads with orientation ≠ 1 will be stored un-rotated;
- the browser canvas output is faithful (browser processing is untrusted).

All fixtures are byte-level synthetic segment layouts, not decodable photographs. **No test here constitutes trusted-processing acceptance.**

## 7. Trusted decoding feasibility in the current Worker

From official Cloudflare documentation (Workers Limits, retrieved 2026-10-27): Workers **Free** allows **10 ms CPU per HTTP request**, 128 MB memory and 50 subrequests; Workers **Paid** allows up to 5 min CPU (default 30 s). Staging runs on the Free plan (D012).

- A pure-JavaScript baseline/progressive decoder plus sRGB conversion for a 1440×1800 image cannot reliably fit 10 ms; it would also add an unaudited parser to the request path. **Not feasible on Free; not attempted.**
- No decoder dependency was added. Any dependency requires pinned provenance, licence review and an architecture proposal with owner approval (AGENTS.md, ENGINEERING_PLAYBOOK.md).

## 8. Architecture options requiring owner decision

| Option | Description | Requirements | Assessment |
|---|---|---|---|
| A. Cloudflare Images binding + independent verifier | Existing `CloudflareJpegCandidate` (`media-processing-providers.ts`): `env.IMAGES.input().transform().output(image/jpeg)`, then strip + envelope; an independent decoder verifies the candidate | Images binding enabled for the staging Worker, Images transformation billing, decision on sRGB/ICC handling (docs do not document colour-space guarantees for the binding), independent verifier from option B or Paid-plan CPU | Lowest operational effort; still needs an independent verifier to satisfy `jpeg-srgb-private-v1` checks |
| B. Isolated pinned processor via service binding | Existing `IsolatedMediaInspectionProvider` protocol (`https://media-verifier.internal/v1/verify`): separate Worker/container with an audited decoder (for example libjpeg-turbo + lcms2 compiled to WASM) | Owner-approved architecture, pinned build and provenance record, licence review, Workers Paid CPU or Containers, resource limits, threat model, independent QA | Strongest isolation; most work |
| C. Status quo | Structural-only private storage | None | Acceptable for private staging uploads only; never for publishing |

Recommended: **B**, optionally fronted by **A** for normalisation. Both keep `trustedJpegVerifier` null until an accepted implementation exists.

## 9. Files changed

| File | Change |
|---|---|
| `packages/data/src/media-storage.ts` | `StoredMediaContentType`, `storedObjectContentType` allowlist, optional `createOnce` content type |
| `packages/data/src/r2-media-storage.ts` | Writes allowlisted content type; keeps `private, no-store` |
| `packages/data/src/media-store.ts` | Passes server-derived type; stripping moved inside validation `try` (400 on rejection) |
| `packages/data/src/index.ts` | Exports the new helper and type |
| `packages/security/src/media-validation.ts` | Allowlist-based whole-stream `stripJpegMetadata` |
| `tests/h1-trusted-jpeg.test.ts` | New: 4 regression tests (stripping, fail-closed structures, R2 end-to-end, content-type allowlist) |
| `tests/media.test.ts` | Corrected malformed EXIF fixture length (22 → 20) |

No migrations, UI, Wrangler, owner configuration or secrets changed.

## 10. Tests executed (actual results)

Logs are in `work/h1/`.

| Command | Result |
|---|---|
| `node --experimental-strip-types --test tests/h1-trusted-jpeg.test.ts` (before fix) | **FAIL as expected** — 3 assertion failures reproducing metadata leaks plus one incorrect test expectation (pixel bomb fires before width), corrected |
| Focused `h1-trusted-jpeg` + `media` + `media-durable` (first post-fix run) | 30/35; 5 failures: 1 test-assertion error (byteSize compared), 4 from the malformed legacy fixture. Both corrected |
| `npm test` | **341/341 PASS**, 0 fail/skip/cancel |
| `npm run check` (first run) | **FAIL** — typecheck error TS2345 in new test (spread argument); fixed |
| `npm run check` (rerun) | **PASS**, exit 0: boundaries, typecheck, **341/341** tests, build |
| `node scripts/ui-test.mjs` | **26/26 PASS**, exit 0 (includes real browser JPEG upload and metadata stripping) |
| `node scripts/local-studio-test.mjs` | **13/13 PASS**, exit 0 (photo, carousel, Reels, scheduler; zero outbound provider requests) |
| `node scripts/smoke-synthetic.mjs` | **PASS**, exit 0 |
| `npm run staging:prepare` | **PASS** dry-run, exit 0 (example config; callbacks false) |
| `git diff --check` | **PASS**, exit 0 (CRLF notices only) |

## 11. Security invariants preserved

- R2 bucket remains private; no public URL, `fetch()` or S3 credential path added.
- Tenant/role gates, quota reservations, intent binding and fingerprint conflict checks unchanged.
- Content type is server-derived and allowlisted; existing objects are never mutated.
- `trustedJpegVerifier` remains `null`; `publishEligible` remains `false`; delivery and dispatch remain fail-closed.
- `INSTAGRAM_MEDIA_EGRESS_ENABLED`, `INSTAGRAM_PUBLISHING_ENABLED`, callbacks and Cron unchanged (disabled).
- Clerk, OAuth, D1 tenant isolation and UI unchanged.

## 12. Compatibility and rollback

- Browser-produced JPEGs (SOI, canonical JFIF, DQT, SOF0, DHT, SOS, EOI) pass unchanged; UI and Studio suites confirm.
- Direct API uploads with unusual markers (arithmetic coding tables, DNL, junk between segments) are now rejected with HTTP 400 instead of being partially stored.
- **Rollback:** restore the six modified files from `4e613c1` (`git restore --source=4e613c1 -- <file>`) and delete `tests/h1-trusted-jpeg.test.ts`. No data migration is involved; objects written in the meantime keep `image/jpeg` metadata, which is harmless.

## 13. Remaining blockers and risks

1. No trusted decoder/colour pipeline (H1) — blocks delivery and publishing.
2. Non-sRGB sources lose ICC silently; colour shift possible.
3. Direct-API uploads with EXIF orientation ≠ 1 are stored un-rotated.
4. Undecodable entropy data can reach private storage (bounded by 2 MB and quota).
5. H2 video verification remains unaccepted; staging video uploads remain off.
6. H3 HTTPS signed delivery route is not activated; egress is off.
7. Independent security QA (H-HARDENING-INDEPENDENT-QA) is still pending, and these H1 changes also need independent review.

## 14. Ordered path to the first real Instagram photo

1. **Trusted processing** — owner approves option B (± A); implement, pin, licence-review; independent verifier sets `assurance:'trusted'` only on accepted evidence.
2. **H3 HTTPS delivery** — short-lived, single-asset signed capability URL bound to exact bytes/hash; egress flag on only for that route.
3. **Provider integration** — official Content Publishing (container create → status poll → publish) with current Meta permission and app-review evidence.
4. **Idempotency** — job-bound container IDs, publish-once journal and duplicate suppression (existing D3/H028-B3 foundations).
5. **Audit and recovery** — immutable audit of approval, evidence hash, container and media IDs; uncertain-outcome reconciliation.
6. **Independent QA** — fresh security, regression and recovery review of the above.
7. **Controlled rollout** — single owner account, single photo, explicit approval, kill switch (`INSTAGRAM_PUBLISHING_ENABLED=false`, egress off), post-publish verification.

## 15. Owner decisions required

- Choose a trusted processing architecture (option A, B or both) and approve its proposal, dependencies, plan/billing (Workers Paid or Containers; Images transformations).
- Decide the policy for non-sRGB sources (convert in trusted processor vs reject) and for EXIF orientation on direct uploads (apply in trusted processor vs reject).
- Approve commit of this H1 checkpoint and any staging deployment separately.

## 16. Recommendation

- **CONDITIONAL GO** to commit and deploy these H1 hardening changes to staging for **private uploads only**, after owner review and independent QA of the stripping change.
- **NO-GO** for trusted-media acceptance: H1 remains **PARTIAL / BLOCKED**.
- **NO-GO** for media egress, publishing and the first real Instagram photo.
- Deployment: not performed. Git commit/push: not performed.
