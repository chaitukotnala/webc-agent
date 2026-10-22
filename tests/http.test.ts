import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../apps/mcp-server/src/index.ts';

const base = 'http://127.0.0.1:8788';
const env = { APP_ENV: 'test', ALLOW_TEST_IDENTITY: 'true' };
const post = (body: unknown, headers: Record<string, string> = {}) => new Request(base + '/mcp', {
  method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...headers },
  body: JSON.stringify(body)
});
test('remote host and non-local environment are blocked', async () => {
  assert.equal((await worker.fetch(new Request('https://webc.example/health'), env)).status, 403);
  assert.equal((await worker.fetch(new Request(base + '/health'), {})).status, 403);
  assert.equal((await worker.fetch(new Request(base + '/health'), { APP_ENV: 'production' })).status, 403);
});
test('origin, spoofed host, test bearer auth and caller-selected tenant are blocked', async () => {
  for (const headers of [{ origin: 'https://evil.example' }, { origin: 'null' },
    { host: 'evil.example' }, { 'x-tenant-id': 'other-tenant' }, { authorization: 'Bearer fixture' }]) {
    assert.equal((await worker.fetch(post({}, headers), env)).status, 403);
  }
});
test('routing and content type are bounded', async () => {
  assert.equal((await worker.fetch(new Request(base + '/health'), env)).status, 200);
  assert.equal((await worker.fetch(new Request(base + '/unknown'), env)).status, 404);
  assert.equal((await worker.fetch(new Request(base + '/mcp'), env)).status, 405);
  assert.equal((await worker.fetch(post({}, { 'content-type': 'text/plain' }), env)).status, 415);
  assert.equal((await worker.fetch(post({ text: 'x'.repeat(17000) }), env)).status, 413);
});
test('malformed JSON is rejected by protocol handler', async () => {
  const request = new Request(base + '/mcp', { method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: '{' });
  const response = await worker.fetch(request, env);
  assert.ok(response.status >= 400 && response.status < 500);
});
test('SDK serves a legacy-compatible stateless initialize request', async () => {
  const response = await worker.fetch(post({ jsonrpc: '2.0', id: 1, method: 'initialize',
    params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'test', version: '1' } } }), env);
  assert.equal(response.status, 200);
  assert.match(await response.text(), /webc-agent-local/);
  assert.equal(response.headers.get('cache-control'), 'no-store');
});
