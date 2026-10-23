import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createSign, generateKeyPairSync } from 'node:crypto';
import { convertV4MiniflareOptions, Miniflare } from 'miniflare';
import { Store } from '@aiwebc/data';
import { CredentialCipher, createInstagramBrowserProof, newOAuthState, readInstagramCallbackResult,
  sealInstagramCallbackResult, clearInstagramCallbackResultCookie } from '@aiwebc/security';
import worker from '../apps/mcp-server/src/index.ts';
import { loadInstagramSetup } from '../apps/mcp-server/src/instagram-config.ts';

const appOrigin = 'https://webc.example.test';
const redirect = appOrigin + '/oauth/instagram/callback';
const appSecret = 'synthetic-app-secret-0001';
const providerToken = 'synthetic-provider-credential-xyz';
const key = () => Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64');
const enabledEnv = (extra: Record<string, string> = {}) => ({ INSTAGRAM_OAUTH_ENABLED: 'true', INSTAGRAM_APP_ID: '123456',
  INSTAGRAM_APP_SECRET: appSecret, INSTAGRAM_REDIRECT_URI: redirect, INSTAGRAM_CREDENTIAL_KEY: key(),
  INSTAGRAM_CREDENTIAL_KEY_ID: 'test-v1', ...extra });

test('sealed callback result binds state, browser nonce and key; expiry and tampering fail closed', async () => {
  const cipher = await CredentialCipher.create(crypto.getRandomValues(new Uint8Array(32)), 'v1');
  const state = newOAuthState();
  const proof = createInstagramBrowserProof(state);
  const proofCookie = proof.setCookie.split(';')[0]!;
  const now = 5_000_000;
  const setCookie = await sealInstagramCallbackResult(cipher, { state, code: 'synthetic-code' }, proof.nonce, now);
  assert.match(setCookie, /^__Host-webc-igcb-[\w-]{43}=v1\.v1\.[\w-]+\.[\w-]+; Max-Age=120; Path=\/; Secure; HttpOnly; SameSite=Strict$/);
  assert.doesNotMatch(setCookie, /synthetic-code/);
  const resultCookie = setCookie.split(';')[0]!;
  const header = proofCookie + '; ' + resultCookie;
  assert.deepEqual(await readInstagramCallbackResult(cipher, header, state, now + 1000), { state, code: 'synthetic-code' });
  await assert.rejects(readInstagramCallbackResult(cipher, header, state, now + 120_000));
  await assert.rejects(readInstagramCallbackResult(cipher, resultCookie, state, now));
  const otherProof = createInstagramBrowserProof(state).setCookie.split(';')[0]!;
  await assert.rejects(readInstagramCallbackResult(cipher, otherProof + '; ' + resultCookie, state, now));
  const otherState = newOAuthState();
  const moved = resultCookie.replace(state, otherState);
  await assert.rejects(readInstagramCallbackResult(cipher,
    proofCookie.replace(state, otherState) + '; ' + moved, otherState, now));
  const tampered = resultCookie.slice(0, -2) + (resultCookie.endsWith('AA') ? 'BB' : 'AA');
  await assert.rejects(readInstagramCallbackResult(cipher, proofCookie + '; ' + tampered, state, now));
  await assert.rejects(readInstagramCallbackResult(cipher, header + '; ' + resultCookie, state, now));
  const otherKey = await CredentialCipher.create(crypto.getRandomValues(new Uint8Array(32)), 'v1');
  await assert.rejects(readInstagramCallbackResult(otherKey, header, state, now));
  const denied = (await sealInstagramCallbackResult(cipher, { state, denied: true }, proof.nonce, now)).split(';')[0]!;
  assert.deepEqual(await readInstagramCallbackResult(cipher, proofCookie + '; ' + denied, state, now), { state, denied: true });
  await assert.rejects(sealInstagramCallbackResult(cipher, { state, code: 'x'.repeat(4000) }, proof.nonce, now));
  assert.match(clearInstagramCallbackResultCookie(state), /=; Max-Age=0; Path=\/; Secure; HttpOnly; SameSite=Strict$/);
});

test('Instagram config is disabled by default and fails closed when incomplete or unsafe', async () => {
  assert.equal((await loadInstagramSetup({})).status, 'disabled');
  assert.equal((await loadInstagramSetup({ ...enabledEnv(), INSTAGRAM_OAUTH_ENABLED: '1' })).status, 'disabled');
  assert.equal((await loadInstagramSetup(enabledEnv())).status, 'ready');
  for (const extra of [{ INSTAGRAM_APP_SECRET: '' }, { INSTAGRAM_APP_SECRET: 'short' }, { INSTAGRAM_APP_ID: 'abc' },
    { INSTAGRAM_REDIRECT_URI: 'http://webc.example.test/cb' }, { INSTAGRAM_REDIRECT_URI: appOrigin + '/api/cb' },
    { INSTAGRAM_REDIRECT_URI: appOrigin + '/mcp' }, { INSTAGRAM_REDIRECT_URI: appOrigin + '/' },
    { INSTAGRAM_REDIRECT_URI: appOrigin + ':8443/cb' }, { INSTAGRAM_REDIRECT_URI: redirect + '?x=1' },
    { INSTAGRAM_CREDENTIAL_KEY: 'c2hvcnQ=' }, { INSTAGRAM_CREDENTIAL_KEY_ID: 'bad id' }, { INSTAGRAM_CREDENTIAL_KEY_ID: '' }])
    assert.equal((await loadInstagramSetup(enabledEnv(extra))).status, 'misconfigured', JSON.stringify(extra));
});

function encode(value: unknown): string { return Buffer.from(JSON.stringify(value)).toString('base64url'); }
function signed(subject: string, privateKey: string, azp = appOrigin): string {
  const now = Math.floor(Date.now() / 1000);
  const input = encode({ alg: 'RS256', typ: 'JWT' }) + '.' + encode({ iss: 'https://webc-test.clerk.accounts.dev',
    aud: appOrigin, azp, sub: subject, jti: 'jti_' + subject, iat: now, nbf: now - 1, exp: now + 60, sts: 'active' });
  const signer = createSign('RSA-SHA256');
  signer.update(input);
  signer.end();
  return input + '.' + signer.sign(privateKey, 'base64url');
}

test('HTTPS callback controller completes only through authenticated, browser-bound, single-use flow', async () => {
  const mf = new Miniflare(convertV4MiniflareOptions({ script: 'export default {}', modules: true,
    d1Databases: { DB: 'instagram-routes-' + crypto.randomUUID() } }));
  const originalFetch = globalThis.fetch;
  const providerCalls: string[] = [];
  const longLivedToken = 'synthetic-long-lived-credential-xyz';
  const refreshedToken = 'synthetic-refreshed-credential-abc';
  let rejectCodeExchange = false;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    providerCalls.push(url.origin + url.pathname);
    if (url.href === 'https://api.instagram.com/oauth/access_token') {
      assert.equal(init?.method, 'POST');
      assert.ok(init?.body instanceof FormData);
      assert.match(new Request(url, init).headers.get('content-type') ?? '', /^multipart\/form-data; boundary=/);
      if (rejectCodeExchange) return Response.json({ error_type: 'OAuthException', code: 400,
        error_message: 'synthetic-private-provider-error' }, { status: 400 });
      return Response.json({ data: [{ access_token: providerToken, user_id: '12345', permissions: 'instagram_business_basic' }] });
    }
    if (url.origin + url.pathname === 'https://graph.instagram.com/access_token' &&
      url.searchParams.get('grant_type') === 'ig_exchange_token' && url.searchParams.get('client_secret') === appSecret &&
      url.searchParams.get('access_token') === providerToken)
      return Response.json({ access_token: longLivedToken, token_type: 'bearer', expires_in: 5183944 });
    if (url.origin + url.pathname === 'https://graph.instagram.com/v25.0/me' &&
      url.searchParams.get('fields') === 'user_id,username')
      return Response.json({ user_id: '12345', username: 'synthetic.studio' });
    if (url.origin + url.pathname === 'https://graph.instagram.com/refresh_access_token' &&
      url.searchParams.get('grant_type') === 'ig_refresh_token')
      return Response.json({ access_token: refreshedToken, token_type: 'bearer', expires_in: 5183944 });
    throw new Error('No network allowed');
  }) as typeof fetch;
  try {
    const db = await mf.getD1Database('DB');
    for (const file of ['0001_identity_tenancy.sql', '0002_instagram_foundation.sql', '0003_instagram_browser_binding.sql',
      '0004_instagram_token_lifecycle.sql', '0005_instagram_provider_callbacks.sql']) {
      const sql = await readFile('migrations/' + file, 'utf8');
      for (const statement of sql.match(/\s*CREATE TRIGGER[\s\S]*?\nEND;|(?!\s*CREATE TRIGGER)[^;]+;/g) ?? [])
        await db.prepare(statement).run();
    }
    const id = (subject: string) => ({ subject, tokenId: 'jti_' + subject });
    for (const subject of ['user_owner', 'user_admin', 'user_member', 'user_other'])
      await new Store(db, id(subject)).registerSelf();
    const owner = new Store(db, id('user_owner'));
    const org = (await owner.createOrganization('Studio')).id;
    await owner.setMember(org, 'user_admin', 'admin');
    await owner.setMember(org, 'user_member', 'member');
    await new Store(db, id('user_other')).createOrganization('Other');

    const keys = generateKeyPairSync('rsa', { modulusLength: 2048,
      publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } });
    const base = { APP_ENV: 'local', CLERK_JWT_KEY: keys.publicKey, CLERK_ISSUER: 'https://webc-test.clerk.accounts.dev',
      CLERK_AUDIENCE: appOrigin, DB: db };
    const env = { ...base, ...enabledEnv() };
    const token = (subject: string) => signed(subject, keys.privateKey);
    const seen: string[] = [];
    const call = async (origin: string, path: string, init: { subject?: string; method?: string; body?: unknown;
      cookie?: string } = {}, useEnv: object = env) => {
      const headers = new Headers();
      if (init.subject) headers.set('authorization', 'Bearer ' + token(init.subject));
      const hasBody = init.body !== undefined || (init.method && init.method !== 'GET');
      if (hasBody) headers.set('content-type', 'application/json');
      if (init.cookie) headers.set('cookie', init.cookie);
      const response = await worker.fetch(new Request(origin + path, { method: init.method ?? 'GET', headers,
        ...(hasBody ? { body: JSON.stringify(init.body ?? {}) } : {}) }), useEnv);
      const text = await response.clone().text();
      seen.push(text, [...response.headers].map(([k, v]) => k + ':' + v).join('\n'));
      return response;
    };
    const api = '/api/organizations/' + org + '/instagram';
    const start = async (subject = 'user_owner') => {
      const response = await call(appOrigin, api + '/start', { subject, method: 'POST', body: { consent: 'profile-v1' } });
      assert.equal(response.status, 201);
      const body = await response.json() as Record<string, string>;
      assert.deepEqual(Object.keys(body), ['authorizationUrl']);
      const state = new URL(body.authorizationUrl!).searchParams.get('state')!;
      const proof = response.headers.getSetCookie().find(c => c.startsWith('__Host-webc-instagram-' + state + '='))!;
      assert.ok(proof);
      return { state, proof: proof.split(';')[0]! };
    };
    const callback = async (query: string, cookie?: string) => {
      const response = await call(appOrigin, '/oauth/instagram/callback?' + query + '#_', cookie ? { cookie } : {});
      const result = response.headers.getSetCookie().find(c => c.startsWith('__Host-webc-igcb-'));
      return { response, result: result?.split(';')[0] };
    };

    // Disabled or misconfigured: HTTPS origin is not served and connect routes stay 503.
    const disabled = { ...base, CLERK_AUDIENCE: 'http://127.0.0.1:8788' };
    assert.equal((await call(appOrigin, '/oauth/instagram/callback?state=x', {}, disabled)).status, 403);
    assert.equal((await call(appOrigin, '/health', {}, disabled)).status, 403);
    const misconfigured = { ...env, INSTAGRAM_APP_SECRET: '' };
    assert.equal((await call(appOrigin, api, { subject: 'user_owner' }, misconfigured)).status, 403);

    // Ready: readiness is reported; members and loopback-origin starts are refused.
    const readiness = await call(appOrigin, api, { subject: 'user_owner' });
    assert.deepEqual((await readiness.json() as Record<string, unknown>).liveOAuthEnabled, true);
    assert.equal((await call(appOrigin, api + '/start', { subject: 'user_member', method: 'POST', body: { consent: 'profile-v1' } })).status, 404);
    assert.equal((await call(appOrigin, api + '/start', { subject: 'user_other', method: 'POST', body: { consent: 'profile-v1' } })).status, 404);
    assert.equal((await call(appOrigin, api + '/start', { subject: 'user_owner', method: 'POST', body: { consent: 'profile-v1', extra: 1 } })).status, 400);
    assert.equal((await call(appOrigin, api + '/start', { subject: 'user_owner', method: 'POST', body: { consent: 'all' } })).status, 400);
    assert.equal((await call(appOrigin, api + '/start', { method: 'POST', body: { consent: 'profile-v1' } })).status, 401);
    assert.equal((await call(appOrigin, api + '/profile', { subject: 'user_owner', method: 'POST', body: {} })).status, 503);

    // Callback without the initiating browser's proof sets nothing and reveals nothing.
    const first = await start();
    const anonymous = await callback('code=synthetic-code&state=' + first.state);
    assert.equal(anonymous.response.status, 303);
    assert.equal(anonymous.response.headers.get('location'), '/?instagram=failed');
    assert.equal(anonymous.result, undefined);
    const mixed = await callback('code=c&error=access_denied&state=' + first.state, first.proof);
    assert.equal(mixed.response.headers.get('location'), '/?instagram=failed');

    const good = await callback('code=synthetic-code&state=' + first.state, first.proof);
    assert.equal(good.response.status, 303);
    assert.equal(good.response.headers.get('location'), '/?instagram=return');
    assert.equal(good.response.headers.get('referrer-policy'), 'no-referrer');
    assert.equal(good.response.headers.get('cache-control'), 'no-store');
    assert.ok(good.result && !good.result.includes('synthetic-code'));
    const jar = first.proof + '; ' + good.result;

    // Wrong user/tenant, missing or tampered cookies: rejected without consuming the attempt.
    const complete = (subject: string, cookie: string | undefined, state = first.state, path = api) =>
      call(appOrigin, path + '/callback', { subject, method: 'POST', body: { state }, ...(cookie ? { cookie } : {}) });
    assert.equal((await complete('user_admin', jar)).status, 400);
    assert.equal((await complete('user_other', jar)).status, 404);
    const noResult = await complete('user_owner', first.proof);
    assert.equal(noResult.status, 400);
    assert.ok(noResult.headers.getSetCookie().some(c => c.startsWith('__Host-webc-instagram-' + first.state + '=; Max-Age=0')));
    assert.ok(noResult.headers.getSetCookie().some(c => c.startsWith('__Host-webc-igcb-' + first.state + '=; Max-Age=0')));
    assert.equal((await complete('user_owner', first.proof + '; ' + good.result!.slice(0, -3) + 'AAA')).status, 400);
    assert.equal((await call(appOrigin, api + '/callback', { subject: 'user_owner', method: 'POST',
      body: { state: first.state, code: 'injected' }, cookie: jar })).status, 400);
    assert.equal(providerCalls.length, 0);

    const success = await complete('user_owner', jar);
    assert.equal(success.status, 201);
    const connection = (await success.json() as { connection: { id: string; status: string } }).connection;
    assert.deepEqual(Object.keys(connection).sort(), ['id', 'status']);
    assert.equal(connection.status, 'connected');
    assert.deepEqual(providerCalls, ['https://api.instagram.com/oauth/access_token', 'https://graph.instagram.com/access_token']);
    const stored = await db.prepare('SELECT token_kind,ciphertext,expires_at,issued_at FROM instagram_credentials')
      .first<{ token_kind: string; ciphertext: string; expires_at: number; issued_at: number }>();
    assert.equal(stored?.token_kind, 'long');
    assert.ok(stored!.expires_at - stored!.issued_at > 59 * 86_400_000);
    assert.ok(!stored!.ciphertext.includes(longLivedToken) && !stored!.ciphertext.includes(providerToken));
    assert.equal((await complete('user_owner', jar)).status, 400);
    assert.equal(providerCalls.length, 2);

    // M2-05 Routes: Connections listing, Status, Refresh, Profile and Disconnect
    // 1. Connection listing
    assert.equal((await call(appOrigin, api + '/connections', { subject: 'user_member' })).status, 404);
    assert.equal((await call(appOrigin, api + '/connections', { subject: 'user_other' })).status, 404);
    const listRes = await call(appOrigin, api + '/connections', { subject: 'user_owner' });
    assert.equal(listRes.status, 200);
    const listData = await listRes.json() as { connections: Array<{ id: string; kind: string; expired: boolean }> };
    assert.equal(listData.connections.length, 1);
    assert.equal(listData.connections[0]!.id, connection.id);
    assert.equal(listData.connections[0]!.kind, 'long');
    assert.equal(listData.connections[0]!.expired, false);

    // 2. Status
    assert.equal((await call(appOrigin, api + '/connections/' + connection.id + '/status', { subject: 'user_member' })).status, 404);
    assert.equal((await call(appOrigin, api + '/connections/' + connection.id + '/status', { subject: 'user_other' })).status, 404);
    assert.equal((await call(appOrigin, api + '/connections/nonexistent/status', { subject: 'user_owner' })).status, 404);
    const statusRes = await call(appOrigin, api + '/connections/' + connection.id + '/status', { subject: 'user_admin' });
    assert.equal(statusRes.status, 200);
    const statusData = await statusRes.json() as { connection: { id: string; kind: string; expired: boolean } };
    assert.equal(statusData.connection.id, connection.id);
    assert.equal(statusData.connection.kind, 'long');
    assert.equal((await call(appOrigin, api + '/connections/' + connection.id, { subject: 'user_admin' })).status, 200);

    // 3. Refresh (fails 409 because issued < 24h ago; succeeds once >= 24h)
    assert.equal((await call(appOrigin, api + '/connections/' + connection.id + '/refresh', { subject: 'user_member', method: 'POST' })).status, 404);
    const freshRefresh = await call(appOrigin, api + '/connections/' + connection.id + '/refresh', { subject: 'user_owner', method: 'POST' });
    assert.equal(freshRefresh.status, 409); // Credential refresh unavailable (< 24h)

    // Age the token in D1 to make it eligible for refresh (issued 25h ago)
    const twentyFiveHoursAgo = Date.now() - 25 * 3600_000;
    await db.prepare('UPDATE instagram_credentials SET issued_at=? WHERE id=?').bind(twentyFiveHoursAgo, connection.id).run();
    const eligibleRefresh = await call(appOrigin, api + '/connections/' + connection.id + '/refresh', { subject: 'user_admin', method: 'POST' });
    assert.equal(eligibleRefresh.status, 200);
    const refreshedData = await eligibleRefresh.json() as { refreshed: boolean; connection: { id: string; expiresAt: number } };
    assert.equal(refreshedData.refreshed, true);
    assert.equal(refreshedData.connection.id, connection.id);
    assert.ok(providerCalls.includes('https://graph.instagram.com/refresh_access_token'));

    // 4. Profile
    assert.equal((await call(appOrigin, api + '/connections/' + connection.id + '/profile', { subject: 'user_member', method: 'POST' })).status, 404);
    assert.equal((await call(appOrigin, api + '/connections/' + connection.id + '/profile', { subject: 'user_other', method: 'POST' })).status, 404);
    // Post-H019 regression: the browser's original bodyless profile POST is rejected before any provider call;
    // the fixed request (application/json with `{}`) succeeds.
    const providerCallsBefore = providerCalls.length;
    const bodyless = await worker.fetch(new Request(appOrigin + api + '/connections/' + connection.id + '/profile',
      { method: 'POST', headers: { authorization: 'Bearer ' + token('user_owner') } }), env);
    assert.equal(bodyless.status, 415);
    assert.deepEqual(await bodyless.json(), { error: 'JSON required' });
    assert.equal(providerCalls.length, providerCallsBefore);
    const browserShaped = await worker.fetch(new Request(appOrigin + api + '/connections/' + connection.id + '/profile',
      { method: 'POST', headers: { authorization: 'Bearer ' + token('user_owner'), 'content-type': 'application/json' },
        body: '{}' }), env);
    assert.equal(browserShaped.status, 200);
    const profileRes = await call(appOrigin, api + '/connections/' + connection.id + '/profile', { subject: 'user_owner', method: 'POST' });
    assert.equal(profileRes.status, 200);
    const profileData = await profileRes.json() as { profile: { userId: string; username: string } };
    assert.deepEqual(profileData.profile, { userId: '12345', username: 'synthetic.studio' });
    assert.ok(providerCalls.includes('https://graph.instagram.com/v25.0/me'));

    // 5. Disconnect
    assert.equal((await call(appOrigin, api + '/connections/' + connection.id, { subject: 'user_member', method: 'DELETE' })).status, 404);
    assert.equal((await call(appOrigin, api + '/connections/' + connection.id, { subject: 'user_other', method: 'DELETE' })).status, 404);
    const disconnectRes = await call(appOrigin, api + '/connections/' + connection.id, { subject: 'user_owner', method: 'DELETE' });
    assert.equal(disconnectRes.status, 200);
    assert.deepEqual(await disconnectRes.json(), { disconnected: true });

    // Subsequent access to disconnected connection fails with 404
    assert.equal((await call(appOrigin, api + '/connections/' + connection.id + '/status', { subject: 'user_owner' })).status, 404);
    assert.equal((await call(appOrigin, api + '/connections/' + connection.id + '/profile', { subject: 'user_owner', method: 'POST' })).status, 404);
    const emptyList = await (await call(appOrigin, api + '/connections', { subject: 'user_owner' })).json() as { connections: unknown[] };
    assert.equal(emptyList.connections.length, 0);

    // A provider rejection is stage-labelled in Worker diagnostics without logging error text or OAuth material.
    const failedAttempt = await start();
    const failedCallback = await callback('code=synthetic-code&state=' + failedAttempt.state, failedAttempt.proof);
    const diagnostics: string[] = [];
    const originalConsoleError = console.error;
    console.error = (...values: unknown[]) => { diagnostics.push(values.map(String).join(' ')); };
    rejectCodeExchange = true;
    let failedCompletion: Response;
    try {
      failedCompletion = await complete('user_owner', failedAttempt.proof + '; ' + failedCallback.result, failedAttempt.state);
    } finally {
      rejectCodeExchange = false;
      console.error = originalConsoleError;
    }
    assert.equal(failedCompletion!.status, 502);
    assert.ok(diagnostics.some(message => message.includes('authorization_code_exchange failed: HTTP 400 (OAuthException:400)')));
    assert.ok(diagnostics.some(message => message.includes('completion failed: authorization_code_exchange')));
    assert.ok(diagnostics.every(message => !message.includes('synthetic-private-provider-error')
      && !message.includes('synthetic-code') && !message.includes(providerToken) && !message.includes(longLivedToken)));
    assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM instagram_credentials').first<{ n: number }>())?.n, 0);

    // Denial consumes the attempt and creates no credential.
    const second = await start();
    const deniedCallback = await callback('error=access_denied&error_reason=user_denied&error_description=The+user+denied&state='
      + second.state, second.proof);
    assert.equal(deniedCallback.response.headers.get('location'), '/?instagram=return');
    const denied = await complete('user_owner', second.proof + '; ' + deniedCallback.result, second.state);
    assert.equal(denied.status, 400);
    assert.match(await denied.text(), /cancelled/);
    assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM instagram_credentials').first<{ n: number }>())?.n, 0);

    // Loopback origin cannot complete: __Host- cookies only exist on the configured HTTPS origin.
    const third = await start();
    const loopbackToken = signed('user_owner', keys.privateKey, 'http://127.0.0.1:5173');
    const loopback = await worker.fetch(new Request('http://127.0.0.1:8788' + api + '/start', { method: 'POST',
      headers: { authorization: 'Bearer ' + loopbackToken, 'content-type': 'application/json' },
      body: JSON.stringify({ consent: 'profile-v1' }) }), { ...env, CLERK_AUDIENCE: appOrigin });
    assert.equal(loopback.status, 409);
    assert.ok(third.state);

    const leaked = seen.join('\n');
    for (const secret of [appSecret, providerToken, longLivedToken, refreshedToken, 'synthetic-code', env.INSTAGRAM_CREDENTIAL_KEY])
      assert.ok(!leaked.includes(secret), 'response leaked a secret');
  } finally {
    globalThis.fetch = originalFetch;
    await mf.dispose();
  }
});
