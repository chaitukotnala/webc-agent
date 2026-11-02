import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {fixture,faultDatabase} from './helpers/media-fixtures.ts';
import {metaFixture} from './helpers/meta-photo-fixtures.ts';
import {MediaStore,R2MediaStorageAdapter} from '@aiwebc/data';
import {computeMediaHash} from '@aiwebc/security';
import {RawMediaProcessing,type RawNormalizer} from '../apps/mcp-server/src/raw-media-processing.ts';
import {MediaVerificationService,acceptedMediaProviders} from '../apps/mcp-server/src/media-verification.ts';
const version='pillow-12.3.0-poc-1';
async function candidate():Promise<RawNormalizer>{
 const bytes=new Uint8Array(await readFile('tests/fixtures/jpeg/normalized-srgb.jpg'));
 return {version,async normalize(source){return {bytes,sourceHash:await computeMediaHash(source),outputHash:await computeMediaHash(bytes),
 width:640,height:480,policy:'jpeg-srgb-normalize-v1',providerVersion:version,assurance:'unaccepted',publishEligible:false};}};
}
async function setup(){
 const c=await fixture(),normalizer=await candidate(),raw=new Uint8Array(await readFile('tests/fixtures/jpeg/orientation-6.jpg'));
 const flow=new RawMediaProcessing(c.db,c.owner,c.storage,normalizer,()=>true,c.clock);
 const intent=await c.store.createIntent(c.org),job=await flow.upload(c.org,intent.id,raw,'image/jpeg');
 return {...c,normalizer,raw,flow,intent,job};
}
test('F6 raw stays private, new asset/evidence binds identities; duplicates do not process again',async()=>{
 const c=await setup();try{
  assert.equal((await c.store.listAssets(c.org)).length,0);
  assert.equal((await c.flow.upload(c.org,c.intent.id,c.raw,'image/jpeg')).id,c.job.id);
  const result=await c.flow.process(c.org,c.job.id);assert.equal(result.publishEligible,false);
  c.normalizer.normalize=async()=>{throw new Error('duplicate must not invoke processor');};
  assert.equal((await c.flow.process(c.org,c.job.id)).asset.id,result.asset.id);
  const row=await c.db.prepare('SELECT * FROM media_processing_jobs WHERE id=?').bind(c.job.id).first();
  assert.equal(row?.source_hash,await computeMediaHash(c.raw));assert.equal(row?.output_hash,result.asset.sha256_hash);
  assert.notEqual(row?.source_key,result.asset.storage_key);assert.equal(row?.state,'complete');
  await assert.rejects(c.db.prepare("UPDATE media_processing_evidence SET output_hash=? WHERE job_id=?").bind('0'.repeat(64),c.job.id).run());
  await assert.rejects(c.db.prepare('DELETE FROM media_processing_evidence WHERE job_id=?').bind(c.job.id).run());
  assert.equal((await c.db.prepare('PRAGMA foreign_key_check').all()).results.length,0);
 }finally{await c.mf.dispose();}
});
test('F6 derivative feeds existing photo preview with exact asset/hash and original stays intact',async()=>{
 const c=await metaFixture();try{
  const flow=new RawMediaProcessing(c.db,c.owner,c.storage,await candidate(),()=>true,c.clock);
  const intent=await c.media.createIntent(c.org),raw=new Uint8Array(await readFile('tests/fixtures/jpeg/baseline.jpg'));
  const job=await flow.upload(c.org,intent.id,raw,'image/jpeg'),result=await flow.process(c.org,job.id);
  const input={draftId:c.draft.id,connectionId:c.connection,scheduledUtc:null,timeZone:'UTC'};
  const integrated=await flow.previewPhoto(c.org,job.id,c.photo,input);
  const direct=await c.photo.preview(c.org,{...input,assetId:result.asset.id});
  assert.equal(integrated.preview.digest,direct.digest);assert.equal(integrated.processing.sha256,result.asset.sha256_hash);
  assert.equal(integrated.processing.publishEligible,false);assert.equal((await c.media.getAsset(c.org,c.asset.id)).sha256_hash,c.asset.sha256_hash);
  const gate=new MediaVerificationService({db:c.db,media:identity=>new MediaStore(c.db,identity,c.storage,c.clock),providers:acceptedMediaProviders,now:c.clock});
  assert.equal((await gate.run(c.owner,c.org,result.asset.id)).state,'blocked');assert.equal(await gate.attestation(result.asset),null);
  const first=await flow.requestAsset(c.org,c.asset.id),second=await flow.requestAsset(c.org,c.asset.id);
  assert.equal(first.id,second.id);await assert.rejects(flow.requestAsset(c.org2,c.asset.id));
 }finally{await c.mf.dispose();}
});
test('F6 cross tenant, disabled flag, wrong MIME and execution identity fail closed',async()=>{
 const c=await setup();try{
  const other=new RawMediaProcessing(c.db,c.other,c.storage,c.normalizer,()=>true,c.clock);
  await assert.rejects(other.process(c.org,c.job.id));await assert.rejects(other.process(c.org2,c.job.id));
  await assert.rejects(new RawMediaProcessing(c.db,c.owner,c.storage,c.normalizer,()=>false,c.clock).process(c.org,c.job.id));
  await assert.rejects(c.flow.upload(c.org,c.intent.id,c.raw,'video/mp4'));
  const execution={...c.owner,execution:{kind:'scheduled' as const,organizationId:c.org,jobId:'test',runId:'test'}};
  await assert.rejects(new RawMediaProcessing(c.db,execution,c.storage,c.normalizer,()=>true,c.clock).process(c.org,c.job.id));
  await c.db.prepare("UPDATE users SET status='disabled' WHERE id=?").bind(c.owner.subject).run();
  await assert.rejects(c.flow.process(c.org,c.job.id));
 }finally{await c.mf.dispose();}
});
test('F6 processor failure retries bounded; expired claim recovers; forged hash cannot complete',async()=>{
 const c=await setup();try{
  const real=c.normalizer.normalize;
  c.normalizer.normalize=async(source,ctx)=>({...await real(source,ctx),outputHash:'0'.repeat(64)});
  await assert.rejects(c.flow.process(c.org,c.job.id));
  c.advance(1001);c.normalizer.normalize=real;
  await c.db.prepare("UPDATE media_processing_jobs SET state='processing',lease='interrupted',lease_until=? WHERE id=?").bind(c.clock()+100,c.job.id).run();
  await assert.rejects(c.flow.process(c.org,c.job.id));c.advance(101);
  assert.equal((await c.flow.process(c.org,c.job.id)).publishEligible,false);
 }finally{await c.mf.dispose();}
});
test('F6 R2-style unknown write and D1 interruption preserve recoverable journal, no false completion',async()=>{
 const c=await setup();try{
  c.storage.mode='lost'; // output stored, acknowledgement uncertain; existing media journal rereads it
  await assert.rejects(c.flow.process(c.org,c.job.id));
  assert.notEqual(await c.db.prepare('SELECT state FROM media_processing_jobs WHERE id=?').bind(c.job.id).first('state'),'complete');
  c.storage.mode='normal';c.advance(30001);
  const fault=faultDatabase(c.db);fault.fault.failBatch=1;
  await assert.rejects(new RawMediaProcessing(fault.db,c.owner,c.storage,c.normalizer,()=>true,c.clock).process(c.org,c.job.id));
  c.advance(30001);assert.equal((await c.flow.process(c.org,c.job.id)).publishEligible,false);
  await c.flow.discard(c.org,c.job.id);await c.flow.discard(c.org,c.job.id);
  await assert.rejects(c.flow.process(c.org,c.job.id));assert.equal((await c.store.listAssets(c.org)).length,0);
 }finally{await c.mf.dispose();}
});
test('F6 actual local R2 adapter produces a separate immutable private object',async()=>{
 const c=await fixture();try{
  const storage=new R2MediaStorageAdapter(c.bucket),media=new MediaStore(c.db,c.owner,storage,c.clock);
  const flow=new RawMediaProcessing(c.db,c.owner,storage,await candidate(),()=>true,c.clock);
  const raw=new Uint8Array(await readFile('tests/fixtures/jpeg/baseline.jpg')),intent=await media.createIntent(c.org);
  const job=await flow.upload(c.org,intent.id,raw,'image/jpeg'),result=await flow.process(c.org,job.id);
  assert.equal((await c.bucket.list()).objects.length,2);assert.equal(result.publishEligible,false);
 }finally{await c.mf.dispose();}
});
test('F6 additive migration preserves populated users, memberships and media without promoting trust',async()=>{
 const c=await fixture('0022');try{
  const intent=await c.store.createIntent(c.org),raw=new Uint8Array(await readFile('tests/fixtures/jpeg/baseline.jpg'));
  const asset=await c.store.finalizeUpload(c.org,intent.id,'existing.jpg',raw);
  const tables=['users','organizations','organization_memberships','media_assets','media_object_operations','media_verifications'];
  const snapshot=async()=>Promise.all(tables.map(async name=>(await c.db.prepare(`SELECT * FROM ${name} ORDER BY rowid`).all()).results));
  const before=await snapshot(),sql=(await readFile('migrations/0023_raw_media_processing.sql','utf8')).replace(/^--.*$/gm,'');
  for(const statement of sql.match(/\s*CREATE TRIGGER[\s\S]*?\nEND;|(?!\s*CREATE TRIGGER)[^;]+;/g)??[])await c.db.prepare(statement).run();
  assert.deepEqual(await snapshot(),before);assert.equal((await c.store.getAsset(c.org,asset.id)).sha256_hash,asset.sha256_hash);
  assert.equal((await c.db.prepare('PRAGMA foreign_key_check').all()).results.length,0);
 }finally{await c.mf.dispose();}
});


test('F9E delayed raw write survives cancel/expiry/tombstone; no quota release or false completion without all-writer proof',async()=>{
 const c=await fixture();try{
  const flow=new RawMediaProcessing(c.db,c.owner,c.storage,await candidate(),()=>true,c.clock);
  const intent=await c.store.createIntent(c.org),bytes=new Uint8Array(await readFile('tests/fixtures/jpeg/baseline.jpg'));
  c.storage.mode='delayed';await assert.rejects(flow.upload(c.org,intent.id,bytes,'image/jpeg'));
  const row=await c.db.prepare('SELECT id,source_key FROM media_processing_jobs WHERE raw_intent=?').bind(intent.id).first<{id:string;source_key:string}>();assert.ok(row);
  await flow.cancel(c.org,row.id);c.advance(901000);
  const cancelled=await flow.diagnostics(c.org,row.id);assert.equal(cancelled.rawQuotaHeld,true);assert.equal(cancelled.recovery.quiescenceProven,false);
  await flow.discard(c.org,row.id);assert.equal(await c.storage.stat(row.source_key),null);
  await c.storage.deliverLate();assert.ok(await c.storage.stat(row.source_key),'Tombstone does not stop an already-dispatched storage write');
  assert.deepEqual(await flow.releaseDiscardedQuota(c.org,row.id),{released:false,quotaHeld:true});
  assert.deepEqual(await flow.releaseDiscardedQuota(c.org,row.id,{confirm:async()=>false}),{released:false,quotaHeld:true});
  assert.ok(await c.storage.stat(row.source_key),'Missing proof does not automatically delete late source');
  await assert.rejects(flow.process(c.org,row.id));await flow.reconcileRaw(c.org,row.id);
  const state=await flow.diagnostics(c.org,row.id);assert.equal(state.state,'deleted');assert.equal(state.publishEligible,false);assert.equal(state.rawQuotaHeld,true);
  assert.equal(await c.db.prepare('SELECT COUNT(*) AS n FROM media_processing_evidence').first('n'),0);
 }finally{await c.mf.dispose();}
});
test('F9E delayed output after expired lease and cancellation is fenced from evidence; source and raw quota stay held',async()=>{
 const c=await setup();try{
  c.storage.mode='delayed';await assert.rejects(c.flow.process(c.org,c.job.id));assert.ok(c.storage.saved);
  c.advance(901000);await c.flow.cancel(c.org,c.job.id);await c.storage.deliverLate();
  assert.ok(await c.storage.stat(c.storage.saved.object.key));
  const source=await c.db.prepare('SELECT source_key FROM media_processing_jobs WHERE id=?').bind(c.job.id).first<string>('source_key');assert.ok(source);
  assert.ok(await c.storage.stat(source),'Cancellation never automatically deletes original raw bytes');
  await assert.rejects(c.flow.process(c.org,c.job.id));
  const state=await c.flow.diagnostics(c.org,c.job.id);assert.equal(state.rawQuotaHeld,true);assert.equal(state.recovery.quotaReleaseBlocked,true);assert.equal(state.publishEligible,false);
  assert.equal(await c.db.prepare('SELECT COUNT(*) AS n FROM media_processing_evidence').first('n'),0);
 }finally{await c.mf.dispose();}
});
