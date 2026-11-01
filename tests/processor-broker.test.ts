import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {computeMediaHash} from '@aiwebc/security';
import {fixture} from './helpers/media-fixtures.ts';
import {ProcessorReplayStore} from '../apps/mcp-server/src/processor-replay.ts';
import {ProcessorAuthorization,signProcessorGrant,type ProcessorGrant} from '../apps/mcp-server/src/processor-authorization.ts';
import {ProcessorBroker,BrokeredJpegProcessor,currentProcessorJob} from '../apps/mcp-server/src/processor-broker.ts';
import {RawMediaProcessing} from '../apps/mcp-server/src/raw-media-processing.ts';
const policy='jpeg-srgb-normalize-v1',version='synthetic-f7';
async function setup(){
 const c=await fixture(),key=await crypto.subtle.generateKey({name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
 const keys=new Map([['k1',{key,notAfter:c.clock()+60000}]]);
 const source=new Uint8Array(await readFile('tests/fixtures/jpeg/baseline.jpg'));
 const output=new Uint8Array(await readFile('tests/fixtures/jpeg/normalized-srgb.jpg'));
 let calls=0;
 const decoder={async decode(bytes:Uint8Array){calls++;return {bytes:output,sourceHash:await computeMediaHash(bytes),
  outputHash:await computeMediaHash(output),width:640,height:480,policy,providerVersion:version,assurance:'unaccepted' as const,publishEligible:false as const};}};
 const replay=new ProcessorReplayStore(c.db,'local',c.clock);
 const authorized=currentProcessorJob(c.db,c.owner,c.org,()=>true,c.clock);
 const auth=new ProcessorAuthorization('local',keys,replay,authorized,c.clock);
 const broker=new ProcessorBroker(auth,decoder),normalizer=new BrokeredJpegProcessor(broker,key,'k1','local',version,c.clock);
 const flow=new RawMediaProcessing(c.db,c.owner,c.storage,normalizer,()=>true,c.clock);
 const intent=await c.store.createIntent(c.org),job=await flow.upload(c.org,intent.id,source,'image/jpeg');
 const lease=crypto.randomUUID();
 const grant:ProcessorGrant={environment:'local',tenant:await computeMediaHash(new TextEncoder().encode(c.org)),
  job:job.id,nonce:crypto.randomUUID(),issuedAt:Math.floor(c.clock()/1000),sourceHash:await computeMediaHash(source),
  keyId:'k1',policy,processorVersion:version,lease};
 const claim=()=>c.db.prepare("UPDATE media_processing_jobs SET state='processing',lease=?,lease_until=? WHERE id=?")
  .bind(lease,c.clock()+60000,job.id).run();
 return {...c,key,keys,source,decoder,replay,auth,broker,normalizer,flow,intent,job,grant,claim,calls:()=>calls};
}
test('F7 broker composes F6 raw/evidence flow without promoting publishing trust',async()=>{
 const c=await setup();try{
  const result=await c.flow.process(c.org,c.job.id);
  assert.equal(result.publishEligible,false);assert.equal(c.calls(),1);
  assert.equal((await c.flow.process(c.org,c.job.id)).asset.id,result.asset.id);assert.equal(c.calls(),1);
  assert.equal(await c.db.prepare('SELECT COUNT(*) FROM processor_replay_claims').first('COUNT(*)'),1);
 }finally{await c.mf.dispose();}
});
test('F7 broker denies wrong tenant/job/policy/version/lease and current owner revocation',async()=>{
 const c=await setup();try{
  await c.claim();
  for(const patch of [{tenant:'a'.repeat(64)},{job:crypto.randomUUID()},{lease:crypto.randomUUID()},
   {policy:'different'},{processorVersion:'wrong'},{environment:'staging' as const}]){
   const g={...c.grant,...patch};await assert.rejects(c.broker.process(g,await signProcessorGrant(c.key,g),c.source));
  }
  await c.db.prepare("UPDATE users SET status='disabled' WHERE id=?").bind(c.owner.subject).run();
  await assert.rejects(c.broker.process(c.grant,await signProcessorGrant(c.key,c.grant),c.source));assert.equal(c.calls(),0);
 }finally{await c.mf.dispose();}
});
test('F7 failure consumes nonce; independent broker cannot execute it again',async()=>{
 const c=await setup();try{
  await c.claim();const signature=await signProcessorGrant(c.key,c.grant);
  c.decoder.decode=async()=>{throw new Error('synthetic decoder failure');};
  await assert.rejects(c.broker.process(c.grant,signature,c.source));
  const next=new ProcessorBroker(c.auth,{decode:async()=>{assert.fail('replay reached decoder');}});
  await assert.rejects(next.process(c.grant,signature,c.source));
 }finally{await c.mf.dispose();}
});
test('F7 authorization snapshots input and rechecks rotation/time after durable claim',async()=>{
 const c=await setup();try{
  const original=c.replay.claim.bind(c.replay),signature=await signProcessorGrant(c.key,c.grant);
  let allowed=true;
  const auth=new ProcessorAuthorization('local',c.keys,c.replay,async()=>allowed,c.clock);
  c.replay.claim=async(n,t)=>{await original(n,t);allowed=false;};
  await assert.rejects(auth.consume(c.grant,signature,c.source));
  allowed=true;c.replay.claim=async(n,t)=>{await original(n,t);c.keys.delete('k1');};
  const second={...c.grant,nonce:crypto.randomUUID()};
  await assert.rejects(auth.consume(second,await signProcessorGrant(c.key,second),c.source));
  c.keys.set('k1',{key:c.key,notAfter:c.clock()+100000});
  c.replay.claim=async(n,t)=>{await original(n,t);c.advance(31000);};
  const third={...c.grant,nonce:crypto.randomUUID()};
  await assert.rejects(auth.consume(third,await signProcessorGrant(c.key,third),c.source));
  assert.equal(await c.db.prepare('SELECT COUNT(*) AS n FROM processor_replay_claims').first('n'),3);
 }finally{await c.mf.dispose();}
});
test('F7 cleanup holds quota until durable quiescence, preserves evidence and is idempotent',async()=>{
 const c=await setup();try{
  await c.flow.process(c.org,c.job.id);await c.flow.discard(c.org,c.job.id);
  assert.equal((await c.flow.releaseDiscardedQuota(c.org,c.job.id)).quotaHeld,true);
  assert.equal((await c.flow.releaseDiscardedQuota(c.org,c.job.id,{confirm:async()=>false})).quotaHeld,true);
  await assert.rejects(c.flow.releaseDiscardedQuota(c.org,c.job.id,{confirm:async()=>{throw Error('offline');}}));
  const authority={confirm:async(input:{jobId:string})=>input.jobId===c.job.id};
  assert.deepEqual(await c.flow.releaseDiscardedQuota(c.org,c.job.id,authority),{released:true,quotaHeld:false});
  assert.deepEqual(await c.flow.releaseDiscardedQuota(c.org,c.job.id,authority),{released:false,quotaHeld:false});
  assert.equal(await c.db.prepare('SELECT COUNT(*) AS n FROM media_processing_evidence').first('n'),1);
  assert.equal(await c.db.prepare("SELECT COUNT(*) AS n FROM media_processing_events WHERE state='raw_quota_released'").first('n'),1);
  await assert.rejects(c.db.prepare("UPDATE media_processing_jobs SET state='raw_ready' WHERE id=?").bind(c.job.id).run());
  await assert.rejects(c.flow.diagnostics(c.org2,c.job.id));
 }finally{await c.mf.dispose();}
});
test('F7 reconciles a lost raw acknowledgement only after exact bytes exist',async()=>{
 const c=await setup();try{
  await c.db.prepare("UPDATE media_processing_jobs SET state='raw_pending' WHERE id=?").bind(c.job.id).run();
  const row=await c.db.prepare('SELECT source_key FROM media_processing_jobs WHERE id=?').bind(c.job.id).first<{source_key:string}>();
  await c.storage.remove(row!.source_key);
  await assert.rejects(c.flow.reconcileRaw(c.org,c.job.id));
  await c.storage.createOnce({key:row!.source_key,sha256:c.grant.sourceHash,bytes:c.source.length},c.source);
  assert.equal((await c.flow.reconcileRaw(c.org,c.job.id)).state,'raw_ready');assert.equal(c.calls(),0);
 }finally{await c.mf.dispose();}
});
