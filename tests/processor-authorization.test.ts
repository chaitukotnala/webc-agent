import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fixture} from './helpers/media-fixtures.ts';
import {ProcessorReplayStore} from '../apps/mcp-server/src/processor-replay.ts';
import {ProcessorAuthorization,signProcessorGrant,type ProcessorGrant} from '../apps/mcp-server/src/processor-authorization.ts';
import {computeMediaHash} from '@aiwebc/security';
test('F7 authorization binds bytes/context, rotation retains replay, revocation stops processing',async()=>{
 const c=await fixture();try{
  const makeKey=()=>crypto.subtle.generateKey({name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
  const old=await makeKey(),fresh=await makeKey(),keys=new Map([['old',{key:old,notAfter:c.clock()+60000}],['new',{key:fresh,notAfter:c.clock()+60000}]]);
  let allowed=true;const replay=new ProcessorReplayStore(c.db,'local',c.clock);
  const auth=new ProcessorAuthorization('local',keys,replay,async()=>allowed,c.clock);
  const bytes=new Uint8Array([1,2,3]);
  const grant:ProcessorGrant={environment:'local',tenant:'a'.repeat(64),job:crypto.randomUUID(),nonce:crypto.randomUUID(),issuedAt:Math.floor(c.clock()/1000),sourceHash:await computeMediaHash(bytes),keyId:'old',policy:'jpeg-srgb-normalize-v1',processorVersion:'test-v1',lease:crypto.randomUUID()};
  const signature=await signProcessorGrant(old,grant);
  await assert.rejects(auth.consume({...grant,tenant:'b'.repeat(64)},signature,bytes));
  await assert.rejects(auth.consume(grant,signature,new Uint8Array([9])));
  await auth.consume(grant,signature,bytes);
  const rotated={...grant,keyId:'new'};
  await assert.rejects(auth.consume(rotated,await signProcessorGrant(fresh,rotated),bytes));
  keys.delete('old');await assert.rejects(auth.consume({...grant,nonce:crypto.randomUUID()},signature,bytes));
  const next={...rotated,nonce:crypto.randomUUID()};allowed=false;
  await assert.rejects(auth.consume(next,await signProcessorGrant(fresh,next),bytes));
  allowed=true;await auth.consume(next,await signProcessorGrant(fresh,next),bytes);
  const expired={...next,nonce:crypto.randomUUID(),issuedAt:Math.floor(c.clock()/1000)-31};
  await assert.rejects(auth.consume(expired,await signProcessorGrant(fresh,expired),bytes));
 }finally{await c.mf.dispose();}
});
