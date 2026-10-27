import {test} from 'node:test';
import assert from 'node:assert/strict';
import {metaFixture} from './helpers/meta-photo-fixtures.ts';
import {verification,syntheticInspector} from './helpers/verification-fixtures.ts';
import {structuralMp4} from './helpers/reel-fixtures.ts';
import {structuralJpeg,faultDatabase} from './helpers/media-fixtures.ts';
import {MediaDeliveryService} from '../apps/mcp-server/src/media-delivery.ts';
import {MediaCapabilitySigner} from '../packages/security/src/media-capability.ts';
import {boundedMediaRange} from '../apps/mcp-server/src/media-range.ts';
import {maintainMediaEvidence,mediaOperationalStatus} from '../apps/mcp-server/src/media-operations.ts';
import {runMockPublishingSchedule} from '../apps/mcp-server/src/publishing-scheduler.ts';
import {localPublishingProvider} from '../apps/mcp-server/src/local-studio.ts';
import {createSimulatedMetaPhotoDispatcher} from '../apps/mcp-server/src/meta-photo-dispatch.ts';

async function setup(kind:'PHOTO'|'CAROUSEL'|'REEL'='PHOTO'){
 const c=await metaFixture();try{
  let job=c.job,assets=[c.asset];
  if(kind!=='PHOTO'){
   await c.photo.cancel(c.org,c.job.id);const i=await c.media.createIntent(c.org,2000000,kind==='REEL'?'video/mp4':'image/jpeg');
   const added=await c.media.finalizeUpload(c.org,i.id,kind==='REEL'?'reel.mp4':'child.jpg',kind==='REEL'?structuralMp4():structuralJpeg(1));
   assets=kind==='REEL'?[added]:[c.asset,added];
   const input={draftId:c.draft.id,connectionId:c.connection,assetId:assets[0]!.id,scheduledUtc:null,timeZone:'UTC',...(kind==='REEL'?{kind:'REEL' as const}:{assetIds:assets.map(a=>a.id)})};
   const p=await c.photo.preview(c.org,input),a=await c.photo.approve(c.org,input,p.digest,kind==='REEL'?'reel-publish-v1':'carousel-publish-v1');job=await c.photo.enqueue(c.org,a.id,'verified-delivery',p.digest);
  }
  const v=verification(c);for(const a of assets)assert.equal((await v.run(c.owner,c.org,a.id)).state,'verified');
  const flags={delivery:true,publishing:true};
  const options={...c.options,verifier:null,verification:v,enabled:()=>flags.delivery,publishingEnabled:()=>flags.publishing};
  const service=new MediaDeliveryService(options),lease=crypto.randomUUID();
  await c.db.batch([c.db.prepare("INSERT INTO photo_executions(organization_id,job_id,state,lease_token,lease_until,next_at,updated_at) VALUES(?,?,'claimed',?,?,?,?)").bind(c.org,job.id,lease,c.clock()+30000,c.clock(),c.clock()),
   c.db.prepare('UPDATE photo_jobs SET lease_token=?,lease_until=?,attempts=1 WHERE organization_id=? AND id=?').bind(lease,c.clock()+30000,c.org,job.id)]);
  const urls=[];for(const a of assets)urls.push(await service.issue(c.owner,c.org,job.id,lease,a.id));
  await c.db.prepare("UPDATE photo_executions SET state='creating' WHERE job_id=?").bind(job.id).run();
  return {...c,job,assets,urls,service,options,v,flags};
 }catch(e){await c.mf.dispose();throw e;}
}
test('H3 valid signatures cannot substitute tenant, job, asset or purpose; owner revocation denies bytes',async()=>{
 const c=await setup('CAROUSEL');try{
  const original=c.urls[0]!,prefix=original.slice(0,original.lastIndexOf('/')+1);
  const payload=await c.signer.verify(original.slice(prefix.length),Math.floor(c.clock()/1000));assert.ok(payload);
  for(const change of [{org:c.org2},{job:crypto.randomUUID()},{asset:c.assets[1]!.id},{purpose:'reel' as const}]){
   const {token}=await c.signer.mint({...payload,...change});
   assert.ok(await c.signer.verify(token,Math.floor(c.clock()/1000)));
   const denied=await c.service.fetch(new Request(prefix+token));assert.notEqual(denied.status,200);assert.equal((await denied.arrayBuffer()).byteLength,0);
  }
  await assert.rejects(c.service.issue(c.other,c.org,c.job.id,c.lease,c.assets[0]!.id));
  assert.equal((await c.service.fetch(new Request(original))).status,200);
  await c.base.setMember(c.org,c.admin.subject,'owner');
  await c.db.prepare("UPDATE organization_memberships SET status='removed' WHERE organization_id=? AND user_id=?").bind(c.org,c.owner.subject).run();
  const revoked=await c.service.fetch(new Request(original));assert.notEqual(revoked.status,200);assert.equal((await revoked.arrayBuffer()).byteLength,0);
 }finally{await c.mf.dispose();}
});
for(const kind of ['PHOTO','CAROUSEL','REEL'] as const)test('H3 '+kind+' exact signed delivery survives restart; synthetic evidence never enables real origin',async()=>{
 const c=await setup(kind);try{
  for(let i=0;i<c.urls.length;i++){
   const r=await new MediaDeliveryService(c.options).fetch(new Request(c.urls[i]!));assert.equal(r.status,200);
   assert.equal(r.headers.get('content-type'),c.assets[i]!.mime_type);
   assert.deepEqual(new Uint8Array(await r.arrayBuffer()),(await c.media.readAssetBytes(c.org,c.assets[i]!.id)).bytes);
  }
  await assert.rejects(c.service.issue(c.owner,c.org,c.job.id,c.lease)); // no replacement for a lost mint response
  c.flags.publishing=false;assert.notEqual((await c.service.fetch(new Request(c.urls[0]!))).status,200);
  const production=new MediaDeliveryService({...c.options,origin:'https://approved.invalid',synthetic:false});
  assert.notEqual((await production.fetch(new Request(c.urls[0]!.replace('http://127.0.0.1:8788','https://approved.invalid')))).status,200);
 }finally{await c.mf.dispose();}
});
test('H3 Reel bounded ranges, suffix/open ranges, HEAD, If-Range and malformed ranges',async()=>{
 const c=await setup('REEL');try{
  const bytes=(await c.media.readAssetBytes(c.org,c.assets[0]!.id)).bytes,url=c.urls[0]!;
  const r=await c.service.fetch(new Request(url,{headers:{range:'bytes=0-15'}}));assert.equal(r.status,206);assert.equal(r.headers.get('content-range'),`bytes 0-15/${bytes.length}`);assert.equal((await r.arrayBuffer()).byteLength,16);
  const suffix=await c.service.fetch(new Request(url,{headers:{range:'bytes=-4'}}));assert.deepEqual(new Uint8Array(await suffix.arrayBuffer()),bytes.slice(-4));
  const head=await c.service.fetch(new Request(url,{method:'HEAD',headers:{range:'bytes=0-2'}}));assert.equal(head.status,200);assert.equal(head.headers.get('content-length'),String(bytes.length));assert.equal((await head.arrayBuffer()).byteLength,0);
  assert.equal((await c.service.fetch(new Request(url,{headers:{range:'bytes=0-2','if-range':'"other"'}}))).status,200);
  for(const range of ['bytes=0-1,4-5','bytes=999999-','bytes=-0'])assert.equal((await c.service.fetch(new Request(url,{headers:{range}}))).status,416);
  for(let n=0;n<3;n++)await c.service.fetch(new Request(url,{headers:{range:'bytes=0-0'}}));
  assert.equal((await c.service.fetch(new Request(url,{headers:{range:'bytes=0-0'}}))).status,429);
  assert.equal(await c.db.prepare('SELECT reserved_bytes FROM media_delivery_verified WHERE job_id=?').bind(c.job.id).first('reserved_bytes'),20000000);
 }finally{await c.mf.dispose();}
});
for(const fault of ['tamper','expired','generation','revoked','cancel','pin','corrupt','policy','method','disabled'] as const)
test('H3 '+fault+' prevents verified media bytes',async()=>{
 const c=await setup('REEL');try{
  let url=c.urls[0]!,method='GET';
  if(fault==='tamper')url=url.slice(0,-1)+(url.endsWith('a')?'b':'a');
  if(fault==='expired')c.advance(900001);
  if(fault==='generation')await c.db.prepare('UPDATE instagram_credentials SET connection_generation=connection_generation+1').run();
  if(fault==='revoked')await c.db.prepare("UPDATE instagram_publishing_grants SET state='revoked'").run();
  if(fault==='cancel')await c.db.prepare('UPDATE photo_executions SET cancel_requested=1 WHERE job_id=?').bind(c.job.id).run();
  if(fault==='pin')await c.db.prepare("DELETE FROM media_references WHERE reference_type='job' AND reference_id=?").bind(c.job.id).run();
  if(fault==='corrupt')await c.bucket.put(c.assets[0]!.storage_key,new Uint8Array([1]));
  if(fault==='method')method='POST';if(fault==='disabled')c.flags.delivery=false;
  const service=fault==='policy'?new MediaDeliveryService({...c.options,verification:verification(c,{...syntheticInspector,version:'2'})}):c.service;
  const r=await service.fetch(new Request(url,{method}));assert.notEqual(r.status,200);assert.equal((await r.arrayBuffer()).byteLength,0);
 }finally{await c.mf.dispose();}
});
test('H3 signing key rotation, retirement and D1 rollback preserve safe delivery',async()=>{
 const c=await setup();try{
  const key=crypto.getRandomValues(new Uint8Array(32)),overlap=await MediaCapabilitySigner.create([{kid:'two',key},{kid:'one',key:c.signingKey,verifyUntil:Math.floor(c.clock()/1000)+3600}],'two');
  assert.equal((await new MediaDeliveryService({...c.options,signer:overlap}).fetch(new Request(c.urls[0]!))).status,200);
  const retired=await MediaCapabilitySigner.create([{kid:'two',key}],'two');assert.notEqual((await new MediaDeliveryService({...c.options,signer:retired}).fetch(new Request(c.urls[0]!))).status,200);
  const f=faultDatabase(c.db);f.fault.failBatch=1;const before=await c.db.prepare('SELECT total_requests FROM media_delivery_verified').first('total_requests');
  assert.equal((await new MediaDeliveryService({...c.options,db:f.db}).fetch(new Request(c.urls[0]!))).status,503);
  assert.equal(await c.db.prepare('SELECT total_requests FROM media_delivery_verified').first('total_requests'),before);
 }finally{await c.mf.dispose();}
});
test('H5 owner diagnostics and bounded retirement never release uncertain pins',async()=>{
 const c=await setup('REEL');try{
  await c.db.prepare("UPDATE photo_executions SET state='publish_unknown' WHERE job_id=?").bind(c.job.id).run();c.advance(900001);
  await assert.rejects(mediaOperationalStatus(c.db,c.admin,c.org,c.clock()));await assert.rejects(maintainMediaEvidence(c.db,c.other,c.org,c.clock()));
  const status=await mediaOperationalStatus(c.db,c.owner,c.org,c.clock());assert.ok(status.summary);
  assert.equal((await maintainMediaEvidence(c.db,c.owner,c.org,c.clock())).capabilities,1);
  assert.equal((await maintainMediaEvidence(c.db,c.owner,c.org,c.clock())).capabilities,0);
  assert.equal(await c.db.prepare("SELECT COUNT(*) n FROM media_references WHERE reference_type='job' AND reference_id=?").bind(c.job.id).first('n'),1);
 }finally{await c.mf.dispose();}
});
test('H5 pre-claim failure backs off so a later due job can proceed',async()=>{
 const c=await metaFixture();try{
  const i=await c.media.createIntent(c.org),a=await c.media.finalizeUpload(c.org,i.id,'next.jpg',structuralJpeg(2));
  const input={draftId:c.draft.id,connectionId:c.connection,assetId:a.id,scheduledUtc:null,timeZone:'UTC'},p=await c.photo.preview(c.org,input),ap=await c.photo.approve(c.org,input,p.digest,'photo-publish-v1');
  const j=await c.photo.enqueue(c.org,ap.id,'fairness-job-next',p.digest);await c.bucket.delete(c.asset.storage_key);
  const run=()=>runMockPublishingSchedule({db:c.db,storage:c.storage,cipher:c.cipher,provider:localPublishingProvider,limit:1,now:c.clock});
  await run();await run();assert.equal(await c.db.prepare('SELECT state FROM photo_executions WHERE job_id=?').bind(j.id).first('state'),'processing');
  assert.ok(Number(await c.db.prepare('SELECT next_at FROM publishing_scheduler_backoff WHERE job_id=?').bind(c.job.id).first('next_at'))>c.clock());
 }finally{await c.mf.dispose();}
});
test('H3 range parser rejects amplification without numeric overflow',()=>{
 for(const range of ['bytes=9007199254740993-','bytes=0-1,2-3','bytes=3-1'])assert.equal(boundedMediaRange(new Request('http://local',{headers:{range}}),10,'"x"').status,416);
 assert.equal(boundedMediaRange(new Request('http://local',{headers:{range:'items=0-1'}}),10,'"x"').status,200);
 assert.deepEqual(boundedMediaRange(new Request('http://local',{headers:{range:'bytes=4-'}}),10,'"x"'),{status:206,start:4,end:9});
});
test('H4 exact attestation, signed fetch and shared D3 dispatcher complete once with terminal cleanup',async()=>{
 const c=await metaFixture();try{
  const v=verification(c);assert.equal((await v.run(c.owner,c.org,c.asset.id)).state,'verified');
  const service=new MediaDeliveryService({...c.options,verifier:null,verification:v,publishingEnabled:()=>true});let creates=0,publishes=0;
  const fetch:typeof globalThis.fetch=async(input,init)=>{
   const url=new URL(String(input)),body=new URLSearchParams(String(init?.body??''));assert.equal(url.origin,'https://graph.instagram.com');
   if(url.pathname.endsWith('/content_publishing_limit'))return Response.json({data:[{quota_usage:0,config:{quota_total:100,quota_duration:86400}}]});
   if(url.pathname.endsWith('/media')){creates++;assert.equal((await service.fetch(new Request(body.get('image_url')!))).status,200);return Response.json({id:'3333'});}
   if(url.pathname.endsWith('/media_publish')){publishes++;return Response.json({id:'4444'});}
   if(url.pathname.endsWith('/3333'))return Response.json({status_code:'FINISHED'});
   return Response.json({id:'4444',owner:{id:'2222'},media_type:'IMAGE'});
  };
  const make=()=>createSimulatedMetaPhotoDispatcher({db:c.db,identity:c.owner,photo:c.photo,mediaDelivery:service,organizationId:c.org,jobId:c.job.id,now:c.clock},{kind:'simulated',fetch});
  await make().step(c.org,c.job.id);c.advance(60000);await make().step(c.org,c.job.id);await make().step(c.org,c.job.id);await make().step(c.org,c.job.id);
  assert.equal((await make().status(c.org,c.job.id)).state,'published');assert.equal(creates,1);assert.equal(publishes,1);
  assert.equal(await c.db.prepare("SELECT COUNT(*) n FROM media_references WHERE reference_type='job' AND reference_id=?").bind(c.job.id).first('n'),0);
 }finally{await c.mf.dispose();}
});
