# Customer interface

Minimal Clerk sign-in and organization workspace for the local M1 prototype. It lists D1-authorized
organizations, mock connections, drafts, owner-only membership management and audit history.
Members can read and preview drafts; only admins and owners can change drafts; only owners can manage
membership.

Set the public Clerk development key and API URL in `.env` from `.env.example`, then run
`npm run web:dev` from the repository root. The Worker must also be running with its local D1
migration applied and Clerk verifier settings configured.

The browser never receives the Clerk secret key, provider tokens, D1 binding or signing keys.
Sign-in and token issuance use Clerk; server authorization uses the verified subject and live D1
membership. Preview is synthetic and does not publish or contact providers. Production aiwebc.in is
not this application's source tree or deployment target.

## M2 studio and browser verification

The UI uses the existing AIWebC brand asset and native dialog forms instead of browser prompts.
Mock connections and mock previews are labelled. Instagram connection, post analysis, multilingual AI
critique and generation are not enabled. See ../../docs/m2-instagram.md.

The header stays pinned while scrolling. A light/dark switch sits in the header (and in the corner of
sign-in screens); the choice is kept in browser `localStorage` under `webc-theme` and otherwise follows
the operating-system preference. All colours come from theme tokens in `src/styles.css`, and the logo
is inverted in dark mode. Clerk's embedded sign-in form keeps Clerk's default light styling.

Run node scripts/ui-test.mjs from the repository root for synthetic browser acceptance. Its Clerk/API
fixtures are supplied by a test-only Vite plugin and request interception; they are never shipped as
an authentication bypass in the application. No real session, account or provider request is used.
