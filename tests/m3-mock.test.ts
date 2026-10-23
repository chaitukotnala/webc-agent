import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { Store, M3MockStore } from '@aiwebc/data';
import { handleApiRequest } from '../apps/mcp-server/src/api.ts';

async function setup() {
  const mf = new Miniflare(convertV4MiniflareOptions({script:'export default {}',modules:true,
    d1Databases:{DB:'m3-'+crypto.randomUUID()}}));
  try {
    const db = await mf.getD1Database('DB');
    for (const file of ['0001_identity_tenancy.sql','0007_m3_mock_jobs.sql']) {
      const source = await readFile('migrations/'+file,'utf8');
      for (const sql of source.match(/\s*CREATE TRIGGER[\s\S]*?\nEND;|(?!\s*CREATE TRIGGER)[^;]+;/g) ?? [])
        await db.prepare(sql).run();
    }
    const identity = {subject:'user_owner',tokenId:'synthetic'};
    const owner = new Store(db,identity);
    await owner.registerSelf();
    const org = (await owner.createOrganization('M3 synthetic studio')).id;
    const draft = await owner.createDraft(org,{title:'Synthetic fixture',body:'తెలుగు caption 👋'});
    let now = 1_000_000;
    const clock = () => now;
    const store = new M3MockStore(db,identity,clock);
    const make = async (due=now) => {
      const p = await store.preview(org,draft.id,due);
      return store.approve(org,draft.id,due,p.digest);
    };
    return {mf,db,identity,owner,org,draft,store,clock,make,advance:(ms:number)=>{now+=ms;}};
  } catch(error) {await mf.dispose();throw error;}
}

test('M3 approval binds exact draft/time; concurrent enqueue and dispatch are duplicate safe',async()=>{
  const t = await setup();
  try {
    const p = await t.store.preview(t.org,t.draft.id,t.clock());
    assert.equal(p.manifest.mode,'local-simulation');
    assert.equal(p.manifest.caption,'తెలుగు caption 👋');
    await assert.rejects(t.store.approve(t.org,t.draft.id,t.clock()+1,p.digest),/Preview changed/);
    const a = await t.make();
    const jobs = await Promise.all(Array.from({length:8},()=>t.store.enqueue(t.org,a.id,'same-request-1')));
    assert.equal(new Set(jobs.map(j=>j.id)).size,1);
    const results = await Promise.all(jobs.map(j=>t.store.dispatch(t.org,j.id)));
    assert.ok(results.every(j=>j.state==='simulated'));
    const count = await t.db.prepare("SELECT COUNT(*) AS n FROM m3_mock_audit WHERE action='simulated'").first<{n:number}>();
    assert.equal(count?.n,1);
    const another = await t.make();
    await assert.rejects(t.store.enqueue(t.org,another.id,'same-request-1'),/conflict/);
    await assert.rejects(t.store.enqueue(t.org,a.id,'different-key'),/unavailable/);
  } finally {await t.mf.dispose();}
});

test('M3 schedules persist, cancellations win, edits/expiry invalidate execution',async()=>{
  const t = await setup();
  try {
    const a=await t.make(t.clock()+60_000), j=await t.store.enqueue(t.org,a.id,'schedule-test');
    assert.equal((await t.store.dispatch(t.org,j.id)).state,'scheduled');
    const restarted = new M3MockStore(t.db,t.identity,t.clock);
    assert.equal((await restarted.jobs(t.org)).length,1);
    assert.equal((await restarted.cancel(t.org,j.id)).state,'canceled');
    t.advance(60_000);
    assert.equal((await restarted.dispatch(t.org,j.id)).state,'canceled');
    const b=await t.make(), changed=await t.store.enqueue(t.org,b.id,'edited-test');
    await t.owner.updateDraft(t.org,t.draft.id,{title:'Edited',body:'Different caption'},1);
    assert.equal((await t.store.dispatch(t.org,changed.id)).state,'blocked');
    const c=await t.make(), late=await t.store.enqueue(t.org,c.id,'expired-test');
    t.advance(900_001);
    assert.equal((await t.store.dispatch(t.org,late.id)).state,'blocked');
  } finally {await t.mf.dispose();}
});

test('M3 owner gates, tenant isolation, revoked approval and audit rollback',async()=>{
  const t=await setup();
  try {
    const otherId={subject:'user_other',tokenId:'synthetic'};
    const other=new Store(t.db,otherId);await other.registerSelf();
    const otherOrg=(await other.createOrganization('Other')).id;
    const otherMock=new M3MockStore(t.db,otherId,t.clock);
    await assert.rejects(otherMock.preview(t.org,t.draft.id,t.clock()),/unavailable/);
    await assert.rejects(otherMock.preview(otherOrg,t.draft.id,t.clock()),/unavailable/);
    await t.owner.setMember(t.org,otherId.subject,'admin');
    await assert.rejects(otherMock.jobs(t.org),/unavailable/);
    await t.owner.setMember(t.org,otherId.subject,'owner');
    const a=await t.make(), j=await t.store.enqueue(t.org,a.id,'revoked-owner');
    await other.setMember(t.org,t.identity.subject,'admin');
    assert.equal((await otherMock.dispatch(t.org,j.id)).state,'blocked');
    await assert.rejects(t.store.jobs(t.org),/unavailable/);
    await other.setMember(t.org,t.identity.subject,'owner');
    const b=await t.make();
    await t.db.prepare("CREATE TRIGGER fail_m3_audit BEFORE INSERT ON m3_mock_audit BEGIN SELECT RAISE(ABORT,'synthetic audit failure'); END;").run();
    await assert.rejects(t.store.enqueue(t.org,b.id,'audit-failure'));
    const row=await t.db.prepare('SELECT consumed FROM m3_mock_approvals WHERE id=?').bind(b.id).first<{consumed:number}>();
    assert.equal(row?.consumed,0);
    assert.equal((await t.store.jobs(t.org)).length,1);
  } finally {await t.mf.dispose();}
});

test('M3 rejects remote mode and caller supplied media/account; local route supports preview',async()=>{
  const t=await setup();
  try {
    const url=`http://127.0.0.1:8788/api/organizations/${t.org}/m3/preview`;
    const request=(payload:unknown)=>new Request(url,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(payload)});
    const body={draftId:t.draft.id,dueAt:t.clock()};
    assert.equal((await handleApiRequest(request(body),{DB:t.db,APP_ENV:'staging'},t.identity)).status,403);
    assert.equal((await handleApiRequest(request({...body,account:'real-account'}),{DB:t.db,APP_ENV:'local'},t.identity,{now:t.clock})).status,400);
    const response=await handleApiRequest(request(body),{DB:t.db,APP_ENV:'local'},t.identity,{now:t.clock});
    assert.equal(response.status,200);
    assert.match(await response.text(),/synthetic-photo/);
  } finally {await t.mf.dispose();}
});

test('M3 budget atomically limits concurrent job creation to ten per rolling day',async()=>{
  const t=await setup();
  try {
    const approvals=await Promise.all(Array.from({length:12},()=>t.make()));
    const results=await Promise.allSettled(approvals.map((a,i)=>t.store.enqueue(t.org,a.id,'budget-key-'+i)));
    assert.equal(results.filter(r=>r.status==='fulfilled').length,10);
    assert.equal((await t.store.jobs(t.org)).length,10);
  } finally {await t.mf.dispose();}
});

test('M3 deletion preserves job history and blocks execution without locking draft CRUD',async()=>{
  const t=await setup();
  try {
    const a=await t.make(), job=await t.store.enqueue(t.org,a.id,'deleted-draft');
    await t.owner.deleteDraft(t.org,t.draft.id,1);
    assert.equal((await t.store.dispatch(t.org,job.id)).state,'blocked');
    const events=await t.store.audits(t.org);
    assert.equal(events.filter(e=>e.action==='blocked').length,1);
    assert.doesNotMatch(JSON.stringify(events),/caption|తెలుగు/);
  } finally {await t.mf.dispose();}
});

test('M3 never accesses Instagram credentials, never makes provider fetch calls, and enforces owner-only on all actions', async () => {
  const t = await setup();
  try {
    for (const file of ['0002_instagram_foundation.sql', '0004_instagram_token_lifecycle.sql']) {
      const source = await readFile('migrations/' + file, 'utf8');
      for (const sql of source.match(/\s*CREATE TRIGGER[\s\S]*?\nEND;|(?!\s*CREATE TRIGGER)[^;]+;/g) ?? [])
        await t.db.prepare(sql).run();
    }
    await t.db.prepare(`INSERT INTO instagram_credentials
      (organization_id, id, actor_id, ciphertext, expires_at, scope, consent, token_kind, issued_at, version)
      VALUES (?, ?, ?, ?, ?, 'instagram_business_basic', 'profile-v1', 'long', ?, 1)`).bind(
      t.org, 'conn-real-test', t.identity.subject, 'sensitive-encrypted-payload', 9999999999, 1000000
    ).run();

    let fetchCalled = false;
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () => {
      fetchCalled = true;
      throw new Error('Real network access attempted during M3 simulation');
    }) as typeof fetch;

    try {
      const preview = await t.store.preview(t.org, t.draft.id, t.clock());
      const approval = await t.store.approve(t.org, t.draft.id, t.clock(), preview.digest);
      const job = await t.store.enqueue(t.org, approval.id, 'safe-job-key-1');
      const dispatched = await t.store.dispatch(t.org, job.id);
      assert.equal(dispatched.state, 'simulated');
      assert.equal(fetchCalled, false, 'No HTTP fetch must occur during M3 simulation');

      const credRow = await t.db.prepare('SELECT ciphertext, version FROM instagram_credentials WHERE id=?')
        .bind('conn-real-test').first<{ ciphertext: string; version: number }>();
      assert.equal(credRow?.ciphertext, 'sensitive-encrypted-payload');
      assert.equal(credRow?.version, 1);
    } finally {
      globalThis.fetch = originalFetch;
    }

    const adminId = { subject: 'user_admin', tokenId: 'admin_token' };
    const adminStore = new Store(t.db, adminId);
    await adminStore.registerSelf();
    await t.owner.setMember(t.org, adminId.subject, 'admin');

    const adminM3 = new M3MockStore(t.db, adminId, t.clock);
    await assert.rejects(adminM3.preview(t.org, t.draft.id, t.clock()), /unavailable/);
    await assert.rejects(adminM3.approve(t.org, t.draft.id, t.clock(), 'any-digest'), /unavailable/);
    await assert.rejects(adminM3.jobs(t.org), /unavailable/);
    await assert.rejects(adminM3.audits(t.org), /unavailable/);
    await assert.rejects(adminM3.enqueue(t.org, 'any-id', 'idempotency-key-1'), /unavailable/);
    await assert.rejects(adminM3.dispatch(t.org, 'any-id'), /unavailable/);
    await assert.rejects(adminM3.cancel(t.org, 'any-id'), /unavailable/);

    await assert.rejects(t.store.preview(t.org, t.draft.id, t.clock() - 100_000), /within seven days/);
    await assert.rejects(t.store.preview(t.org, t.draft.id, t.clock() + 8 * 86_400_000), /within seven days/);
    await assert.rejects(t.store.enqueue(t.org, 'any-id', 'short'), /Invalid idempotency key/);
    await assert.rejects(t.store.enqueue(t.org, 'any-id', 'invalid characters!@#'), /Invalid idempotency key/);
  } finally {
    await t.mf.dispose();
  }
});
