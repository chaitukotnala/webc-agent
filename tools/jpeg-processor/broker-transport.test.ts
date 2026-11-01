import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {fixture} from '../../tests/helpers/media-fixtures.ts';
import {computeMediaHash} from '@aiwebc/security';
import {ProcessorReplayStore} from '../../apps/mcp-server/src/processor-replay.ts';
import {ProcessorAuthorization} from '../../apps/mcp-server/src/processor-authorization.ts';
import {ProcessorBroker} from '../../apps/mcp-server/src/processor-broker.ts';
import {ProcessorBrokerBinding,RemoteBrokeredJpegProcessor} from '../../apps/mcp-server/src/processor-broker-transport.ts';
test('F7 binding rejects replay, forged response and expired signing key without leaking diagnostics',async()=>{
 const c=await fixture();try{
  const key=await crypto.subtle.generateKey({name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
  const keys=new Map([['test',{key,notAfter:c.clock()+60000}]]);
  const auth=new ProcessorAuthorization('local',keys,new ProcessorReplayStore(c.db,'local',c.clock),async()=>true,c.clock);
  const source=new Uint8Array(await readFile('tests/fixtures/jpeg/baseline.jpg'));
  const output=new Uint8Array(await readFile('tests/fixtures/jpeg/normalized-srgb.jpg'));
  let calls=0;
  const broker=new ProcessorBroker(auth,{async decode(bytes){calls++;return {bytes:output,sourceHash:await computeMediaHash(bytes),
   outputHash:await computeMediaHash(output),width:640,height:480,policy:'jpeg-srgb-normalize-v1',
   providerVersion:'test',assurance:'unaccepted',publishEligible:false};}});
  const binding=new ProcessorBrokerBinding(broker,keys,c.clock);
  let saved:Parameters<typeof binding.fetch>|undefined,corrupt=false;
  const wrapped={fetch:async(...args:Parameters<typeof binding.fetch>)=>{
   saved=args;const response=await binding.fetch(...args);
   if(!corrupt)return response;
   const headers=new Headers(response.headers as HeadersInit);headers.set('x-processing-auth','0'.repeat(64));
   return new Response(await response.arrayBuffer(),{headers}) as never;
  }};
  const normalizer=new RemoteBrokeredJpegProcessor(wrapped,key,'test','local','test',c.clock);
  const context={tenant:'a'.repeat(64),job:crypto.randomUUID(),lease:crypto.randomUUID()};
  assert.equal((await normalizer.normalize(source,context)).publishEligible,false);
  assert.equal(calls,1);
  // The candidate cancels its signal after success; clear it to test nonce replay itself.
  const replay=await binding.fetch(saved![0],{...saved![1],signal:undefined});
  assert.equal(replay.status,422);assert.equal(calls,1);
  corrupt=true;await assert.rejects(normalizer.normalize(source,context));assert.equal(calls,2);
  corrupt=false;keys.get('test')!.notAfter=c.clock();
  await assert.rejects(normalizer.normalize(source,context));assert.equal(calls,2);
  const denied=await binding.fetch('https://evil.invalid',{method:'POST',body:source as never});
  assert.equal(await denied.text(),'{"error":"processing_rejected"}');
 }finally{await c.mf.dispose();}
});
