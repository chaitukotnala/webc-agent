import {test} from 'node:test';
import assert from 'node:assert/strict';
import {probe} from '../scripts/processor-auth-probe.ts';
const origin='https://webc-processor-staging-obxarzjugq-el.a.run.app';
const audience='https://iam.googleapis.com/projects/103844758157/locations/global/workloadIdentityPools/webc-staging-pool/providers/cf-worker-issuer';
const jwt=(body:object,header:object={alg:'ES256',typ:'JWT',kid:'2026-11-a'})=>[Buffer.from(JSON.stringify(header)).toString('base64url'),Buffer.from(JSON.stringify(body)).toString('base64url'),'synthetic-signature'].join('.');
const req=()=>new Request('http://127.0.0.1:8791/auth-check',{method:'POST',headers:{'x-webc-owner-probe':'non-media'}});
test('FINAL auth probe requires explicit loopback approval and rejects browser/remote/body input before calls',async()=>{
 const env={APP_ENV:'staging',OWNER_AUTH_PROBE_APPROVED:'true',PROCESSOR_ISSUER:{fetch:async()=>{assert.fail();}}} as never;
 for(const request of [new Request('https://example.invalid/auth-check',{method:'POST'}),new Request(req(),{headers:{origin:'https://evil.invalid'}}),new Request(req(),{body:'x'}),new Request('http://127.0.0.1:8791/auth-check?x=1',{method:'POST'})])assert.equal((await probe(request,env,async()=>{assert.fail();})).status,403);
 assert.equal((await probe(req(),{})).status,403);
});
test('FINAL owner auth probe uses private binding then real-shaped STS/IAM and non-media GETs; sanitizes output',async()=>{
 const now=Math.floor(Date.now()/1000);let issued=0,calls=0;
 const env={APP_ENV:'staging',OWNER_AUTH_PROBE_APPROVED:'true',PROCESSOR_ISSUER:{fetch:async(input:unknown,init:RequestInit)=>{
  issued++;assert.equal(input,'https://processor-issuer.internal/v1/subject-token');assert.equal(init.body,undefined);
  return Response.json({expires_in:300,subject_token:jwt({iss:'https://processor-issuer.webc-staging.aiwebc.in',sub:'cf-worker:webc-agent-staging:media-processor',aud:audience,env:'staging',iat:now,exp:now+300,jti:crypto.randomUUID()})});
 }}} as never;
 const transport:typeof fetch=async(input,init)=>{
  calls++;if(calls===1)return Response.json({access_token:'private-synthetic-sts',token_type:'Bearer',issued_token_type:'urn:ietf:params:oauth:token-type:access_token',expires_in:3600});
  if(calls===2)return Response.json({token:jwt({iss:'https://accounts.google.com',aud:origin,sub:'109157399586521244915',email:'webc-processor-invoker@aiwebc-processor-staging.iam.gserviceaccount.com',iat:now,exp:now+600})});
  assert.equal(input,origin+'/readyz');assert.equal(init?.method,'GET');assert.equal(init?.body,undefined);assert.equal(init?.redirect,'manual');
  return new Response(null,{status:calls===3?503:401});
 };
 const response=await probe(req(),env,transport);const result=await response.json() as Record<string,unknown>;
 assert.equal(response.status,200);assert.equal(result.disabledStatusPattern,true);assert.equal(result.activationReady,false);assert.equal(result.mediaSent,false);assert.equal(issued,1);assert.equal(calls,5);
 assert.ok(!JSON.stringify(result).includes('synthetic'));assert.equal(response.headers.get('cache-control'),'no-store');
 const failure=await probe(req(),env,async()=>{throw Error('private-synthetic-token');});assert.equal(failure.status,503);assert.ok(!(await failure.text()).includes('private-synthetic'));
});
