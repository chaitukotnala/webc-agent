# VS Code setup
Open webc-agent.code-workspace in a new VS Code window. It contains only this repository.
The canonical project directory is C:\my apps\AIwebC\webc-agent. The website directory
C:\my apps\AIwebC\AIwebC remains separate and was not changed. No global editor or Cloudflare configuration is needed.

Install recommended Copilot/Codex extensions only if wanted; the recommendations do not install them.
Keep each assistant scoped to this project. AGENTS.md and .github/copilot-instructions.md carry
identical rules and a check detects drift. After changing instructions, begin a fresh assistant
session and ask it to summarize the project boundaries.

Run npm ci --ignore-scripts, then npm run check. On PowerShell installations that block npm.ps1,
use npm.cmd with the same arguments. Dependencies use the public registry and require network access.
Lifecycle scripts are disabled by project configuration; Wrangler/esbuild rely on packaged platform binaries.
If installation fails, investigate the exact missing binary rather than globally allowing lifecycle scripts.

For M1 local authentication:

1. Copy `apps/mcp-server/.dev.vars.example` to the ignored
   `apps/mcp-server/.dev.vars` and enter only Clerk **development** instance values.
2. Copy `apps/web/.env.example` to ignored `apps/web/.env` and enter the development publishable key.
3. Configure the Clerk development JWT template `webc-api` with audience
   `http://127.0.0.1:8788`. The Clerk issuer, JWT public PEM key and template audience must match
   the Worker values. Do not put a Clerk secret key in either file.
4. Apply the local migration with
   `npx wrangler d1 migrations apply webc-agent-local --local --config apps/mcp-server/wrangler.json`.
5. Start `npm run dev` in one terminal and `npm run web:dev` in another.
6. Sign in at `http://127.0.0.1:5173`, create an organization, and check role-limited views.

The local Worker accepts application and MCP requests only at loopback port 8788. It checks Clerk
bearer tokens and active D1 membership. Never expose it through a tunnel or deploy this config.
If the port is busy, stop only the other local instance you own; do not kill unrelated processes.

`npm run smoke` requires `SMOKE_BEARER_TOKEN` and `SMOKE_ORGANIZATION_ID` from a configured local
Clerk development session. Keep the short-lived token in the process environment only; do not paste
it into source, docs or command history. Automated tests use generated synthetic RSA keys and isolated
Miniflare D1 databases instead.

The optional `.vscode/mcp.json` entry connects to the already-running local MCP server. The tools
remain `connections_list` and `posts_preview`; both now require an authorized organization selector.
They return synthetic data only. Stop each local process with Ctrl+C when finished.

Codex reads the repository AGENTS.md. This scaffold does not change the user's global Codex MCP settings.
An HTTP MCP client may use the same local `/mcp` URL with a Clerk development bearer token.
Production authentication and deployment are not configured.

Git uses main and the private remote https://github.com/chaitukotnala/webc-agent.git.
The owner authorized repository creation and the initial push on 2026-10-22.
Subsequent pushes and deployment configuration require authorization for that work.
