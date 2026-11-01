import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {D1Database} from '@cloudflare/workers-types';
import {fixture} from '../../tests/helpers/media-fixtures.ts';
import {ProcessorReplayStore} from '../../apps/mcp-server/src/processor-replay.ts';
import {CloudRunProcessorTransport} from '../../apps/mcp-server/src/processor-cloud-auth.ts';
test('F7 committed replay claim with lost acknowledgement remains consumed',async()=>{
 const c=await fixture();try{
  const nonce=crypto.randomUUID(),stamp=Math.floor(c.clock()/1000);
  const uncertain={prepare(sql:string){const statement=c.db.prepare(sql);return {bind(...args:unknown[]){
   const bound=statement.bind(...args);return {async run(){await bound.run();throw Error('synthetic lost acknowledgement');}};}};}} as unknown as D1Database;
  await assert.rejects(new ProcessorReplayStore(uncertain,'local',c.clock).claim(nonce,stamp));
  await assert.rejects(new ProcessorReplayStore(c.db,'local',c.clock).claim(nonce,stamp));
  assert.equal(await c.db.prepare('SELECT COUNT(*) AS n FROM processor_replay_claims').first('n'),1);
 }finally{await c.mf.dispose();}
});
test('F7 hung subject issuer hits total deadline; late issuer completion starts no request',async()=>{
 const config={providerAudience:'//iam.googleapis.com/projects/123/locations/global/workloadIdentityPools/test/providers/test',
  serviceAccount:'processor@test-project.iam.gserviceaccount.com',serviceAccountSubject:'123456',serviceOrigin:'https://processor-test.a.run.app'};
 let finish!:(token:string)=>void,calls=0,signal:AbortSignal|undefined;
 const issuer=(s:AbortSignal)=>{signal=s;return new Promise<string>(resolve=>{finish=resolve;});};
 const client=new CloudRunProcessorTransport(config,issuer,async()=>{calls++;throw Error('unexpected network');});
 await assert.rejects(client.fetch('https://media-processor.internal/v1/jpeg/normalize',{method:'POST',body:new Uint8Array([1]) as never}));
 assert.equal(signal?.aborted,true);finish('synthetic-subject');await new Promise(resolve=>setTimeout(resolve,20));
 assert.equal(calls,0);
});

test('F7 cancellation during durable claim consumes nonce but starts no decoder',async()=>{
 const {ProcessorAuthorization,signProcessorGrant}=await import('../../apps/mcp-server/src/processor-authorization.ts');
 const {ProcessorBroker}=await import('../../apps/mcp-server/src/processor-broker.ts');
 const {computeMediaHash}=await import('@aiwebc/security');
 const c=await fixture();try{
  const controller=new AbortController(),source=new Uint8Array([1,2,3]);
  const key=await crypto.subtle.generateKey({name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
  let checks=0,decodes=0;
  const auth=new ProcessorAuthorization('local',new Map([['key',{key,notAfter:c.clock()+60000}]]),
   new ProcessorReplayStore(c.db,'local',c.clock),async()=>{if(++checks===2)controller.abort();return true;},c.clock);
  const broker=new ProcessorBroker(auth,{async decode(){decodes++;throw Error('must not decode');}});
  const grant={environment:'local' as const,tenant:'a'.repeat(64),job:crypto.randomUUID(),lease:crypto.randomUUID(),
   nonce:crypto.randomUUID(),issuedAt:Math.floor(c.clock()/1000),sourceHash:await computeMediaHash(source),
   keyId:'key',policy:'jpeg-srgb-normalize-v1',processorVersion:'synthetic'};
  await assert.rejects(broker.process(grant,await signProcessorGrant(key,grant),source,controller.signal));
  assert.equal(decodes,0);
  assert.equal(await c.db.prepare('SELECT COUNT(*) AS n FROM processor_replay_claims').first('n'),1);
 }finally{await c.mf.dispose();}
});
