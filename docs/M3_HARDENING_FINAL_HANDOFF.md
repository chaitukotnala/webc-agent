# M3 H1–H5 hardening handoff

2026-10-27; Codex; branch m3-ai-content-studio; inspected HEAD/upstream f9bb891f9f6f876f7bfb8b9a6ad30f60f7249f52. Owner configuration preserved. **Local developer verification complete; GO for fresh independent local QA only. NO-GO for live publishing or production.** H1/H2 external trusted-processing dependencies remain blocked.

| Task | Classification |
| --- | --- |
| H1 | Candidate adapter, privacy envelope and durable evidence implemented locally; real decoder/sRGB/orientation/privacy acceptance BLOCKED by trusted infrastructure; owner configuration and independent QA required |
| H2 | Isolated service protocol, versioned evidence and recovery implemented; positive results are test-adapter-only; real full video verification/privacy BLOCKED |
| H3 | Exact photo/carousel/Reel capability and range foundation implemented locally; cloud/Meta fetch acceptance and trusted evidence pending; runtime egress disabled |
| H4 | Adversarial/migration/integration developer checks pass; exact results and initial failures recorded in H4; independent QA not started |
| H5 | Persistent fairness/backoff, stale-run reconciliation, owner diagnostics/maintenance and runbook implemented; deployed scheduling, capacity/cost acceptance and cloud incident controls require owner configuration |

## Files

- New source: `media-verification.ts`, `media-processing-providers.ts`, `jpeg-privacy-envelope.ts`, `media-range.ts`, `media-operations.ts` in `apps/mcp-server/src`.
- Extended source: existing media delivery/configuration, API owner diagnostics, scheduler and `packages/security/src/media-capability.ts`.
- New additive migrations: `0021_media_hardening.sql`, `0022_verified_media_delivery.sql`; no historical migration edits.
- New tests: `media-hardening.test.ts`, `verified-media-delivery.test.ts`, helper `verification-fixtures.ts`.
- Reports: [H1](M3_H1_TRUSTED_JPEG_REPORT.md), [H2](M3_H2_TRUSTED_VIDEO_REPORT.md), [H3](M3_H3_SECURE_MEDIA_DELIVERY_REPORT.md), [H4 results](M3_H4_INTEGRATION_SECURITY_REPORT.md), [H5 runbook](M3_H5_OPERATIONS_RUNBOOK.md), [architecture](M3_HARDENING_ARCHITECTURE.md), and three agent-handoff documents.

## Classification and acceptance ownership

| Task | Independently verifiable locally | Cloud integration / external dependency | Owner configuration | Independent QA |
| --- | --- | --- | --- | --- |
| H1 | Envelope rejection, exact evidence, recovery, candidate bounds | Actual decoding/color/orientation/privacy acceptance blocked; positive provider fixtures are synthetic | Accepted processor and private original/derivative lifecycle | Required; no acceptance claimed |
| H2 | Bounded binding protocol, evidence/lease/retry enforcement | Full decode/transcode/privacy service absent; positive receipts are mock-only | Isolated service, resource/retention policy, pinned implementation | Required |
| H3 | Purpose/ordinal-bound capabilities, ranges, budget/authorization fences | No accepted runtime composition or Meta retrieval test | Keys, approved origin, schema and independent activation switches | Required |
| H4 | Local D1/R2 migration and fault tests; Studio workflow | Actual vendor decode and live fetch behavior untested | Separate staging test plan/data/budget | This session is developer verification only |
| H5 | Backoff/fairness, stale-run recovery, owner maintenance | Cloud capacity, actual I/O/CPU costs and alerting unaccepted | Cron, limits, alerts, incident response and rollback approvals | Required |

## Safety and limitations

No dependency/lockfile changes, decoder installation, real processor/Meta calls, remote migration, public bucket, deployment, Cron activation, secret/private Wrangler modification, commit, push or merge. The existing `trustedJpegVerifier=null`, empty accepted-provider map, unaccepted service adapter and D3 readiness block remain. A synthetic receipt cannot authorize a non-test origin. Existing `publishEligible:false` UI behavior is unchanged.

No actual JPEG/video decoder correctness, sRGB conversion, original orientation/ICC recovery, video privacy removal, cloud resource isolation or real Meta retrieval has been accepted. Stored photos may already lack original ICC/orientation metadata; that provenance cannot be reconstructed. New processing outputs must be distinct assets with new owner approvals. Logs/platform URL redaction, delayed Meta fetch windows, real resource budgets and independent review remain required.

## Next handoff

Final `npm run check`: **332/332**, zero failures/skips/cancellations, exit 0; boundaries, typecheck and Worker/Vite builds pass. Browser **26/26**, integrated Studio **13/13**, synthetic smoke, staging dry-run and final diff check all pass with exit 0. Focused combined **61/61**, verification renewal **16/16**, final additional binding/owner-removal regression **1/1**; all 20 verified-delivery tests pass in the final full run. These are developer tests with local D1/R2 and simulated processing/provider effects. See H4 for superseded failing attempts and evidence paths.

Next task is H-HARDENING-INDEPENDENT-QA: reproduce the final checks and review exact evidence semantics, lease/renewal races, purpose/ordinal/tenant fences, ranges/budgets, migration preservation and rollout. Independent QA was not performed in this session. H1/H2 remain blocked as complete trusted-processing tasks. Follow H5 for separately approved processor selection, infrastructure/configuration, staging acceptance and activation. Preserve all uncertain pins and immutable history throughout. Git changes remain uncommitted; any commit/push requires owner approval.
