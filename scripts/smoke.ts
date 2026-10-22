import assert from 'node:assert/strict';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
const base = process.env.SMOKE_BASE_URL || 'http://127.0.0.1:8788';
const baseUrl = new URL(base);
if (baseUrl.protocol !== 'http:' || !['127.0.0.1', 'localhost'].includes(baseUrl.hostname) || baseUrl.username || baseUrl.password || baseUrl.search || baseUrl.hash || baseUrl.pathname !== '/')
  throw new Error('Smoke target must be loopback HTTP.');
const token = process.env.SMOKE_BEARER_TOKEN;
const organizationId = process.env.SMOKE_ORGANIZATION_ID;
if (!token || !organizationId) throw new Error('Set SMOKE_BEARER_TOKEN and SMOKE_ORGANIZATION_ID for local smoke testing.');
const health = await fetch(base + '/health');
assert.equal(health.status, 200);
assert.equal((await health.json()).mode, 'local-mock');
for (const mode of ['auto', 'legacy'] as const) {
const client = new Client({ name: 'webc-smoke', version: '0.1.0' }, { versionNegotiation: { mode } });
try {
  await client.connect(new StreamableHTTPClientTransport(new URL(base + '/mcp'), {
    requestInit: { headers: { authorization: `Bearer ${token}` } }
  }));
  assert.equal(client.getProtocolEra(), mode === 'auto' ? 'modern' : 'legacy');
  const tools = await client.listTools();
  assert.deepEqual(tools.tools.map(x => x.name).sort(), ['connections_list', 'posts_preview']);
  const result = await client.callTool({ name: 'connections_list', arguments: { organizationId } });
  assert.ok(!result.isError);
  const text = JSON.stringify(result);
  assert.match(text, /sample-linkedin/);
  assert.doesNotMatch(text, /other-tenant/);
  const preview = await client.callTool({ name: 'posts_preview',
    arguments: { organizationId, provider: 'linkedin', text: 'Hello from local WebC' } });
  assert.ok(!preview.isError);
  assert.match(JSON.stringify(preview), /not-published/);
  console.log('Live local Workers MCP ' + client.getProtocolEra() + ' discovery, tenant filtering, and preview passed.');
} finally { await client.close(); }
}
