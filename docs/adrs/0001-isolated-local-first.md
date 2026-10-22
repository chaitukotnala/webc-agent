# ADR 0001 — Isolated local-first prototype
Status: accepted for M0. Date: 2026-10-22.

Create a separate Git repository. Initially scaffolded under the task's outputs/webc-agent directory,
it was relocated at the owner's request to C:\my apps\AIwebC\webc-agent on 2026-10-22.
Use npm workspaces, strict TypeScript, official MCP SDK v2 and a web-standard local Worker.
Keep the customer interface/control API as explicitly reserved boundaries.
Start with synthetic connection listing and text previews, with no model or social credentials.

This gives Codex and Copilot a reviewable shared project without changing the existing aiwebc.in site.
Raw SDK HTTP hosting avoids unnecessary framework coupling at M0. Long-lived jobs and full OAuth are
separate milestones. Code Mode remains an optional isolated runtime, never in-process execution.

Consequences: no usable customer login, real social connection, publishing or hosted sandbox exists yet.
Those features require the documented security and provider-access work.
The owner subsequently authorized private GitHub hosting at chaitukotnala/webc-agent.
Production deployment remains an explicit owner decision.
