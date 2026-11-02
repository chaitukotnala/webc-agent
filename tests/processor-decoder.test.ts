import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {generateKeyPair,exportJWK,SignJWT} from 'jose';
import {computeMediaHash} from '@aiwebc/security';
import {createDecoderService} from '../apps/processor-decoder/service.ts';
import {decoderConfig} from '../apps/processor-decoder/config.ts';
import {pack,unpack,FRAME_LIMIT} from '../apps/processor-decoder/contract.ts';
import {createAcceptedDecoder,remoteDecoderConfig} from '../apps/processor-gateway/accepted-decoder.ts';
import {loadDecoderAdapter} from '../apps/processor-gateway/decoder-loader.ts';
import {googleCallerVerifier} from '../apps/processor-gateway/google-identity.ts';
import {ProcessorBroker} from '../apps/mcp-server/src/processor-broker.ts';
import type {ProcessorGrant} from '../apps/mcp-server/src/processor-authorization.ts';
const origin='https://decoder-test.a.run.app',email='gateway@test-project.iam.gserviceaccount.com',subject='123456';
const artifact='sha256:'+'a'.repeat(64),version='pillow-13.0.0-f6-1';
async function setup(){
 const source=new Uint8Array(await readFile('tests/fixtures/jpeg/baseline.jpg')),output=new Uint8Array(await readFile('tests/fixtures/jpeg/normalized-srgb.jpg'));
 const pair=await generateKeyPair('RS256'),jwk={...await exportJWK(pair.publicKey),alg:'RS256',kid:'google'};
 const token=(patch:Record<string,unknown>={})=>new SignJWT({iss:'https://accounts.google.com',aud:origin,sub:subject,email,email_verified:true,iat:Math.floor(Date.now()/1000),exp:Math.floor(Date.now()/1000)+600,...patch}).setProtectedHeader({alg:'RS256',kid:'google'}).sign(pair.privateKey);
 let calls=0,enabled=true,hook:(()=>Promise<void>)|undefined;
 const result=async(bytes:Uint8Array)=>({bytes:output,sourceHash:await computeMediaHash(bytes),outputHash:await computeMediaHash(output),width:640,height:480,policy:'jpeg-srgb-normalize-v1',providerVersion:version,assurance:'unaccepted' as const,publishEligible:false as const});
 const decoder={async decode(bytes:Uint8Array){calls++;await hook?.();return result(bytes);}};
 const service=createDecoderService('staging',{verifyCaller:googleCallerVerifier({audience:origin,subject,email},async()=>({keys:[jwk]})),enabled:()=>enabled,ready:()=>true,decoder,artifactDigest:artifact});
 const config={enabled:true,isolationAccepted:true,serviceOrigin:origin,runtimeSubject:subject,runtimeEmail:email,artifactDigest:artifact};
 const transport:typeof fetch=async(input,init)=>{
  const url=String(input);
  if(url.startsWith('http://metadata.google.internal/')){const u=new URL(url);assert.equal(u.searchParams.get('audience'),origin);assert.equal(u.searchParams.get('format'),'full');assert.equal(new Headers(init?.headers).get('Metadata-Flavor'),'Google');assert.equal(init?.redirect,'manual');return new Response(await token());}
  if(url==='https://www.googleapis.com/oauth2/v3/certs')return Response.json({keys:[jwk]});
  assert.equal(new URL(url).origin,origin);assert.equal(init?.redirect,'manual');return service.fetch(new Request(input,init));
 };
 const request=async(body:BodyInit=source as BodyInit,headers:Record<string,string>={})=>new Request(origin+'/v1/jpeg/normalize',{method:'POST',headers:{authorization:'Bearer '+await token(),'content-type':'image/jpeg','x-webc-decode-request':crypto.randomUUID(),'x-webc-decode-deadline':String(Date.now()+6000),...headers},body});
 return {source,output,service,config,transport,token,jwk,result,request,calls:()=>calls,enable:(v:boolean)=>{enabled=v;},hook:(fn:(()=>Promise<void>)|undefined)=>{hook=fn;}};
}

test('F10 decoder authenticates signed Google-shaped tokens; wrong identity/audience/time never reaches parser',async()=>{
 const c=await setup();for(const value of ['', 'invalid',await c.token({aud:'wrong'}),await c.token({sub:'other'}),await c.token({email:'other'}),await c.token({email_verified:false}),await c.token({exp:1}),await c.token({iat:Math.floor(Date.now()/1000)+90}), (await c.token()).replace(/[^.]+$/,'SIGNATURE_REMOVED_BY_GOOGLE')]){
  const request=await c.request(c.source as BodyInit,{authorization:'Bearer '+value});const response=await c.service.fetch(request);assert.equal(response.status,401);assert.equal(await response.text(),'');
 }assert.equal(c.calls(),0);assert.throws(()=>createDecoderService('production',{} as never));
});
test('F10 adapter performs metadata-authenticated roundtrip; result stays unaccepted; exact request replay rejected',async()=>{
 const c=await setup(),adapter=createAcceptedDecoder(c.config,{transport:c.transport});assert.equal(await adapter.ready(),true);
 const result=await adapter.decoder.decode(c.source);assert.equal(result.publishEligible,false);assert.equal(result.assurance,'unaccepted');assert.equal(c.calls(),1);
 const request=await c.request();assert.equal((await c.service.fetch(request.clone())).status,200);assert.equal((await c.service.fetch(request)).status,409);assert.equal(c.calls(),2);
});
test('F10 disabled/unreviewed/absent adapter and readiness errors make no processing call',async()=>{
 const c=await setup();let calls=0;const never:typeof fetch=async()=>{calls++;throw Error('secret-token');};
 for(const patch of [{enabled:false},{isolationAccepted:false}]){const adapter=createAcceptedDecoder({...c.config,...patch},{transport:never});assert.equal(await adapter.ready(),false);await assert.rejects(adapter.decoder.decode(c.source),/Decoder unavailable/);}
 assert.equal(calls,0);assert.equal(await loadDecoderAdapter(undefined,async()=>{throw Error();}),undefined);assert.equal(await loadDecoderAdapter(c.config,async()=>{throw Error();}),undefined);assert.equal(await loadDecoderAdapter(c.config,async()=>({})),undefined);
 assert.equal(await createAcceptedDecoder(c.config,{transport:never}).ready(),false);
 c.enable(false);assert.equal((await c.service.fetch(await c.request())).status,503);
});
test('F10 strict config excludes secret/private-key fields and arbitrary origins',async()=>{
 const c=await setup();for(const patch of [{serviceOrigin:'http://localhost'},{serviceOrigin:origin+'/'},{runtimeSubject:'other'},{secret:'not-allowed'},{enabled:'true'}])assert.throws(()=>remoteDecoderConfig({...c.config,...patch}));
 const base={environment:'staging',enabled:false,isolationAccepted:false,audience:origin,callerSubject:subject,callerEmail:email,artifactDigest:artifact,publicKeys:{keys:[c.jwk]},publicKeysNotAfter:Date.now()+60000};
 assert.equal(decoderConfig(base).enabled,false);assert.throws(()=>decoderConfig({...base,publicKeys:{keys:[{...c.jwk,d:'private'}]}}));assert.throws(()=>decoderConfig({...base,secret:'forbidden'}));
});
test('F10 metadata rejects wrong JWT identity, redirect, outage and oversized token before decoder invocation',async()=>{
 const c=await setup();for(const kind of ['wrong-aud','wrong-subject','redirect','outage','oversized']){
 let invoked=0;const transport:typeof fetch=async(input,init)=>{
  if(String(input).startsWith('http://metadata.google.internal/'))return kind==='redirect'?new Response(null,{status:302,headers:{location:'https://untrusted.invalid'}}):kind==='outage'?new Response(null,{status:503}):new Response(kind==='oversized'?'x'.repeat(16385):await c.token(kind==='wrong-aud'?{aud:'wrong'}:{sub:'other'}));
  if(String(input).includes('googleapis.com/oauth2'))return Response.json({keys:[c.jwk]});invoked++;return c.transport(input,init);
 };await assert.rejects(createAcceptedDecoder(c.config,{transport}).decoder.decode(c.source),/Decoder unavailable/);assert.equal(invoked,0);}
});
test('F10 response contract rejects stale/cross-job/tenant substitution, wrong hashes/policy/version/trust and malformed/large output',async()=>{
 const c=await setup();for(const kind of ['requestId','sourceHash','outputHash','policy','providerVersion','artifactDigest','issuedAt','width','assurance','publishEligible','extra','malformed','oversized','redirect','content-type']){
  const transport:typeof fetch=async(input,init)=>{
   const response=await c.transport(input,init);if(!String(input).endsWith('/v1/jpeg/normalize'))return response;
   if(kind==='redirect')return new Response(null,{status:302});if(kind==='content-type')return new Response('x');
   if(kind==='malformed')return new Response('bad',{headers:{'content-type':'application/octet-stream'}});
   if(kind==='oversized')return new Response(new Uint8Array(FRAME_LIMIT+1),{headers:{'content-type':'application/octet-stream'}});
   const frame=unpack(new Uint8Array(await response.arrayBuffer())),r=frame.receipt as Record<string,unknown>;
   r[kind]=kind==='issuedAt'?0:kind==='width'?1:kind==='publishEligible'?true:kind==='requestId'?crypto.randomUUID():'wrong';
   return new Response(pack(r,frame.bytes) as BodyInit,{headers:{'content-type':'application/octet-stream'}});
  };await assert.rejects(createAcceptedDecoder(c.config,{transport}).decoder.decode(c.source),/Decoder unavailable/,kind);
 }
});
test('F10 input/method/content/privacy bounds and unavailable service fail closed',async()=>{
 const c=await setup();for(const headers of [{'content-type':'text/plain'},{cookie:'private'},{origin:'https://browser.invalid'},{'x-processing-grant':'private'},{'content-length':'2000001'}])assert.ok((await c.service.fetch(await c.request(c.source as BodyInit,headers))).status>=400);
 assert.notEqual((await c.service.fetch(await c.request(new Uint8Array(2_000_001) as BodyInit))).status,200);
 assert.equal((await c.service.fetch(new Request(origin+'/unexpected',{headers:{authorization:'Bearer '+await c.token()}}))).status,404);
 await assert.rejects(createAcceptedDecoder(c.config,{transport:c.transport}).decoder.decode(new Uint8Array(2_000_001)),/Decoder unavailable/);
 const transport:typeof fetch=(input,init)=>String(input).endsWith('/v1/jpeg/normalize')?Promise.resolve(new Response(null,{status:503})):c.transport(input,init);
 await assert.rejects(createAcceptedDecoder(c.config,{transport}).decoder.decode(c.source),/Decoder unavailable/);
});
test('F10 overlapping invocations rejected; late decoder after client cancellation never yields result',async()=>{
 const c=await setup();let release!:()=>void,entered!:()=>void;const start=new Promise<void>(r=>{entered=r;}),wait=new Promise<void>(r=>{release=r;});c.hook(async()=>{entered();await wait;});
 const request=await c.request(),first=c.service.fetch(request);await start;
 assert.equal((await c.service.fetch(await c.request())).status,429);release();assert.equal((await first).status,200);c.hook(undefined);
 const controller=new AbortController();let deliver!:()=>void;const gate=new Promise<void>(r=>{deliver=r;});
 const transport:typeof fetch=async(input,init)=>{if(String(input).endsWith('/v1/jpeg/normalize')){controller.abort();await gate;}return c.transport(input,init);};
 const pending=createAcceptedDecoder(c.config,{transport}).decoder.decode(c.source,controller.signal);await assert.rejects(pending,/Decoder unavailable/);deliver();
});
test('F10 broker rechecks current authorization after remote decoding and never refunds consumed replay',async()=>{
 const c=await setup();let consumed=0,rechecks=0;const adapter=createAcceptedDecoder(c.config,{transport:c.transport});
 const broker=new ProcessorBroker({async consume(){consumed++;},async recheck(){rechecks++;throw Error('revoked');}},adapter.decoder);
 const grant={sourceHash:await computeMediaHash(c.source),policy:'jpeg-srgb-normalize-v1',processorVersion:version} as ProcessorGrant;
 await assert.rejects(broker.process(grant,'synthetic',c.source));assert.equal(consumed,1);assert.equal(rechecks,1);assert.equal(c.calls(),1);
});


test('F10 service deadline aborts decoder work; metadata timeout and late responses cannot report success',async()=>{
 const c=await setup();let aborted=false;
 const service=createDecoderService('staging',{verifyCaller:async()=>{},enabled:()=>true,ready:()=>true,artifactDigest:artifact,decoder:{async decode(_bytes,signal){return new Promise<never>((_resolve,reject)=>{signal!.addEventListener('abort',()=>{aborted=true;reject(Error('private native details'));},{once:true});});}}});
 const request=await c.request(c.source as BodyInit,{'x-webc-decode-deadline':String(Date.now()+100)});assert.equal((await service.fetch(request)).status,503);assert.equal(aborted,true);
 const adapter=createAcceptedDecoder(c.config,{transport:async()=>new Promise<Response>(()=>{})});assert.equal(await adapter.ready(),false);
});
