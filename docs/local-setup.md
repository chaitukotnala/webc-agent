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

Use Terminal > Run Task > WebC: Local MCP server. It starts loopback port 8788.
Then run WebC: Smoke test running server in another terminal.
If the port is busy, stop the other local instance you own; do not kill unrelated processes.

The optional .vscode/mcp.json entry connects to this already-running local server.
Review the MCP tool list before trusting it: connections_list and posts_preview only.
No credentials are requested and no OAuth login appears. Stop with Ctrl+C when finished.

Codex reads the repository AGENTS.md. This scaffold does not change the user's global Codex MCP settings.
An HTTP client may use the same local /mcp URL; production authentication is not available.

Git uses main and the private remote https://github.com/chaitukotnala/webc-agent.git.
The owner authorized repository creation and the initial push on 2026-10-22.
Subsequent pushes and deployment configuration require authorization for that work.
