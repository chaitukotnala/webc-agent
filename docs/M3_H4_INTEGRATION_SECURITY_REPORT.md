# H4 — developer integration and security evidence

2026-10-27; Codex; baseline f9bb891. This is developer verification, not independent QA or production acceptance.

## Verification ledger — developer checks completed

| Command | Completed result |
| --- | --- |
| Initial verification + D4 focused suites | 18/18, exit 0 |
| Initial verified delivery suite | 18/18, exit 0 |
| Expanded combined media-hardening, verified-media-delivery, H031 and scheduler suites | 61/61, exit 0; preceding the final renewal correction |
| Verification renewal supplement | 16/16, exit 0; includes immutable expiry renewal |
| Initial `npm run check` | 331 executed, 326 passed, 5 failed, exit 1; migration comment compatibility corrected |
| Corrected `npm run check` | 331/331; boundaries, typecheck and Worker/Vite builds completed; superseded by final release run including added regression |
| Intermediate 332-test full run | 331 passed, 1 failed, exit 1; same added-fixture status error described below |
| Final release `npm run check` | **332/332 PASS, exit 0**, zero failed/skipped/canceled; 401.46 seconds test time; boundaries, TypeScript and Worker/Vite builds PASS |
| Expanded verified-delivery suite before fixture correction | 20 executed, 19 passed, 1 failed, exit 1; fixture incorrectly used membership status `revoked` instead of `removed` |
| Corrected signed-binding / owner-removal regression | 1/1, exit 0; also passes in the final full suite, including all 20 verified-delivery tests |
| `node scripts/ui-test.mjs` | 26/26, exit 0 |
| `node scripts/local-studio-test.mjs` | 13/13, exit 0 |
| `node scripts/smoke-synthetic.mjs` | PASS, exit 0; modern and legacy MCP discovery, filtering and preview |
| `npm run staging:prepare` | PASS, exit 0; local dry-run only, flags disabled |
| `git diff --check` | PASS, exit 0; repeated after final handoff updates |

Initial development failures: unsupported native TypeScript parameter-property syntax was replaced with explicit fields; test types were corrected; an unaccepted/synthetic test reused one provider identity and correctly hit immutable blocked evidence, so distinct provider identities are now used. No existing regression was skipped, deleted or weakened. A final review added immutable renewal records after attestation expiry, and standards-compliant ignoring of unknown Range units; final checks must include both.

The first full check found five legacy OAuth/staging migration harness failures: their SQL splitter interpreted a semicolon inside the new 0021 comment as a standalone comment-only statement. Removing that punctuation restored compatibility without changing SQL semantics or existing tests. The final full check includes this correction and immutable renewal. Evidence logs are local, ignored `work/hardening-*.log` files; final full evidence is `work/hardening-check-verified.log` with captured exit `work/hardening-check-verified.exit`. Command exits are collected separately from test output.

The additional cross-binding regression initially attempted to revoke the sole owner and correctly hit the existing last-owner safeguard. The fixture now establishes a second owner before removal and uses the existing `removed` membership status rather than the invalid `revoked` value. Both database safeguards are unchanged. The corrected regression passes independently and is included in the final full rerun. No application code changed after the corrected 331-test run.

## Covered controls

New tests cover exact-byte synthetic attestations, incomplete color/privacy/decode/resource evidence, source/output/technical digest substitution, version invalidation and expiry renewal, unavailable providers, isolated binding response parsing, post-process R2 corruption, concurrent claims, rollback, committed-response loss and restart. JPEG envelope tests reject EXIF/GPS, ICC, Adobe markers, comments, thumbnails, trailing polyglots and truncation. These prove local enforcement, not actual decoder/transcoder correctness.

Delivery covers photo/carousel/Reel exact objects, restart, test-origin restriction, flag denial, partial/suffix/open ranges, HEAD/If-Range, amplification/exhaustion, tampered tokens, expiry, generation/grant revocation, cancellation, missing pins, corrupt objects, policy changes, wrong methods, key rotation/retirement and D1 rollback. The integrated D3 path uses exact attestation plus signed fetch during simulated container creation, then existing publication/verification and terminal pin release. Uncertain outcomes retain pins.

Operations tests deny nonowners, retire capabilities idempotently without releasing uncertain pins and demonstrate that a pre-claim failure backs off while another due job proceeds. Existing H031/D3/D4/D5/D6 regressions remain in the full suite.

## Migrations and preservation

0021 and 0022 are additive; no historical SQL is modified. A populated 0020 fixture snapshots every historical application table including encrypted credentials, approval/job/media state and a live H031 capability; applying both migrations preserves all prior rows and foreign keys. The existing D6 regression independently populates broader H022/H031/carousel history through 0020. The final full suite passes both layers. New constraints require immutable bindings/results/events and tenant-scoped asset/job FKs. Local synthetic D1/R2 fixtures only; no remote migration or storage mutation.

## Remaining independent acceptance

Review provider trust selection, exact evidence and renewal/concurrency, parser/output envelopes, receipt forgery, bounds/timeouts, generic capability purpose/ordinal binding, range edge cases, revoked keys and delayed requests, crash boundaries, budgets, scheduler fairness and data retention. Run a real adversarial decode/transcode corpus after choosing infrastructure. Review original ICC/orientation preservation before enabling normalization. Measure Cloudflare CPU/memory/subrequests/D1 queries and actual Meta fetch behavior in a separately approved staging exercise. No current test substitutes for those acceptances.
