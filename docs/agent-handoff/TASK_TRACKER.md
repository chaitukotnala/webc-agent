# Task tracker

Checkpoint: H005 — 2026-10-22 (Asia/Calcutta)
Maintainer: Codex; shared with GitHub Copilot. Status is scoped to each acceptance criterion.

| ID | Task | Status | Dependencies / acceptance / evidence |
| --- | --- | --- | --- |
| H01 | Initialize shared handoff and synchronize agent instructions | DONE | Three substantive checkpoint files, byte-identical instructions, original drift assertion preserved; H002 npm run check passed: 25 tests plus typecheck/build; initial drift failure retained in history. |
| M2-01 | Reverify provider requirements for live activation | IN_PROGRESS | H004 (Copilot): direct official Business Login page retrieved. Confirms authorize/exchange/long-lived (graph.instagram.com/access_token, ig_exchange_token, 60 days) and refresh (refresh_access_token, ig_refresh_token, token >=24h old, unexpired); code valid 1h single-use; state optional echo; access_denied/user_denied; no PKCE parameters documented. Revocation/deauthorization, graph version and app-dashboard settings remain pending; do not call live-ready. |
| M2-BASE | Existing state, credential, profile and local disconnect foundation | DONE | Code inspected and H002 check passed 25 tests; DONE refers only to this synthetic local foundation, not live M2. |
| UI-KEEP | Preserve Copilot's approved UI | IN_PROGRESS | H005: apps/web files and package-lock.json still match work/handoff-baseline-hashes.json; only scripts/check-boundaries.mjs differs (Codex's documented handoff check). Compare again at each handoff. |
| M2-02 | Bind OAuth attempt to initiating browser and validate callback envelope | DONE | H004 (Copilot) evidence: npm run check PASSED (boundaries, typecheck, 30 tests 0 failed/skipped, Worker dry-run 746.84 KiB, Vite build); node scripts/smoke-synthetic.mjs PASSED; pre-0003 migration row test present in tests/instagram.test.ts. Synthetic only; no route enabled. |
| M2-03 | Wire authenticated HTTPS initiation/callback completion and clean redirect | DONE | H005 (Copilot), design D005, synthetic only. Config-gated start/GET callback/POST completion; sealed SameSite=Strict result cookie; cookies cleared on all outcomes; 303 to fixed clean path. Evidence: tests/instagram-routes.test.ts (full Worker flow on synthetic HTTPS origin: disabled/misconfigured 403/503, member/other-tenant 404, wrong user 400 without consumption, missing/tampered cookies, injected code, replay, denial, loopback 409, no secrets in responses); npm run check 34/34; smoke passed; code-review agent found no significant issues. SPA return handler moved to M2-05. |
| M2-04 | Credential lifecycle and provider-side disconnect | NOT_STARTED | Official expiry/renewal/revocation verification; rotation boundary, renewal races, deletion, retry/rate-limit and deauthorization tests. Existing local encryption/deletion are not full lifecycle. |
| M2-05 | Authorized connection listing/profile/status API and UI panel | NOT_STARTED | Depends on M2-04. Includes the SPA connect button (POST start, navigate to authorizationUrl) and the /?instagram=return handler (POST {state} with Bearer, then history.replaceState). Preserve current theme/layout, separate mock/real accounts; genuine profile only; role/tenant/reconnect/disconnect tests; extend scripts/ui-test.mjs. |
| M2-06 | Approved development app and controlled real connect/disconnect | BLOCKED | Requires owner authorization/configuration for eligible test account, Meta app, secrets and separate HTTPS setup. No credentials or public resources used. |
| M2-07 | M2 acceptance | BLOCKED | All brief criteria including genuine test-account connect/disconnect; synthetic tests alone cannot complete M2. |
| LATER-AI | Opt-in published-post analysis, multilingual critique/generation | NOT_STARTED | Later milestone, separate consent/data policy/permission and quality gates; not part of current features. |

## Checkpoint history

- H001: Inspected brief, dirty tree and code; initial check failed on instruction drift before tests.
  Initialized files and synchronized the protocol. Next: full check, then M2-02.

- H002: Handoff system validated; full check passed 25 tests, strict TypeScript, Worker/Vite builds.
  Codex claimed M2-02. Approved UI remains untouched. Next: browser nonce/callback security increment.

- H003: Browser proof/callback parser/service/D1 implementation saved. Typecheck and 14 focused tests
  passed (0 failures/skips). No UI changes. Next: actual migration-preservation case, full check and smoke.

- H004 (GitHub Copilot): M2-02 closed with full check (30 tests) and synthetic smoke; UI hashes unchanged.
  Official Business Login page retrieved directly (lifecycle facts recorded under M2-01). Claimed M2-03.

- H005 (GitHub Copilot): M2-03 server controller implemented per D005, synthetic only. npm run check passed
  34 tests; smoke passed; UI hashes unchanged. No live enablement. Next: M2-04 credential lifecycle.

- H005 Git checkpoint (GitHub Copilot, 2026-10-22): local commit "feat: checkpoint M1 and M2 Instagram OAuth
  foundation H005" on m1-identity-tenant-isolation, created after npm run check passed 34/34, a secret scan,
  ignore verification and UI-hash checks. Not pushed or merged. Resume M2-04 from this commit.
