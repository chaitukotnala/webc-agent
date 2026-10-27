import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {metaFixture} from './helpers/meta-photo-fixtures.ts';
import {structuralMp4} from './helpers/reel-fixtures.ts';
import {faultDatabase,structuralJpeg} from './helpers/media-fixtures.ts';
import {MediaStore} from '@aiwebc/data';
import {MediaVerificationService,type MediaVerificationProvider} from '../apps/mcp-server/src/media-verification.ts';
import {CloudflareJpegCandidate,IsolatedMediaInspectionProvider} from '../apps/mcp-server/src/media-processing-providers.ts';
import type {ImagesBinding,Fetcher} from '@cloudflare/workers-types';
import {assertPrivateJpegEnvelope} from '../apps/mcp-server/src/jpeg-privacy-envelope.ts';

/** Synthetic protocol evidence only; never a decoder/color/privacy oracle. */
export const syntheticInspector:MediaVerificationProvider={id:'synthetic-inspector',version:'1',assurance:'synthetic',async inspect(_bytes,input){return {
 sourceHash:input.sourceHash,outputHash:input.sourceHash,metadataHash:input.metadataHash,policy:input.policy,providerVersion:'1',
 checks:{decoded:true,privacy:true,resources:true,orientation:true,color:true,container:true,codecs:true,sync:true}};}};
export function verification(c:Awaited<ReturnType<typeof metaFixture>>,provider:MediaVerificationProvider=syntheticInspector,db=c.db){return new MediaVerificationService({db,media:identity=>new MediaStore(db,identity,c.storage,c.clock),providers:{'image/jpeg':provider,'video/mp4':provider},synthetic:true,now:c.clock});}

test('H1/H2 exact-byte synthetic attestation is durable, bounded and never trusted',async()=>{
 const c=await metaFixture();try{
  const v=verification(c);const [a,b]=await Promise.all([v.run(c.owner,c.org,c.asset.id),v.run(c.owner,c.org,c.asset.id)]);
  assert.equal(a.id,b.id);assert.equal((await v.run(c.owner,c.org,c.asset.id)).state,'verified');
  assert.equal(await v.attestation(c.asset),null);assert.equal((await verification(c).attestation(c.asset,true))?.assurance,'synthetic');
  assert.equal(await verification(c,{...syntheticInspector,version:'2'}).attestation(c.asset,true),null);
  await assert.rejects(v.run(c.other,c.org,c.asset.id));await assert.rejects(v.run(c.admin,c.org,c.asset.id));
  c.advance(86400001);assert.equal(await v.attestation(c.asset,true),null);
  const renewed=await v.run(c.owner,c.org,c.asset.id);assert.equal(renewed.state,'verified');assert.notEqual(renewed.id,a.id);
  assert.equal(await c.db.prepare('SELECT COUNT(*) n FROM media_verifications WHERE asset_id=?').bind(c.asset.id).first('n'),2);
 }finally{await c.mf.dispose();}
});
for(const field of ['sourceHash','outputHash','metadataHash','policy','color','privacy','decoded','resources'] as const)
test('H1/H2 rejects incomplete or substituted '+field+' evidence',async()=>{
 const c=await metaFixture();try{
  const provider={...syntheticInspector,async inspect(...args:Parameters<MediaVerificationProvider['inspect']>){const r=await syntheticInspector.inspect(...args);
   if(['color','privacy','decoded','resources'].includes(field))r.checks[field as 'color']=false;else r[field as 'sourceHash']='incorrect';return r;}};
  const v=verification(c,provider);assert.equal((await v.run(c.owner,c.org,c.asset.id)).state,'rejected');assert.equal(await v.attestation(c.asset,true),null);
 }finally{await c.mf.dispose();}
});
test('H2 video evidence is separate from structural metadata; unaccepted provider never receives bytes',async()=>{
 const c=await metaFixture();try{
  const i=await c.media.createIntent(c.org,2000000,'video/mp4'),video=await c.media.finalizeUpload(c.org,i.id,'synthetic.mp4',structuralMp4());
  let calls=0;const v=verification(c,{...syntheticInspector,id:'unaccepted-inspector',assurance:'unaccepted',async inspect(){calls++;throw Error('no');}});
  assert.equal((await v.run(c.owner,c.org,video.id)).state,'blocked');assert.equal(calls,0);
  const accepted=verification(c);assert.equal((await accepted.run(c.owner,c.org,video.id)).state,'verified');
  assert.equal(await accepted.attestation(video),null);assert.equal((await c.media.getAsset(c.org,video.id)).video?.verification,'unverified');
 }finally{await c.mf.dispose();}
});
test('H1/H2 verification interruption, lost commit and R2 corruption fail closed',async()=>{
 const c=await metaFixture();try{
  const f=faultDatabase(c.db);f.fault.failBatch=1;f.fault.commitThenThrow=true;
  await assert.rejects(verification(c,syntheticInspector,f.db).run(c.owner,c.org,c.asset.id));
  assert.equal((await verification(c).run(c.owner,c.org,c.asset.id)).state,'verified');
  await c.bucket.put(c.asset.storage_key,new Uint8Array([1]));await assert.rejects(verification(c).run(c.owner,c.org,c.asset.id));
 }finally{await c.mf.dispose();}
});
test('H1 candidate transformation is never attestation and rejects malformed input/output',async()=>{
 const b=structuralJpeg(),binding={info:async()=>({format:'image/jpeg',width:1080,height:1080}),input:()=>({transform(){return this;},output:async()=>({contentType:()=> 'image/jpeg',image:()=>new Blob([b.slice()]).stream()})})} as unknown as Pick<ImagesBinding,'input'|'info'>;
 const adapter=new CloudflareJpegCandidate(binding),candidate=await adapter.normalize(b);assert.equal(candidate.verified,false);assert.equal(candidate.publishEligible,false);
 await assert.rejects(adapter.normalize(b.slice(0,-2)));await assert.rejects(adapter.normalize(new Uint8Array(2000001)));
 await assert.rejects(new CloudflareJpegCandidate({...binding,info:async()=>({format:'image/jpeg',fileSize:100,width:50000,height:50000})}).normalize(b));
});
test('H2 isolated service boundary is fixed, bounded, unaccepted and rejects malformed evidence',async()=>{
 let calls=0;const binding={async fetch(url:string,init:RequestInit){calls++;assert.equal(url,'https://media-verifier.internal/v1/verify');assert.equal(init.redirect,'manual');return Response.json({trusted:true});}} as unknown as Pick<Fetcher,'fetch'>;
 const p=new IsolatedMediaInspectionProvider(binding);assert.equal(p.assurance,'unaccepted');await assert.rejects(p.inspect(structuralMp4(),{requestId:'test',sourceHash:'a'.repeat(64),metadataHash:'b'.repeat(64),policy:'mp4-private-v1',mime:'video/mp4'},new AbortController().signal));assert.equal(calls,1);
});
test('H4 populated 0020 to hardening preserves all historical rows and foreign keys',async()=>{
 const c=await metaFixture('0020');try{
  await c.issue();const tables=(await c.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'").all<{name:string}>()).results;
  const snap=()=>Promise.all(tables.map(async({name})=>[name,(await c.db.prepare('SELECT * FROM "'+name+'" ORDER BY rowid').all()).results]));const before=await snap();
  for(const file of ['0021_media_hardening.sql','0022_verified_media_delivery.sql']){
   const sql=(await readFile('migrations/'+file,'utf8')).replace(/^--.*$/gm,'');
   await c.db.batch((sql.match(/\s*CREATE TRIGGER[\s\S]*?\nEND;|(?!\s*CREATE TRIGGER)[^;]+;/g)??[]).map(s=>c.db.prepare(s)));
  }
  assert.deepEqual(await snap(),before);assert.deepEqual((await c.db.prepare('PRAGMA foreign_key_check').all()).results,[]);
 }finally{await c.mf.dispose();}
});
test('H1 privacy envelope rejects EXIF/GPS, ICC, CMYK marker, comments, thumbnails and trailing polyglots',()=>{
 const b=structuralJpeg();assert.doesNotThrow(()=>assertPrivateJpegEnvelope(b));
 for(const marker of [0xe1,0xe2,0xee,0xfe]){
  const segment=new Uint8Array([255,marker,0,4,65,66]);
  for(const position of [2,b.length-2]){const bad=new Uint8Array(b.length+segment.length);bad.set(b.subarray(0,position));bad.set(segment,position);bad.set(b.subarray(position),position+segment.length);assert.throws(()=>assertPrivateJpegEnvelope(bad));}
 }
 const thumb=new Uint8Array([255,216,255,224,0,16,74,70,73,70,0,1,1,0,0,1,0,1,1,1,255,217]);assert.throws(()=>assertPrivateJpegEnvelope(thumb));
 assert.throws(()=>assertPrivateJpegEnvelope(new Uint8Array([...b,60,115,99,114,105,112,116,62])));
 assert.throws(()=>assertPrivateJpegEnvelope(b.subarray(0,b.length-1)));
});
test('H1/H2 rollback leaves verification non-ready and restart repeats only bounded inspection',async()=>{
 const c=await metaFixture();try{
  const f=faultDatabase(c.db);f.fault.failBatch=1;
  await assert.rejects(verification(c,syntheticInspector,f.db).run(c.owner,c.org,c.asset.id));
  assert.equal(await verification(c).attestation(c.asset,true),null);c.advance(31000);
  assert.equal((await verification(c).run(c.owner,c.org,c.asset.id)).state,'verified');
 }finally{await c.mf.dispose();}
});
