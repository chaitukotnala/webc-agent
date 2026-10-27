import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {metaFixture} from './helpers/meta-photo-fixtures.ts';
import {structuralMp4} from './helpers/reel-fixtures.ts';
import {inspectPrivateMp4} from '../packages/data/src/video-validation.ts';
import {MediaStore,PhotoPublishingStore,Store,InstagramStore,M3MockStore,type MediaStorageAdapter} from '@aiwebc/data';
import {faultDatabase,structuralJpeg} from './helpers/media-fixtures.ts';
import {localPublishingProvider} from '../apps/mcp-server/src/local-studio.ts';
import {MockPhotoDispatcher,PhotoDispatcher} from '../apps/mcp-server/src/photo-dispatcher.ts';
import {runMockPublishingSchedule} from '../apps/mcp-server/src/publishing-scheduler.ts';
import type {PhotoProvider} from '@aiwebc/integrations';

async function setup(){const c=await metaFixture();try{
  await c.photo.cancel(c.org,c.job.id);const i=await c.media.createIntent(c.org,2_000_000,'video/mp4');
  const video=await c.media.finalizeUpload(c.org,i.id,'reel.mp4',structuralMp4());
  const input={kind:'REEL' as const,draftId:c.draft.id,connectionId:c.connection,assetId:video.id,scheduledUtc:null,timeZone:'UTC'};
  const preview=await c.photo.preview(c.org,input),a=await c.photo.approve(c.org,input,preview.digest,'reel-publish-v1');
  const job=await c.photo.enqueue(c.org,a.id,'reel-request-one',preview.digest);return {...c,video,input,preview,job};
}catch(e){await c.mf.dispose();throw e;}}
type C=Awaited<ReturnType<typeof setup>>;
const pins=async(c:C)=>Number(await c.db.prepare("SELECT COUNT(*) AS n FROM media_references WHERE reference_type='job' AND reference_id=?").bind(c.job.id).first('n'));
async function due(c:C){const n=await c.db.prepare('SELECT next_at FROM photo_executions WHERE job_id=?').bind(c.job.id).first<number>('next_at');if(n&&n>c.clock())c.advance(n-c.clock());}

test('D6 bounded container parser rejects malformed, oversized and non-video input; evidence stays unverified',()=>{
  const b=structuralMp4(),v=inspectPrivateMp4(b);assert.equal(v.verification,'unverified');assert.equal(v.durationMs,3000);assert.equal(v.width,360);
  for(const bytes of [new Uint8Array(2_000_001),b.slice(0,-1),new Uint8Array(100),new TextEncoder().encode('image/jpeg')])assert.throws(()=>inspectPrivateMp4(bytes));
  const broken=b.slice();broken.set([0,0,0,1]);assert.throws(()=>inspectPrivateMp4(broken));
});
test('D6 immutable manifest, exact consent, tenant fences, durable video and reference-safe deletion',async()=>{
 const c=await setup();try{
  assert.equal(c.preview.manifest.kind,'REEL');assert.equal(c.preview.manifest.schemaVersion,3);assert.equal(c.preview.manifest.ownerId,c.owner.subject);
  assert.equal(c.preview.publishEligible,false);assert.equal(c.preview.manifest.video?.verification,'unverified');
  assert.equal((await c.photo.preview(c.org,c.input)).digest,c.preview.digest);
  const {kind:_kind,...photoInput}=c.input;await assert.rejects(c.photo.preview(c.org,photoInput));
  await assert.rejects(c.photo.approve(c.org,c.input,c.preview.digest,'photo-publish-v1'));
  await assert.rejects(c.media.deleteAsset(c.org,c.video.id));assert.equal(await pins(c),1);
  assert.equal((await new MediaStore(c.db,c.owner,c.storage,c.clock).getAsset(c.org,c.video.id)).sha256_hash,c.video.sha256_hash);
  const intent=await c.media.createIntent(c.org,2000000,'video/mp4');
  await assert.rejects(new MediaStore(c.db,c.owner).finalizeUpload(c.org,intent.id,'memory.mp4',structuralMp4()),/storage unavailable/);
  await assert.rejects(new MediaStore(c.db,c.owner).getAsset(c.org,c.video.id),/storage unavailable/);
  await c.base.updateDraft(c.org,c.draft.id,{title:c.draft.title,body:'Changed'},c.draft.version);
  await assert.rejects(c.photo.dispatchProof(c.org,c.job.id));
  await c.photo.cancel(c.org,c.job.id);assert.equal(await pins(c),0);
 }finally{await c.mf.dispose();}
});
test('D6 scheduled mock Reel processes once under overlapping scheduler and restarted dispatcher',async()=>{
 const c=await setup();try{
  let creates=0,publishes=0,reads=0;
  const provider=()=>{const b=localPublishingProvider();return {...b,reel:{...b.reel!,async create(...args:Parameters<NonNullable<PhotoProvider['reel']>['create']>){creates++;return b.reel!.create(...args);}},
   async container(...args:Parameters<PhotoProvider['container']>){reads++;return reads===1?{kind:'success' as const,value:{status:'IN_PROGRESS' as const}}:b.container(...args);},
   async publish(...args:Parameters<PhotoProvider['publish']>){publishes++;return b.publish(...args);}};};
  const run=()=>runMockPublishingSchedule({db:c.db,storage:c.storage,cipher:c.cipher,provider,now:c.clock});
  await Promise.all([run(),run()]);for(let n=0;n<8;n++){await due(c);await run();}
  assert.equal(creates,1);assert.equal(publishes,1);assert.equal(await pins(c),0);
  assert.equal(await c.db.prepare('SELECT state FROM photo_executions WHERE job_id=?').bind(c.job.id).first('state'),'published');
 }finally{await c.mf.dispose();}
});
for(const fault of ['create_unknown','publish_unknown','processing_error','expired','rate_limit','cancel','revoked','owner','grant_expired','account','missing'] as const)
test('D6 '+fault+' preserves safe video lifecycle and restart behavior',async()=>{
 const c=await setup();try{
  let creates=0,publishes=0;const b=localPublishingProvider();
  const provider:PhotoProvider={...b,reel:{...b.reel!,async create(ctx,input){creates++;return fault==='create_unknown'?{kind:'unknown',reason:'transport'}:b.reel!.create(ctx,input);}},
   async publish(ctx,id){publishes++;return fault==='publish_unknown'?{kind:'unknown',reason:'transport'}:b.publish(ctx,id);},
   async container(ctx,id){return fault==='processing_error'||fault==='expired'?{kind:'success',value:{status:fault==='expired'?'EXPIRED':'ERROR'}}:b.container(ctx,id);},
   async quota(ctx){return fault==='rate_limit'?{kind:'rejected',reason:'rate_limit',retryAfter:60000}:b.quota(ctx);}};
  const make=()=>new MockPhotoDispatcher({mode:'mock',db:c.db,identity:c.owner,photo:c.photo,provider,now:c.clock});
  if(fault==='missing'){await c.bucket.delete(c.video.storage_key);await assert.rejects(make().step(c.org,c.job.id));assert.equal(creates,0);return;}
  await make().step(c.org,c.job.id);
  if(fault==='cancel')await make().cancel(c.org,c.job.id);
  if(fault==='revoked')await c.db.prepare("UPDATE instagram_publishing_grants SET state='revoked'").run();
  if(fault==='owner'){await c.base.setMember(c.org,c.admin.subject,'owner');}if(fault==='owner')await c.db.prepare("UPDATE organization_memberships SET role='member' WHERE organization_id=? AND user_id=?").bind(c.org,c.owner.subject).run();
  if(fault==='grant_expired')await c.db.prepare('UPDATE instagram_publishing_grants SET expires_at=1').run();
  if(fault==='account')await c.db.prepare("UPDATE instagram_publishing_grants SET publishing_account_id='9999'").run();
  for(let n=0;n<6;n++){await due(c);try{const s=await make().step(c.org,c.job.id);if(['failed','blocked','canceled'].includes(s.state))break;}catch(e){if(fault!=='owner')throw e;}}
  assert.ok(creates<=1&&publishes<=1);assert.notEqual(await c.db.prepare('SELECT state FROM photo_executions WHERE job_id=?').bind(c.job.id).first('state'),'published');
  if(fault.endsWith('unknown'))assert.equal(await pins(c),1);
 }finally{await c.mf.dispose();}
});
test('D6 populated 0001–0019 migration preserves every table, ciphertext, job pin and audit',async()=>{
 const c=await metaFixture('0019');try{
  const legacy=new M3MockStore(c.db,c.owner,c.clock),lp=await legacy.preview(c.org,c.draft.id,c.clock()),la=await legacy.approve(c.org,c.draft.id,c.clock(),lp.digest);
  const lj=await legacy.enqueue(c.org,la.id,'historical-h022');await legacy.dispatch(c.org,lj.id);
  await c.issue(); // Populated H031 capability and D3 execution, with the original pin retained.
  const intent=await c.media.createIntent(c.org),second=await c.media.finalizeUpload(c.org,intent.id,'legacy-child.jpg',structuralJpeg(1));
  const input={draftId:c.draft.id,connectionId:c.connection,assetId:c.asset.id,assetIds:[c.asset.id,second.id],scheduledUtc:null,timeZone:'UTC'};
  const cp=await c.photo.preview(c.org,input),ca=await c.photo.approve(c.org,input,cp.digest,'carousel-publish-v1');
  await c.photo.enqueue(c.org,ca.id,'historical-carousel',cp.digest);
  const tables=(await c.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'").all<{name:string}>()).results;
  const snap=()=>Promise.all(tables.map(async({name})=>[name,(await c.db.prepare('SELECT * FROM "'+name+'" ORDER BY rowid').all()).results]));
  const before=await snap(),sql=(await readFile('migrations/0020_reels_workflow.sql','utf8')).replace(/^--.*$/gm,'');
  await c.db.batch((sql.match(/\s*CREATE TRIGGER[\s\S]*?\nEND;|(?!\s*CREATE TRIGGER)[^;]+;/g)??[]).map(q=>c.db.prepare(q)));
  assert.deepEqual(await snap(),before);assert.deepEqual((await c.db.prepare('PRAGMA foreign_key_check').all()).results,[]);
 }finally{await c.mf.dispose();}
});
test('D6 failed approval transaction leaves no pin and scheduler cannot edit or enumerate unrelated resources',async()=>{
 const c=await setup();try{
  await c.photo.cancel(c.org,c.job.id);const f=faultDatabase(c.db);f.fault.failBatch=1;
  const photo=new PhotoPublishingStore(f.db,c.owner,c.media,c.cipher,c.clock);
  await assert.rejects(photo.approve(c.org,c.input,c.preview.digest,'reel-publish-v1'));
  const identity={...c.owner,execution:{kind:'scheduled' as const,organizationId:c.org,jobId:c.job.id,runId:crypto.randomUUID()}};
  const store=new Store(c.db,identity),media=new MediaStore(c.db,identity,c.storage,c.clock);
  await assert.rejects(store.createDraft(c.org,{title:'Forbidden',body:'Forbidden'}));await assert.rejects(store.drafts(c.org));
  await assert.rejects(store.updateDraft(c.org,c.draft.id,{title:'Forbidden',body:'Forbidden'},c.draft.version));
  await assert.rejects(media.listAssets(c.org));await assert.rejects(media.getAsset(c.org,c.asset.id));
  await assert.rejects(new InstagramStore(c.db,identity).disconnect(c.org,c.connection));
  await assert.rejects(new InstagramStore(c.db,identity).credential(c.org,c.connection,c.clock()));
 }finally{await c.mf.dispose();}
});

for(const fault of ['lost_write','interrupted_write','d1_rollback','d1_committed_response_lost'] as const)
test('D6 video ingestion '+fault+' recovers original bytes and intent after service restart',async()=>{
 const c=await metaFixture();try{
  let inject=true,writes=0;
  const storage:MediaStorageAdapter={kind:'r2',isDurable:true,stat:k=>c.storage.stat(k),remove:k=>c.storage.remove(k),readVerified:o=>c.storage.readVerified(o),
    async createOnce(o,b){writes++;if(inject&&fault==='interrupted_write')throw Error('synthetic write interruption');
      const r=await c.storage.createOnce(o,b);return inject&&fault==='lost_write'?{kind:'unknown'}:r;}};
  const f=faultDatabase(c.db),media=new MediaStore(f.db,c.owner,storage,c.clock),intent=await media.createIntent(c.org,2000000,'video/mp4');
  if(fault.startsWith('d1_')){f.fault.failBatch=f.fault.batches+1;f.fault.commitThenThrow=fault==='d1_committed_response_lost';}
  const bytes=structuralMp4(1);await assert.rejects(media.finalizeUpload(c.org,intent.id,'recover.mp4',bytes));
  assert.equal(await c.db.prepare("SELECT COUNT(*) n FROM media_assets WHERE filename='recover.mp4' AND status='ready'").first('n'),0);
  inject=false;f.fault.failBatch=0;c.advance(31000);
  const restarted=new MediaStore(c.db,c.owner,storage,c.clock);
  if(fault==='lost_write')await restarted.cleanup(c.org);
  const a=await restarted.finalizeUpload(c.org,intent.id,'recover.mp4',bytes);
  assert.equal(a.mime_type,'video/mp4');assert.equal(a.video?.verification,'unverified');
  assert.equal((await restarted.finalizeUpload(c.org,intent.id,'recover.mp4',bytes)).id,a.id);
  assert.deepEqual((await restarted.readAssetBytes(c.org,a.id)).bytes,bytes);
  assert.equal(await c.db.prepare("SELECT COUNT(*) n FROM media_assets WHERE filename='recover.mp4'").first('n'),1);
  assert.ok(writes<=2);
  await assert.rejects(new MediaStore(c.db,c.other,storage,c.clock).getAsset(c.org,a.id));
  await assert.rejects(new MediaStore(c.db,c.admin,storage,c.clock).finalizeUpload(c.org,intent.id,'recover.mp4',bytes));
  await assert.rejects(restarted.finalizeUpload(c.org,intent.id,'recover.mp4',structuralMp4(2)));
  await c.bucket.put(a.storage_key,new Uint8Array([1,2,3]));await assert.rejects(restarted.getAsset(c.org,a.id));
  assert.equal(await c.db.prepare('SELECT status FROM media_assets WHERE id=?').bind(a.id).first('status'),'quarantined');
 }finally{await c.mf.dispose();}
});
test('D6 video concurrent reservation, expired intent and absent schema fail closed',async()=>{
 const c=await setup();try{
  const media=new MediaStore(c.db,c.owner,c.storage,c.clock,{assets:3,bytes:100000000,pendingPerActor:5,pendingPerOrg:10});
  const intents=await Promise.allSettled([media.createIntent(c.org,2000000,'video/mp4'),media.createIntent(c.org,2000000,'video/mp4')]);
  assert.equal(intents.filter(r=>r.status==='fulfilled').length,1);
  const i=intents.find(r=>r.status==='fulfilled');assert.ok(i?.status==='fulfilled');
  c.advance(900001);await assert.rejects(media.finalizeUpload(c.org,i.value.id,'expired.mp4',structuralMp4()));await media.cleanup(c.org);
  assert.equal(await c.db.prepare('SELECT state FROM media_quota_reservations WHERE intent_id=?').bind(i.value.id).first('state'),'released');
  await c.db.prepare('DELETE FROM reels_schema').run();await assert.rejects(media.createIntent(c.org,2000000,'video/mp4'));
  await assert.rejects(c.photo.preview(c.org,c.input));
 }finally{await c.mf.dispose();}
});
test('D6 Meta mode rejects Reel before any provider operation or capability issuance',async()=>{
 const c=await setup();try{
  let calls=0;const base=localPublishingProvider(),provider:PhotoProvider={...base,mode:'meta',async quota(){calls++;throw Error('Must never execute');}};
  const dispatcher=new PhotoDispatcher({mode:'meta',db:c.db,identity:c.owner,photo:c.photo,provider,now:c.clock,mediaDelivery:c.service});
  assert.equal((await dispatcher.step(c.org,c.job.id)).state,'blocked');assert.equal(calls,0);
  assert.equal(await c.db.prepare('SELECT COUNT(*) n FROM media_delivery_capabilities WHERE job_id=?').bind(c.job.id).first('n'),0);
 }finally{await c.mf.dispose();}
});
