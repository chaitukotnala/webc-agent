import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSign, createHmac, generateKeyPairSync } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { Store } from '@aiwebc/data';
import worker, { type Env } from '../apps/mcp-server/src/index.ts';
import { stagingConfig } from '../apps/mcp-server/src/staging.ts';
import { loadInstagramProviderSetup } from '../apps/mcp-server/src/instagram-config.ts';

const origin = 'https://webc-staging.example.test';
const issuer = 'https://staging-test.clerk.accounts.dev';
const keys = generateKeyPairSync('rsa', { modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } });
const base: Env = { APP_ENV: 'staging', APP_ORIGIN: origin, CLERK_AUDIENCE: origin,
  CLERK_ISSUER: issuer, CLERK_JWT_KEY: keys.publicKey,
  STAGING_ALLOWED_USER_IDS: 'user_owner,user_other,user_member' };
function token(subject = 'user_owner', overrides = {}): string {
  const now = Math.floor(Date.now() / 1000);
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const value = encode({ alg: 'RS256', typ: 'JWT' }) + '.' + encode({ sub: subject, iss: issuer, aud: origin,
    azp: origin, jti: 'staging-synthetic-session', iat: now, nbf: now - 1, exp: now + 60, ...overrides });
  return value + '.' + createSign('RSA-SHA256').update(value).sign(keys.privateKey, 'base64url');
}
const call = (path: string, env: Env = base, init: RequestInit = {}) =>
  worker.fetch(new Request(origin + path, init), env);

test('staging serves only an explicit HTTPS origin with OAuth off, rejects unsafe config and origins', async () => {
  assert.equal(stagingConfig({ APP_ENV: 'local' }), null);
  for (const patch of [{ APP_ORIGIN: '' }, { APP_ORIGIN: 'http://webc.example.test' },
    { APP_ORIGIN: origin + '/' }, { APP_ORIGIN: origin + ':8443' }, { CLERK_AUDIENCE: 'other' },
    { STAGING_ALLOWED_USER_IDS: '' }, { STAGING_ALLOWED_USER_IDS: 'user_owner, bad' }, { ALLOW_TEST_IDENTITY: 'true' }]) {
    assert.equal((await call('/health', { ...base, ...patch })).status, 503);
  }
  const health = await call('/health');
  assert.equal(health.status, 200);
  assert.equal((await health.json() as { mode: string }).mode, 'staging');
  for (const url of ['http://webc-staging.example.test/health', 'https://other.example.test/health',
    'http://127.0.0.1:8788/health']) assert.equal((await worker.fetch(new Request(url), base)).status, 403);
  for (const headers of [{ origin: 'http://localhost:5173' }, { origin: 'null' },
    { origin: 'https://evil.example.test' }, { host: 'evil.example.test' }, { 'x-tenant-id': 'tenant' }])
    assert.equal((await call('/health', base, { headers })).status, 403);
  const own = await call('/health', base, { headers: { origin } });
  assert.equal(own.status, 200);
  assert.match(own.headers.get('strict-transport-security') ?? '', /max-age/);
});

test('staging assets cannot swallow protected routes or receive credentials and callback query strings', async () => {
  const seen: Request[] = [];
  const env: Env = { ...base, ASSETS: { async fetch(request) {
    seen.push(request); return new Response('<main>WebC</main>', { headers: { 'content-type': 'text/html' } });
  } } };
  const asset = await call('/?instagram=return&code=synthetic-code', env,
    { headers: { cookie: 'synthetic-cookie', authorization: 'Bearer synthetic' } });
  assert.equal(asset.status, 200);
  assert.equal(seen[0]!.url, origin + '/');
  assert.equal([...seen[0]!.headers].length, 0);
  for (const [header, value] of Object.entries({ 'cache-control': 'no-store', 'referrer-policy': 'no-referrer',
    'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'x-robots-tag': 'noindex, nofollow' }))
    assert.equal(asset.headers.get(header), value);
  for (const path of ['/api/organizations', '/oauth/instagram/callback?code=synthetic',
    '/oauth/instagram/deauthorize', '/mcp', '/mcp/unknown', '/health/unknown']) {
    const response = await call(path, env, { headers: { 'sec-fetch-mode': 'navigate', accept: 'text/html' } });
    assert.notEqual(response.status, 200);
  }
  assert.equal((await call('/', env, { method: 'POST' })).status, 404);
  assert.equal(seen.length, 1);
});

test('staging verifies exact Clerk audience/party and owner allowlist before D1; MCP and tenant gates remain', async () => {
  const mf = new Miniflare(convertV4MiniflareOptions({ script: 'export default {}', modules: true,
    d1Databases: { DB: 'staging-' + crypto.randomUUID() } }));
  try {
    const db = await mf.getD1Database('DB');
    const files = (await readdir('migrations')).filter(f => f.endsWith('.sql')).sort();
    for (const file of files) {
      for (const sql of (await readFile('migrations/' + file, 'utf8')).match(/\s*CREATE TRIGGER[\s\S]*?\nEND;|(?!\s*CREATE TRIGGER)[^;]+;/g) ?? [])
        await db.prepare(sql).run();
    }
    const env: Env = { ...base, DB: db };
    const api = (path: string, jwt = token(), method = 'GET', body?: unknown) => call(path, env,
      { method, headers: { origin, authorization: 'Bearer ' + jwt, 'content-type': 'application/json' },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    assert.equal((await call('/api/organizations', env)).status, 401);
    for (const jwt of [token('user_owner', { aud: 'http://127.0.0.1:8788' }),
      token('user_owner', { azp: 'http://127.0.0.1:5173' }), token('user_owner', { iss: 'https://evil.test' }),
      token('user_owner', { exp: 1 }), token('user_owner') + 'tamper'])
      assert.equal((await api('/api/organizations', jwt)).status, 401);
    assert.equal((await api('/api/organizations', token('user_outsider'))).status, 403);
    assert.equal(await db.prepare("SELECT id FROM users WHERE id='user_outsider'").first(), null);
    const created = await api('/api/organizations', token(), 'POST', { name: 'Staging studio' });
    assert.equal(created.status, 201);
    const org = (await created.json() as { organization: { id: string } }).organization.id;
    const other = await api('/api/organizations', token('user_other'), 'POST', { name: 'Other studio' });
    const otherOrg = (await other.json() as { organization: { id: string } }).organization.id;
    await new Store(db, { subject: 'user_member', tokenId: 'synthetic-test' }).registerSelf();
    await new Store(db, { subject: 'user_owner', tokenId: 'synthetic-test' }).setMember(org, 'user_member', 'member');
    assert.equal((await api('/api/organizations/' + org + '/drafts', token(), 'POST', { title: 'Kept', body: 'Draft' })).status, 201);
    assert.equal((await api('/api/organizations/' + org + '/drafts', token('user_member'), 'POST', { title: 'Denied', body: 'Draft' })).status, 404);
    assert.equal((await api('/api/organizations/' + otherOrg + '/drafts')).status, 404);
    const ready = await api('/api/organizations/' + org + '/instagram');
    assert.equal(ready.status, 200);
    assert.equal((await ready.json() as { liveOAuthEnabled: boolean }).liveOAuthEnabled, false);
    assert.equal((await api('/api/organizations/' + org + '/instagram/start', token(), 'POST', { consent: 'profile-v1' })).status, 503);
    const client = new Client({ name: 'staging-synthetic', version: '1.0.0' });
    try {
      await client.connect(new StreamableHTTPClientTransport(new URL(origin + '/mcp'), {
        requestInit: { headers: { authorization: 'Bearer ' + token() } },
        fetch: (input, init) => worker.fetch(new Request(input, init), env) }));
      assert.equal((await client.callTool({ name: 'connections_list', arguments: { organizationId: org } })).isError, undefined);
      assert.equal((await client.callTool({ name: 'connections_list', arguments: { organizationId: otherOrg } })).isError, true);
      // Live membership revocation still applies with a previously issued staging token.
      await db.prepare("UPDATE organization_memberships SET status='removed' WHERE organization_id=? AND user_id=?").bind(org, 'user_member').run();
      assert.equal((await api('/api/organizations/' + org + '/drafts', token('user_member'))).status, 404);
    } finally { await client.close(); }
  } finally { await mf.dispose(); }
});

test('callback verification uses an explicit signing secret, stays available with OAuth disabled and never guesses IDs', async () => {
  const config = { INSTAGRAM_CALLBACKS_ENABLED: 'true', INSTAGRAM_CALLBACK_APP_SECRET: 'synthetic-callback-secret',
    INSTAGRAM_CALLBACK_ID_MODE: 'observe', INSTAGRAM_REDIRECT_URI: origin + '/oauth/instagram/callback' };
  assert.equal(await loadInstagramProviderSetup({}), null);
  assert.equal(await loadInstagramProviderSetup({ ...config, INSTAGRAM_CALLBACK_APP_SECRET: '',
    INSTAGRAM_APP_SECRET: 'synthetic-oauth-secret' }), null);
  assert.equal(await loadInstagramProviderSetup({ ...config, INSTAGRAM_CALLBACK_ID_MODE: 'guess' }), null);
  assert.equal((await loadInstagramProviderSetup(config))?.idsVerified, false);
  assert.equal((await loadInstagramProviderSetup({ ...config, INSTAGRAM_CALLBACK_ID_MODE: 'verified-exchange-id' }))?.idsVerified, true);
  const response = await call('/oauth/instagram/deauthorize', { ...base, ...config, INSTAGRAM_OAUTH_ENABLED: 'false' },
    { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'signed_request=synthetic' });
  // Route is handled independently of OAuth, but missing D1 fails closed rather than falling into the SPA.
  assert.equal(response.status, 503);
});

test('staging manifest keeps resources isolated, worker-first assets and OAuth disabled', async () => {
  const config = JSON.parse(await readFile('infra/cloudflare/wrangler.staging.json', 'utf8'));
  assert.equal(config.workers_dev, false); assert.equal(config.preview_urls, false);
  assert.equal(config.observability.enabled, false); assert.equal(config.assets.run_worker_first, true);
  assert.equal(config.vars.APP_ENV, 'staging'); assert.equal(config.vars.INSTAGRAM_OAUTH_ENABLED, 'false');
  assert.equal(config.vars.INSTAGRAM_CALLBACKS_ENABLED, 'false'); assert.equal(config.vars.INSTAGRAM_CALLBACK_ID_MODE, 'observe');
  assert.equal(config.routes, undefined); assert.equal(config.account_id, undefined);
  assert.equal(config.d1_databases[0].database_name, 'webc-agent-staging');
  assert.equal(config.d1_databases[0].migrations_dir, '../../migrations');
  assert.match(config.vars.APP_ORIGIN, /\.invalid$/);
});

test('same-origin staging synthetic connect, read-only profile, callback observation and OAuth-off deletion', async () => {
  const mf = new Miniflare(convertV4MiniflareOptions({ script: 'export default {}', modules: true,
    d1Databases: { DB: 'staging-oauth-' + crypto.randomUUID() } }));
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async (input, init) => {
    calls++;
    const url = new URL(String(input));
    if (url.href === 'https://api.instagram.com/oauth/access_token') {
      assert.equal((init!.body as FormData).get('client_secret'), 'synthetic-instagram-oauth-secret');
      return Response.json({ data: [{ user_id: '111', permissions: 'instagram_business_basic', access_token: 'synthetic-short' }] });
    }
    if (url.origin + url.pathname === 'https://graph.instagram.com/access_token') {
      assert.equal(url.searchParams.get('client_secret'), 'synthetic-instagram-oauth-secret');
      return Response.json({ access_token: 'synthetic-long', token_type: 'bearer', expires_in: 5183944 });
    }
    if (url.origin + url.pathname === 'https://graph.instagram.com/v25.0/me')
      return Response.json({ user_id: '999', username: 'synthetic.studio' });
    throw new Error('Unexpected provider endpoint');
  };
  try {
    const db = await mf.getD1Database('DB');
    for (const file of (await readdir('migrations')).filter(f => f.endsWith('.sql')).sort())
      for (const sql of (await readFile('migrations/' + file, 'utf8')).match(/\s*CREATE TRIGGER[\s\S]*?\nEND;|(?!\s*CREATE TRIGGER)[^;]+;/g) ?? [])
        await db.prepare(sql).run();
    const env: Env = { ...base, DB: db, INSTAGRAM_OAUTH_ENABLED: 'true', INSTAGRAM_APP_ID: '123456',
      INSTAGRAM_APP_SECRET: 'synthetic-instagram-oauth-secret', INSTAGRAM_REDIRECT_URI: origin + '/oauth/instagram/callback',
      INSTAGRAM_CREDENTIAL_KEY: Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64'),
      INSTAGRAM_CREDENTIAL_KEY_ID: 'synthetic-v1', INSTAGRAM_CALLBACKS_ENABLED: 'true',
      INSTAGRAM_CALLBACK_APP_SECRET: 'synthetic-distinct-callback-secret', INSTAGRAM_CALLBACK_ID_MODE: 'observe' };
    const post = (path: string, data: unknown, cookie = '') => call(path, env, { method: 'POST',
      headers: { origin, authorization: 'Bearer ' + token(), 'content-type': 'application/json', cookie }, body: JSON.stringify(data) });
    const created = await post('/api/organizations', { name: 'Canary' });
    const org = (await created.json() as { organization: { id: string } }).organization.id;
    const api = '/api/organizations/' + org + '/instagram';
    const start = await post(api + '/start', { consent: 'profile-v1' });
    assert.equal(start.status, 201);
    const authorization = new URL((await start.json() as { authorizationUrl: string }).authorizationUrl);
    assert.equal(authorization.searchParams.get('scope'), 'instagram_business_basic');
    const state = authorization.searchParams.get('state')!;
    const browserCookie = start.headers.getSetCookie()[0]!.split(';')[0]!;
    const returned = await call('/oauth/instagram/callback?state=' + state + '&code=synthetic-code', env,
      { headers: { cookie: browserCookie } });
    assert.equal(returned.status, 303); assert.equal(returned.headers.get('location'), '/?instagram=return');
    assert.equal(calls, 0);
    const resultCookie = returned.headers.getSetCookie()[0]!.split(';')[0]!;
    const complete = await post(api + '/callback', { state }, browserCookie + '; ' + resultCookie);
    assert.equal(complete.status, 201);
    const list = await call(api + '/connections', env, { headers: { authorization: 'Bearer ' + token() } });
    const id = (await list.json() as { connections: { id: string }[] }).connections[0]!.id;
    assert.equal((await post(api + '/connections/' + id + '/profile', {})).status, 200);
    assert.equal(calls, 3);
    assert.notEqual((await post(api + '/callback', { state }, browserCookie + '; ' + resultCookie)).status, 201);
    assert.equal(calls, 3);
    const encoded = Buffer.from(JSON.stringify({ algorithm: 'HMAC-SHA256', user_id: '111', issued_at: Math.floor(Date.now()/1000) })).toString('base64url');
    const signed = createHmac('sha256', env.INSTAGRAM_CALLBACK_APP_SECRET!).update(encoded).digest('base64url') + '.' + encoded;
    const callback = (runtime: Env) => call('/oauth/instagram/data-deletion', runtime, { method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'signed_request=' + encodeURIComponent(signed) });
    assert.equal((await callback(env)).status, 503);
    assert.equal((await db.prepare('SELECT matched FROM instagram_callback_checks').first<{ matched: number }>())?.matched, 1);
    assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM instagram_credentials').first<{ n: number }>())?.n, 1);
    // A distinct /me ID does not affect matching. Proven callbacks can still delete after disabling new OAuth.
    const stopped = { ...env, INSTAGRAM_OAUTH_ENABLED: 'false', INSTAGRAM_CALLBACK_ID_MODE: 'verified-exchange-id' };
    const deleted = await callback(stopped); assert.equal(deleted.status, 200);
    const receipt = await deleted.json() as { url: string; confirmation_code: string };
    assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM instagram_credentials').first<{ n: number }>())?.n, 0);
    assert.equal((await worker.fetch(new Request(receipt.url), stopped)).status, 200);
    assert.deepEqual(await (await callback(stopped)).json(), receipt);
    assert.equal(calls, 3);
    assert.equal((await call('/health', { ...env, INSTAGRAM_REDIRECT_URI: 'https://other.example.test/callback' })).status, 503);
  } finally { globalThis.fetch = originalFetch; await mf.dispose(); }
});
