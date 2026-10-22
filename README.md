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

In a second terminal run `npm run smoke`. Health: http://127.0.0.1:8788/health.
The MCP endpoint is http://127.0.0.1:8788/mcp. VS Code's workspace MCP configuration points only there; start the server manually and review its two tools when connecting.

## What works
- npm workspaces with strict TypeScript and pinned MCP SDK v2 packages.
- Stateless MCP HTTP handler running in local Cloudflare Workers.
- Synthetic tenant-scoped connection listing and post-text preview.
- Tests for authorization boundaries, input validation, OAuth transaction binding, the disabled Code Mode boundary and HTTP restrictions.
- Shared instructions for Codex and GitHub Copilot; workspace tasks for checks and development.

## What is deliberately unfinished
Real identity, tenant memberships, OAuth, token storage, database access, durable audits, publishing,
scheduling, a model-backed agent loop, and the customer web interface are future milestones.
The local principal is a fixed development fixture, not authentication.
Code Mode does not execute code. It has a typed broker and a disabled entry point.
Nothing connects LinkedIn, Instagram, Cloudflare accounts or Resend.

## Layout
```text
apps/
  mcp-server/          Working local Worker and MCP tools
  web/                Reserved customer interface boundary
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
| `npm run check` | Configuration checks, TypeScript, tests, local Worker bundle |
| `npm run dev` | Loopback-only Worker on port 8788 |
| `npm run smoke` | Real SDK client talking to the running local Worker |
| `npm run build` | Wrangler dry run; writes a local bundle, no upload |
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
