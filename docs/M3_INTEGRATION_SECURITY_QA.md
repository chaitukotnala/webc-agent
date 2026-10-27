# M3 integration and security QA

Checkpoint M3-FINAL-FIVE, 27 October 2026; baseline 4e613c1 plus preserved uncommitted H1 changes. These are developer/independent-H1 source review results, not a fresh independent sign-off on the code authored in this checkpoint.

## Actual verification

| Command/check | Result |
|---|---|
| npm run check | PASS exit 0; 345/345 tests, 0 failures/cancelled/skipped; test duration 319093.6423 ms; boundaries, typecheck, Worker dry-run and Vite build pass |
| node scripts/ui-test.mjs | PASS exit 0; 26/26 checks |
| node scripts/local-studio-test.mjs | PASS exit 0; 13/13; real local Worker/D1/R2 and browser; synthetic identity/provider, zero outbound provider requests |
| node scripts/smoke-synthetic.mjs | PASS exit 0; modern and legacy MCP smoke |
| npm run staging:prepare | PASS exit 0; example-config dry-run only; isolated synthetic assets |
| node --experimental-strip-types --test tests/final-five-media.test.ts | PASS exit 0; 4/4; final rerun includes source-mutation regression |
| Python tools/jpeg-processor/test_processor.py | PASS exit 0; 11/11 genuine binary/processing tests |
| node tools/jpeg-processor/browser-verify.mjs | PASS exit 0; 6/6 Chromium decodes; zero outbound requests |
| Final npm run typecheck / node scripts/check-boundaries.mjs | PASS exit 0 after input snapshot hardening |
| git diff --check | PASS exit 0; CRLF normalization notices only |

Evidence: work/m3-final-five/check.log, ui.log, studio.log, smoke.log, staging.log, focused-final.log, processor-tests.log, browser-decode.json, fixture-hashes.json and corresponding .exit files. The full suite passed before the final candidate source-snapshot hardening; focused tests/typecheck/boundaries were rerun after that change. The deterministic fixture/provenance and Python corpus updates have their own reruns. No historical pass was presented as this run's evidence.

## Coverage and practical limits

Existing suites cover tenant/owner revocation, expiring intents, quota release, conditional R2 writes and corruption, approval digest changes, duplicate submission, scheduled lease races, unknown create/publish outcomes, retry bounds, credential protection, token expiry/replay, per-token request budgets, capability renewal and emergency flags. New integration tests use real decodable JPEG bytes at the actual Worker route, with explicit synthetic verification authority. The Python/Chromium tests establish decoding/colour behavior independently of mocked provider receipts. Neither test mechanism implies deployed trusted verification.

Adversarial candidate tests reject wrong source/output hash, policy/version, redirect, metadata-bearing result, excessive response and caller mutation. Real source tests cover malformed/truncated/oversized inputs, invalid ICC, CMYK, unknown colour, metadata/segment exhaustion and appended content. Limits are bounded, but native memory/CPU containment and a large hostile corpus are NOT accepted by these tests. No paid service or live Meta transport was exercised.

The initial Python run failed due to two newly authored fixture errors (comment length and orientation pixel coordinates); corrected assertions pass. Optional missing-path exploratory reads had no impact. No safety assertion was weakened or skipped to obtain a pass.

## Read-only staging evidence

Deployed version ac5ba773-22a9-45f3-968b-02c72b26667d (2026-10-27T08:24:07.637455Z) has R2 mode and uploads enabled; media egress, publishing and callbacks false. Owner-config Cron list is empty; deployed Cron was not independently enumerated. R2 public dev URL is disabled; no custom domains. One stored verified/unexpired publishing grant has the publishing scope; there are 22 migrations and zero trusted verifications. No live Meta validation, real media read or R2 mutation occurred.

## Gate decisions and unresolved blockers

- H1 private-upload privacy/MIME change: GO for owner-reviewed staging deployment; structural-only limitations remain explicit.
- Trusted JPEG: NO-GO for live trust. Local processing succeeds, but isolation, deployment artifact/CVE/provenance acceptance and raw-source→new-asset durable orchestration remain unaccepted/unwired.
- H3 real delivery: NO-GO. Requires the trusted pipeline, independently reviewed runtime composition and owner-approved crawler timing/WAF/logging validation.
- First real post: NO-GO. Also requires current official Meta contract review, exact asset/account/caption/budget approval and live recovery acceptance.

No newly confirmed critical/high flaw remains in the exercised private/local path. Missing security infrastructure is a release blocker, not a passing security finding. A different reviewer must inspect this checkpoint's new code before live acceptance. All existing protected files, credentials, identities, flags and remote objects were preserved.
