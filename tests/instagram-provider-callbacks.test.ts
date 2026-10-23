import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHmac } from 'node:crypto';
import { convertV4MiniflareOptions, Miniflare } from 'miniflare';
import { Store, InstagramStore, InstagramProviderStore } from '@aiwebc/data';
import { CredentialCipher, hashInstagramUserId, importMetaSignedRequestKey, verifyMetaSignedRequest } from '@aiwebc/security';
import { MetaInstagramAdapter, type InstagramReadAdapter } from '@aiwebc/integrations';
import worker from '../apps/mcp-server/src/index.ts';
import { loadInstagramSetup } from '../apps/mcp-server/src/instagram-config.ts';
import { InstagramService } from '../apps/mcp-server/src/instagram-service.ts';

const appOrigin = 'https://webc.example.test';
const redirect = appOrigin + '/oauth/instagram/callback';
const appSecret = 'synthetic-meta-app-secret-0042';
const DEAUTH = '/oauth/instagram/deauthorize';
const DELETION = '/oauth/instagram/data-deletion';
const STATUS = '/oauth/instagram/deletion-status';
const identity = (subject: string) => ({ subject, tokenId: 'synthetic-session-id' });
const key = () => Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64');
const enabledEnv = () => ({ INSTAGRAM_OAUTH_ENABLED: 'true', INSTAGRAM_APP_ID: '123456', INSTAGRAM_APP_SECRET: appSecret,
  INSTAGRAM_CALLBACKS_ENABLED: 'true', INSTAGRAM_CALLBACK_APP_SECRET: appSecret,
  INSTAGRAM_CALLBACK_ID_MODE: 'verified-exchange-id',
  INSTAGRAM_REDIRECT_URI: redirect, INSTAGRAM_CREDENTIAL_KEY: key(), INSTAGRAM_CREDENTIAL_KEY_ID: 'test-v1' });
const nowSeconds = () => Math.floor(Date.now() / 1000);

/** Synthetic Meta signed_request: HMAC-SHA256 over the base64url payload, as documented by Meta. */
function signedRequest(payload: unknown, secret = appSecret, raw?: string): string {
  const encoded = raw ?? Buffer.from(JSON.stringify(payload)).toString('base64url');
  return createHmac('sha256', secret).update(encoded).digest('base64url') + '.' + encoded;
}
const payload = (userId: unknown = '111', extra: Record<string, unknown> = {}) =>
  ({ algorithm: 'HMAC-SHA256', expires: 0, issued_at: nowSeconds(), user_id: userId, ...extra });
const form = (value: string) => 'signed_request=' + encodeURIComponent(value);

test('Meta signed_request verifier checks HMAC before parsing and enforces strict payload rules', async () => {
  const verifyKey = await importMetaSignedRequestKey(appSecret);
  assert.equal(verifyKey.extractable, false);
  assert.deepEqual(verifyKey.usages, ['verify']);
  const now = Date.now();
  const ok = await verifyMetaSignedRequest(form(signedRequest(payload())), verifyKey, now);
  assert.equal(ok.userId, '111');
  assert.match(ok.requestHash, /^[0-9a-f]{64}$/);
  // Base64 padding is tolerated; the request identity is padding-independent.
  let fixed = payload('111', { pad: '' });
  for (const pad of ['a', 'ab', 'abc']) if (Buffer.from(JSON.stringify(fixed)).toString('base64url').length % 4 === 0)
    fixed = payload('111', { pad });
  const encoded = Buffer.from(JSON.stringify(fixed)).toString('base64url');
  assert.ok(encoded.length % 4 !== 0);
  const unpadded = await verifyMetaSignedRequest(form(signedRequest(fixed)), verifyKey, now);
  const padded = await verifyMetaSignedRequest(form(signedRequest(null, appSecret,
    encoded + '='.repeat((4 - encoded.length % 4) % 4))), verifyKey, now);
  assert.equal(padded.requestHash, unpadded.requestHash);

  const good = signedRequest(payload());
  const [sig, body] = good.split('.') as [string, string];
  const tamperedPayload = Buffer.from(JSON.stringify(payload('222'))).toString('base64url');
  const rejects: [string, string][] = [
    ['wrong secret', form(signedRequest(payload(), 'another-synthetic-secret'))],
    ['tampered payload', form(sig + '.' + tamperedPayload)],
    ['tampered signature', form((sig[0] === 'A' ? 'B' : 'A') + sig.slice(1) + '.' + body)],
    ['short signature', form(sig.slice(0, 20) + '.' + body)],
    ['three parts', form(good + '.x')],
    ['one part', form(body)],
    ['bad charset', form(sig + '.' + body + '!')],
    ['duplicate field', form(good) + '&' + form(good)],
    ['other field name', 'signedrequest=' + encodeURIComponent(good)],
    ['empty', ''],
    ['oversize', form(signedRequest(payload('111', { pad: 'x'.repeat(5000) })))],
    ['algorithm', form(signedRequest(payload('111', { algorithm: 'HMAC-SHA1' })))],
    ['unsafe numeric user', form(signedRequest(payload(null, {}), appSecret,
      Buffer.from(JSON.stringify(payload('111')).replace('"111"', '17841400000000001')).toString('base64url')))],
    ['negative user', form(signedRequest(payload(-1)))],
    ['non-digit user', form(signedRequest(payload('11a')))],
    ['long user', form(signedRequest(payload('1'.repeat(33))))],
    ['missing issued_at', form(signedRequest(payload('111', { issued_at: undefined })))],
    ['string issued_at', form(signedRequest(payload('111', { issued_at: String(nowSeconds()) })))],
    ['stale', form(signedRequest(payload('111', { issued_at: nowSeconds() - 8 * 86400 })))],
    ['future', form(signedRequest(payload('111', { issued_at: nowSeconds() + 600 })))],
    ['array payload', form(signedRequest([payload()]))],
    ['non-JSON payload', form(signedRequest(null, appSecret, Buffer.from('not json').toString('base64url')))]
  ];
  // Compatibility with Meta's reference parser: unsigned extra fields are ignored, exact numeric IDs accepted.
  assert.equal((await verifyMetaSignedRequest(form(good) + '&user_id=999', verifyKey, now)).userId, '111');
  assert.equal((await verifyMetaSignedRequest(form(signedRequest(payload(111))), verifyKey, now)).userId, '111');
  for (const [name, input] of rejects)
    await assert.rejects(verifyMetaSignedRequest(input, verifyKey, now), /Invalid signed request/, name);
  assert.equal(await hashInstagramUserId('111'), await hashInstagramUserId('111'));
  assert.notEqual(await hashInstagramUserId('111'), await hashInstagramUserId('1111'));
  await assert.rejects(hashInstagramUserId('abc'));
});

test('token exchange must return a valid app-scoped user ID or nothing is stored', async () => {
  const exchange = (grant: Record<string, unknown>) => new MetaInstagramAdapter(
    { appId: '123456', appSecret, redirectUri: redirect },
    async () => Response.json({ data: [{ access_token: 'synthetic-short', permissions: 'instagram_business_basic', ...grant }] }))
    .exchange('synthetic-code');
  assert.equal((await exchange({ user_id: '12345' })).userId, '12345');
  assert.equal((await exchange({ user_id: 12345 })).userId, '12345');
  // H019: integer JSON digits are preserved exactly instead of being rounded to a double.
  assert.equal((await exchange({ user_id: 2 ** 60 })).userId, JSON.stringify(2 ** 60));
  for (const user_id of [undefined, '', 'abc', '1'.repeat(33), 1.5, -1, null, ['1']])
    await assert.rejects(exchange({ user_id }), /Invalid authorization response/, JSON.stringify(user_id));
});

test('callback paths cannot be reused as the OAuth redirect path', async () => {
  for (const path of [DEAUTH, DELETION, STATUS])
    assert.equal((await loadInstagramSetup({ ...enabledEnv(), INSTAGRAM_REDIRECT_URI: appOrigin + path })).status, 'misconfigured');
});

test('HMAC-verified Meta callbacks delete only matching connections, audit them, and leak nothing', async () => {
  const mf = new Miniflare(convertV4MiniflareOptions({ script: 'export default {}', modules: true,
    d1Databases: { DB: 'instagram-provider-' + crypto.randomUUID() } }));
  try {
    const db = await mf.getD1Database('DB');
    for (const file of ['0001_identity_tenancy.sql', '0002_instagram_foundation.sql', '0003_instagram_browser_binding.sql',
      '0004_instagram_token_lifecycle.sql', '0005_instagram_provider_callbacks.sql', '0006_instagram_callback_checks.sql']) {
      const sql = await readFile('migrations/' + file, 'utf8');
      for (const statement of sql.match(/\s*CREATE TRIGGER[\s\S]*?\nEND;|(?!\s*CREATE TRIGGER)[^;]+;/g) ?? [])
        await db.prepare(statement).run();
    }
    for (const subject of ['user_owner', 'user_other']) await new Store(db, identity(subject)).registerSelf();
    const org = (await new Store(db, identity('user_owner')).createOrganization('Studio')).id;
    const otherOrg = (await new Store(db, identity('user_other')).createOrganization('Other')).id;
    const cipher = await CredentialCipher.create(crypto.getRandomValues(new Uint8Array(32)), 'test-v1');
    let providerUser = '111';
    const real = new MetaInstagramAdapter({ appId: '123456', appSecret, redirectUri: redirect }, async () => { throw new Error('No network'); });
    const adapter: InstagramReadAdapter = {
      authorizeUrl: state => real.authorizeUrl(state),
      exchange: async () => ({ accessToken: 'synthetic-short', scope: 'instagram_business_basic', userId: providerUser }),
      longLived: async () => ({ accessToken: 'synthetic-long-lived', expiresIn: 5183944 }),
      refresh: async () => { throw new Error('unused'); },
      profile: async () => { throw new Error('unused'); }
    };
    const connect = async (subject: string, organization: string, user: string) => {
      providerUser = user;
      const service = new InstagramService(new InstagramStore(db, identity(subject)), cipher, adapter, redirect);
      const start = await service.begin(organization, 'profile-v1');
      const state = new URL(start.authorizationUrl).searchParams.get('state')!;
      return (await service.complete(organization, { state, code: 'synthetic-code' }, start.headers.get('set-cookie')!.split(';')[0]!)).id;
    };
    const ids = async () => ((await db.prepare('SELECT id FROM instagram_credentials ORDER BY id').all<{ id: string }>()).results ?? []).map(r => r.id).sort();
    const audits = async (action: string) => ((await db.prepare(
      'SELECT organization_id,actor_id,resource_id FROM instagram_audit_events WHERE action=? ORDER BY organization_id')
      .bind(action).all<Record<string, string>>()).results ?? []);

    // The same Instagram account connected by two tenants, plus an unrelated account.
    const a = await connect('user_owner', org, '111');
    const b = await connect('user_other', otherOrg, '111');
    const c = await connect('user_owner', org, '222');
    const stored = await db.prepare('SELECT provider_user_hash,connected_at FROM instagram_credentials WHERE id=?').bind(a)
      .first<{ provider_user_hash: string; connected_at: number }>();
    assert.equal(stored?.provider_user_hash, await hashInstagramUserId('111'));
    assert.ok(stored!.connected_at > Date.now() - 60_000);
    const dump = JSON.stringify((await db.prepare('SELECT * FROM instagram_credentials').all()).results);
    assert.doesNotMatch(dump, /"111"|"222"|synthetic-long-lived/);

    const env = { APP_ENV: 'local', DB: db, ...enabledEnv() };
    const seen: string[] = [];
    const call = async (path: string, init: { method?: string; body?: string; type?: string; origin?: string } = {}, useEnv: object = env) => {
      const headers = new Headers();
      if (init.body !== undefined) headers.set('content-type', init.type ?? 'application/x-www-form-urlencoded');
      const response = await worker.fetch(new Request((init.origin ?? appOrigin) + path, { method: init.method ?? 'POST', headers,
        ...(init.body !== undefined ? { body: init.body } : {}) }), useEnv);
      seen.push(await response.clone().text(), [...response.headers].map(([k, v]) => k + ':' + v).join('\n'));
      return response;
    };
    const expectSecure = (response: Response) => {
      assert.equal(response.headers.get('cache-control'), 'no-store');
      assert.equal(response.headers.get('referrer-policy'), 'no-referrer');
      assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
      assert.match(response.headers.get('content-security-policy') ?? '', /default-src 'none'/);
    };

    // Disabled or misconfigured: the HTTPS origin and these paths are not served at all.
    const valid = form(signedRequest(payload('111')));
    // Observation proves only the explicitly configured signature + exchange-ID match; no purge/claim.
    const snapshot = await ids();
    for (const path of [DEAUTH, DELETION]) {
      assert.equal((await call(path, { body: valid }, { ...env, INSTAGRAM_CALLBACK_ID_MODE: 'observe' })).status, 503);
    }
    const observations = (await db.prepare('SELECT callback_kind,matched FROM instagram_callback_checks ORDER BY callback_kind').all()).results;
    assert.deepEqual(observations, [{ callback_kind: 'data-deletion', matched: 1 }, { callback_kind: 'deauthorize', matched: 1 }]);
    assert.deepEqual(await ids(), snapshot);
    assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM instagram_deletion_requests').first<{ n: number }>())?.n, 0);
    assert.equal((await call(DELETION, { body: form(signedRequest(payload('999'))) },
      { ...env, INSTAGRAM_CALLBACK_ID_MODE: 'observe' })).status, 503);
    assert.equal((await db.prepare("SELECT matched FROM instagram_callback_checks WHERE callback_kind='data-deletion'").first<{ matched: number }>())?.matched, 0);
    // No fallback from callback secret to the valid OAuth secret.
    assert.equal((await call(DEAUTH, { body: valid }, { ...env, INSTAGRAM_CALLBACK_APP_SECRET: 'different-synthetic-secret' })).status, 400);
    assert.equal((await call(DEAUTH, { body: valid }, { APP_ENV: 'local', DB: db })).status, 403);
    assert.equal((await call(DEAUTH, { body: valid }, { ...env, INSTAGRAM_APP_SECRET: '' })).status, 403);
    assert.equal((await call(DEAUTH, { body: valid, origin: 'http://127.0.0.1:8788' })).status, 404);

    // Every invalid request is a generic 400 and deletes nothing.
    const invalid: [string, { method?: string; body?: string; type?: string }][] = [
      ['wrong secret', { body: form(signedRequest(payload('111'), 'another-synthetic-secret')) }],
      ['json content type', { body: valid, type: 'application/json' }],
      ['no body', { body: '' }],
      ['oversize body', { body: valid + '&pad=' + 'x'.repeat(20_000) }],
      ['stale', { body: form(signedRequest(payload('111', { issued_at: nowSeconds() - 8 * 86400 }))) }],
      ['future', { body: form(signedRequest(payload('111', { issued_at: nowSeconds() + 3600 }))) }],
      ['non-digit user', { body: form(signedRequest(payload('11a'))) }],
      ['bad algorithm', { body: form(signedRequest(payload('111', { algorithm: 'none' }))) }]
    ];
    for (const path of [DEAUTH, DELETION]) for (const [name, init] of invalid) {
      const response = await call(path, init);
      assert.equal(response.status, 400, path + ' ' + name);
      assert.deepEqual(await response.json(), { error: 'Invalid request' });
      expectSecure(response);
    }
    assert.equal((await call(DEAUTH, { method: 'GET' })).status, 405);
    assert.deepEqual(await ids(), [a, b, c].sort());

    // Deauthorize removes the account from every tenant that connected it, with per-tenant audits.
    const deauth = await call(DEAUTH, { body: valid });
    assert.equal(deauth.status, 200);
    assert.deepEqual(await deauth.json(), {});
    expectSecure(deauth);
    assert.deepEqual(await ids(), [c]);
    assert.deepEqual((await audits('provider.deauthorized')).map(r => r.organization_id + '|' + r.actor_id + '|' + r.resource_id).sort(),
      [org + '|user_owner|' + a, otherOrg + '|user_other|' + b].sort());
    // Idempotent: a replay is accepted and changes nothing.
    assert.equal((await call(DEAUTH, { body: valid })).status, 200);
    assert.equal((await audits('provider.deauthorized')).length, 2);

    // A delayed/replayed request signed before a reconnect must not remove the new connection.
    const reconnected = await connect('user_owner', org, '111');
    const old = form(signedRequest(payload('111', { issued_at: nowSeconds() - 3600 })));
    assert.equal((await call(DEAUTH, { body: old })).status, 200);
    assert.equal((await call(DELETION, { body: old })).status, 200);
    // Replaying the original (fresh, within the 5-minute grace window) request is a no-op after reconnect.
    assert.equal((await call(DEAUTH, { body: valid })).status, 200);
    assert.deepEqual(await ids(), [c, reconnected].sort());
    assert.equal((await audits('provider.deauthorized')).length, 2);
    // The same signed payload replayed on the other callback path must not purge either.
    const crossPath = await call(DELETION, { body: valid });
    assert.equal(crossPath.status, 200);
    assert.deepEqual(await ids(), [c, reconnected].sort());
    assert.equal((await audits('provider.data_deleted')).length, 0);

    // Data deletion: documented response shape, idempotent confirmation code, no identifiers stored.
    const deletion = form(signedRequest(payload('222')));
    const response = await call(DELETION, { body: deletion });
    assert.equal(response.status, 200);
    expectSecure(response);
    const result = await response.json() as Record<string, string>;
    assert.deepEqual(Object.keys(result).sort(), ['confirmation_code', 'url']);
    assert.match(result.confirmation_code!, /^[0-9a-f]{32}$/);
    assert.equal(result.url, appOrigin + STATUS + '?id=' + result.confirmation_code);
    assert.deepEqual(await ids(), [reconnected]);
    assert.deepEqual((await audits('provider.data_deleted')).map(r => r.resource_id), [c]);
    const reconnected222 = await connect('user_owner', org, '222');
    const replay = await (await call(DELETION, { body: deletion })).json() as Record<string, string>;
    assert.equal(replay.confirmation_code, result.confirmation_code);
    assert.deepEqual(await ids(), [reconnected, reconnected222].sort());
    assert.equal((await audits('provider.data_deleted')).length, 1);
    const deauthRows = (await db.prepare('SELECT * FROM instagram_deauthorize_requests').all<Record<string, unknown>>()).results ?? [];
    assert.deepEqual(Object.keys(deauthRows[0]!).sort(), ['claim', 'created_at', 'request_hash']);
    const requests = (await db.prepare('SELECT * FROM instagram_deletion_requests').all<Record<string, unknown>>()).results ?? [];
    assert.ok(requests.length >= 2);
    assert.deepEqual(Object.keys(requests[0]!).sort(), ['confirmation_code', 'created_at', 'request_hash', 'status']);
    assert.doesNotMatch(JSON.stringify(requests), new RegExp(await hashInstagramUserId('222')));

    // Status page: static HTML, only for real codes, never echoes arbitrary input.
    const page = await call(STATUS + '?id=' + result.confirmation_code, { method: 'GET' });
    assert.equal(page.status, 200);
    expectSecure(page);
    assert.match(page.headers.get('content-type') ?? '', /^text\/html/);
    assert.match(await page.text(), new RegExp('Confirmation code ' + result.confirmation_code));
    for (const query of ['?id=' + 'f'.repeat(32), '?id=%3Cscript%3E', '', '?id=' + result.confirmation_code + '&x=1'])
      assert.equal((await call(STATUS + query, { method: 'GET' })).status, 404, query);
    assert.equal((await call(STATUS + '?id=' + result.confirmation_code, { method: 'POST', body: 'x' })).status, 405);
    assert.ok(!seen.join('\n').includes('<script>'));

    // Provider store refuses malformed input outright.
    const store = new InstagramProviderStore(db);
    await assert.rejects(store.deauthorize('111', Date.now(), 'a'.repeat(64), Date.now()));
    await assert.rejects(store.deauthorize(await hashInstagramUserId('111'), Date.now(), 'short', Date.now()));
    await assert.rejects(store.deleteData(await hashInstagramUserId('111'), Date.now(), 'short', Date.now()));
    assert.equal(await store.deletionStatus('not-a-code'), null);

    // Nothing sensitive reaches any response body or header.
    const text = seen.join('\n');
    for (const secret of [appSecret, 'synthetic-long-lived', await hashInstagramUserId('111'), await hashInstagramUserId('222'),
      '"111"', '"222"', 'user_owner', 'user_other', org, otherOrg])
      assert.ok(!text.includes(secret), 'leaked ' + secret);
  } finally { await mf.dispose(); }
});
