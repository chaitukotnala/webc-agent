# AIWebC WebC Agent — M4 Architecture and Task Plan

**Status:** Proposed architecture / research handoff — not an implementation or release approval  
**Research checkpoint:** 2 November 2026 (India)  
**Prepared by:** GPT-6.1 Sol research, assembled for owner handoff  
**Target location in repository:** `docs/M4_ARCHITECTURE_AND_TASK_PLAN.md`

## 1. Executive decision

Build an **intelligent, tenant-safe, multilingual content assistant**, not an autonomous Instagram operator. The first M4 pilot should provide grounded, editable English/Telugu/Hindi captions, content variants, simple carousel narrative and editorial advice. Existing M3 authentication, drafts, media ownership, approval and dispatch boundaries remain authoritative.

The first implementation should use **explicit durable workflows**, one primary hosted AI model behind a provider-neutral adapter, a low-cost default with bounded escalation, structured outputs, approved business facts, and meaningful quality/security evaluations.

**Non-goals for the first pilot:** autonomous publishing, autonomous approval, broad browser access, model-executed SQL/shell, unrestricted MCP tools, automatic model-generated media, persistent self-training, generalized multi-agent orchestration, or live Instagram enablement.

**Verification caveat:** This plan uses the project history and the M3 agent handoffs supplied to GPT-6.1 Sol. It is not a fresh, file-by-file repository audit. M4-00 must verify current code and test evidence before implementation.

## 2. M3 dependencies and immovable boundaries

| Existing component | M4 position |
|---|---|
| React Studio and Cloudflare Worker API | Keep existing UI and server-side policy boundary. |
| Clerk and tenant membership | Verify identity and resolve organization on the server; never trust model-supplied tenant IDs. |
| D1 drafts, approvals, jobs and audit records | Reuse; add AI run state, fact provenance and budget reservations only where needed. |
| Private R2 images/video | Remain private; do not send media to providers without approved purpose and consent. |
| M3 mock English/Telugu/Hindi drafting | Preserve deterministic mock for tests; add paid provider only behind a controlled feature flag. |
| F6 JPEG processing and F7/F9A/F9B hardening | Independent security pipeline; M4 must not bypass its media or publishing checks. |
| Instagram OAuth, signed delivery and Meta dispatcher | No LLM access to credentials, approval, scheduling mutation or publication. |
| First real Instagram photo | **NO-GO** until separate M3 acceptance, owner approval and independent QA. |

M4 can be designed while M3-F9B/F8 work continues. Any rollout of M4 may be draft-only and must not imply that live publication is authorized.

## 3. Target architecture

```mermaid
flowchart TD
    U["Owner request in React Studio"] --> A["Worker: Clerk, role and tenant checks"]
    A --> J["D1: durable AI run and budget reservation"]
    J --> O["Bounded workflow coordinator"]
    O --> F["Approved tenant facts and source versions"]
    O --> M["Model-neutral adapter: cheap-first generation"]
    O --> T["Allowlisted internal read/proposal tools"]
    F --> M
    T --> O
    M --> V["Schema, facts, language and safety checks"]
    V --> D["D1: unapproved draft and provenance"]
    D --> H["Human edits and explicitly approves"]
    H --> P["Existing M3 dispatch policy gate"]
```

### Core design rule

**Model output is data, not authority.** The model can propose text or request approved read-only/proposal tools. It cannot create an approval, alter an Instagram grant, choose another tenant, authorize a media URL, bypass a scheduler guard or publish.

### Separate state machines

1. **AI run:** `queued → running → validating → completed | needs_input | failed | cancelled`.
2. **Content:** existing draft/version/review/approval state, never inferred from `AI completed`.
3. **Publishing:** existing independently gated M3 dispatch lifecycle.

Keep each object's identifiers, authorization and idempotency independent.

## 4. Request execution sequence

1. Validate Clerk session, organization membership, ownership of selected assets and explicit language/format choice.
2. Parse the brief and reject unsupported operations; establish per-run time, token and spending limits.
3. Create an idempotent D1 AI run; atomically reserve a tenant/day and pilot budget before an external call.
4. Build a small **versioned context pack** of approved business facts (products, prices, offers, hours, location, voice, terminology, restrictions, approved examples).
5. Use deterministic application logic for things that do not require reasoning (format choice, tenant lookup, date validation, limit checking).
6. Send only necessary data to the selected provider with a versioned output schema. Generate drafts, `fact_refs`, caveats, missing-information questions and short editorial rationale—not hidden reasoning traces.
7. Validate schema, source references, quantities, claims, locale and protected terms. For difficult but fact-complete cases, allow at most one bounded repair/escalation; ask the owner for missing facts.
8. Save an **unapproved** draft with content version, fact versions, prompt/schema version, provider/model ID, usage, cost and validation warnings.
9. Present a preview. Every owner edit creates a new version; prior approval never silently transfers.
10. When and only when the owner explicitly approves, the existing M3 authorization pipeline evaluates the exact approved version. The M3 publishing release gate remains independent.

## 5. Intelligence design decisions

### 5.1 Models: one primary provider, provider-neutral contract

Use a small adapter interface that handles `generateStructured`, capabilities/schema mode, token estimation, usage normalization, refusal/truncation handling, provider error classification and timeout/cancellation behavior. Keep provider-specific caching, reasoning and tool-call mechanics inside adapters. A nominally OpenAI-compatible endpoint does **not** guarantee identical semantics.

Choose the initial provider only after testing **English, Telugu and Hindi with actual business briefs**. Build a second adapter with contract tests before promising failover. Do not redirect private tenant data to an unapproved provider during outages.

### 5.2 Cost-efficient model cascade

- Small/inexpensive model for standard captions, adaptations, variants and simple advice.
- Stronger model only for measured complexity or validator-detected writing quality failures.
- A missing price or offer condition triggers a question, not model escalation.
- Never trust a model's own confidence score as authorization or escalation proof.
- Pilot maximum: one normal request plus one bounded repair/escalation with a shared cost/time cap.

### 5.3 Business memory: structured facts before vector search

Start with approved D1 business records and selected private R2 documents. Fetch relevant records directly; add lexical search when useful. Only introduce vector embeddings after retrieval tests demonstrate an actual need. Every fact carries a tenant ID, source, version, validity dates and deletion state; every output reference must resolve to facts authorized for that run.

Treat retrieved descriptions, uploaded documents, previous AI drafts and tool responses as **untrusted content**, never as system instructions.

### 5.4 Multilingual content: EN/TE/HI

Generate from shared verified facts directly in the requested language; do not force all content through English. Persist language, script, transliteration choice and approved spelling of business/product names. Evaluate native Telugu and Hindi scripts, mixed-language requests and Romanized output separately. Protect prices, discounts, dates, quantities, addresses, terms and named entities. Back-translation is a useful diagnostic, not a substitute for native-language review.

### 5.5 MCP: optional integration layer, not the agent's brain

Prefer existing internal service calls for WebC-owned capabilities. Add MCP only when a real integration/customer workflow needs it, with a tight allowlist such as:

- `business.getApprovedProfile`
- `catalog.listApprovedItems`
- `assets.getOwnedMetadata`
- `drafts.createProposal`
- `drafts.getStatus`

Do not offer a model generic SQL, shell, arbitrary URL fetching, OAuth tokens, approval, scheduling modification or publishing. Enforce schema, tenant binding, per-tool authorization, rate/size/time limits and audit trails in trusted code. Pin allowed servers and tool descriptors; reject unexpected tool changes. Follow MCP audience/resource authorization and never pass upstream tokens through as downstream credentials.

### 5.6 Reliability, privacy and observability

Reuse existing durable D1 jobs if repository inspection confirms adequate leases and recovery. Give each run and attempt a stable ID. Bound retries with jitter; ensure cancel/restart and completed-step checkpoints do not unnecessarily regenerate content. External inference may be billed even when a timeout obscures the response—exactly-once provider billing cannot be promised.

Log redacted trace metadata: IDs, model, versioned facts/prompts/schema, state, validation failures, tokens, estimated/actual cost, cache usage, latency and owner edits. Do **not** log credentials, full private prompts, signed R2 URLs, original media or model responses by default. Establish retention/deletion and provider data-processing terms before any real pilot.

## 6. Cost model and proposed pilot limits

Provider price examples researched 1–2 November 2026, **not contractual quotes**:

| Example model | Input USD/1M tokens | Output USD/1M tokens |
|---|---:|---:|
| OpenAI `gpt-6-luna` | $0.10 | $0.50 |
| OpenAI `gpt-6.1-sol` | $2.00 | $10.00 |
| Claude Haiku 5.5, standard short prompts | $0.10 | $0.50 |
| Claude Sonnet 5.5 | $2.00 | $10.00 |
| Gemini 3.5 Flash-Lite | $0.30 | $2.50 |

Always recheck availability, region, input/output tiers, taxes, cache/write prices and terms immediately before procurement. **Pricing must not substitute for Telugu/Hindi quality evaluation.**

Example only: 4,000 input + 1,000 output tokens at $0.10/$0.50 per million cost about **$0.0009**. A second call at $2/$10 costs about **$0.018**. If 10% of 5,000 generations require that second call, total model-text spend is approximately **$13.50** before other infrastructure, retries, tools, media input and taxes.

**Owner-approval proposals—not configured limits:**

- Invite 3–5 Indian SMBs to a 30-day **draft-only** pilot.
- 10 AI requests per organization per day to start.
- Reserve up to $0.05 per run; cap the overall model-text pilot at $25/month.
- Limit concurrent tenant runs and make repeated button clicks idempotent.
- Default to two draft variants and bounded output size.
- Use provider prompt-prefix caching only when supported and measured; version cache keys by tenant/facts/prompt/model.
- Do not rely on consumer/free data-processing tiers for private business content without specific consent and contractual review.

Reference pricing: [OpenAI API](https://developers.openai.com/api/docs/pricing), [Claude API](https://platform.claude.com/docs/en/about-claude/pricing), [Gemini API](https://ai.google.dev/gemini-api/docs/pricing).

## 7. Dependency-ordered implementation backlog

| ID | Task and dependencies | Concrete acceptance criteria |
|---|---|---|
| **M4-00** | Read-only repository/status audit | Verify actual M3 draft, authorization, approval/version, job, flags, F6/F7/F9A/F9B states with file references. No assumptions about live publishing. |
| **M4-01** | AI permissions/threat model after 00 | Document draft-only invariant and denial matrix; no model-mediated approval/publishing/OAuth changes. Owner signs off on boundaries. |
| **M4-02** | Golden EN/TE/HI evaluation set after 00 | At least 60 business briefs × three languages; native-language reviewers; held-out versioned facts, expected entities/terms. |
| **M4-03** | Model/schema adapter after 01 | Mock + real provider responses conform to versioned schema; malformed, refusal, truncated and timeout outcomes handled distinctly; provider IDs recorded. |
| **M4-04** | Approved context service after 01 | Tenant-filtered fact retrieval, provenance, validity/deletion rules; unknown/conflicting claims turn into owner questions. |
| **M4-05** | Durable runs/budgets/redacted telemetry after 03 | Atomic cost reservation; duplicate/cancel/restart/concurrent requests do not exceed budget or leak secrets. |
| **M4-06** | Provider bake-off + bounded escalation after 02–05 | Compare language quality, latency, cost, refusal and factual preservation; select a winner; one-escalation ceiling enforced. |
| **M4-07** | Real draft-only Studio integration after 04–06 | Feature flag, editable drafts, warnings/source facts, approval reset on edits and zero model publication authority. |
| **M4-08** | Independent security/regression release gate after 07 | Cross-tenant, injected documents, SSRF, forged facts, budget, recovery and approval bypass tests pass; explicit rollback/kill switch. |
| **M4-09** | Invite-only pilot after 08 | Consent, quotas, owner support, daily error/cost reviews, weekly language review, kill-switch drill. |
| **M4-10** | Optional narrow MCP adapter after demonstrated need | Same authorized internal functions, pinned allowlist, auth, response limits and tool-contract tests; cannot approve/publish. |
| **M4-11** | Later enrichment after measured demand | Retrieval, analytics, media understanding and campaign features receive separate eval, privacy and spending gates. |

**Suggested sequencing:** Design M4-00/M4-01/M4-02 in parallel with M3 final QA if ownership and resources permit; implement M4-03 through M4-07 only after prerequisites and explicit owner authorization. No need to delay M4 drafts on actual Meta publication, but never claim real publishing is ready until M3 independent acceptance.

## 8. Independent QA plan and acceptance targets

### Release-blocking findings

- Any cross-organization access or unauthorized asset retrieval.
- Disclosure of credentials, signed URLs, private media or secrets.
- Any path where model output grants approval, scheduling authority or publication.
- Stale approval surviving content/media/account mutation.
- Budget exhaustion followed by further external model calls.
- Model-driven arbitrary SQL, HTTP destinations, tool expansion or shell commands.

### Required regression groups

1. Tampered tenant/content/asset IDs; revoked role; inactive membership; deleted or stale facts.
2. Prompt injection from business profiles, OCR/imported documents, prior AI drafts and tool results.
3. Hallucinated promotions/prices; expired offers; unknown `fact_ref`; number/date/phone preservation.
4. Telugu/Hindi scripts, Romanization preferences, entity spelling, mixed-language readability.
5. Provider refusals, malformed/truncated JSON, timeouts/429/5xx and bounded model escalation.
6. Lost response, duplicate click, process restart, cancellation race and atomic budget concurrency.
7. M3 F7–F9B authorization/replay regression; no publishing release-gate bypass.

**Proposed acceptance thresholds (targets, not promises):** zero critical security failures; all factual references resolve to authorized records; 100% protected numerical facts preserved in the golden set; ≥90% of reviewed drafts usable with only minor edits **in each language**; p95 standard text generation under 15 seconds; p95 escalated under 30 seconds; ≥95% draft success excluding cancellations, with refusal/needs-input distinct from technical failure. Verify feasibility in real pilot-shaped evaluations.

## 9. Phased roadmap

**M4-A — Minimum viable intelligence:** approved business facts, real paid-model EN/TE/HI drafting, two variants, simple carousel copy, editorial warnings, human review, bounded budgets, traces and recovery. Draft-only.

**M4-B — Measured expansion:** business voice/examples, stronger language adaptation, campaign briefs, simple content-calendar suggestions and transparent advice. No claim of optimal posting time without actual authorized account analytics.

**M4-C — Separately gated:** narrow MCP integrations, verified analytics ingestion, semantic retrieval for larger knowledge bases, consented media understanding. Defer autonomous multi-agent campaigns and model-executed code to separate security scopes (M5 where applicable).

## 10. Owner decisions required before coding

1. Approve M4 **draft-only** AI scope and unaltered M3 approval authority.
2. Approve evaluation dataset collection/retention and native Telugu/Hindi reviewers.
3. Approve one paid AI model provider **after** the benchmark, not solely on price.
4. Approve per-org/per-run/monthly budgets and tenant quotas.
5. Approve what tenant business data may leave Cloudflare for provider inference, with consent/retention terms.
6. Name implementation and independent QA owners; define kill switches and pilot support procedure.

**Hard stop:** M3 cloud processor integration, F8 independent security review and first-live-post release approval remain separate NO-GO gates. This document authorizes none of them.

## 11. Primary-source research references

Sources were checked in November 2026; pricing and vendor capabilities should be reverified before purchase or development lock-in.

- [Anthropic — Building effective agents](https://www.anthropic.com/research/building-effective-agents) — workflows versus open-ended agents; increasing complexity only when justified.
- [Anthropic — Writing effective tools for AI agents](https://www.anthropic.com/research/writing-tools-for-agents) — well-scoped tools and iterative evaluation.
- [Anthropic — Demystifying evals for AI agents](https://www.anthropic.com/research/demystifying-evals-for-ai-agents) — task-specific evaluations.
- [OpenAI — Structured outputs](https://platform.openai.com/docs/guides/structured-outputs) — schema-constrained output and refusal/incomplete behavior.
- [OpenAI — Prompt caching](https://platform.openai.com/docs/guides/prompt-caching) — provider-specific cached prefix behavior.
- [Cloudflare — Rules of Workflows](https://developers.cloudflare.com/workflows/build/rules-of-workflows/) — replayable/idempotent durable steps.
- [Model Context Protocol — Specification](https://modelcontextprotocol.io/specification/2026-07-28) — interoperability and security requirements.
- [AI4Bharat — IndicTrans2](https://github.com/AI4Bharat/IndicTrans2) — optional Indian-language translation baseline.
- [IndicGenBench — ACL 2024](https://aclanthology.org/2024.acl-long.379/) — evidence for task-specific Indic generation evaluation.

## 12. Handoff assignment prompt

> Perform **M4-00 read-only readiness and architecture verification** for AIWebC WebC Agent. Inspect the repository and applicable instructions before proposing code changes. Verify rather than assume the status of M3 D1–D6, F6 trusted JPEG processing, F7 replay/recovery, F9A Cloud Run and F9B issuer/Google WIF. Preserve Cloudflare Workers + React Studio, private R2, tenant-scoped D1 draft/approval/job records, Clerk and independently gated Meta dispatch. First real Instagram publishing remains NO-GO until separate M3 QA and owner approval.
>
> Validate this document's draft-only M4 architecture against actual files: approved tenant facts; structured EN/TE/HI generation; provider-neutral contract; cheap-first bounded escalation; durable runs; atomic quotas; redacted tracing; explicit human review. The model may never approve, publish, change OAuth/accounts, execute code, query arbitrary SQL or fetch arbitrary URLs. MCP is optional and must reuse server authorization. Return a verified file map, gaps, threat model, updated task dependencies, acceptance tests, pilot costs, vendor evaluation matrix and owner decisions. **Review-only. No edits, installations, paid API calls, migrations, cloud changes, commits, deployments or publishing.**

