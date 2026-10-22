# Control API — reserved
Future session/OIDC validation, tenant membership, OAuth callbacks, approval records, account disconnect
and audit queries. Keep this boundary separate from externally callable MCP tools.
No HTTP routes or authentication implementation exist here yet.
Share domain policy with the MCP gateway; avoid two divergent permission systems.
