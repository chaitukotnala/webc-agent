import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {generateKeyPair,exportJWK,SignJWT} from 'jose';
import {fixture} from './helpers/media-fixtures.ts';
import {computeMediaHash} from '@aiwebc/security';
import {RawMediaProcessing} from '../apps/mcp-server/src/raw-media-processing.ts';
import {ProcessorBroker} from '../apps/mcp-server/src/processor-broker.ts';
import {ProcessorBrokerBinding} from '../apps/mcp-server/src/processor-broker-transport.ts';
import {sharedProcessorAuthority,RemoteProcessorAuthority} from '../apps/mcp-server/src/processor-shared-authority.ts';
import {stagingProcessorClient} from '../apps/mcp-server/src/processor-staging-client.ts';
import {googleCallerVerifier,googlePublicKeys} from '../apps/processor-gateway/google-identity.ts';
import {createProcessorGateway} from '../apps/processor-gateway/gateway.ts';
import {processorHttpServer} from '../apps/processor-gateway/http-server.ts';
const audience='https://processor-test.a.run.app',email='processor@test-project.iam.gserviceaccount.com',subject='123456';
async function identity(now:()=>number){
 const pair=await generateKeyPair('RS256'),jwk={...await exportJWK(pair.publicKey),kid:'synthetic',alg:'RS256'};
 const keys={keys:[jwk]};
 const token=(patch:Record<string,unknown>={})=>new SignJWT({iss:'https://accounts.google.com',aud:audience,sub:subject,email,email_verified:true,
  iat:Math.floor(now()/1000),exp:Math.floor(now()/1000)+60,...patch}).setProtectedHeader({alg:'RS256',kid:'synthetic'}).sign(pair.privateKey);
 return {keys,token,verify:googleCallerVerifier({audience,email,subject},async()=>keys,now)};
}
test('F9A verifies signed Google-shaped JWTs; bad identity never reaches processing',async()=>{
 const clock=()=>1000000,id=await identity(clock);let calls=0;
 const gateway=createProcessorGateway('staging',{verifyCaller:id.verify,enabled:()=>true,ready:async()=>true,
  binding:{fetch:async()=>{calls++;throw Error();}}});
 for(const token of ['', 'invalid',await id.token({aud:'wrong'}),await id.token({exp:999}),await id.token({sub:'other'}),
  await id.token({email:'other'}),await id.token({email_verified:false}),await id.token({iss:'other'}),
  await id.token({exp:10000}), (await id.token()).replace(/.$/,'!')]){
  const response=await gateway.fetch(new Request(audience+'/readyz',{headers:{authorization:'Bearer '+token}}));assert.equal(response.status,401);
 }
 assert.equal(calls,0);
 assert.equal((await gateway.fetch(new Request(audience+'/readyz',{headers:{authorization:'Bearer '+await id.token()}}))).status,204);
 gateway.stop();assert.equal((await gateway.fetch(new Request(audience+'/readyz',{headers:{authorization:'Bearer '+await id.token()}}))).status,503);
 assert.throws(()=>createProcessorGateway('production',{} as never));
});
test('F9A public key retrieval is fixed, bounded, cached and fails closed on outage',async()=>{
 let now=0,calls=0;const id=await identity(()=>1000000);
 const source=googlePublicKeys(async(url,init)=>{calls++;assert.equal(url,'https://www.googleapis.com/oauth2/v3/certs');
  assert.equal(init?.redirect,'manual');if(calls>1)throw Error('offline');return Response.json(id.keys);},()=>now);
 await source();await source();assert.equal(calls,1);now=300001;await assert.rejects(source());
 const huge=googlePublicKeys(async()=>new Response('x'.repeat(65537)));await assert.rejects(huge());
});
test('F9A native HTTP listener requires identity, handles readiness and shuts down',async()=>{
 const id=await identity(Date.now);
 const gateway=createProcessorGateway('staging',{verifyCaller:id.verify,enabled:()=>true,ready:async()=>true,binding:{fetch:async()=>{throw Error();}}});
 const listener=processorHttpServer(gateway);const address=await listener.listen(0,'127.0.0.1');
 try{
  const url='http://127.0.0.1:'+address.port+'/readyz';
  assert.equal((await fetch(url)).status,401);
  assert.equal((await fetch(url,{headers:{authorization:'Bearer '+await id.token()}})).status,204);
 }finally{await listener.close();}
});
test('F9A full staged transport consumes shared D1 replay and persists unaccepted derivative; revocation during decode denies success',async()=>{
 const c=await fixture();try{
  const id=await identity(c.clock),key=await crypto.subtle.generateKey({name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
  const keys=new Map([['staging',{key,notAfter:c.clock()+60000}]]);
  let enabled=true,offline=false,revoked=false;let decodes=0;
  const authority=sharedProcessorAuthority(c.db,keys,()=>enabled,c.clock);
  const authorityFetch:typeof fetch=async(input,init)=>{if(offline)throw Error('offline');return authority(new Request(input,init));};
  const remote=new RemoteProcessorAuthority('https://authority.example.invalid',keys,authorityFetch,c.clock);
  const output=new Uint8Array(await readFile('tests/fixtures/jpeg/normalized-srgb.jpg'));
  const decoder={async decode(bytes:Uint8Array){
   decodes++;if(revoked)await c.db.prepare("UPDATE users SET status='disabled' WHERE id=?").bind(c.owner.subject).run();
   return {bytes:output,sourceHash:await computeMediaHash(bytes),outputHash:await computeMediaHash(output),width:640,height:480,
    policy:'jpeg-srgb-normalize-v1',providerVersion:'synthetic-f9a',assurance:'unaccepted' as const,publishEligible:false as const};
  }};
  const binding=new ProcessorBrokerBinding(new ProcessorBroker(remote,decoder),keys,c.clock);
  const gateway=createProcessorGateway('staging',{verifyCaller:id.verify,enabled:()=>enabled,ready:async()=>true,binding});
  let last:Request|undefined;
  const transport:typeof fetch=async(input,init)=>{
   const url=String(input);
   if(url==='https://sts.googleapis.com/v1/token')return Response.json({access_token:'synthetic-sts',token_type:'Bearer',
    issued_token_type:'urn:ietf:params:oauth:token-type:access_token',expires_in:3600});
   if(url.startsWith('https://iamcredentials.googleapis.com/'))return Response.json({token:await id.token()});
   assert.equal(url,audience+'/v1/jpeg/normalize');last=new Request(input,init);return gateway.fetch(last.clone());
  };
  const client=stagingProcessorClient({providerAudience:'//iam.googleapis.com/projects/123/locations/global/workloadIdentityPools/test/providers/test',
   serviceAccount:email,serviceAccountSubject:subject,serviceOrigin:audience},key,'staging','synthetic-f9a',async()=>'synthetic-subject',transport,c.clock);
  const flow=new RawMediaProcessing(c.db,c.owner,c.storage,client,()=>enabled,c.clock);
  const source=new Uint8Array(await readFile('tests/fixtures/jpeg/baseline.jpg'));
  const upload=async()=>{const i=await c.store.createIntent(c.org);return flow.upload(c.org,i.id,source,'image/jpeg');};
  const job=await upload(),result=await flow.process(c.org,job.id);
  assert.equal(result.publishEligible,false);assert.equal(decodes,1);
  assert.notEqual((await gateway.fetch(last!.clone())).status,200);assert.equal(decodes,1);
  assert.equal(await c.db.prepare('SELECT COUNT(*) AS n FROM media_processing_evidence').first('n'),1);
  offline=true;const lost=await upload();await assert.rejects(flow.process(c.org,lost.id));assert.equal(decodes,1);
  offline=false;revoked=true;const rev=await upload();await assert.rejects(flow.process(c.org,rev.id));assert.equal(decodes,2);
  assert.equal(await c.db.prepare('SELECT COUNT(*) AS n FROM media_processing_evidence').first('n'),1);
 }finally{await c.mf.dispose();}
});
