import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import type { D1Database, R2Bucket } from '@cloudflare/workers-types';
import { MediaStore, R2MediaStorageAdapter, MediaIntegrityError, Store, type ObjectIdentity } from '@aiwebc/data';
import { computeMediaHash, validateJpeg } from '@aiwebc/security';
import { handleApiRequest } from '../apps/mcp-server/src/api.ts';
import worker from '../apps/mcp-server/src/index.ts';
import { fixture, structuralJpeg, faultDatabase, migrate } from './helpers/media-fixtures.ts';

const status = (expected:number) => (error:unknown) => (error as {status?:number}).status === expected;
const operation = (ctx:Awaited<ReturnType<typeof fixture>>) => ctx.db.prepare(
  'SELECT * FROM media_object_operations WHERE organization_id=? ORDER BY created_at,id LIMIT 1').bind(ctx.org)
  .first<{id:string;asset_id:string;storage_key:string;state:string;attempts:number;lease_until:number;next_attempt_at:number}>();

test('H026 Miniflare R2: conditional immutable writes, checksum verification and idempotent reads/deletes', async () => {
  const ctx = await fixture();
  try {
    const adapter = new R2MediaStorageAdapter(ctx.bucket);
    const bytes = structuralJpeg(), sha256 = await computeMediaHash(bytes);
    const identity = { key:'local-test/immutable.jpg',sha256,bytes:bytes.length };
    const results = await Promise.all([adapter.createOnce(identity,bytes),adapter.createOnce(identity,bytes)]);
    assert.deepEqual(results.map(r=>r.kind).sort(),['already_matching','created']);
    const changed = structuralJpeg(42);
    assert.equal((await adapter.createOnce({...identity,sha256:await computeMediaHash(changed)},changed)).kind,'conflict');
    assert.deepEqual(await adapter.readVerified(identity),bytes);
    assert.deepEqual(await adapter.readVerified(identity),bytes);
    await assert.rejects(adapter.readVerified({...identity,sha256:'0'.repeat(64)}),MediaIntegrityError);
    await ctx.bucket.put('unverified',bytes); // missing application checksum metadata
    await assert.rejects(adapter.stat('unverified'),MediaIntegrityError);
    await adapter.remove(identity.key); await adapter.remove(identity.key);
    assert.equal(await adapter.readVerified(identity),null);
  } finally { await ctx.mf.dispose(); }
});

test('H026 Miniflare full application restart persists D1 journal and private R2 bytes', async () => {
  const root = resolve('work/h026');
  const directory = await mkdtemp(join(root,'restart-'));
  const options = () => convertV4MiniflareOptions({modules:true,script:'export default {}',
    d1Databases:{DB:'restart-d1'},r2Buckets:{MEDIA_BUCKET:'restart-r2'},
    resourcePersistencePath:directory});
  let mf = new Miniflare(options());
  try {
    let db = await mf.getD1Database('DB') as unknown as D1Database;
    let bucket = await mf.getR2Bucket('MEDIA_BUCKET') as unknown as R2Bucket;
    await migrate(db);
    const identity = {subject:'user_restart',tokenId:'synthetic_restart'};
    const base = new Store(db,identity); await base.registerSelf();
    const org = (await base.createOrganization('Persistent local fixture')).id;
    const clock = () => 1_000_000;
    let store = new MediaStore(db,identity,new R2MediaStorageAdapter(bucket),clock);
    const intent = await store.createIntent(org);
    const asset = await store.finalizeUpload(org,intent.id,'restart.jpg',structuralJpeg());
    await mf.dispose();
    mf = new Miniflare(options());
    db = await mf.getD1Database('DB') as unknown as D1Database;
    bucket = await mf.getR2Bucket('MEDIA_BUCKET') as unknown as R2Bucket;
    store = new MediaStore(db,identity,new R2MediaStorageAdapter(bucket),clock);
    assert.equal((await store.getAsset(org,asset.id)).id,asset.id);
    assert.equal((await store.finalizeUpload(org,intent.id,'restart.jpg',structuralJpeg())).id,asset.id);
    assert.deepEqual((await store.readAssetBytes(org,asset.id)).bytes,structuralJpeg());
    await store.deleteAsset(org,asset.id);
    assert.equal(await bucket.head(asset.storage_key),null);
  } finally {
    await mf.dispose();
    // Exact test-created path is checked before recursive removal.
    assert.ok(directory.startsWith(root + '\\') || directory.startsWith(root + '/'));
    await rm(directory,{recursive:true,force:true});
  }
});

test('H026 R2 deadline does not treat a delayed successful PUT as failure proof', async () => {
  const ctx = await fixture();
  try {
    let complete: (()=>Promise<void>) | undefined;
    const delayed = new Proxy(ctx.bucket,{get(target,prop) {
      if (prop==='put') return (...args:Parameters<R2Bucket['put']>) => new Promise(resolvePut => {
        complete=async()=>{ resolvePut(await target.put(...args)); };
      });
      const value=Reflect.get(target,prop,target);
      return typeof value==='function' ? value.bind(target) : value;
    }});
    const adapter = new R2MediaStorageAdapter(delayed,20);
    const bytes = structuralJpeg();
    const identity:ObjectIdentity={key:'late-timeout',bytes:bytes.length,sha256:await computeMediaHash(bytes)};
    assert.equal((await adapter.createOnce(identity,bytes)).kind,'unknown');
    assert.equal(await ctx.bucket.head(identity.key),null);
    await complete!();
    assert.deepEqual(await new R2MediaStorageAdapter(ctx.bucket).readVerified(identity),bytes);
  } finally { await ctx.mf.dispose(); }
});

test('H026 concurrent uploads reserve count and bytes atomically; same intent retry returns stable asset', async () => {
  const ctx = await fixture();
  try {
    const store = new MediaStore(ctx.db,ctx.owner,ctx.storage,ctx.clock,
      {assets:2,bytes:2000,pendingPerActor:2,pendingPerOrg:2});
    const intents = await Promise.allSettled(Array.from({length:8},()=>store.createIntent(ctx.org,1000)));
    assert.equal(intents.filter(r=>r.status==='fulfilled').length,2);
    assert.equal(await ctx.db.prepare("SELECT SUM(bytes) AS n FROM media_quota_reservations WHERE state='held'").first('n'),2000);
    const intent = (intents.find(r=>r.status==='fulfilled') as PromiseFulfilledResult<{id:string}>).value;
    const bytes = structuralJpeg();
    const uploads = await Promise.allSettled([store.finalizeUpload(ctx.org,intent.id,'same.jpg',bytes),store.finalizeUpload(ctx.org,intent.id,'same.jpg',bytes)]);
    assert.ok(uploads.some(r=>r.status==='fulfilled'));
    const stable = await store.finalizeUpload(ctx.org,intent.id,'same.jpg',bytes);
    for (const result of uploads) if (result.status==='fulfilled') assert.equal(result.value.id,stable.id);
    assert.equal(await ctx.db.prepare('SELECT COUNT(*) AS n FROM media_assets').first('n'),1);
    await assert.rejects(store.finalizeUpload(ctx.org,intent.id,'same.jpg',structuralJpeg(2)),status(409));
    await assert.rejects(store.createIntent(ctx.org,2_000_001),status(400));
  } finally { await ctx.mf.dispose(); }
});

test('H026 lost R2 response: never ready before verification; restart reconciles same object and idempotent response', async () => {
  const ctx = await fixture();
  try {
    ctx.storage.mode='lost';
    const intent = await ctx.store.createIntent(ctx.org);
    await assert.rejects(ctx.store.finalizeUpload(ctx.org,intent.id,'lost.jpg',structuralJpeg()),status(503));
    assert.equal((await operation(ctx))?.state,'uncertain');
    assert.deepEqual(await ctx.store.listAssets(ctx.org),[]);
    const original = await operation(ctx);
    ctx.advance(1001); ctx.storage.mode='normal';
    await ctx.restart().cleanup(ctx.org);
    assert.equal((await operation(ctx))?.state,'ready');
    const result = await ctx.restart().finalizeUpload(ctx.org,intent.id,'lost.jpg',structuralJpeg());
    assert.equal(result.id,original?.asset_id);
    assert.equal(ctx.storage.writeCalls,1,'Recovery read verifies existing object without recreating it');
    assert.deepEqual(await ctx.storage.read(result.storage_key),structuralJpeg());
  } finally { await ctx.mf.dispose(); }
});

test('H026 expired lease recovery cannot be overwritten by a late original completion', async () => {
  const ctx = await fixture();
  let release: (()=>void) | undefined;
  try {
    let entered: (()=>void) | undefined;
    const ready = new Promise<void>(resolve => { entered=resolve; });
    const hold = new Promise<void>(resolve => { release=resolve; });
    ctx.storage.onWrite=async()=>{entered!(); await hold;};
    const intent = await ctx.store.createIntent(ctx.org);
    const writing = ctx.store.finalizeUpload(ctx.org,intent.id,'lease.jpg',structuralJpeg());
    const rejected = assert.rejects(writing,status(503));
    await ready; ctx.advance(31_000);
    await ctx.restart().cleanup(ctx.org);
    assert.equal((await operation(ctx))?.state,'ready');
    release!(); await rejected;
    assert.equal((await operation(ctx))?.state,'ready');
    assert.equal((await ctx.store.listAssets(ctx.org)).length,1);
    assert.equal(ctx.storage.writeCalls,1);
  } finally { release?.(); await ctx.mf.dispose(); }
});

test('H026 deletion during file read suppresses the already-fetched private bytes', async () => {
  const ctx = await fixture();
  try {
    const intent = await ctx.store.createIntent(ctx.org);
    const asset = await ctx.store.finalizeUpload(ctx.org,intent.id,'read-delete.jpg',structuralJpeg());
    ctx.storage.onRead=async()=>{ctx.storage.onRead=undefined; await ctx.store.deleteAsset(ctx.org,asset.id);};
    await assert.rejects(ctx.store.readAssetBytes(ctx.org,asset.id),status(404));
    assert.equal(await ctx.storage.exists(asset.storage_key),false);
  } finally { await ctx.mf.dispose(); }
});

test('H026 D1 failures before write and after R2 success leave recoverable intent, including lost commit response', async () => {
  for (const failBatch of [1,2]) for (const commitThenThrow of [false,true]) {
    const ctx = await fixture();
    try {
      const intent = await ctx.store.createIntent(ctx.org);
      const fault = faultDatabase(ctx.db); fault.fault.failBatch=failBatch; fault.fault.commitThenThrow=commitThenThrow;
      const store = new MediaStore(fault.db,ctx.owner,ctx.storage,ctx.clock);
      await assert.rejects(store.finalizeUpload(ctx.org,intent.id,'db.jpg',structuralJpeg()));
      if (failBatch===1) assert.equal(ctx.storage.writeCalls,0,'Journal must precede R2');
      if (failBatch===2 && !commitThenThrow) assert.equal(await ctx.db.prepare("SELECT COUNT(*) AS n FROM media_assets WHERE status='ready'").first('n'),0);
      ctx.advance(31_000);
      if (failBatch===2) await ctx.restart().cleanup(ctx.org);
      const asset = await ctx.restart().finalizeUpload(ctx.org,intent.id,'db.jpg',structuralJpeg());
      assert.equal(asset.status,'ready');
      assert.equal(await ctx.db.prepare('SELECT COUNT(*) AS n FROM media_assets').first('n'),1);
      assert.ok(await ctx.storage.readVerified({key:asset.storage_key,sha256:asset.sha256_hash,bytes:asset.byte_size}));
    } finally { await ctx.mf.dispose(); }
  }
});

test('H026 interrupted write retries are bounded and do not advertise a missing object', async () => {
  const ctx = await fixture();
  try {
    ctx.storage.mode='before';
    const intent = await ctx.store.createIntent(ctx.org);
    for (let i=0;i<8;i++) {
      await assert.rejects(ctx.store.finalizeUpload(ctx.org,intent.id,'retry.jpg',structuralJpeg()),status(503));
      ctx.advance(61_000);
    }
    assert.equal(ctx.storage.writeCalls,8);
    await assert.rejects(ctx.store.finalizeUpload(ctx.org,intent.id,'retry.jpg',structuralJpeg()),status(409));
    assert.deepEqual(await ctx.store.listAssets(ctx.org),[]);
    ctx.advance(900_000);
    await ctx.restart().cleanup(ctx.org);
    assert.equal((await operation(ctx))?.state,'deleted');
  } finally { await ctx.mf.dispose(); }
});

test('H026 delayed PUT after negative read and deletion: retained tombstone removes late orphan after restart', async () => {
  const ctx = await fixture();
  try {
    ctx.storage.mode='delayed';
    const intent = await ctx.store.createIntent(ctx.org);
    await assert.rejects(ctx.store.finalizeUpload(ctx.org,intent.id,'late.jpg',structuralJpeg()),status(503));
    ctx.advance(1001); await ctx.store.cleanup(ctx.org); // negative read is not proof of failed PUT
    assert.equal((await operation(ctx))?.state,'uncertain');
    ctx.advance(901_000); await ctx.restart().cleanup(ctx.org);
    const op = (await operation(ctx))!;
    assert.equal(op.state,'deleted');
    assert.equal(await ctx.db.prepare("SELECT state FROM media_quota_reservations WHERE intent_id=?").bind(intent.id).first('state'),'held');
    await ctx.storage.deliverLate();
    assert.equal(await ctx.storage.exists(op.storage_key),true);
    ctx.advance(3_600_001); await ctx.restart().cleanup(ctx.org);
    assert.equal(await ctx.storage.exists(op.storage_key),false);
    assert.deepEqual(await ctx.store.listAssets(ctx.org),[]);
    ctx.advance(7*86_400_000); await ctx.store.cleanup(ctx.org);
    assert.equal(await ctx.db.prepare('SELECT state FROM media_quota_reservations WHERE intent_id=?').bind(intent.id).first('state'),'released');
    assert.equal(await ctx.db.prepare('SELECT COUNT(*) AS n FROM media_object_operations').first('n'),1,'Do not discard tombstone');
  } finally { await ctx.mf.dispose(); }
});

test('H026 deletion retries survive failure/restart and references serialize with deletion', async () => {
  const ctx = await fixture();
  try {
    const intent = await ctx.store.createIntent(ctx.org);
    const asset = await ctx.store.finalizeUpload(ctx.org,intent.id,'delete.jpg',structuralJpeg());
    await assert.rejects(ctx.store.addReference(ctx.org,asset.id,'draft','does-not-exist'),status(404));
    const draft = await ctx.base.createDraft(ctx.org,{title:'Pin',body:'Local fixture'});
    await ctx.store.addReference(ctx.org,asset.id,'draft',draft.id);
    await assert.rejects(ctx.store.deleteAsset(ctx.org,asset.id),status(409));
    await ctx.store.removeReference(ctx.org,asset.id,'draft',draft.id);
    const race = await Promise.allSettled([ctx.store.addReference(ctx.org,asset.id,'draft',draft.id),ctx.store.deleteAsset(ctx.org,asset.id)]);
    const refs = await ctx.db.prepare('SELECT COUNT(*) AS n FROM media_references').first<number>('n');
    const state = (await operation(ctx))!.state;
    assert.ok((refs===1 && state==='ready') || (refs===0 && state==='deleted'));
    assert.ok(race.some(r=>r.status==='rejected'));
    if (refs) await ctx.store.removeReference(ctx.org,asset.id,'draft',draft.id);
    // A second fixture demonstrates failure of the physical delete after its D1 tombstone commits.
    const intent2 = await ctx.store.createIntent(ctx.org);
    const asset2 = await ctx.store.finalizeUpload(ctx.org,intent2.id,'delete2.jpg',structuralJpeg(1));
    ctx.storage.deleteFails=true;
    assert.equal((await ctx.store.deleteAsset(ctx.org,asset2.id)).cleanupPending,true);
    await assert.rejects(ctx.store.getAsset(ctx.org,asset2.id),status(404));
    await assert.rejects(ctx.store.addReference(ctx.org,asset2.id,'draft',draft.id),status(404));
    ctx.storage.deleteFails=false; ctx.advance(60_001); await ctx.restart().cleanup(ctx.org);
    assert.equal(await ctx.storage.exists(asset2.storage_key),false);
    assert.equal((await ctx.store.deleteAsset(ctx.org,asset2.id)).deleted,true);
  } finally { await ctx.mf.dispose(); }
});

test('H026 checksum mismatch/missing objects are quarantined and omitted from ready lists', async () => {
  const ctx = await fixture();
  try {
    const intent = await ctx.store.createIntent(ctx.org);
    const asset = await ctx.store.finalizeUpload(ctx.org,intent.id,'hash.jpg',structuralJpeg());
    await ctx.storage.write(asset.storage_key,structuralJpeg(9));
    assert.deepEqual(await ctx.store.listAssets(ctx.org),[]);
    assert.equal((await operation(ctx))?.state,'corrupt');
    const next = await ctx.store.createIntent(ctx.org);
    const asset2 = await ctx.store.finalizeUpload(ctx.org,next.id,'missing.jpg',structuralJpeg());
    await ctx.storage.remove(asset2.storage_key);
    await assert.rejects(ctx.store.getAsset(ctx.org,asset2.id),status(404));
    assert.equal(await ctx.db.prepare("SELECT COUNT(*) AS n FROM media_assets WHERE status='ready'").first('n'),0);
  } finally { await ctx.mf.dispose(); }
});

test('H026 tenant isolation, same-tenant actor binding, live revocation during write/read and owner recovery', async () => {
  const ctx = await fixture();
  try {
    const admin = new MediaStore(ctx.db,ctx.admin,ctx.storage,ctx.clock);
    const stranger = new MediaStore(ctx.db,ctx.other,ctx.storage,ctx.clock);
    const intent = await admin.createIntent(ctx.org);
    await assert.rejects(stranger.finalizeUpload(ctx.org,intent.id,'private.jpg',structuralJpeg()),status(404));
    await assert.rejects(ctx.store.finalizeUpload(ctx.org,intent.id,'private.jpg',structuralJpeg()),status(409));
    ctx.storage.onWrite=()=>ctx.base.removeMember(ctx.org,ctx.admin.subject);
    await assert.rejects(admin.finalizeUpload(ctx.org,intent.id,'private.jpg',structuralJpeg()));
    assert.deepEqual(await ctx.store.listAssets(ctx.org),[]);
    ctx.storage.onWrite=undefined; ctx.advance(31_000);
    await ctx.store.cleanup(ctx.org);
    assert.equal((await operation(ctx))?.state,'deleted');
    const next = await ctx.store.createIntent(ctx.org);
    const asset = await ctx.store.finalizeUpload(ctx.org,next.id,'owner.jpg',structuralJpeg());
    await assert.rejects(stranger.getAsset(ctx.org2,asset.id),status(404));
    const foreignDraft = await new Store(ctx.db,ctx.other).createDraft(ctx.org2,{title:'Foreign',body:'No cross-tenant pins'});
    await assert.rejects(ctx.store.addReference(ctx.org,asset.id,'draft',foreignDraft.id),status(404));
    await ctx.base.setMember(ctx.org,ctx.admin.subject,'admin');
    ctx.storage.onRead=()=>ctx.base.removeMember(ctx.org,ctx.admin.subject);
    await assert.rejects(admin.readAssetBytes(ctx.org,asset.id),status(404));
  } finally { await ctx.mf.dispose(); }
});

test('H026 migration 0009 preserves M1/M2/H022/media data while quarantining unverifiable legacy bytes and enforcing new limits', async () => {
  const ctx = await fixture('0008');
  try {
    const draft = await ctx.base.createDraft(ctx.org,{title:'Preserve',body:'Keep this content'});
    await ctx.db.prepare(`INSERT INTO instagram_credentials(organization_id,id,actor_id,ciphertext,expires_at,scope,consent,token_kind,version)
      VALUES (?,'old-cred',?,'synthetic-encrypted-placeholder',2000000000,'instagram_business_basic','profile-v1','long',1)`).bind(ctx.org,ctx.owner.subject).run();
    await ctx.db.prepare(`INSERT INTO m3_mock_approvals(organization_id,id,draft_id,draft_version,actor_id,digest,due_at,expires_at,consumed)
      VALUES (?,'old-approval',?,1,?,'synthetic-digest',1000000,2000000,0)`).bind(ctx.org,draft.id,ctx.owner.subject).run();
    await ctx.db.prepare(`INSERT INTO m3_mock_jobs(organization_id,id,approval_id,idempotency_key,state,created_at)
      VALUES (?,'old-job','old-approval','old-key','scheduled',1000000)`).bind(ctx.org).run();
    await ctx.db.prepare(`INSERT INTO media_assets(organization_id,id,actor_id,filename,mime_type,byte_size,width,height,aspect_ratio,
      sha256_hash,storage_key,status,created_at,updated_at) VALUES (?,'old-asset',?,'old.jpg','image/jpeg',3000000,1080,1080,1,?,'old/key','ready',1,1)`)
      .bind(ctx.org,ctx.owner.subject,'a'.repeat(64)).run();
    await ctx.db.prepare(`INSERT INTO media_references VALUES (?,'old-asset','draft',?,1)`).bind(ctx.org,draft.id).run();
    await ctx.db.prepare(`INSERT INTO media_upload_intents(organization_id,id,actor_id,max_bytes,expected_mime,expires_at,created_at)
      VALUES (?,'old-intent',?,8388608,'image/jpeg',2000000,1)`).bind(ctx.org,ctx.owner.subject).run();
    const sql = (await readFile('migrations/0009_durable_media_operations.sql','utf8')).replace(/^--.*$/gm,'');
    for (const statement of sql.match(/\s*CREATE TRIGGER[\s\S]*?\nEND;|(?!\s*CREATE TRIGGER)[^;]+;/g) ?? []) await ctx.db.prepare(statement).run();
    assert.equal(await ctx.db.prepare("SELECT body FROM content_drafts WHERE id=?").bind(draft.id).first('body'),'Keep this content');
    assert.equal(await ctx.db.prepare("SELECT ciphertext FROM instagram_credentials WHERE id='old-cred'").first('ciphertext'),'synthetic-encrypted-placeholder');
    assert.equal(await ctx.db.prepare("SELECT state FROM m3_mock_jobs WHERE id='old-job'").first('state'),'scheduled');
    assert.equal(await ctx.db.prepare("SELECT status FROM media_assets WHERE id='old-asset'").first('status'),'quarantined');
    assert.equal(await ctx.db.prepare("SELECT byte_size FROM media_assets WHERE id='old-asset'").first('byte_size'),3000000);
    assert.equal(await ctx.db.prepare('SELECT COUNT(*) AS n FROM media_references').first('n'),1);
    assert.equal(await ctx.db.prepare("SELECT max_bytes FROM media_upload_intents WHERE id='old-intent'").first('max_bytes'),2_000_000);
    await assert.rejects(ctx.db.prepare("UPDATE media_assets SET byte_size=2000001 WHERE id='old-asset'").run(),/media_byte_limit/);
    await assert.rejects(ctx.db.prepare("UPDATE media_upload_intents SET max_bytes=2000001 WHERE id='old-intent'").run(),/media_byte_limit/);
    assert.equal((await ctx.db.prepare('PRAGMA foreign_key_check').all()).results.length,0);
  } finally { await ctx.mf.dispose(); }
});

test('H026 configured staging R2 works only with flag/schema; private DTOs, byte limit and unauthenticated denial', async () => {
  const ctx = await fixture();
  try {
    const env = {DB:ctx.db,APP_ENV:'staging',MEDIA_STORAGE_MODE:'r2',MEDIA_UPLOADS_ENABLED:'true',MEDIA_BUCKET:ctx.bucket};
    const path = `http://127.0.0.1:8788/api/organizations/${ctx.org}/media`;
    const req = () => new Request(path+'/intent',{method:'POST',headers:{'content-type':'application/json'},body:'{}'});
    assert.equal((await handleApiRequest(req(),{...env,MEDIA_UPLOADS_ENABLED:'false'},ctx.owner)).status,503);
    assert.equal((await handleApiRequest(req(),{DB:ctx.db,APP_ENV:'staging',MEDIA_STORAGE_MODE:'r2',MEDIA_UPLOADS_ENABLED:'true'},ctx.owner)).status,503);
    const intentResponse = await handleApiRequest(req(),env,ctx.owner,{now:ctx.clock});
    assert.equal(intentResponse.status,201);
    const intent = (await intentResponse.json() as {intent:{id:string}}).intent;
    const upload = await handleApiRequest(new Request(path+'/upload?intent='+intent.id,{method:'POST',body:structuralJpeg().slice().buffer}),env,ctx.owner,{now:ctx.clock});
    assert.equal(upload.status,201);
    const dto = await upload.json() as {asset:Record<string,unknown>};
    assert.equal(dto.asset.storage_key,undefined); assert.equal(dto.asset.actor_id,undefined);
    assert.equal(dto.asset.publishEligible,false);
    const res = await handleApiRequest(new Request(path+'/'+dto.asset.id+'/file'),env,ctx.owner);
    assert.equal(res.headers.get('cache-control'),'private, no-store');
    const oversized = await handleApiRequest(new Request(path+'/upload?intent='+intent.id,{method:'POST',body:new Uint8Array(2_000_001)}),env,ctx.owner);
    assert.equal(oversized.status,413);
    // Outer Worker requires verified authentication; no direct private binding/file access.
    const denied = await worker.fetch(new Request(path+'/'+dto.asset.id+'/file'),{DB:ctx.db,APP_ENV:'local'});
    assert.ok([401,403,503].includes(denied.status));
    assert.equal((await handleApiRequest(new Request(path+'/recover',{method:'POST'}),env,ctx.owner)).status,403);
    await ctx.db.prepare('DROP TABLE media_operation_events').run();
    await ctx.db.prepare('DROP TABLE media_object_operations').run();
    assert.equal((await handleApiRequest(req(),env,ctx.owner)).status,503);
  } finally { await ctx.mf.dispose(); }
});

test('H026 recovery batch and owner-only status are bounded; audit records survive restart without keys', async () => {
  const ctx = await fixture();
  try {
    ctx.storage.mode='lost';
    for (let i=0;i<12;i++) {
      const intent=await ctx.store.createIntent(ctx.org);
      await assert.rejects(ctx.store.finalizeUpload(ctx.org,intent.id,'batch.jpg',structuralJpeg(i)),status(503));
    }
    ctx.advance(1001);
    const result=await ctx.restart().cleanup(ctx.org);
    assert.equal(result.processed,10);
    assert.equal((await ctx.store.operationStatus(ctx.org)).length,2);
    const statusText=JSON.stringify(await ctx.store.operationStatus(ctx.org));
    assert.ok(!statusText.includes('storage_key')); assert.ok(!statusText.includes('lease_token'));
    const admin=new MediaStore(ctx.db,ctx.admin,ctx.storage,ctx.clock);
    await assert.rejects(admin.operationStatus(ctx.org),status(404));
    await assert.rejects(admin.cleanup(ctx.org),status(404));
    await ctx.restart().cleanup(ctx.org);
    assert.equal((await ctx.store.listAssets(ctx.org)).length,12);
    const events=await ctx.db.prepare('SELECT state,actor,reason FROM media_operation_events WHERE organization_id=?').bind(ctx.org).all();
    assert.ok(events.results.some(event=>event.state==='uncertain'));
    assert.equal(events.results.filter(event=>event.state==='ready').length,12);
    const ownerResponse=await handleApiRequest(new Request(`http://127.0.0.1:8788/api/organizations/${ctx.org}/media/operations`),
      {DB:ctx.db,APP_ENV:'local'},ctx.owner,{mediaStorage:ctx.storage});
    assert.equal(ownerResponse.status,200);
  } finally { await ctx.mf.dispose(); }
});

test('H026 strict derivative ratio rejects the former 0.79/1.92 tolerance',()=>{
  for (const [width,height] of [[799,1000],[1911,1000],[1440,750]]) {
    const bytes=structuralJpeg(); bytes[7]=height!>>8; bytes[8]=height!&255;
    bytes[9]=width!>>8; bytes[10]=width!&255;
    assert.throws(()=>validateJpeg(bytes));
  }
});

test('Staging private uploads: expired unconsumed intents release quota without the local-only recovery trigger', async () => {
  const ctx = await fixture();
  try {
    const limits = {assets:3,bytes:6_000_000,pendingPerActor:5,pendingPerOrg:10};
    const store = new MediaStore(ctx.db,ctx.owner,ctx.storage,ctx.clock,limits);
    const kept = await store.createIntent(ctx.org);
    await store.finalizeUpload(ctx.org,kept.id,'kept.jpg',structuralJpeg());
    for (const name of ['bad-1.jpg','bad-2.jpg']) {
      const intent = await store.createIntent(ctx.org);
      await assert.rejects(store.finalizeUpload(ctx.org,intent.id,name,new Uint8Array([1,2,3,4])),status(400));
    }
    // Live reservations still count, so rejected uploads cannot be used to bypass quota.
    await assert.rejects(store.createIntent(ctx.org),status(409));
    ctx.advance(900_001);
    const next = await store.createIntent(ctx.org);
    assert.equal(next.maxBytes,2_000_000);
    assert.equal(await ctx.db.prepare(`SELECT COUNT(*) AS n FROM media_quota_reservations
      WHERE organization_id=? AND state='held'`).bind(ctx.org).first('n'),2);
    // A non-member cannot trigger release or intent creation for another tenant.
    const outsider = new MediaStore(ctx.db,ctx.other,ctx.storage,ctx.clock,limits);
    await assert.rejects(outsider.createIntent(ctx.org));
    assert.equal((await store.listAssets(ctx.org)).length,1);
  } finally { await ctx.mf.dispose(); }
});

test('Staging media capability advertises private photo uploads only; video and recovery stay local-only', async () => {
  const ctx = await fixture();
  try {
    const env = {DB:ctx.db,APP_ENV:'staging',MEDIA_STORAGE_MODE:'r2',MEDIA_UPLOADS_ENABLED:'true',MEDIA_BUCKET:ctx.bucket};
    const path = `https://webc-staging.example.test/api/organizations/${ctx.org}/media`;
    const listing = await (await handleApiRequest(new Request(path),env,ctx.owner)).json() as Record<string,unknown>;
    assert.equal(listing.uploadsEnabled,true); assert.equal(listing.videoUploadsEnabled,false);
    const {MEDIA_UPLOADS_ENABLED:_flag,...unflagged} = env;
    const disabled = await (await handleApiRequest(new Request(path),unflagged,ctx.owner)).json() as Record<string,unknown>;
    assert.equal(disabled.uploadsEnabled,false); assert.equal(disabled.videoUploadsEnabled,false);
    const video = await handleApiRequest(new Request(path+'/intent',{method:'POST',headers:{'content-type':'application/json'},
      body:JSON.stringify({expectedMime:'video/mp4'})}),env,ctx.owner);
    assert.equal(video.status,403);
    assert.equal((await handleApiRequest(new Request(path+'/recover',{method:'POST'}),env,ctx.owner)).status,403);
    // Another tenant's member cannot list or create intents in this organization.
    assert.ok([403,404].includes((await handleApiRequest(new Request(path),env,ctx.other)).status));
    assert.ok([403,404].includes((await handleApiRequest(new Request(path+'/intent',{method:'POST',
      headers:{'content-type':'application/json'},body:'{}'}),env,ctx.other)).status));
  } finally { await ctx.mf.dispose(); }
});
