import assert from 'node:assert/strict';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
const base = 'http://127.0.0.1:8788';
const health = await fetch(base + '/health');
assert.equal(health.status, 200);
assert.equal((await health.json()).mode, 'local-mock');
for (const mode of ['auto', 'legacy'] as const) {
const client = new Client({ name: 'webc-smoke', version: '0.1.0' }, { versionNegotiation: { mode } });
try {
  await client.connect(new StreamableHTTPClientTransport(new URL(base + '/mcp')));
  assert.equal(client.getProtocolEra(), mode === 'auto' ? 'modern' : 'legacy');
  const tools = await client.listTools();
  assert.deepEqual(tools.tools.map(x => x.name).sort(), ['connections_list', 'posts_preview']);
  const result = await client.callTool({ name: 'connections_list', arguments: {} });
  assert.ok(!result.isError);
  const text = JSON.stringify(result);
  assert.match(text, /demo-linkedin/);
  assert.doesNotMatch(text, /other-tenant/);
  const preview = await client.callTool({ name: 'posts_preview', arguments: { provider: 'linkedin', text: 'Hello from local WebC' } });
  assert.ok(!preview.isError);
  assert.match(JSON.stringify(preview), /not-published/);
  console.log('Live local Workers MCP ' + client.getProtocolEra() + ' discovery, tenant filtering, and preview passed.');
} finally { await client.close(); }
}
