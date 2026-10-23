import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import { convertV4MiniflareOptions, Miniflare } from 'miniflare';

// Run the actual adapter in workerd, not Node's fetch or a mocked transport. Every outbound
// request is intercepted locally; no real provider, credentials, or external network is used.
async function workerScript(): Promise<string> {
  const source = await readFile('packages/integrations/src/instagram.ts', 'utf8');
  return stripTypeScriptTypes(source).replace(/\bexport\s+(const|class)\b/g, '$1') + `
export default { async fetch(request) {
  const messages = [];
  const originalError = console.error;
  console.error = (...args) => messages.push(args.join(' '));
  const adapter = new MetaInstagramAdapter({ appId: '123456',
    appSecret: 'synthetic-app-secret', redirectUri: 'https://webc.example.test/oauth/instagram/callback'
  }, (input, init) => fetch(input, init));
  try {
    const operation = new URL(request.url).pathname.slice(1);
    if (operation === 'success') {
      const grant = await adapter.exchange('synthetic-code');
      const long = await adapter.longLived(grant.accessToken);
      const renewed = await adapter.refresh(long.accessToken);
      const profile = await adapter.profile(renewed.accessToken);
      return Response.json({ scope: grant.scope, profile });
    }
    if (operation === 'exchange') await adapter.exchange('synthetic-code');
    else if (operation === 'longLived') await adapter.longLived('synthetic-short');
    else if (operation === 'refresh') await adapter.refresh('synthetic-long');
    else if (operation === 'profile') await adapter.profile('synthetic-renewed');
    else throw new Error('Unknown synthetic operation');
    return Response.json({ unexpectedSuccess: true });
  } catch (error) {
    return Response.json({ error: error.message, messages }, { status: 502 });
  } finally { console.error = originalError; }
} };`;
}

test('H018: real Workers fetch supports the complete Instagram adapter sequence', async () => {
  const calls: string[] = [];
  const mf = new Miniflare(convertV4MiniflareOptions({
    modules: true, compatibilityDate: '2026-10-22', script: await workerScript(),
    outboundService: async (request) => {
      const url = new URL(request.url);
      calls.push(url.origin + url.pathname);
      if (url.href === 'https://api.instagram.com/oauth/access_token') {
        assert.equal(request.method, 'POST');
        assert.match(request.headers.get('content-type') ?? '', /^multipart\/form-data; boundary=/);
        const form = await request.formData();
        assert.equal(form.get('code'), 'synthetic-code');
        assert.equal(form.get('client_secret'), 'synthetic-app-secret');
        return Response.json({ data: [{ access_token: 'synthetic-short', user_id: '12345',
          permissions: 'instagram_business_basic' }] });
      }
      if (url.origin === 'https://graph.instagram.com' && url.pathname === '/access_token') {
        assert.equal(url.searchParams.get('access_token'), 'synthetic-short');
        return Response.json({ access_token: 'synthetic-long', token_type: 'bearer', expires_in: 5183944 });
      }
      if (url.origin === 'https://graph.instagram.com' && url.pathname === '/refresh_access_token') {
        assert.equal(url.searchParams.get('access_token'), 'synthetic-long');
        return Response.json({ access_token: 'synthetic-renewed', token_type: 'bearer', expires_in: 5183944 });
      }
      if (url.href === 'https://graph.instagram.com/v25.0/me?fields=user_id,username') {
        assert.equal(request.headers.get('authorization'), 'Bearer synthetic-renewed');
        return Response.json({ data: [{ user_id: '12345', username: 'synthetic.studio' }] });
      }
      throw new Error('Unexpected synthetic destination');
    }
  }));
  try {
    const response = await mf.dispatchFetch('http://localhost/success');
    const body = await response.json();
    assert.equal(response.status, 200, JSON.stringify(body));
    assert.deepEqual(body, { scope: 'instagram_business_basic',
      profile: { userId: '12345', username: 'synthetic.studio' } });
    assert.deepEqual(calls, ['https://api.instagram.com/oauth/access_token',
      'https://graph.instagram.com/access_token', 'https://graph.instagram.com/refresh_access_token',
      'https://graph.instagram.com/v25.0/me']);
  } finally { await mf.dispose(); }
});

test('H018: Workers rejects provider redirects without forwarding credentials or logging response material', async () => {
  let status = 301;
  let expectedOrigin = '';
  let calls = 0;
  const mf = new Miniflare(convertV4MiniflareOptions({
    modules: true, compatibilityDate: '2026-10-22', script: await workerScript(),
    outboundService: async (request) => {
      calls++;
      assert.equal(new URL(request.url).origin, expectedOrigin, 'Redirect destination must never receive a request');
      return new Response('synthetic-private-response-body', { status,
        headers: { location: 'https://untrusted.example.test/collect?credential=synthetic-private-location' } });
    }
  }));
  try {
    for (const redirectStatus of [301, 302, 303, 307, 308]) {
      status = redirectStatus;
      for (const [operation, diagnostic] of [['exchange', 'authorization_code_exchange'],
        ['longLived', 'long_lived_token_exchange'], ['refresh', 'token_refresh'], ['profile', 'profile_read']]) {
        expectedOrigin = operation === 'exchange' ? 'https://api.instagram.com' : 'https://graph.instagram.com';
        const before = calls;
        const response = await mf.dispatchFetch('http://localhost/' + operation);
        assert.equal(response.status, 502);
        assert.deepEqual(await response.json(), { error: 'Provider request failed',
          messages: ['[Instagram Provider] ' + diagnostic + ' failed: redirect_rejected'] });
        assert.equal(calls, before + 1, 'Exactly one request; no redirect follow or retry');
      }
    }
  } finally { await mf.dispose(); }
});
