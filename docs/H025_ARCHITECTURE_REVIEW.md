# H025 — Architecture review and M3 implementation plan

Date: 2026-10-24, Asia/Calcutta. Prepared by Codex for Astra and owner review. **Governance/documentation complete; H025-A/B implementation not started.** No configuration action is required from the owner to finish this checkpoint.

## Verified baseline

Repository: `C:\my apps\AIwebC\webc-agent`. Actual branch `m3-ai-content-studio`, HEAD `0eb130813e400b87cad8c63afd256bcc459a9901` (H024). Read-only remote inspection found both `origin/m3-ai-content-studio` and `origin/m2-instagram-oauth` at that same commit. The older H024 handoff's branch/HEAD claims are historical and superseded by this observation. H022, H023 and H024 are committed in this ancestry.

Initial working changes: `.gitignore`, `AGENTS.md`, one leading-space edit in `apps/mcp-server/src/api.ts`, and an untracked owner draft `docs/ENGINEERING_PLAYBOOK.md`. Preserve them. The mandatory playbook reference was already present in the dirty AGENTS file; retain it and synchronize Copilot byte-for-byte. Extend the owner's playbook rather than replace its sections. No application, migration, dependency or cloud configuration change is included in H025.

Reviewed: agent instructions; owner playbook; M2/M3 briefs; architecture/security/auth documents; M2 owner setup; handoff state/tracker/decisions; H022 mock routes/store/schema/UI; H023/H024 media store, routes, validation, UI and tests; M2 OAuth grant/storage flow; migrations 0001–0008; staging preparation and Worker configuration. Sources inform the designs linked below; no credentials or customer media are copied into artifacts.

## M3 readiness, with scope of evidence

| Area | Status | Evidence and limitation |
| --- | --- | --- |
| M3 comprehensive product brief | Complete as planning | `M3_IMPLEMENTATION_BRIEF.md`; design does not establish implementation |
| Draft/studio foundation | Existing local foundation | Existing UI/state; AI-provider generation remains pending |
| Approval/enqueue/dispatch simulation | Complete locally, partial product capability | H022 binds synthetic account/media IDs; manual mock dispatch only, no remote recovery |
| Media library and upload validation | Partial | H023/H024 local adapter, roles, intents, metadata stripping, transformations and tests; gaps below |
| Durable storage and lifecycle | Pending | No R2 binding injection/adapter; current compensation/deletion not durable |
| Professional account basic read | Existing M2 integration | Preserve connection; this checkpoint makes no live account assertion |
| Publishing permission/account evidence | Unverified | Basic-only contract; owner reports permission/tester setup but no publishing grant verified |
| Live photo publish/scheduler | Pending | H025-B proposed; real effects disabled |
| Carousel/Reel publish | Pending/deferred | Separate format capability and media acceptance required |
| AI caption/hashtags/ideas | Pending | Keep provider opt-in, budgeted and draft-only per M3 brief |
| App Review/external users | Pending | Owner reports review unsubmitted; tester readiness is not broad access |

## Findings that change the plan

1. **Limit mismatch:** validator/UI enforce 2,000,000 bytes, but Worker media ingress, intent creation and migration 0008 allow 8 MiB. Historical H024 wording claiming alignment is inaccurate. Align all layers in an approved prerequisite task; current final validator still rejects oversized derivatives.
2. **Cross-service failure gap:** `media-store.ts` writes an object before the D1 batch; a thrown batch error bypasses compensation. Delete tombstones before storage removal without a durable retry. H025-A adds intent-before-effect and reconciliation.
3. **Quotas and references:** ready-count checks do not reserve concurrent uploads; pending intents can exceed capacity. Polymorphic reference IDs are not verified against real tenant-bound targets. Approval/job media pins are not integrated with H022 synthetic assets.
4. **Validation claims exceed implementation:** JPEG marker parsing/string scanning is not complete decode or proof of sRGB. EOI search in the last 512 bytes is not strict terminal validation. UI JPEG decode failure can fall back to direct upload; dimensions are checked after browser decode. Treat these as release blockers for public media delivery, not evidence of a fully bounded decoder.
5. **Transformation and publishing mismatch:** out-of-range images get an explicit crop/pad dialog, while normal-ratio images may auto-resize/re-encode. Server ratio tolerance 0.79–1.92 exceeds strict Meta 0.80–1.91. Preview the final derivative and apply strict publishing preflight.
6. **Permission mismatch:** current M2 scope type/schema are basic-only and the adapter can infer that literal without a returned grant list. A publishing upgrade needs explicit positive evidence, separate purpose-bound credentials and professional ID verification.
7. **Mock versus real:** H022's D1-only atomic simulation does not solve unknown network outcomes, durable scheduling or real media/account binding. Keep it intact; add separate publishing contracts.
8. **Provider limits:** official indexed Meta guide says 100/day while its quota reference says 50. Runtime account quota and provider enforcement must govern, alongside stricter WebC limits. Direct Meta documentation was rate-limited; indexed official evidence is disclosed in H025-B.

## Approved-design candidates and alternatives

| Decision candidate | Recommendation | Alternative and reason not selected |
| --- | --- | --- |
| R2/D1 consistency | Durable operation journal, immutable conditional objects and reconciliation | Best-effort catch/delete cannot recover crashes or ambiguous writes |
| Media hosting | Private bucket + scoped Worker capability for approved job | Public bucket exposes durable URLs; session-only URLs cannot serve Meta |
| Publishing credentials | Separate publishing-purpose grant beside existing M2 basic record | Broadening basic row obscures consent and risks breaking read access |
| Publishing workflow | New real-effect job namespace with exact manifest binding | Reusing synthetic jobs would silently change their safety semantics |
| First format | Photo only after prerequisites | Simultaneous video/carousel introduces unvalidated transcoding and container combinations |
| Rollout | Local mocks -> explicit staging canary -> review-gated expansion | Existing connection/tester invitation alone is insufficient authorization |

These are proposed decisions D024–D026, not assertions of owner approval. Detailed contracts: [H025-A](H025_A_R2_ARCHITECTURE.md), [H025-B](H025_B_INSTAGRAM_PUBLISHING_ARCHITECTURE.md), [playbook](ENGINEERING_PLAYBOOK.md).

## Ordered implementation tasks

| Task | Depends on | Work and measurable acceptance |
| --- | --- | --- |
| H025-REVIEW | H025-GOV | Owner/Astra accepts or revises contracts, quotas, validation strategy and rollout boundaries; record decision |
| H025-PRE | Review | Align 2 MB limits; strict ratio; remove decode fallback using real fixtures; approve bounded decode/color validation; final derivative preview. Unit and browser regressions pass |
| H025-A1 | PRE | Versioned storage adapter + local mock fault injector; immutable conditional creation/hash validation; no cloud access |
| H025-A2 | A1 | Additive/rebuild-preserving migration, upload journal, quota reservations and idempotent finalize. Crash/concurrency/migration fixtures pass |
| H025-A3 | A2 | Validated references, durable delete, missing/corrupt state, bounded cleanup/tombstones. No referenced object deleted; no failed cleanup forgotten |
| H025-A4 | A3 | Private retrieval capability contract implemented behind off flags; tenant/job/expiry/range/redaction tests pass; staging config proposal reviewed locally |
| H025-B1 | Review; A readiness for enablement | Separate grant upgrade and identity verification with mocked Meta; failed upgrade preserves basic profile; callback/refresh compatibility passes |
| H025-B2 | A3, B1 | Real photo manifest/preview/approval schema and enqueue with media pins; actor/account/content/schedule mutations invalidate approval |
| H025-B3 | A4, B2 | Container/create/status/publish/verify adapter and durable attempts; unknown outcomes cannot trigger blind duplicate publication |
| H025-B4 | B3 | Due-job scheduling/reconciliation with service principal, UTC/DST rules, cancel/revoke/quotas and audit; restart and lease-race fixtures pass |
| M3-AI | Review; independent of remote publishing | Mock AI caption/hashtag/idea generation, tenant brand inputs, variants/version history, provenance, token/cost caps and draft-only permissions; no paid activation |
| M3-INTEGRATION | A/B/AI local checks | Studio selects real assets/account, exact preview, owner approval, status/cancel and clear mock/live distinction; accessibility and mobile regression pass |
| M3-STAGING | Independent review + explicit owner approval | Exact deployment/migration/config plan and one-photo canary authorized separately; validate grant, capability fetch, published result, audit and cleanup |
| M3-CAROUSEL | Photo acceptance + separate design | Ordered child/parent containers, mixed-media rules, per-format validation and immutable multi-asset approval |
| M3-REELS | Photo acceptance + separate design | Video ingestion/transcode/storage budgets, codec/audio/cover rules, long processing and recovery; current official constraints reverified |
| M3-RELEASE | Applicable live acceptance + App Review/access gates | Owner approves milestone and rollout; no production enablement inferred from local passes |

Implementers may work on independent local modules within approved scope, but do not merge interface changes without the contract review. No task is marked DONE merely because a design exists.

## Budgets and operating policy

Proposed initial storage: 50 assets/100 MB active or reserved per tenant, derivative maximum 2 MB, bounded pending intents. Initial live test: one approved photo; later proposal 10 jobs/day per tenant/account below provider allowance. AI estimates use configured token prices and maximum tokens/variants; reserve estimated cost before provider invocation, settle actual usage, warn at 80% and deny new spend at 100%. Keep server-controlled global caps as well as tenant caps. Free mocks must not accidentally select a paid adapter. No paid-provider prices or cloud bills were verified in this checkpoint.

Moderation/rights checks, tenant isolation, media retention/deletion, retry budgets and operational alerts are part of acceptance, not post-launch extras. Audit content should be minimal and redacted, with retention selected before live release. Unsure external outcomes stay visible and retain recovery records/pins.

## Baseline checks and evidence

- Initial `npm run check`: **FAIL**, instruction parity mismatch because owner-added AGENTS content was not in Copilot. Preserved log: `work/h025-baseline.log`.
- After byte-for-byte synchronization, `npm run check`: **PASS**, boundary assertions, TypeScript, **80 tests / 0 failures**, Worker local dry-run build and Vite build. Log: `work/h025-check.log`. Negative-provider test diagnostics are expected assertions, not test failures.
- Additional current-run browser/synthetic/staging-build evidence is recorded in the H025 handoff after completion. Those checks remain local and cannot certify live R2/Meta readiness.
- Final whitespace, instruction parity and protected-source hash checks recorded in handoff. `work/h025/protected-hashes.json` captures initial tracked application/packages/migrations/scripts/infra/dependency and `.gitignore` contents to verify unrelated changes were preserved.

## Owner review package

Review the playbook and both proposals, especially bounded decoder choice, journal/reconciliation semantics, grant identity mapping, quotas/retention and photo-only first rollout. The attachment explicitly requires architecture approval before H025-A/B implementation; this is the reason feature work stops at the completed design checkpoint. Approval can authorize local implementation separately from every live action. No configuration defect has been demonstrated that the owner must fix now.
