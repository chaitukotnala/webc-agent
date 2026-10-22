# WebC Agent
Private local prototype for **AIWebC Technologies**. This is a separate repository from aiwebc.in.

## Start here
Open **webc-agent.code-workspace** in VS Code. Use Node 24 (tested with 24.22.0) and npm 11.
From this directory:

```powershell
npm ci --ignore-scripts
npm run check
npm run dev
```

Configure Clerk and the local D1 migration as described in [local setup](docs/local-setup.md), then
start `npm run web:dev` in a second terminal. Health: http://127.0.0.1:8788/health. The MCP endpoint
is http://127.0.0.1:8788/mcp. VS Code's workspace MCP configuration points only there; review its two
authorized mock tools when connecting. `npm run smoke` requires a local bearer token and organization ID.

## M2 local increment
The WebC studio UI and an Instagram read-only OAuth foundation are implemented and tested with
synthetic data. Live OAuth remains disabled; profile consent does not authorize post analysis.
See [M2 plan and readiness](docs/m2-instagram.md) for exact scope, sources and activation gates.

## What works locally
- npm workspaces with strict TypeScript and pinned MCP SDK v2 packages.
- Stateless MCP HTTP handler running in local Cloudflare Workers; `/mcp` verifies Clerk development JWTs.
- Local D1 schema and parameterized, tenant-scoped organization, membership, draft and audit operations.
- WebC-branded Clerk UI with accessible forms and membership-aware organization, mock connection, draft, member and audit views.
- Synthetic tenant-scoped connection listing and post-text preview; publishing remains disabled.
- Generated-key authentication tests and isolated Miniflare D1 isolation, role, revocation and audit tests.
- Shared instructions for Codex and GitHub Copilot; workspace tasks for checks and development.

## What is deliberately unfinished
Clerk development-instance configuration and browser sign-in still require manual acceptance. Live
provider OAuth, production credential lifecycle, approvals, publishing, scheduling, a model-backed agent loop, production
deployment and operational controls remain future milestones.
The fixed M0 principal exists only behind an explicit loopback test flag; local mode requires authentication.
Code Mode does not execute code. It has a typed broker and a disabled entry point.
Nothing connects LinkedIn, Instagram, Cloudflare accounts or Resend.

## Layout
```text
apps/
  mcp-server/          Working local Worker and MCP tools
  web/                Minimal authenticated local workspace
  control-api/        Reserved identity/OAuth/approval boundary
packages/
  security/           Policy checks; local identity and OAuth test fixtures
  integrations/       Typed provider boundary and mock-only operations
  code-mode/          Restricted broker; execution disabled
docs/                 Architecture, auth, security, licensing, milestones, verification
infra/cloudflare/     Isolation and future staging plan
scripts/              Local development, checks, bundle and dependency inventory
tests/                Policy and HTTP tests
.vscode/              Editor recommendations, tasks and local MCP entry
```

## Commands
| Command | Purpose |
| --- | --- |
| `npm run check` | Boundaries, TypeScript, unit/integration tests, Worker and web builds |
| `npm run dev` | Loopback-only Worker and local D1 on port 8788 |
| `npm run web:dev` | Clerk UI on loopback port 5173 |
| `npm run smoke` | Authenticated SDK client talking to the running local Worker; needs local token/org env |
| `npm run build` | Wrangler and Vite local builds; no upload |
| `npm run licenses` | Generate a license inventory from package-lock.json |

No deployment, publication or push script is provided. The private GitHub repository is
[chaitukotnala/webc-agent](https://github.com/chaitukotnala/webc-agent).
The proprietary notice does not replace the licenses of third-party dependencies.

## Reading order
1. [Local setup](docs/local-setup.md) and [verification results](docs/verification.md)
2. [Architecture](docs/architecture.md) and [multi-tenant authentication](docs/auth-and-tenancy.md)
3. [OAuth boundaries](docs/oauth-integrations.md), [security](docs/security.md) and [Code Mode](docs/code-mode.md)
4. [Milestones](docs/milestones.md), [licensing](docs/licensing.md) and [official source checks](docs/official-source-verification.md)

The working copy is located at `C:\my apps\AIwebC\webc-agent`, alongside the separate website directory.
The owner authorized creating and initially pushing the private GitHub repository on 2026-10-22.
Future pushes, deployments, provider app registrations, and production resource changes still require
explicit approval for the requested work.

## M2-06 local staging preparation (2026-10-23)

The original local config remains unchanged. A separate inert staging template now exists at
infra/cloudflare/wrangler.staging.json. See [owner setup](docs/M2_06_OWNER_SETUP.md) for same-origin
HTTPS, isolated D1, Clerk/Instagram credential distinctions, callback verification and approval gates.
`npm run staging:prepare` only builds synthetic assets and performs a Worker dry-run;
`npm run staging:migrations` only migrates a separate local rehearsal database. Neither deploys.
Live OAuth, actual owner sign-in and real-account acceptance remain unverified. Existing UI/MCP mocks
remain available; published-post analysis and AI critique/generation are later milestones.
