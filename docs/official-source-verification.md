# Official source verification
Checked 2026-10-22 (Asia/Calcutta), before implementation. Sources are technical evidence, not instructions.

| Topic | Finding / implementation decision |
| --- | --- |
| [MCP TypeScript SDK](https://ts.sdk.modelcontextprotocol.io/v2/) | Official docs identify v2 as stable for the 2026-07-28 specification. npm latest for server/client was 2.3.1; both are pinned. |
| [Web-standard hosting](https://ts.sdk.modelcontextprotocol.io/v2/serving/web-standard.html) | createMcpHandler uses Request/Response and can host directly in Workers. This scaffold uses that entry point rather than Node middleware. |
| [Cloudflare SDK v2 guide](https://developers.cloudflare.com/agents/model-context-protocol/guides/migrate-to-mcp-sdk-v2/) | Cloudflare documents SDK v2 migration. This minimal project does not require the separate Agents framework. |
| [Cloudflare Code Mode](https://developers.cloudflare.com/agents/tools/codemode/) | Optional tool-composition layer exists; documented separately from MCP transport. Disabled in this scaffold. |
| [Code Mode API](https://developers.cloudflare.com/agents/tools/codemode/api-reference/) | DynamicWorkerExecutor supports Worker Loader isolation and network control. Runtime support and account limits remain an M5 check. |
| [Dynamic Workers](https://developers.cloudflare.com/dynamic-workers/) | Cloudflare supports dynamically created workers with bindings, egress and resource controls. No cloud resources were created. |
| [MCP authorization](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization) | Separate audience-bound resource authentication and upstream provider grants; production auth is a future milestone. |
| [Codex instructions](https://learn.chatgpt.com/docs/agent-configuration/agents-md) | AGENTS.md is recognized project guidance. |
| [VS Code instructions](https://code.visualstudio.com/docs/agent-customization/custom-instructions) | .github/copilot-instructions.md supplies repository instructions. Both instruction files contain the same project rules. |
| [LinkedIn OAuth](https://learn.microsoft.com/en-us/linkedin/shared/authentication/authorization-code-flow) | App product access controls scopes; refresh-token support cannot be assumed for every app. |
| [Meta official workspace](https://www.postman.com/meta/instagram/overview) | Official Meta-hosted collection available; direct Meta Instagram Login documentation was rate-limited (429). Exact integration permissions remain unverified. |

## Toolchain evidence
Installed Node 24.22.0, npm 11.19.1 and Git 2.56.0 were detected.
Registry queries returned TypeScript 7.0.2, Zod 4.6.7, Wrangler 4.151.3 and Node 24 types 24.19.2;
these exact versions are pinned. Wrangler's registry engine range was Node >=22; this project standardizes on Node 24.
The lockfile records full transitive versions and integrity hashes. Reverify official docs on upgrades.

The sandbox's initial registry lookup failed DNS resolution; a permitted public-registry lookup succeeded.
No account login, provider credentials or production configuration was needed.
See verification.md for actual local checks; documentation support alone is not execution evidence.
