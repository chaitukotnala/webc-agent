import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:net';
import {request} from 'node:http';
import {setTimeout as delay} from 'node:timers/promises';
import {AuthenticatedJpegProcessor} from '../../apps/mcp-server/src/authenticated-jpeg-processor.ts';
import {RawMediaProcessing} from '../../apps/mcp-server/src/raw-media-processing.ts';
import {fixture} from '../../tests/helpers/media-fixtures.ts';
import {MediaStore,R2MediaStorageAdapter} from '@aiwebc/data';

function localFetch(url:string,init:RequestInit={}){
 return new Promise<Response>((resolve,reject)=>{
  const headers=Object.fromEntries(new Headers(init.headers));
  const body=init.body as Uint8Array|string|undefined;
  if(body)headers['content-length']=String(typeof body==='string'?Buffer.byteLength(body):body.byteLength);
  const req=request(url,{method:init.method??'GET',headers,signal:init.signal??undefined},res=>{
   const parts:Buffer[]=[];let size=0;
   res.on('data',(part:Buffer)=>{size+=part.length;if(size>2_000_000){req.destroy();reject(new Error('oversized'));}else parts.push(part);});
   res.on('end',()=>resolve(new Response(Buffer.concat(parts),{status:res.statusCode!,headers:res.headers as Record<string,string>})));
   res.on('error',reject);
  });req.on('error',reject);req.end(body);
 });
}

test('F6 real authenticated Python HTTP service, independent decode, private R2/D1 integration and replay denial',async()=>{
 assert.ok(process.env.JPEG_PYTHON,'Set JPEG_PYTHON to reviewed Pillow runtime');
 const root=await mkdtemp(join(tmpdir(),'webc-f6-')),key=crypto.getRandomValues(new Uint8Array(32));
 const keyFile=join(root,'key');await writeFile(keyFile,key);
 const socket=createServer();await new Promise<void>(resolve=>socket.listen(0,'127.0.0.1',resolve));
 const address=socket.address();assert.ok(address&&typeof address!=='string');const port=address.port;await new Promise<void>(resolve=>socket.close(()=>resolve()));
 const child=spawn(process.env.JPEG_PYTHON!,['-B','tools/jpeg-processor/service.py'],{env:{...process.env,PROCESSOR_KEY_FILE:keyFile,
  PROCESSOR_ENV:'local',PROCESSOR_NONCE_DB:join(root,'nonces.sqlite'),PORT:String(port)},stdio:'ignore'});
 const c=await fixture();let last:RequestInit|undefined;let calls=0;
 try{
  for(let i=0;i<100;i++){try{await localFetch(`http://127.0.0.1:${port}/health`);break;}catch{await delay(50);}}
  const binding={async fetch(url:unknown,init?:unknown){
   assert.equal(String(url),'https://media-processor.internal/v1/jpeg/normalize');calls++;last=init as RequestInit;
   const response=await localFetch(`http://127.0.0.1:${port}/v1/jpeg/normalize`,last);
   return response;
  }};
  const normalizer=await AuthenticatedJpegProcessor.create(binding as never,key,'local','pillow-13.0.0-f6-1');
  const storage=new R2MediaStorageAdapter(c.bucket),media=new MediaStore(c.db,c.owner,storage);
  const flow=new RawMediaProcessing(c.db,c.owner,storage,normalizer,()=>true);
  for(const name of ['baseline','progressive','orientation-6','linear-rgb','progressive-metadata']){
   const raw=new Uint8Array(await readFile(`tests/fixtures/jpeg/${name}.jpg`)),intent=await media.createIntent(c.org);
   const job=await flow.upload(c.org,intent.id,raw,'image/jpeg');
   if(name==='progressive-metadata'){
    // Fixture deliberately appends data past EOI: normalizer rejects, raw remains untrusted.
    await assert.rejects(flow.process(c.org,job.id));continue;
   }
   const result=await flow.process(c.org,job.id).catch(error=>{throw new Error('Fixture '+name+' failed: '+error.message);});
   assert.equal(result.publishEligible,false);assert.equal(result.assurance,'unaccepted');
   assert.equal((await flow.process(c.org,job.id)).asset.id,result.asset.id);
  }
  assert.equal(calls,5);assert.equal((await c.bucket.list()).objects.length,9);
  last={...last,signal:null};
  assert.notEqual((await localFetch(`http://127.0.0.1:${port}/v1/jpeg/normalize`,last)).status,200);
  const altered=new Headers(last!.headers);altered.set('x-processing-environment','staging');
  assert.notEqual((await localFetch(`http://127.0.0.1:${port}/v1/jpeg/normalize`,{...last,headers:altered})).status,200);
  assert.notEqual((await localFetch(`http://127.0.0.1:${port}/v1/jpeg/normalize`,{method:'POST',body:'no-auth'})).status,200);
  const originalIntent=await media.createIntent(c.org);
  const original=await media.finalizeUpload(c.org,originalIntent.id,'legacy.jpg',new Uint8Array(await readFile('tests/fixtures/jpeg/baseline.jpg')));
  const legacy=await flow.requestAsset(c.org,original.id);
  await assert.rejects(flow.process(c.org,legacy.id)); // H1 removed ICC; never guess sRGB.
  assert.equal((await media.getAsset(c.org,original.id)).sha256_hash,original.sha256_hash);
 }finally{
  child.kill();await new Promise<void>(resolve=>child.exitCode!==null?resolve():child.once('exit',()=>resolve()));
  await c.mf.dispose();await rm(root,{recursive:true,force:true});
 }
});
