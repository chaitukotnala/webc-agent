# M3-F7 Secure Processor Infrastructure Report

Checkpoint **F7-LOCAL-03**, 2026-11-01 (Asia/Calcutta). Branch `m3-ai-content-studio`; inspected and unchanged HEAD `bf651a66728e667e13d2896d7583652b263fa39e` (`M3-F6`), one commit ahead of the configured upstream. All work remains uncommitted.

## Decision

**F7 remains IN_PROGRESS overall, with Linux/container and cloud operational acceptance BLOCKED.** The local broker, authenticated binding, shared replay, inactive WIF transport and conservative recovery extensions are implemented and locally tested. This is a review pack for independent F8 QA, not accepted infrastructure, production readiness or permission to activate staging.

Docker and Podman were not available; a read-only WSL inventory also reported that Windows Subsystem for Linux is not installed. No container was built or run, no Linux isolation was certified, and no cloud identity/resource was provisioned or exercised. No deployment, remote migration, commit, push, merge, real Meta request, public media delivery or M4 work occurred. Original assets, owner configuration and existing OAuth settings were preserved.

## Takeover and preserved work

Initial inspection found five tracked modifications: `.gitignore`, the three handoff documents and `package.json`. Seven untracked paths were present: owner `.vscode/settings.json`, replay/authorization modules and their tests, migration 0024 and the F7 implementation design. The package change limits test-file concurrency to two; it was preserved.

Existing F7 code implemented a D1 nonce gate and standalone HMAC grant validation, but was not integrated with F6. The initial focused tests passed 3/3. Git status/diff initially encountered the session filesystem boundary; approved read access resolved it. Initial and final diff-check results are recorded below. No reset, cleanup, staging or Git mutation was performed.

## Requirement status

| Requirement | Implemented and observed | Remaining acceptance |
|---|---|---|
| F7-A isolation | Decoder-only image recipe; credential-free byte protocol; separate launcher; pinned input recipe; restricted create/start/remove runner; executable isolation probes. Genuine local decode and fresh-process verification pass. | **BLOCKED:** execute Linux image and probes, verify non-root/read-only/network/CPU/memory/PID/termination behavior, native versions, artifact digest, SBOM/licenses and vulnerability review. Windows tests are not isolation evidence. |
| F7-B cloud authentication | Inactive injected STS → IAM generateIdToken → fixed Cloud Run transport, bounded bodies/deadline, audience/identity/expiry checks, redirect denial, no static service-account keys or fallback. F7 request/response signatures compose over its fetch contract. | **BLOCKED:** approved external issuer/trust policy, actual Google IAM authentication/denial, hosting ingress and separate decoder sandbox. Synthetic Google responses do not verify IAM configuration. |
| F7-C shared replay | Atomic D1 unique claim before decode, global per environment across signing keys, bounded expiry pruning, fail-closed store errors, independent instances and real persisted-runtime restart. | Shared deployed D1 authority/latency/clock/operational monitoring acceptance; no remote migration performed. |
| F7-D recovery | Lease-bound authorization, owner recheck before/after nonce claim, cancellation fence, raw-write reconciliation, terminal tombstone, owner diagnostics and quiescence-gated raw quota release. Existing immutable evidence/output journals retained. | Infrastructure must supply a durable all-writer barrier before cleanup may release quota. No runtime supplies that authority; expiry/timeout alone never qualifies. |
| F7-E verification | Focused adversarial tests, genuine F6/F7 JPEG/R2/D1 integration and regression evidence below. | Independent security review and blocked infrastructure execution are not replaced by developer tests. |

## Implemented security contract

F7 grants bind environment, tenant hash, job UUID, lease UUID, nonce UUID, issued time, source SHA-256, signing key ID, normalization policy and processor version. HMAC verification and exact-byte hashing precede any durable nonce claim. The job authorization callback queries the current organization/user/owner membership and exact processing state, source, policy, version and unexpired lease. Revocation, key removal/expiry and request freshness are rechecked after the durable claim.

Grants and source bytes are snapshotted before asynchronous work. A canceled caller cannot begin decode after delayed authorization; a consumed nonce stays consumed. Decoder implementations receive bytes and optional cancellation only, never grants, signing keys, Google tokens, raw object paths or D1/R2 credentials. Output remains `assurance=unaccepted`, `publishEligible=false`.

`ProcessorBrokerBinding` is an explicitly injected binding, not an activated public route. `RemoteBrokeredJpegProcessor` signs each request and authenticates the response against that exact grant and output hash; the existing candidate adapter independently validates output hash, envelope, shape and bounded stream. Hosting must enforce IAM and bounded request parsing before invoking the binding. Neither an HTTP header nor a decoder receipt enables a trusted provider.

The unchanged F6 client/service remain compatible and synthetic-local-only. Shared worker launch/limits moved into `runtime.py`; the decoder image excludes `service.py` entirely. Actual normalize and independent output verification use fresh subprocesses and the existing pinned Pillow/native runtime. The image has no credential mount or network binding. The host runner requires a digest, uses no pull, confirms container creation before starting it, caps output in memory, enforces a wall deadline, removes the daemon-owned container and checks absence. An uncertain creation/removal is a failure, not quiescence proof. These are implemented mechanisms awaiting Linux execution evidence.

## Cloud identity and hosting gates

The transport requires an explicitly injected external JWT issuer and transport; it does not infer a Google identity for a Cloudflare Worker. STS uses a fixed Google endpoint and configured workload-identity provider audience. IAM uses a configured service-account endpoint and the exact configured HTTPS Cloud Run origin as token audience. The supported origin form is deliberately restricted to `https://<service>.a.run.app`; another URL format requires an explicit reviewed extension, not a caller-supplied URL.

STS token type/lifetime and IAM-returned issuer, audience, service-account subject/email, issued time and expiration are checked. Maximum accepted lifetime is one hour. JWT claim parsing here is a sanity check of the IAM HTTPS response, **not local cryptographic signature verification**; deployed Cloud Run IAM must verify the ID-token signature and invoker permission. No tokens are cached, logged or put into browser/model context. Provider errors are sanitized, redirects rejected, and the total request has a ten-second bound. Late issuer completion after timeout cannot initiate egress.

Before F9 activation, the owner must approve issuer/subject/audience conditions, a least-privilege workload-identity binding and dedicated service account with invocation permission limited to the intended service. Require authenticated invocation; do not grant allUsers. Fix region, billing, ingress, secret distribution and monitoring. Cloud Run does not inherit Docker CLI confinement flags; a cloud broker plus decoder sandbox needs its own demonstrated isolation design. No service-account JSON key or unauthenticated deployment is an acceptable shortcut.

Sources checked 2026-11-01:
- [Cloud Run service-to-service authentication](https://docs.cloud.google.com/run/docs/authenticating/service-to-service)
- [STS token exchange](https://docs.cloud.google.com/iam/docs/reference/sts/rest/v1/TopLevel/token)
- [IAM generateIdToken](https://docs.cloud.google.com/iam/docs/reference/credentials/rest/v1/projects.serviceAccounts/generateIdToken)
- [External workload identity federation](https://docs.cloud.google.com/iam/docs/workload-identity-federation-with-other-clouds), retrieved via Context7's official-documentation index.
- [Docker create/start reference](https://docs.docker.com/reference/cli/docker/container/create/) and [network isolation](https://docs.docker.com/engine/network/drivers/none/), checked through the official Docker documentation index. Documentation is not execution evidence.
- [Miniflare persistence](https://github.com/cloudflare/workers-sdk/blob/main/packages/miniflare/README.md), confirmed against the installed implementation and Context7.

## Recovery, retention and migration

Migration `0024_processor_replay.sql` is additive: shared nonce claims plus a trigger that permanently rejects resurrection from `deleted`. Migration 0023 is unchanged. The populated 0023→0024 test snapshots every application table, verifies exact preservation and checks foreign keys. No remote schema state is asserted; remote 0023/0024 remain unverified and unapplied by this session.

An unknown nonce-write acknowledgement fails closed; a fresh request must use a new authenticated nonce and valid current job lease. Replaying the original nonce remains denied after instance reconstruction and actual Miniflare shutdown/restart using persisted D1. Expired rows are pruned in batches of 100 only beyond the request validity/skew margin; no automatic Cron or fallback memory store was added.

`reconcileRaw` only marks raw-ready after exact recorded bytes can be read and verified; it does not rewrite an uncertain object. Diagnostics expose state/attempt/lease/quota status, not object paths or secrets. Existing retry limits, lease fencing, output-intent reconciliation and immutable evidence still govern processing.

`releaseDiscardedQuota` requires an already tombstoned job and an injected authority that permanently fences **all existing and future raw/output writers** for that job. Without it, quota stays held. With it, cleanup reuses reference-aware output deletion, deletes only the journaled raw copy, confirms absence, rechecks owner authorization and releases the raw reservation with one append-only event. Missing/outage/false authority, deletion failure or renewed references cannot justify release. No original asset is selected for deletion. A decoder-only termination check cannot satisfy this all-writer contract. The production authority remains unimplemented pending accepted infrastructure.

## Verification ledger

| Check | Actual result | Evidence |
|---|---|---|
| Initial focused F7 authorization/replay | PASS 3/3 | Takeover tool output |
| Expanded broker/authorization/replay/recovery | PASS 9/9 | Focused tool output; also included in full suite |
| Cloud authentication synthetic contract | PASS 5/5 | Focused tool output; also included in full suite |
| Real D1 restart + populated migration preservation | PASS 2/2 after fixture correction | Focused tool output; full suite |
| Initial npm run check | FAIL: 365/370, five migration-loader failures; no skips/cancellations | work/m3-f7/check.log, check.exit |
| Affected migration/grant/staging regressions after formatting fix | PASS 18/18 | work/m3-f7/migration-regression.log, .exit |
| Final npm run check | npm run check PASS: 370/370, zero failures/skips/cancellations; boundaries, typecheck and Worker/Vite builds PASS (714.15 seconds test duration) | work/m3-f7/check-final.log, .exit |
| node scripts/ui-test.mjs | PASS 26/26 | work/m3-f7/ui.log, .exit |
| node scripts/local-studio-test.mjs | PASS 13/13; zero outbound providers/browser exceptions | work/m3-f7/studio.log, .exit |
| node scripts/smoke-synthetic.mjs | PASS modern/legacy local MCP discovery, tenancy and preview | work/m3-f7/smoke.log, .exit |
| Reviewed Python: -B -m unittest discover -s tools/jpeg-processor -p test_*.py | PASS 20/20: processor 11, service 6, decoder 3 | work/m3-f7/python.log, .exit |
| Final focused Node integration (four tool test files, concurrency 1, JPEG_PYTHON set) | PASS 6/6: genuine F7/F6 decode + private R2/D1, response forgery/replay, unknown nonce commit, deadline/late completion, cancellation | work/m3-f7/integration-final.log, .exit |
| node tools/jpeg-processor/browser-verify.mjs | PASS six independent Chromium decodes, zero outbound requests | work/m3-f7/browser-decode.log, .exit |
| Final decoder/profile subset after create/start hardening | PASS 3/3; profile assertions are not executed isolation | Focused Python tool output |
| Python syntax validation | PASS | ast.parse over processor Python sources |
| git diff --check | PASS | Final handoff tool output |
| Docker/Podman/Linux probes, image build, cloud IAM, remote migration, live Meta, independent QA | NOT RUN / BLOCKED as applicable | No runtime, configured cloud identity or live-action authorization |


A final syntax check caught an accidentally split string in the unexecuted container probe; it was corrected, and both all Python sources and embedded probe snippets passed syntax validation. No container execution is claimed.

The initial persisted-restart fixture failed because it used the obsolete `d1Persist` option, which the installed compatibility converter ignores. The corrected `resourcePersistencePath` fixture genuinely persists across disposal/recreation and passes; the initial failure is not counted as success. Initial Windows-local decoder/protocol tests and later runner-profile checks do not count as kernel-isolation passes.

The first full repository run passed 365/370 tests and failed five legacy migration-loading tests: a comment immediately preceding the new trigger caused those loaders to split its body. Removing that comment (no SQL behavior or test changes) restored the affected 18/18 tests. A second full check was then run on the final source, including the F7 transport/cancellation additions. The failed log is retained as check.log; check-final.log records the rerun.

## Exact source/document inventory

Inherited and preserved without edits in this session: `.gitignore`, `.vscode/settings.json`, `package.json`, `apps/mcp-server/src/processor-replay.ts`, `tests/processor-replay.test.ts`, `docs/M3_F7_IMPLEMENTATION_DESIGN.md`. Owner-specific ignored configuration and credentials were not opened.

Existing tracked files changed by this session:
- `apps/mcp-server/src/raw-media-processing.ts`
- `tools/jpeg-processor/service.py`, `worker.py`, `Dockerfile`, `README.md`
- `docs/agent-handoff/CURRENT_STATE.md`, `TASK_TRACKER.md`, `DECISIONS.md`

Inherited untracked F7 files extended:
- `apps/mcp-server/src/processor-authorization.ts`
- `tests/processor-authorization.test.ts`
- `migrations/0024_processor_replay.sql`

New files:
- `apps/mcp-server/src/processor-broker.ts`, `processor-broker-transport.ts`, `processor-cloud-auth.ts`
- `tests/processor-broker.test.ts`, `processor-cloud-auth.test.ts`, `processor-replay-persistence.test.ts`
- `tools/jpeg-processor/runtime.py`, `decoder.py`, `container_runner.py`, `container_probe.py`, `test_decoder.py`, `Dockerfile.decoder`
- `tools/jpeg-processor/broker-integration.test.ts`, `broker-transport.test.ts`, `f7-adversarial.test.ts`
- This report.

Local evidence logs are under `work/m3-f7/`. Synthetic persistent replay fixtures use private temporary directories; they contain no credentials/customer data. No dependency or lockfile upgrade was made.

## Next checkpoint and rollback

Recommended owner Git checkpoint: review the full tracked/untracked F7 inventory and separate owner-only files before manually committing. This agent did not stage or commit anything.

Next: independent F8 review of local code and execution evidence, plus F7 Linux execution when an approved Docker/Linux runtime is available. Build the decoder from reviewed offline inputs, record its digest/native versions, run the restrictive probe suite and malformed corpus, and inspect termination/credential isolation. Complete deployed IAM/replay/all-writer recovery acceptance only under the separate F9 authority. Do not mark F7 DONE until required execution evidence exists.

Rollback the inactive composition without dropping additive tables or immutable processing evidence. Retain consumed nonces through their validity window, tombstones and held quota; reconcile uncertain writes. Original media and historical grants/jobs remain untouched. Live publishing, public media egress, Cron and accepted-provider registration remain gated.
