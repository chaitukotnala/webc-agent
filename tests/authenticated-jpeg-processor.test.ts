import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {AuthenticatedJpegProcessor} from '../apps/mcp-server/src/authenticated-jpeg-processor.ts';
test('F6 authenticated adapter denies forged response, unavailable service and wrong tenant context',async()=>{
 const bytes=new Uint8Array(await readFile('tests/fixtures/jpeg/baseline.jpg')),key=crypto.getRandomValues(new Uint8Array(32));
 const context={tenant:'a'.repeat(64),job:crypto.randomUUID()};
 const fake={fetch:async()=>new Response(bytes,{headers:{'content-type':'image/jpeg','x-processing-auth':'0'.repeat(64),'x-independent-verified':'fresh-process-v1'}})};
 const adapter=await AuthenticatedJpegProcessor.create(fake as never,key,'local','pillow-12.3.0-poc-1');
 await assert.rejects(adapter.normalize(bytes,context));await assert.rejects(adapter.normalize(bytes,{...context,tenant:'browser-claim'}));
 const offline=await AuthenticatedJpegProcessor.create({fetch:async()=>{throw new Error('offline');}} as never,key,'local','pillow-12.3.0-poc-1');
 await assert.rejects(offline.normalize(bytes,context));
});
test('F6 authenticated adapter enforces wall deadline for a silent processor',async()=>{
 const bytes=new Uint8Array(await readFile('tests/fixtures/jpeg/baseline.jpg'));let signal:AbortSignal|undefined;
 const hanging={fetch:async(_url:unknown,init:RequestInit)=>{signal=init.signal!;return new Promise<Response>(()=>{});}};
 const adapter=await AuthenticatedJpegProcessor.create(hanging as never,crypto.getRandomValues(new Uint8Array(32)),'local','pillow-12.3.0-poc-1');
 await assert.rejects(adapter.normalize(bytes,{tenant:'b'.repeat(64),job:crypto.randomUUID()}));assert.equal(signal?.aborted,true);
});
