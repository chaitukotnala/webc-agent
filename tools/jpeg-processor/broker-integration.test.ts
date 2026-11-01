import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import {fixture} from '../../tests/helpers/media-fixtures.ts';
import {MediaStore,R2MediaStorageAdapter} from '@aiwebc/data';
import {ProcessorAuthorization} from '../../apps/mcp-server/src/processor-authorization.ts';
import {ProcessorReplayStore} from '../../apps/mcp-server/src/processor-replay.ts';
import {ProcessorBroker,BrokeredJpegProcessor,currentProcessorJob} from '../../apps/mcp-server/src/processor-broker.ts';
import {ProcessorBrokerBinding,RemoteBrokeredJpegProcessor} from '../../apps/mcp-server/src/processor-broker-transport.ts';
import {RawMediaProcessing,type NormalizedCandidate} from '../../apps/mcp-server/src/raw-media-processing.ts';
async function decode(bytes:Uint8Array):Promise<NormalizedCandidate>{
 assert.ok(process.env.JPEG_PYTHON);
 const framed=await new Promise<Buffer>((resolve,reject)=>{
  const child=spawn(process.env.JPEG_PYTHON!,['-B','tools/jpeg-processor/decoder.py'],{
   windowsHide:true,env:{SYSTEMROOT:process.env.SYSTEMROOT,PATH:process.env.PATH,PYTHONDONTWRITEBYTECODE:'1'},
   stdio:['pipe','pipe','ignore']});
  const parts:Buffer[]=[];let size=0;
  const timer=setTimeout(()=>{child.kill();reject(Error('local decoder timeout'));},10000);
  child.stdout.on('data',(part:Buffer)=>{size+=part.length;if(size>2_004_100){child.kill();reject(Error('oversized'));}else parts.push(part);});
  child.on('error',error=>{clearTimeout(timer);reject(error);});
  child.on('close',code=>{clearTimeout(timer);if(code===0)resolve(Buffer.concat(parts));else reject(Error('decoder rejected'));});
  child.stdin.on('error',()=>{});child.stdin.end(bytes);
 });
 const size=framed.readUInt32BE(0);assert.ok(size>0&&size<=4096);
 const receipt=JSON.parse(framed.subarray(4,4+size).toString());
 return {...receipt,bytes:new Uint8Array(framed.subarray(4+size))};
}
test('F7 actual credential-free JPEG protocol through broker, shared replay and private R2/D1',async()=>{
 const c=await fixture();try{
  const key=await crypto.subtle.generateKey({name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
  const replay=new ProcessorReplayStore(c.db,'local');
  const keys=new Map([['test',{key,notAfter:Date.now()+60000}]]);
  const auth=new ProcessorAuthorization('local',keys,replay,
   currentProcessorJob(c.db,c.owner,c.org,()=>true));
  const binding=new ProcessorBrokerBinding(new ProcessorBroker(auth,{decode}),keys);
  const processor=new RemoteBrokeredJpegProcessor(binding,key,'test','local','pillow-13.0.0-f6-1');
  const storage=new R2MediaStorageAdapter(c.bucket),media=new MediaStore(c.db,c.owner,storage);
  const flow=new RawMediaProcessing(c.db,c.owner,storage,processor,()=>true);
  for(const name of ['baseline','progressive','orientation-6','linear-rgb']){
   const source=new Uint8Array(await readFile('tests/fixtures/jpeg/'+name+'.jpg'));
   const intent=await media.createIntent(c.org),job=await flow.upload(c.org,intent.id,source,'image/jpeg');
   const result=await flow.process(c.org,job.id);
   assert.equal(result.publishEligible,false);assert.equal(result.assurance,'unaccepted');
   assert.equal((await flow.process(c.org,job.id)).asset.id,result.asset.id);
  }
  assert.equal((await c.bucket.list()).objects.length,8);
  assert.equal(await c.db.prepare('SELECT COUNT(*) AS n FROM processor_replay_claims').first('n'),4);
  assert.equal(await c.db.prepare('SELECT COUNT(*) AS n FROM media_processing_evidence').first('n'),4);
 }finally{await c.mf.dispose();}
});
