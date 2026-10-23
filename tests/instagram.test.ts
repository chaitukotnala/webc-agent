import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { convertV4MiniflareOptions, Miniflare } from 'miniflare';
import { Store, InstagramStore } from '@aiwebc/data';
import { CredentialCipher, hashOAuthState, newOAuthState, readInstagramBrowserProof, createInstagramBrowserProof } from '@aiwebc/security';
import { MetaInstagramAdapter, type InstagramReadAdapter } from '@aiwebc/integrations';
import { InstagramCompletionFailure, InstagramService } from '../apps/mcp-server/src/instagram-service.ts';
import { handleApiRequest } from '../apps/mcp-server/src/api.ts';

const redirect = 'https://webc.example.test/oauth/instagram/callback';
const config = { appId: '123456', appSecret: 'synthetic-test-secret', redirectUri: redirect };
const identity = (subject: string) => ({ subject, tokenId: 'synthetic-session-id' });
const statements = (sql: string) => sql.match(/\s*CREATE TRIGGER[\s\S]*?\nEND;|(?!\s*CREATE TRIGGER)[^;]+;/g) ?? [];
async function setup(withBrowserMigration = true) {
  const mf = new Miniflare(convertV4MiniflareOptions({
    script: 'export default {}', modules: true, d1Databases: { DB: 'instagram-test-' + crypto.randomUUID() }
  }));
  try {
    const db = await mf.getD1Database('DB');
    const migrations = ['0001_identity_tenancy.sql','0002_instagram_foundation.sql'];
    if (withBrowserMigration) migrations.push('0003_instagram_browser_binding.sql','0004_instagram_token_lifecycle.sql',
      '0005_instagram_provider_callbacks.sql');
    for (const file of migrations) {
      for (const statement of statements(await readFile('migrations/' + file,'utf8')))
        await db.prepare(statement).run();
    }
    const owner = new Store(db,identity('user_owner'));
    const other = new Store(db,identity('user_other'));
    for (const subject of ['user_owner','user_other','user_admin','user_member'])
      await new Store(db,identity(subject)).registerSelf();
    const org = (await owner.createOrganization('Studio')).id;
    const otherOrg = (await other.createOrganization('Other studio')).id;
    await owner.setMember(org,'user_admin','admin');
    await owner.setMember(org,'user_member','member');
    const cipher = await CredentialCipher.create(crypto.getRandomValues(new Uint8Array(32)),'test-v1');
    return { mf, db, owner, org, otherOrg, cipher };
  } catch (e) { await mf.dispose(); throw e; }
}
function fakeAdapter(): InstagramReadAdapter {
  const adapter = new MetaInstagramAdapter(config,async () => { throw new Error('No network allowed'); });
  return {
    authorizeUrl: state => adapter.authorizeUrl(state),
    exchange: async () => ({ accessToken: 'synthetic-provider-credential', scope: 'instagram_business_basic', userId: '12345' }),
    longLived: async () => ({ accessToken: 'synthetic-long-lived-credential', expiresIn: 5183944 }),
    refresh: async () => ({ accessToken: 'synthetic-refreshed-credential', expiresIn: 5183944 }),
    profile: async () => ({ userId: '12345', username: 'synthetic.studio' })
  };
}
const cookies = new Map<string, string>();
const stateFrom = (value: { authorizationUrl: string; headers: Headers }) => {
  const state = new URL(value.authorizationUrl).searchParams.get('state')!;
  cookies.set(state, value.headers.get('set-cookie')!.split(';')[0]!);
  return state;
};
const complete = (service: InstagramService, org: string, input: { state: string; code?: string; denied?: boolean }) =>
  service.complete(org, input, cookies.get(input.state) ?? null);

test('credential encryption binds tenant, connection and key; ciphertext tampering fails closed', async () => {
  const key = crypto.getRandomValues(new Uint8Array(32));
  const cipher = await CredentialCipher.create(key,'v1');
  const encrypted = await cipher.seal('tenant-a','connection-a','synthetic-secret');
  assert.doesNotMatch(encrypted,/synthetic-secret/);
  assert.equal(await cipher.open('tenant-a','connection-a',encrypted),'synthetic-secret');
  await assert.rejects(cipher.open('tenant-b','connection-a',encrypted),/Credential unavailable/);
  await assert.rejects(cipher.open('tenant-a','connection-b',encrypted),/Credential unavailable/);
  const wrong = await CredentialCipher.create(crypto.getRandomValues(new Uint8Array(32)),'v1');
  await assert.rejects(wrong.open('tenant-a','connection-a',encrypted),/Credential unavailable/);
  const envelope = JSON.parse(encrypted);
  envelope.data = (envelope.data[0] === 'A' ? 'B' : 'A') + envelope.data.slice(1);
  await assert.rejects(cipher.open('tenant-a','connection-a',JSON.stringify(envelope)),/Credential unavailable/);
  const rotated = await CredentialCipher.create(key,'v2');
  await assert.rejects(rotated.open('tenant-a','connection-a',encrypted),/Credential unavailable/);
});

test('official adapter requests minimal permission, exact redirect and fixed read-only endpoint without URL tokens', async () => {
  const calls: { url: string; init: RequestInit }[] = [];
  const adapter = new MetaInstagramAdapter(config,async (input,init) => {
    calls.push({ url: String(input), init: init! });
    return calls.length === 1 ? Response.json({ data: [{ access_token: 'synthetic-provider-credential',
      permissions: 'instagram_business_basic', user_id: '12345' }] })
      : Response.json({ user_id: '12345', username: 'synthetic.studio', ignored: 'not returned' });
  });
  const url = new URL(adapter.authorizeUrl(newOAuthState()));
  assert.equal(url.origin,'https://www.instagram.com');
  assert.equal(url.searchParams.get('scope'),'instagram_business_basic');
  assert.equal(url.searchParams.get('redirect_uri'),redirect);
  assert.equal(url.searchParams.has('code_challenge'),false); // No invented provider PKCE support.
  const grant = await adapter.exchange('synthetic-code');
  assert.equal(calls[0]!.url,'https://api.instagram.com/oauth/access_token');
  assert.equal((calls[0]!.init.body as FormData).get('redirect_uri'),redirect);
  assert.deepEqual(await adapter.profile(grant.accessToken),{ userId: '12345', username: 'synthetic.studio' });
  assert.equal(calls[1]!.url,'https://graph.instagram.com/v25.0/me?fields=user_id,username');
  assert.equal(new Headers(calls[1]!.init.headers).get('authorization'),'Bearer synthetic-provider-credential');
  assert.ok(calls.every(c => c.init.redirect === 'manual' && !c.url.includes('credential')));
  assert.throws(() => new MetaInstagramAdapter({ ...config,redirectUri: 'http://untrusted.test/callback' },fetch));
});

test('provider errors, oversized payloads and missing permissions never expose raw responses', async () => {
  for (const response of [
    () => Response.json({ error_message: 'synthetic-secret' },{ status: 429 }),
    () => new Response('synthetic-secret'.repeat(4000)),
    () => Response.json({ data: [{ access_token: 'synthetic-secret',permissions: 'wrong' }] }),
    () => Response.json({ unexpected: true }),
    () => new Response(null,{ status: 302, headers: { location: 'https://untrusted.test' } })
  ]) {
    const adapter = new MetaInstagramAdapter(config,async () => response());
    await assert.rejects(adapter.exchange('synthetic-code'),e => {
      assert.doesNotMatch(String(e),/synthetic-secret|untrusted/); return true;
    });
  }
  const adapter = new MetaInstagramAdapter(config,async () => { throw new Error('synthetic-secret'); });
  await assert.rejects(adapter.profile('synthetic-secret'),/^Error: Provider request failed$/);
});

test('H017 regression: Meta code exchange uses documented multipart form and parses official response envelopes', async () => {
  const calls: { url: string; init: RequestInit }[] = [];
  const wireRequests: Request[] = [];
  const adapter = new MetaInstagramAdapter(config, async (input, init) => {
    calls.push({ url: String(input), init: init! });
    const request = new Request(String(input), init);
    wireRequests.push(request.clone());
    if (calls.length === 1) {
      const contentType = request.headers.get('content-type') ?? '';
      if (!(init?.body instanceof FormData) || !contentType.startsWith('multipart/form-data; boundary=')) {
        return Response.json({ error_type: 'OAuthException', code: 400,
          error_message: 'synthetic-invalid-request-format' }, { status: 400 });
      }
      // Meta documents a data-array response with granted permissions and a string Instagram-scoped user ID.
      return Response.json({
        data: [{
          access_token: 'meta-short-token-example',
          user_id: '17841405793187218',
          permissions: 'instagram_business_basic'
        }]
      });
    }
    // Current Get Started documentation also wraps /me results in a data array.
    return Response.json({
      data: [{
        user_id: '17841405793187218',
        username: 'real.test.account'
      }]
    });
  });

  const grant = await adapter.exchange('meta-real-auth-code');
  assert.equal(grant.accessToken, 'meta-short-token-example');
  assert.equal(grant.userId, '17841405793187218');
  assert.equal(grant.scope, 'instagram_business_basic');
  assert.equal(calls[0]!.url, 'https://api.instagram.com/oauth/access_token');
  assert.equal(wireRequests[0]!.method, 'POST');
  assert.ok(calls[0]!.init.body instanceof FormData);
  assert.match(wireRequests[0]!.headers.get('content-type') ?? '', /^multipart\/form-data; boundary=/);
  const sentForm = await wireRequests[0]!.formData();
  assert.equal(sentForm.get('client_id'), config.appId);
  assert.equal(sentForm.get('client_secret'), config.appSecret);
  assert.equal(sentForm.get('grant_type'), 'authorization_code');
  assert.equal(sentForm.get('redirect_uri'), redirect);
  assert.equal(sentForm.get('code'), 'meta-real-auth-code');

  const profile = await adapter.profile(grant.accessToken);
  assert.equal(profile.userId, '17841405793187218');
  assert.equal(profile.username, 'real.test.account');
  assert.equal(calls[1]!.url, 'https://graph.instagram.com/v25.0/me?fields=user_id,username');

  // Retain the observed no-permissions-field compatibility path; the requested scope remains fixed.
  const noPermissionsAdapter = new MetaInstagramAdapter(config, async () =>
    Response.json({ data: [{ access_token: 'synthetic-token', user_id: '17841405793187218' }] }));
  assert.equal((await noPermissionsAdapter.exchange('synthetic-code')).scope, 'instagram_business_basic');
  // H019: a numeric ID above 2^53 keeps its exact wire digits; a non-integer literal still fails closed.
  const numericIdAdapter = new MetaInstagramAdapter(config, async () =>
    new Response('{"data":[{"user_id":17841405793187219,"username":"real.test.account"}]}'));
  assert.equal((await numericIdAdapter.profile('synthetic-token')).userId, '17841405793187219');
  const exponentIdAdapter = new MetaInstagramAdapter(config, async () =>
    new Response('{"user_id":1.7841405793187219e16,"username":"real.test.account"}'));
  await assert.rejects(exponentIdAdapter.profile('synthetic-token'), /^Error: Invalid Instagram profile$/);

  // If a permission list is returned, an unexpected scope still fails closed.
  const wrongPermAdapter = new MetaInstagramAdapter(config, async () =>
    Response.json({ access_token: 'token', user_id: '12345', permissions: 'some_other_permission' }));
  await assert.rejects(wrongPermAdapter.exchange('code'), /Required Instagram permission was not granted/);

  // The token endpoint documents top-level OAuth error fields. Only the operation and safe code are logged.
  const errorAdapter = new MetaInstagramAdapter(config, async () =>
    Response.json({ error_type: 'OAuthException', code: 100, error_message: 'synthetic-private-error-detail' }, { status: 400 }));
  const messages: string[] = [];
  const originalError = console.error;
  console.error = (...values: unknown[]) => { messages.push(values.map(String).join(' ')); };
  try {
    await assert.rejects(errorAdapter.exchange('code'), /^Error: Provider request failed$/);
  } finally {
    console.error = originalError;
  }
  assert.ok(messages.some(message => message.includes('authorization_code_exchange failed: HTTP 400 (OAuthException:100)')));
  assert.ok(messages.every(message => !message.includes('synthetic-private-error-detail')));
});

test('D1 OAuth state is user/tenant/redirect bound, expiring and atomically single-use under concurrency', async () => {
  const { mf,db,org,otherOrg,cipher } = await setup();
  try {
    let now = 1000000;
    const store = new InstagramStore(db,identity('user_owner'));
    const service = new InstagramService(store,cipher,fakeAdapter(),redirect,()=>now);
    await assert.rejects(service.begin(otherOrg,'profile-v1'));
    await assert.rejects(service.begin(org,false),/consent/);
    const start = await service.begin(org,'profile-v1');
    const state = stateFrom(start);
    const browserHash = await hashOAuthState(readInstagramBrowserProof(cookies.get(state)!,state));
    const row = await db.prepare('SELECT * FROM instagram_oauth_transactions').first();
    assert.doesNotMatch(JSON.stringify(row),new RegExp(state));
    await assert.rejects(new InstagramStore(db,identity('user_admin')).consume(org,await hashOAuthState(state),redirect,now,browserHash));
    await assert.rejects(store.consume(otherOrg,await hashOAuthState(state),redirect,now,browserHash));
    await assert.rejects(store.consume(org,await hashOAuthState(state),redirect + '/other',now,browserHash));
    const attempts = await Promise.allSettled([
      complete(service,org,{ state,code: 'synthetic-code' }),
      complete(service,org,{ state,code: 'synthetic-code' })
    ]);
    assert.equal(attempts.filter(x=>x.status==='fulfilled').length,1);
    assert.equal(attempts.filter(x=>x.status==='rejected').length,1);
    const another = stateFrom(await service.begin(org,'profile-v1'));
    now += 600001;
    await assert.rejects(complete(service,org,{ state: another,code: 'synthetic-code' }),/expired or invalid/);
    const denied = stateFrom(await service.begin(org,'profile-v1'));
    await assert.rejects(complete(service,org,{ state: denied,denied: true }),/cancelled/);
    await assert.rejects(complete(service,org,{ state: denied,code: 'synthetic-code' }),/expired or invalid/);
  } finally { await mf.dispose(); }
});

test('profile flow preserves live D1 role checks, encrypted storage, budgets, audit and disconnect', async () => {
  const { mf,db,owner,org,otherOrg,cipher } = await setup();
  try {
    let now = 2000000;
    let providerCalls = 0;
    const adapter = fakeAdapter();
    const profile = adapter.profile;
    adapter.profile = async token => { providerCalls++; return profile(token); };
    const service = new InstagramService(new InstagramStore(db,identity('user_owner')),cipher,adapter,redirect,()=>now);
    const admin = new InstagramService(new InstagramStore(db,identity('user_admin')),cipher,adapter,redirect,()=>now);
    const member = new InstagramService(new InstagramStore(db,identity('user_member')),cipher,adapter,redirect,()=>now);
    await assert.rejects(member.begin(org,'profile-v1'));
    const state = stateFrom(await service.begin(org,'profile-v1'));
    const connection = await complete(service,org,{ state,code: 'synthetic-code' });
    assert.doesNotMatch(JSON.stringify(connection),/credential|token|ciphertext/);
    const stored = await db.prepare('SELECT * FROM instagram_credentials').first();
    assert.doesNotMatch(JSON.stringify(stored),/synthetic-provider-credential/);
    assert.deepEqual(await service.profile(org,connection.id),{ userId: '12345', username: 'synthetic.studio' });
    await assert.rejects(service.profile(otherOrg,connection.id));
    await assert.rejects(member.profile(org,connection.id));
    await owner.removeMember(org,'user_admin');
    await assert.rejects(admin.profile(org,connection.id));
    assert.equal(providerCalls,1);
    const audits = await db.prepare('SELECT * FROM instagram_audit_events').all();
    assert.ok(audits.results.some(x=>x.action==='profile.requested'));
    assert.doesNotMatch(JSON.stringify(audits),/synthetic-code|synthetic-provider-credential/);
    now += 60000;
    for (let i=0;i<20;i++) await service.profile(org,connection.id);
    await assert.rejects(service.profile(org,connection.id),/request unavailable/);
    const pending = stateFrom(await service.begin(org,'profile-v1').catch(async () => { now += 60000; return service.begin(org,'profile-v1'); }));
    await service.disconnect(org,connection.id);
    await assert.rejects(service.profile(org,connection.id));
    await assert.rejects(complete(service,org,{ state: pending,code: 'synthetic-code' }));
    assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM instagram_credentials').first<{n:number}>())?.n,0);
  } finally { await mf.dispose(); }
});

test('revocation during token exchange prevents credential persistence; in-flight profile results are discarded', async () => {
  const { mf,db,owner,org,cipher } = await setup();
  try {
    const adapter = fakeAdapter();
    const originalExchange = adapter.exchange;
    adapter.exchange = async code => {
      await owner.removeMember(org,'user_admin');
      return originalExchange(code);
    };
    const service = new InstagramService(new InstagramStore(db,identity('user_admin')),cipher,adapter,redirect);
    const state = stateFrom(await service.begin(org,'profile-v1'));
    await assert.rejects(complete(service,org,{ state,code: 'synthetic-code' }));
    assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM instagram_credentials').first<{n:number}>())?.n,0);
    await owner.setMember(org,'user_admin','admin');
    adapter.exchange = originalExchange;
    const connection = await complete(service,org,{ state: stateFrom(await service.begin(org,'profile-v1')),code: 'synthetic-code' });
    adapter.profile = async () => {
      await owner.removeMember(org,'user_admin');
      return { userId: '12345',username: 'synthetic.studio' };
    };
    await assert.rejects(service.profile(org,connection.id));
  } finally { await mf.dispose(); }
});

test('OAuth audit failure rolls back state creation, and connect routes stay closed without complete config', async () => {
  const { mf,db,org,cipher } = await setup();
  try {
    const service = new InstagramService(new InstagramStore(db,identity('user_owner')),cipher,fakeAdapter(),redirect);
    await db.prepare(`CREATE TRIGGER fail_instagram_audit BEFORE INSERT ON instagram_audit_events
      BEGIN SELECT RAISE(ABORT,'synthetic audit failure'); END`).run();
    await assert.rejects(service.begin(org,'profile-v1'));
    assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM instagram_oauth_transactions').first<{n:number}>())?.n,0);
    const request = (path: string,method='GET') => new Request('http://127.0.0.1:8788/api/organizations/' + org + '/instagram' + path,{ method });
    const readiness = await handleApiRequest(request(''),{ DB: db },identity('user_owner'));
    assert.equal(readiness.status,200);
    assert.equal((await readiness.json() as {liveOAuthEnabled:boolean}).liveOAuthEnabled,false);
    for (const path of ['/start','/callback','/profile'])
      assert.equal((await handleApiRequest(request(path,'POST'),{ DB: db },identity('user_owner'))).status,503);
    assert.equal((await handleApiRequest(request(''),{ DB: db },identity('user_member'))).status,404);
  } finally { await mf.dispose(); }
});


test('expired or corrupted credentials stop profile calls before provider access', async () => {
  const { mf,db,org,cipher } = await setup();
  try {
    let now = 3000000;
    let reads = 0;
    const adapter = fakeAdapter();
    adapter.profile = async () => { reads++; return { userId:'12345',username:'synthetic.studio' }; };
    const service = new InstagramService(new InstagramStore(db,identity('user_owner')),cipher,adapter,redirect,()=>now);
    const connection = await complete(service,org,{
      state:stateFrom(await service.begin(org,'profile-v1')),code:'synthetic-code'
    });
    now += 61 * 86_400_000;
    await assert.rejects(service.profile(org,connection.id),/Connection unavailable/);
    assert.equal(reads,0);
    now -= 61 * 86_400_000;
    await db.prepare("UPDATE instagram_credentials SET ciphertext='invalid-envelope' WHERE organization_id=? AND id=?")
      .bind(org,connection.id).run();
    await assert.rejects(service.profile(org,connection.id),/Credential unavailable/);
    assert.equal(reads,0);
  } finally { await mf.dispose(); }
});

test('disconnect during exchange cancels pending grants and failed exchange cannot replay state', async () => {
  const { mf,db,org,cipher } = await setup();
  try {
    const adapter = fakeAdapter();
    const service = new InstagramService(new InstagramStore(db,identity('user_owner')),cipher,adapter,redirect);
    const existing = await complete(service,org,{
      state:stateFrom(await service.begin(org,'profile-v1')),code:'synthetic-code'
    });
    const exchange = adapter.exchange;
    adapter.exchange = async code => { await service.disconnect(org,existing.id); return exchange(code); };
    const pending = stateFrom(await service.begin(org,'profile-v1'));
    await assert.rejects(complete(service,org,{state:pending,code:'synthetic-code'}),/Connection unavailable/);
    assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM instagram_credentials').first<{n:number}>())?.n,0);
    adapter.exchange = async () => { throw new Error('Provider request failed'); };
    const failed = stateFrom(await service.begin(org,'profile-v1'));
    await assert.rejects(complete(service,org,{state:failed,code:'synthetic-code'}),
      error => error instanceof InstagramCompletionFailure && error.stage === 'authorization_code_exchange');
    await assert.rejects(complete(service,org,{state:failed,code:'synthetic-code'}),/expired or invalid/);
  } finally { await mf.dispose(); }
});

test('browser binding rejects missing, wrong-browser and ambiguous cookies without consuming valid state', async () => {
  const {mf,db,org,otherOrg,cipher} = await setup();
  try {
    let exchanges = 0;
    const adapter = fakeAdapter();
    const exchange = adapter.exchange;
    adapter.exchange = async code => { exchanges++; return exchange(code); };
    const service = new InstagramService(new InstagramStore(db,identity('user_owner')),cipher,adapter,redirect);
    const start = await service.begin(org,'profile-v1');
    const state = stateFrom(start);
    const cookie = cookies.get(state)!;
    const nonce = readInstagramBrowserProof(cookie,state);
    const otherState = stateFrom(await service.begin(org,'profile-v1'));
    const otherCookie = cookies.get(otherState)!;
    const row = await db.prepare('SELECT * FROM instagram_oauth_transactions WHERE state_hash=?')
      .bind(await hashOAuthState(state)).first();
    assert.doesNotMatch(JSON.stringify(row),new RegExp(nonce));
    assert.doesNotMatch(start.authorizationUrl,new RegExp(nonce));
    for(const bad of [null,'',otherCookie,cookie + '; ' + cookie,cookie.replace(nonce,newOAuthState())])
      await assert.rejects(service.complete(org,{state,code:'synthetic-code'},bad));
    await assert.rejects(service.complete(otherOrg,{state,code:'synthetic-code'},cookie));
    const otherUser = new InstagramService(new InstagramStore(db,identity('user_admin')),cipher,adapter,redirect);
    await assert.rejects(otherUser.complete(org,{state,code:'synthetic-code'},cookie));
    await assert.rejects(service.complete(org,{state,code:'synthetic-code',denied:true},cookie));
    assert.equal(exchanges,0);
    // Original browser still succeeds; another in-flight tab retains its independent proof.
    await service.complete(org,{state,code:'synthetic-code'},cookie);
    await service.complete(org,{state:otherState,code:'synthetic-code'},otherCookie);
    assert.equal(exchanges,2);
    await assert.rejects(service.complete(org,{state,code:'synthetic-code'},cookie));
    assert.equal(exchanges,2);
  } finally { await mf.dispose(); }
});

test('migrations leave old pending transactions unusable and preserve legacy credentials and audits', async () => {
  const {mf,db,org,cipher} = await setup(false);
  try {
    const state = newOAuthState();
    const expires = Date.now() + 600000;
    const ciphertext = await cipher.seal(org,'existing-connection','synthetic-existing-credential');
    await db.prepare("INSERT INTO instagram_oauth_transactions (organization_id,state_hash,actor_id,provider,redirect_uri,connection_id,expires_at,consent) VALUES (?,?,'user_owner','instagram',?,'legacy-pending',?,'profile-v1')")
      .bind(org,await hashOAuthState(state),redirect,expires).run();
    await db.prepare("INSERT INTO instagram_credentials (organization_id,id,actor_id,ciphertext,expires_at,scope,consent) VALUES (?,'existing-connection','user_owner',?,?,'instagram_business_basic','profile-v1')")
      .bind(org,ciphertext,expires).run();
    await db.prepare("INSERT INTO instagram_audit_events (organization_id,id,actor_id,action,resource_id) VALUES (?,'legacy-audit','user_owner','credential.saved','existing-connection')")
      .bind(org).run();
    await db.prepare(await readFile('migrations/0003_instagram_browser_binding.sql','utf8')).run();
    for (const file of ['0004_instagram_token_lifecycle.sql','0005_instagram_provider_callbacks.sql','0006_instagram_callback_checks.sql'])
      for (const statement of statements(await readFile('migrations/' + file,'utf8')))
        await db.prepare(statement).run();
    const old = await db.prepare('SELECT browser_nonce_hash FROM instagram_oauth_transactions WHERE organization_id=?').bind(org).first();
    assert.equal(old?.browser_nonce_hash,null);
    const service = new InstagramService(new InstagramStore(db,identity('user_owner')),cipher,fakeAdapter(),redirect);
    const cookie = createInstagramBrowserProof(state).setCookie.split(';')[0]!;
    await assert.rejects(service.complete(org,{state,code:'synthetic-code'},cookie),/expired or invalid/);
    const stored = await db.prepare('SELECT ciphertext,token_kind,version,issued_at,refresh_lease,provider_user_hash,connected_at FROM instagram_credentials WHERE organization_id=?').bind(org).first();
    assert.deepEqual(stored,{ciphertext,token_kind:'short',version:1,issued_at:null,refresh_lease:null,provider_user_hash:null,connected_at:null});
    assert.deepEqual(await service.profile(org,'existing-connection'),{userId:'12345',username:'synthetic.studio'});
    assert.equal((await service.lifecycle(org,'existing-connection')).kind,'short');
    await assert.rejects(service.refresh(org,'existing-connection'),/refresh unavailable/);
    assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM instagram_credentials').first<{n:number}>())?.n,1);
    const audit = await db.prepare("SELECT action,resource_id FROM instagram_audit_events WHERE id='legacy-audit'").first();
    assert.deepEqual(audit,{action:'credential.saved',resource_id:'existing-connection'});
    await assert.rejects(db.prepare("INSERT INTO instagram_audit_events (organization_id,id,actor_id,action,resource_id) VALUES (?,'bad','user_owner','token.leaked','x')").bind(org).run());
  } finally { await mf.dispose(); }
});
