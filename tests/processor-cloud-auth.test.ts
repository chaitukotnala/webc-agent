import {test} from 'node:test';
import assert from 'node:assert/strict';
import {CloudRunProcessorTransport} from '../apps/mcp-server/src/processor-cloud-auth.ts';
const config={providerAudience:'//iam.googleapis.com/projects/123/locations/global/workloadIdentityPools/test/providers/test',
 serviceAccount:'processor@test-project.iam.gserviceaccount.com',serviceAccountSubject:'123456',serviceOrigin:'https://processor-test.a.run.app'};
const now=2_000_000;
const jwt=(patch:Record<string,unknown>={})=>['header',Buffer.from(JSON.stringify({
 iss:'https://accounts.google.com',aud:config.serviceOrigin,sub:config.serviceAccountSubject,email:config.serviceAccount,
 iat:now/1000,exp:now/1000+3600,...patch})).toString('base64url'),'signature'].join('.');
const sts={access_token:'synthetic-sts',token_type:'Bearer',issued_token_type:'urn:ietf:params:oauth:token-type:access_token',expires_in:3600};
const input='https://media-processor.internal/v1/jpeg/normalize';
const init={method:'POST',body:new Uint8Array([1,2,3])};
function harness(options:{claims?:Record<string,unknown>;sts?:Record<string,unknown>;status?:number;hang?:boolean}={}){
 const calls:{url:string;init:RequestInit}[]=[];
 const transport=async(url:string,request:RequestInit)=>{
  calls.push({url,init:request});assert.equal(request.redirect,'manual');
  if(options.status)return new Response('denied',{status:options.status});
  if(calls.length===1)return Response.json({...sts,...options.sts});
  if(calls.length===2)return Response.json({token:jwt(options.claims)});
  return new Response(new Uint8Array([4,5]),{headers:{'content-type':'image/jpeg'}});
 };
 return {calls,client:new CloudRunProcessorTransport(config,async()=>'synthetic-subject',transport,()=>now)};
}
test('F7 WIF binds STS provider, IAM identity and Cloud Run audience, no credential forwarding',async()=>{
 const c=harness(),response=await c.client.fetch(input,init as never);
 assert.deepEqual(new Uint8Array(await response.arrayBuffer()),new Uint8Array([4,5]));assert.equal(c.calls.length,3);
 assert.equal(c.calls[0]!.url,'https://sts.googleapis.com/v1/token');
 const first=JSON.parse(c.calls[0]!.init.body as string);
 assert.equal(first.audience,config.providerAudience);assert.equal(first.subjectToken,'synthetic-subject');
 assert.equal(new Headers(c.calls[0]!.init.headers).has('authorization'),false);
 assert.equal(c.calls[1]!.url,'https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/'+config.serviceAccount+':generateIdToken');
 assert.equal(JSON.parse(c.calls[1]!.init.body as string).audience,config.serviceOrigin);
 assert.equal(c.calls[2]!.url,config.serviceOrigin+'/v1/jpeg/normalize');
 assert.equal(new Headers(c.calls[2]!.init.headers).get('authorization'),'Bearer '+jwt());
 assert.equal(JSON.stringify(c.calls[2]!.init).includes('synthetic-subject'),false);
});
test('F7 cloud identity rejects wrong audience, subject, issuer, email, stale or excessive expiry',async()=>{
 for(const claims of [{aud:'https://other.a.run.app'},{sub:'other'},{iss:'https://attacker.invalid'},
  {email:'wrong'},{exp:now/1000},{exp:now/1000+3601},{iat:now/1000-61},{iat:now/1000+6}]){
  const c=harness({claims});await assert.rejects(c.client.fetch(input,init as never));assert.equal(c.calls.length,2);
 }
});
test('F7 cloud rejects redirects, unavailable STS and malformed bearer lifetimes without retry',async()=>{
 for(const status of [302,401,403,429,500]){
  const c=harness({status});await assert.rejects(c.client.fetch(input,init as never));assert.equal(c.calls.length,1);
 }
 for(const change of [{expires_in:0},{expires_in:3601},{token_type:'other'},{access_token:'bad\r\ntoken'}]){
  const c=harness({sts:change});await assert.rejects(c.client.fetch(input,init as never));assert.equal(c.calls.length,1);
 }
});
test('F7 cloud rejects arbitrary destinations, credentials, missing issuer and canceled calls',async()=>{
 const c=harness();
 await assert.rejects(c.client.fetch('https://evil.invalid',init as never));
 await assert.rejects(c.client.fetch(input,{...init,headers:{authorization:'user-token'}} as never));
 assert.equal(c.calls.length,0);
 assert.throws(()=>new CloudRunProcessorTransport({...config,serviceOrigin:'http://localhost'},async()=>'',async()=>new Response()));
 assert.throws(()=>new CloudRunProcessorTransport(config,undefined as never,async()=>new Response()));
 const controller=new AbortController();controller.abort();
 await assert.rejects(c.client.fetch(input,{...init,signal:controller.signal} as never));assert.equal(c.calls.length,0);
});
test('F7 cloud bounds response streams and sanitizes issuer/provider failures',async()=>{
 const client=new CloudRunProcessorTransport(config,async()=>{throw Error('synthetic-private-detail');},async()=>{assert.fail();});
 await assert.rejects(client.fetch(input,init as never),error=>error instanceof Error&&error.message==='Processor cloud authentication unavailable');
 const large=new CloudRunProcessorTransport(config,async()=>'subject',async()=>new Response('x'.repeat(32769)));
 await assert.rejects(large.fetch(input,init as never));
});


test('FINAL non-media probe reuses WIF/IAM, sends only GET readyz and returns no tokens',async()=>{
 for(const status of [204,401,403,503]){
  const calls:{url:string;init:RequestInit}[]=[];
  const client=new CloudRunProcessorTransport(config,async()=>'synthetic-subject',async(url,init)=>{
   calls.push({url,init});if(calls.length===1)return Response.json(sts);if(calls.length===2)return Response.json({token:jwt()});
   assert.equal(url,config.serviceOrigin+'/readyz');assert.equal(init.method,'GET');assert.equal(init.body,undefined);
   assert.equal(new Headers(init.headers).get('authorization'),'Bearer '+jwt());return new Response(null,{status});
  },()=>now);
  assert.deepEqual(await client.probe(),{status});assert.equal(calls.length,3);
 }
 const c=harness({claims:{aud:'wrong'}});await assert.rejects(c.client.probe());assert.equal(c.calls.length,2);
 const aborted=new AbortController();aborted.abort();const d=harness();await assert.rejects(d.client.probe(aborted.signal));assert.equal(d.calls.length,0);
});
