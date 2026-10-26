# D2 — Instagram Publishing OAuth UI

Date: 2026-10-26 (Asia/Calcutta). Developer: Codex. Repository: `C:\my apps\AIwebC\webc-agent`. Branch: `m3-ai-content-studio`. Verified starting/final baseline: `b2f22a9990ec6e8ce79e7fd9c2686859b52a6fce`.

## Outcome

**D2 is implemented and developer-tested. GO to independent UI/security review; real publishing remains disabled.** Owners can review basic access, explicitly request a publishing permission upgrade, return through the correct B1 callback, inspect positively verified capability, reauthorize, refresh status, and disconnect with an accurate explanation of local deletion versus provider revocation.

The implementation reuses H028-B1 and the M3 PublishingModal. It does not change OAuth backend architecture, migrations, credentials, grant verification, state consumption, browser cookies, R2, dispatch behavior or H031-B. The owner’s `.gitignore` change and `.vscode/settings.json` are preserved. No commit, push, merge, deployment, remote migration/configuration operation, real Meta request or real account disconnection/reauthorization occurred.

## Implemented behavior

| Area | Behavior |
| --- | --- |
| Basic connection | Explicit profile-access consent dialog; requests `profile-v1` through existing `/instagram/start`. The UI says basic access cannot authorize publishing. Expired connections offer basic reconnection when OAuth is configured |
| Publishing upgrade | Only an owner sees the upgrade/reauthorize control. An unchecked consent checkbox and account/permission explanation precede navigation. Requests `publishing-v1` through `/instagram/connections/:id/upgrade`; the original connection is retained when an upgrade is denied/unverifiable |
| Callback routing | One session-storage record binds purpose, actor, workspace, connection, state and ten-minute routing lifetime. Basic returns go to `/instagram/callback`; publishing returns go to `/instagram/publishing/callback`. No query-string state or current-workspace fallback |
| Capability display | Fetches `/instagram/publishing/capability?connectionId=...`; distinguishes checking, unverifiable, missing, expired, revoked, identity-unverified and verified permission. Verified display requires the matching connection, positive `canPublish`, verified state, Business/Creator identity, unexpired credential and no blocked reasons |
| PublishingModal | Uses the same verified-capability predicate as the connection card, refreshes when connection permission is checked, and links back to connection management. No basic connection, incomplete DTO or expired capability can enable its permission-dependent controls |
| Status lifecycle | Checks capability on mount, explicit refresh, browser focus/visibility return and credential expiry. Clears old capability during checking and ignores unmounted/out-of-order responses. Connection reload discovers provider-side removal; an unavailable capability is never shown as current verified permission |
| Disconnect/revocation | Existing confirmation/delete endpoint retained. Explains removal of WebC’s basic/publishing credentials, cancellation of undispatched jobs, uncertain outcome retention and preservation of existing Instagram posts. Explicitly distinguishes this from revoking the app in Instagram’s app-permissions settings |
| Synthetic Studio | Synthetic account remains visible with explicit labeling; live OAuth upgrades are disabled. Existing mock publishing and authenticated private-media workflow remain usable. Real publishing/media delivery remain disabled regardless of a verified synthetic grant |
| Accessibility/layout | Native consent dialog with focus restoration, explicit checkbox, cancel/Escape behavior, busy/error states; responsive permission actions; existing light/dark and 320/375/390/430px card checks retained |

OAuth routing context is client UX state, **not authorization**. The server continues to verify signed user identity, current membership/owner role, single-use purpose-bound state, HttpOnly browser proof, sealed callback result, exact redirect URI, Professional account identity, both scopes, credential keys, expiry and connection generation. Client role checks cannot replace those controls.

## Security details and failure handling

- Navigation accepts only the existing backend’s exact `https://www.instagram.com/oauth/authorize` origin/path, code response type, canonical 43-character state, expected scope set and HTTPS redirect origin matching the configured API. It rejects arbitrary URLs and malformed/missing routing evidence.
- Basic and publishing purpose are explicit. The session record stores no access token, authorization code, browser nonce, private key or signed media URL. Provider codes remain in the existing server-side callback/cookie boundary.
- The clean `?instagram=return` / `failed` URL is scrubbed before completion. Pending context is removed before the single completion attempt, including rejected contexts. Wrong actor, unknown/unauthorized workspace, expired or absent context fails closed; a query `state` cannot repair it.
- Completion requests preserve same-origin cookie behavior and bearer authentication. The server’s browser proof is not read by JavaScript or replaced by session storage. Production acceptance requires the configured HTTPS Studio/API origin and real secure-cookie behavior; browser fixtures are not evidence of live Meta acceptance.
- A failed or lost completion response never causes an automatic OAuth retry, grant assumption or new approval. The owner can check current permission/reload the connection and explicitly initiate a new request if needed. A backend completion may have committed despite response loss; do not assume absence of a grant from the error alone.
- Organization/actor changes unmount consent/permission UI, clear context-specific messages and reject late authorization navigation. A return may restore its stored workspace only when that workspace is still present with the required role; the server rechecks current authorization.
- Disconnect remains WebC-local credential destruction through the accepted backend. No provider-side revocation call or new permission-removal endpoint was invented. Provider revocation is surfaced through existing capability/connection refresh; it depends on accepted backend callbacks/verification, not dashboard status.
- No permission grant automatically approves content or publishes. The H031 trusted-verifier default, `publishEligible:false`, private bucket, mock-only transport and disabled live flags remain untouched.

## Files changed

- `apps/web/src/instagram-oauth.ts` — bounded routing-context parser, official authorization URL validation, purpose-specific completion path and shared positive capability predicate.
- `apps/web/src/InstagramAuthorization.tsx` — explicit consent dialog and verified publishing-permission/status controls.
- `apps/web/src/App.tsx` — basic/publishing navigation and return integration, connection management, accurate disconnect copy, context guards and notices.
- `apps/web/src/PublishingModal.tsx` — shared capability validation, status revision and connection-management action.
- `apps/web/src/styles.css` — permission section, wrapping actions and checkbox layout.
- `tests/instagram-oauth-ui.test.ts` — three focused security/validation tests.
- `scripts/ui-test.mjs` — five additional D2 browser checks; retained prior checks and adapted both connect/reconnect steps to explicit consent. Uses intercepted synthetic HTTPS API and official-provider navigation; no external request is performed.
- This report and all three agent-handoff documents.

No dependency/lockfile, backend OAuth, H031 source, infrastructure configuration or migration changes.

## Actual verification

| Command | Completed result |
| --- | --- |
| `node --experimental-strip-types --test tests/instagram-oauth-ui.test.ts` | **3/3 PASS**, zero failures/skips |
| `npm run check` | **239/239 PASS**, zero failures/skips/cancellations; test duration **168.03s**; boundary checks, TypeScript, Worker dry-run bundle and Vite build complete |
| `npm run typecheck` after final shared modal capability integration | **PASS** |
| `node scripts/ui-test.mjs` final run | **26/26 PASS**; all previous 21 checks retained plus five D2 checks |
| `node scripts/local-studio-test.mjs` | **9/9 PASS** using the standard script; actual authenticated local Worker/D1/R2/browser, original-job recovery after response loss, one mock publication, Worker restart/history, revocation and uncertain-pin retention; zero outbound provider calls/browser exceptions |
| `node scripts/smoke-synthetic.mjs` | **PASS**, modern/legacy local Worker discovery, tenant filtering and preview |
| `git diff --check` | **PASS**; existing line-ending normalization warnings only |

Evidence: ignored `work/d2-oauth-ui/check.log`, `ui-final.log`, `integrated.log`, `smoke.log`. Full check includes existing B1 wrong-browser, account/scope mismatch, replay, refresh/generation, revocation and migration-preservation regressions, plus the 22 H031 tests. No earlier checkpoint’s PASS is substituted for these runs.

New browser coverage verifies explicit basic/publishing consent, correct callback purpose, Creator capability distinct from basic access, cleared state/URL, missing/wrong-actor/expired/other-workspace routing rejection, failed completion preserving the basic connection, permission revocation/refresh, and owner-role loss hiding/refusing upgrade. Browser provider/API responses are fixtures; the separate existing backend suites verify actual state/cookie/grant enforcement.

Development failures corrected: a browser assertion initially matched “Not verified” case-insensitively when waiting for “Verified”; it now checks the exact status. A real UI effect-order bug cleared rejected-return messages during initial workspace selection; context clearing now precedes callback handling. The older reconnect test needed the newly required consent checkbox/continue step. No prior security assertions were skipped or weakened. The browser suite was rerun after the final shared capability validation change.

## Required manual Meta and owner configuration

These are prerequisites for a separately authorized live OAuth acceptance test, not instructions executed in this checkpoint:

1. Keep the existing Meta app and working basic connection. Use **Instagram API with Instagram Login**, not the Facebook Login permission family. Confirm `instagram_business_basic` and `instagram_business_content_publish` are configured for this app/use case. “Ready for testing” alone proves neither a token grant nor account eligibility.
2. Use the existing exact HTTPS `INSTAGRAM_REDIRECT_URI` in Instagram business-login settings. Basic and publishing upgrades share that redirect; B1’s state/purpose chooses completion. Do not register the SPA `/?instagram=return` as the provider callback. Confirm app origin, API URL and secure cookies agree on the configured HTTPS Studio deployment.
3. Use the same Business or Creator Professional account bound to the existing connection. For development/role-bound testing, verify the appropriate app/tester role and accepted invitation. Before serving unrelated customers, confirm the required Advanced Access/App Review and any app-dashboard business/use-case prerequisites. No current app dashboard or role inventory was inspected here.
4. Preserve current Instagram app credentials, encryption key/key ID and browser/callback settings. Never put keys in Vite/public variables or session storage. Existing owner configuration remains untouched.
5. Confirm the app’s privacy/data-deletion/deauthorization configuration through the existing owner setup/runbooks. Do not casually change callback identity mode or revoke the working account. The UI’s disconnect action is explicitly local; provider permission removal is a separate deliberate owner action in Instagram.
6. Only after authorization for live OAuth testing, test consent, cancellation, wrong account/browser, missing scope, same-account upgrade and positive capability verification. The existing sealed return cookie has a short lifetime (120 seconds), while pending routing/state is bounded at ten minutes; delayed sign-in may require a fresh explicit authorization attempt.
7. Keep real publishing and media delivery disabled. A successful OAuth upgrade does not satisfy H031 validation/QA, live transport, content approval, quota or activation requirements.

Official evidence checked 2026-10-26: direct Meta business-login retrieval returned HTTP 429; the official documentation indexed by Context7 was available. [Meta business login](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login/business-login) supplies the Instagram authorization URL example and exact registered redirect requirement. [Instagram Login](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login) and [content-publishing requirements](https://developers.facebook.com/documentation/instagram-platform/content-publishing) identify the two Instagram Login scopes. Existing backend `www.instagram.com` URL and pinned provider behavior were preserved; no provider endpoint or API version was changed.

## Remaining blockers and next handoff

- Independent D2 UI/security review remains required, including real HTTPS cookie/browser behavior and context changes. Client tests cannot certify the owner’s Meta app configuration or a live grant.
- H031-B trusted JPEG/sRGB pipeline and independent secure-delivery review remain blocked/pending exactly as before. This checkpoint does not activate its route.
- Live provider transport/activation, operational reconciliation and broader M3 scheduling/formats remain separate work. No automatic continuation into them is authorized here.
- Capability display is a fresh server observation, not a perpetual guarantee. Focus/expiry/explicit refresh updates it; every approval or dispatch still relies on live backend authorization. Clearing browser session storage or using another browser requires a fresh authorization request.

Recommendation: **D2 developer completion — GO to independent review. Live publishing and media delivery — NO-GO.** No automatic Git/cloud action follows this handoff.
