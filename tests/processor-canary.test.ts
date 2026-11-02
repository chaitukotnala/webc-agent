import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createCanaryProbes} from '../tools/processor-canary/probes.ts';
const origin='https://processor-test.a.run.app';
test('F9E canary capability disabled by default and restricted to explicit staging operator harness',()=>{
 for(const config of [{},{enabled:true},{environment:'production',enabled:true,serviceOrigin:origin},{environment:'staging',enabled:false,serviceOrigin:origin},{environment:'staging',enabled:true,serviceOrigin:'http://localhost'}])assert.throws(()=>createCanaryProbes(config));
});
test('F9E one-shot replay retains exact signed grant, MAC and body without issuing a new grant',async()=>{
 const p=createCanaryProbes({environment:'staging',enabled:true,serviceOrigin:origin});
 const request=new Request(origin+'/v1/jpeg/normalize',{method:'POST',headers:{'x-processing-grant':'synthetic-signed-grant','x-processing-auth':'a'.repeat(64),authorization:'Bearer synthetic','content-type':'image/jpeg'},body:new Uint8Array([1,2,3])});
 await p.capture(request);await assert.rejects(p.capture(request));
 const result=await p.replay(async input=>{const replay=input as Request;
  assert.deepEqual([...replay.headers],[...request.headers]);assert.deepEqual(new Uint8Array(await replay.arrayBuffer()),new Uint8Array([1,2,3]));return new Response(null,{status:403});});
 assert.deepEqual(result,{status:403,rejected:true});await assert.rejects(p.replay(async()=>{throw Error();}));p.dispose();
});
