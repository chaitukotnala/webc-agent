import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { convertV4MiniflareOptions, Miniflare } from 'miniflare';
import { Store, InstagramStore, INSTAGRAM_REFRESH_LEASE_MS } from '@aiwebc/data';
import { CredentialCipher } from '@aiwebc/security';
import { MetaInstagramAdapter, type InstagramReadAdapter } from '@aiwebc/integrations';
import { InstagramService, INSTAGRAM_EXPIRY_MARGIN_MS } from '../apps/mcp-server/src/instagram-service.ts';

const DAY = 86_400_000;
const redirect = 'https://webc.example.test/oauth/instagram/callback';
const appSecret = 'synthetic-lifecycle-app-secret';
const config = { appId: '123456', appSecret, redirectUri: redirect };
const identity = (subject: string) => ({ subject, tokenId: 'synthetic-session-id' });
const LONG = 'synthetic-long-lived-credential';

async function setup() {
  const mf = new Miniflare(convertV4MiniflareOptions({
    script: 'export default {}', modules: true, d1Databases: { DB: 'instagram-lifecycle-' + crypto.randomUUID() }
  }));
  try {
    const db = await mf.getD1Database('DB');
    for (const file of ['0001_identity_tenancy.sql','0002_instagram_foundation.sql','0003_instagram_browser_binding.sql',
      '0004_instagram_token_lifecycle.sql', '0005_instagram_provider_callbacks.sql']) {
      const sql = await readFile('migrations/' + file,'utf8');
      for (const statement of sql.match(/\s*CREATE TRIGGER[\s\S]*?\nEND;|(?!\s*CREATE TRIGGER)[^;]+;/g) ?? [])
        await db.prepare(statement).run();
    }
    for (const subject of ['user_owner','user_other','user_admin','user_member'])
      await new Store(db,identity(subject)).registerSelf();
    const owner = new Store(db,identity('user_owner'));
    const org = (await owner.createOrganization('Studio')).id;
    const otherOrg = (await new Store(db,identity('user_other')).createOrganization('Other')).id;
    await owner.setMember(org,'user_admin','admin');
    await owner.setMember(org,'user_member','member');
    const cipher = await CredentialCipher.create(crypto.getRandomValues(new Uint8Array(32)),'test-v1');
    return { mf, db, owner, org, otherOrg, cipher };
  } catch (e) { await mf.dispose(); throw e; }
}

interface Fake extends InstagramReadAdapter { calls: { longLived: string[]; refresh: string[]; profile: string[] } }
function fakeAdapter(): Fake {
  const real = new MetaInstagramAdapter(config,async () => { throw new Error('No network allowed'); });
  let n = 0;
  const calls = { longLived: [] as string[], refresh: [] as string[], profile: [] as string[] };
  return {
    calls,
    authorizeUrl: state => real.authorizeUrl(state),
    exchange: async () => ({ accessToken: 'synthetic-short-credential', scope: 'instagram_business_basic', userId: '12345' }),
    longLived: async token => { calls.longLived.push(token); return { accessToken: LONG, expiresIn: 5183944 }; },
    refresh: async token => { calls.refresh.push(token); return { accessToken: 'synthetic-refreshed-credential-' + (++n), expiresIn: 5183944 }; },
    profile: async token => { calls.profile.push(token); return { userId: '12345', username: 'synthetic.studio' }; }
  };
}
async function connect(service: InstagramService, org: string): Promise<string> {
  const start = await service.begin(org,'profile-v1');
  const state = new URL(start.authorizationUrl).searchParams.get('state')!;
  const cookie = start.headers.get('set-cookie')!.split(';')[0]!;
  return (await service.complete(org,{ state, code: 'synthetic-code' },cookie)).id;
}
const row = (db: D1, org: string, id: string) => db.prepare(
  'SELECT ciphertext,expires_at,issued_at,version,token_kind,refresh_lease,refresh_lease_until FROM instagram_credentials WHERE organization_id=? AND id=?')
  .bind(org,id).first<{ ciphertext: string; expires_at: number; issued_at: number; version: number; token_kind: string;
    refresh_lease: string | null; refresh_lease_until: number | null }>();
type D1 = Awaited<ReturnType<typeof setup>>['db'];
const audits = async (db: D1, action: string) =>
  (await db.prepare('SELECT COUNT(*) AS n FROM instagram_audit_events WHERE action=?').bind(action).first<{ n: number }>())!.n;

test('adapter performs documented long-lived exchange and refresh with strict response validation', async () => {
  const calls: { url: URL; init: RequestInit }[] = [];
  let body: () => Response = () => Response.json({ access_token: 'synthetic-next', token_type: 'Bearer', expires_in: 5183944 });
  const adapter = new MetaInstagramAdapter(config,async (input,init) => { calls.push({ url: new URL(String(input)), init: init! }); return body(); });
  assert.deepEqual(await adapter.longLived('synthetic-short'),{ accessToken: 'synthetic-next', expiresIn: 5183944 });
  assert.equal(calls[0]!.url.origin + calls[0]!.url.pathname,'https://graph.instagram.com/access_token');
  assert.deepEqual(Object.fromEntries(calls[0]!.url.searchParams),
    { grant_type: 'ig_exchange_token', client_secret: appSecret, access_token: 'synthetic-short' });
  assert.deepEqual(await adapter.refresh('synthetic-long'),{ accessToken: 'synthetic-next', expiresIn: 5183944 });
  assert.equal(calls[1]!.url.origin + calls[1]!.url.pathname,'https://graph.instagram.com/refresh_access_token');
  assert.deepEqual(Object.fromEntries(calls[1]!.url.searchParams),{ grant_type: 'ig_refresh_token', access_token: 'synthetic-long' });
  // The refresh request never carries the app secret.
  assert.ok(calls.every(c => c.init.method === 'GET' && c.init.redirect === 'manual'));
  for (const bad of [
    { access_token: 'synthetic-secret', token_type: 'mac', expires_in: 5183944 },
    { access_token: 'synthetic-secret', expires_in: 5183944 },
    { access_token: 'synthetic-secret', token_type: 'bearer', expires_in: '5183944' },
    { access_token: 'synthetic-secret', token_type: 'bearer', expires_in: 5183944.5 },
    { access_token: 'synthetic-secret', token_type: 'bearer', expires_in: 60 },
    { access_token: 'synthetic-secret', token_type: 'bearer', expires_in: 62 * 86400 },
    { access_token: '', token_type: 'bearer', expires_in: 5183944 },
    { access_token: 'x'.repeat(8193), token_type: 'bearer', expires_in: 5183944 },
    { error: { message: 'synthetic-secret' } }
  ]) {
    body = () => Response.json(bad);
    for (const call of [() => adapter.longLived('synthetic-short'),() => adapter.refresh('synthetic-long')])
      await assert.rejects(call(),e => { assert.doesNotMatch(String(e),/synthetic-secret|synthetic-short|synthetic-long|xxxx/); return true; });
  }
  for (const response of [() => Response.json({ error: 'synthetic-secret' },{ status: 400 }),
    () => new Response('synthetic-secret'.repeat(4000)),
    () => new Response(null,{ status: 302, headers: { location: 'https://untrusted.test' } })]) {
    body = response;
    await assert.rejects(adapter.refresh('synthetic-long'),/^Error: Provider request failed$/);
  }
  const before = calls.length;
  await assert.rejects(adapter.refresh(''));
  await assert.rejects(adapter.longLived('x'.repeat(8193)));
  assert.equal(calls.length,before);
});

test('completion stores only the long-lived credential with tracked expiry, and fails closed when the upgrade fails', async () => {
  const { mf,db,org,cipher } = await setup();
  try {
    let now = 10 * DAY;
    const adapter = fakeAdapter();
    const service = new InstagramService(new InstagramStore(db,identity('user_owner')),cipher,adapter,redirect,()=>now);
    const id = await connect(service,org);
    assert.deepEqual(adapter.calls.longLived,['synthetic-short-credential']);
    const stored = (await row(db,org,id))!;
    assert.equal(stored.token_kind,'long');
    assert.equal(stored.version,1);
    assert.equal(stored.issued_at,now);
    assert.equal(stored.expires_at,now + 5183944 * 1000 - INSTAGRAM_EXPIRY_MARGIN_MS);
    assert.equal(await cipher.open(org,id,stored.ciphertext),LONG);
    await service.profile(org,id);
    assert.deepEqual(adapter.calls.profile,[LONG]);
    const lifecycle = await service.lifecycle(org,id);
    assert.deepEqual(lifecycle,{ id, kind: 'long', expiresAt: stored.expires_at, expired: false,
      refreshableAt: now + DAY, refreshDue: false, refreshing: false });

    for (const failure of [async () => { throw new Error('Provider request failed'); },
      async () => { throw new Error('Invalid Instagram token response'); }]) {
      adapter.longLived = failure;
      await assert.rejects(connect(service,org));
    }
    assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM instagram_credentials').first<{ n: number }>())?.n,1);
    const everything = JSON.stringify([(await db.prepare('SELECT * FROM instagram_credentials').all()).results,
      (await db.prepare('SELECT * FROM instagram_audit_events').all()).results,
      (await db.prepare('SELECT * FROM instagram_oauth_transactions').all()).results]);
    assert.doesNotMatch(everything,/synthetic-short-credential|synthetic-long-lived-credential|synthetic-code/);
    assert.doesNotMatch(JSON.stringify(lifecycle),/synthetic|ciphertext|lease/);
  } finally { await mf.dispose(); }
});

test('refresh requires a long-lived, unexpired credential at least 24 hours old and rotates ciphertext, expiry and version', async () => {
  const { mf,db,org,otherOrg,cipher } = await setup();
  try {
    let now = 10 * DAY;
    const adapter = fakeAdapter();
    const as = (subject: string) => new InstagramService(new InstagramStore(db,identity(subject)),cipher,adapter,redirect,()=>now);
    const service = as('user_owner');
    const id = await connect(service,org);
    const original = (await row(db,org,id))!;
    now += DAY - 1;
    await assert.rejects(service.refresh(org,id),/refresh unavailable/);
    assert.equal(adapter.calls.refresh.length,0);
    now += 1;
    await assert.rejects(as('user_member').refresh(org,id),/Connection unavailable/);
    await assert.rejects(as('user_member').lifecycle(org,id),/Connection unavailable/);
    await assert.rejects(as('user_other').refresh(org,id),/Connection unavailable/);
    await assert.rejects(service.refresh(otherOrg,id),/Connection unavailable/);
    assert.equal(adapter.calls.refresh.length,0);

    const result = await as('user_admin').refresh(org,id);
    assert.deepEqual(adapter.calls.refresh,[LONG]);
    const refreshed = (await row(db,org,id))!;
    assert.equal(refreshed.version,2);
    assert.equal(refreshed.issued_at,now);
    assert.equal(refreshed.expires_at,now + 5183944 * 1000 - INSTAGRAM_EXPIRY_MARGIN_MS);
    assert.deepEqual(result,{ id, expiresAt: refreshed.expires_at });
    assert.notEqual(refreshed.ciphertext,original.ciphertext);
    assert.equal(refreshed.refresh_lease,null);
    assert.equal(await cipher.open(org,id,refreshed.ciphertext),'synthetic-refreshed-credential-1');
    await service.profile(org,id);
    assert.equal(adapter.calls.profile.at(-1),'synthetic-refreshed-credential-1');
    assert.equal(await audits(db,'credential.refreshed'),1);
    // A fresh token restarts the 24 hour window.
    await assert.rejects(service.refresh(org,id),/refresh unavailable/);

    now = refreshed.expires_at - 5 * DAY;
    assert.equal((await service.lifecycle(org,id)).refreshDue,true);
    now = refreshed.expires_at;
    assert.equal((await service.lifecycle(org,id)).expired,true);
    assert.equal((await service.lifecycle(org,id)).refreshDue,false);
    await assert.rejects(service.refresh(org,id),/Connection unavailable/);
    assert.equal(adapter.calls.refresh.length,1);
    assert.doesNotMatch(JSON.stringify((await db.prepare('SELECT * FROM instagram_audit_events').all()).results),/synthetic-/);
  } finally { await mf.dispose(); }
});

test('concurrent refreshes are single-flight; stale leases can be taken over and lose their commit', async () => {
  const { mf,db,org,cipher } = await setup();
  try {
    let now = 10 * DAY;
    const adapter = fakeAdapter();
    const store = new InstagramStore(db,identity('user_owner'));
    const service = new InstagramService(store,cipher,adapter,redirect,()=>now);
    const id = await connect(service,org);
    now += 2 * DAY;
    let release!: () => void;
    let entered!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const inFlight = new Promise<void>(resolve => { entered = resolve; });
    const refresh = adapter.refresh;
    adapter.refresh = async token => { entered(); await gate; return refresh(token); };
    const first = service.refresh(org,id);
    await inFlight;
    // If single-flight regresses, extra callers would block on the gate; release it so the assertion fails instead of hanging.
    const watchdog = setTimeout(release, 5000);
    const others = await Promise.allSettled([service.refresh(org,id),service.refresh(org,id),service.refresh(org,id)]);
    assert.ok(others.every(x => x.status === 'rejected' && /refresh unavailable/.test(String(x.reason))));
    assert.equal((await service.lifecycle(org,id)).refreshing,true);
    clearTimeout(watchdog);
    release();
    await first;
    assert.equal(adapter.calls.refresh.length,1);
    assert.equal((await row(db,org,id))!.version,2);
    assert.equal(await audits(db,'credential.refreshed'),1);

    // A crashed worker's lease blocks until it expires; then another caller takes over and the stale holder cannot commit.
    adapter.refresh = refresh;
    now += 2 * DAY;
    const stale = await store.claimRefresh(org,id,now);
    await assert.rejects(service.refresh(org,id),/refresh unavailable/);
    now += INSTAGRAM_REFRESH_LEASE_MS;
    await service.refresh(org,id);
    const after = (await row(db,org,id))!;
    assert.equal(after.version,3);
    await assert.rejects(store.commitRefresh(org,id,stale,await cipher.seal(org,id,'synthetic-stale'),now + DAY,now));
    assert.equal((await row(db,org,id))!.ciphertext,after.ciphertext);
    await store.releaseRefresh(org,id,stale);
    assert.equal(await audits(db,'credential.refresh_failed'),0);
  } finally { await mf.dispose(); }
});

test('disconnect, membership revocation, provider failure and budget exhaustion never persist or leak a refreshed token', async () => {
  const { mf,db,owner,org,cipher } = await setup();
  try {
    let now = 10 * DAY;
    const adapter = fakeAdapter();
    const refresh = adapter.refresh;
    const service = new InstagramService(new InstagramStore(db,identity('user_owner')),cipher,adapter,redirect,()=>now);
    const admin = new InstagramService(new InstagramStore(db,identity('user_admin')),cipher,adapter,redirect,()=>now);

    // Provider failure: old credential kept, lease released, failure audited.
    const id = await connect(service,org);
    now += 2 * DAY;
    const before = (await row(db,org,id))!;
    adapter.refresh = async () => { throw new Error('Provider request failed'); };
    await assert.rejects(service.refresh(org,id),/^Error: Provider request failed$/);
    assert.deepEqual(await row(db,org,id),before);
    assert.equal(await audits(db,'credential.refresh_failed'),1);

    // Corrupted ciphertext fails before any provider call.
    let providerCalls = 0;
    adapter.refresh = async token => { providerCalls++; return refresh(token); };
    await db.prepare("UPDATE instagram_credentials SET ciphertext='invalid-envelope' WHERE organization_id=? AND id=?").bind(org,id).run();
    await assert.rejects(service.refresh(org,id),/Credential unavailable/);
    assert.equal(providerCalls,0);
    await db.prepare('UPDATE instagram_credentials SET ciphertext=? WHERE organization_id=? AND id=?').bind(before.ciphertext,org,id).run();

    // Membership revoked mid-refresh: the new token is discarded and the old row is untouched.
    adapter.refresh = async token => { await owner.removeMember(org,'user_admin'); return refresh(token); };
    await assert.rejects(admin.refresh(org,id),/Connection unavailable/);
    const revoked = (await row(db,org,id))!;
    assert.equal(revoked.ciphertext,before.ciphertext);
    assert.equal(revoked.version,1);
    await owner.setMember(org,'user_admin','admin');

    // Disconnect mid-refresh: nothing is resurrected.
    now += INSTAGRAM_REFRESH_LEASE_MS;
    adapter.refresh = async token => { await service.disconnect(org,id); return refresh(token); };
    await assert.rejects(service.refresh(org,id),/Connection unavailable/);
    assert.equal(await row(db,org,id),null);

    // Budget exhaustion blocks the provider call and releases the lease.
    adapter.refresh = async token => { providerCalls++; return refresh(token); };
    const second = await connect(service,org);
    now += 2 * DAY;
    const window = Math.floor(now / 60_000) * 60_000;
    await db.prepare('INSERT INTO instagram_budgets(organization_id,window_start,calls) VALUES (?,?,20)').bind(org,window).run();
    providerCalls = 0;
    await assert.rejects(service.refresh(org,second),/request unavailable/);
    assert.equal(providerCalls,0);
    assert.equal((await row(db,org,second))!.refresh_lease,null);
    now += 60_000;
    await service.refresh(org,second);
    assert.equal(providerCalls,1);

    const everything = JSON.stringify([(await db.prepare('SELECT * FROM instagram_credentials').all()).results,
      (await db.prepare('SELECT * FROM instagram_audit_events').all()).results]);
    assert.doesNotMatch(everything,/synthetic-(short|long-lived|refreshed)-credential/);
  } finally { await mf.dispose(); }
});
