import { localPrincipal } from '@aiwebc/security';
import { createHandler } from './server.ts';

export interface Env { APP_ENV?: string }
const allowedOrigins = new Set(['http://127.0.0.1:8788', 'http://localhost:8788']);
const maxBodyBytes = 16_384;
function json(body: unknown, status: number): Response {
  return Response.json(body, { status, headers: { 'cache-control': 'no-store' } });
}
async function boundedBody(request: Request): Promise<Uint8Array> {
  const reader = request.body?.getReader();
  if (!reader) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBodyBytes) { await reader.cancel(); throw new Error('Body too large'); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const body = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { body.set(chunk, offset); offset += chunk.byteLength; }
  return body;
}
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    // This fail-closed local harness must be replaced, not enabled remotely.
    if (env.APP_ENV !== 'local' || !allowedOrigins.has(url.origin))
      return json({ error: 'Local prototype only' }, 403);
    const host = request.headers.get('host');
    if (host && host !== url.host) return json({ error: 'Invalid host' }, 403);
    const origin = request.headers.get('origin');
    if (origin !== null && !allowedOrigins.has(origin)) return json({ error: 'Invalid origin' }, 403);
    if (request.headers.has('x-tenant-id') || request.headers.has('authorization'))
      return json({ error: 'Use local fixtures; external identity is not implemented' }, 403);
    if (url.pathname === '/health' && request.method === 'GET')
      return json({ status: 'ok', mode: 'local-mock', codeMode: 'disabled' }, 200);
    if (url.pathname !== '/mcp') return json({ error: 'Not found' }, 404);
    if (request.method !== 'POST') return json({ error: 'POST required' }, 405);
    if (request.headers.get('content-type')?.split(';')[0]?.trim() !== 'application/json')
      return json({ error: 'JSON required' }, 415);
    let body: Uint8Array;
    try { body = await boundedBody(request); }
    catch { return json({ error: 'Request body rejected' }, 413); }
    // Do not retain caller-controlled framing after reading a bounded body.
    const headers = new Headers(request.headers);
    headers.delete('content-length');
    headers.delete('transfer-encoding');
    const safeRequest = new Request(url, { method: 'POST', headers, body: new TextDecoder().decode(body) });
    const handler = createHandler(localPrincipal());
    try {
      const response = await handler.fetch(safeRequest);
      // Fully buffer local finite responses before disposing per-request handler state.
      const bytes = await response.arrayBuffer();
      const responseHeaders = new Headers(response.headers);
      responseHeaders.set('cache-control', 'no-store');
      return new Response(bytes, { status: response.status, headers: responseHeaders });
    } catch {
      return json({ error: 'MCP request failed' }, 500);
    } finally { await handler.close(); }
  }
};
