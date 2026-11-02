import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdtemp,rm,stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {SignJWT,type JWK} from 'jose';
import {ISSUER_INTERNAL_URL,processorIssuerFromEnv} from '../apps/mcp-server/src/processor-issuer.ts';
import {createIssuerHandler,ISSUER_REQUEST_PURPOSE} from '../apps/mcp-server/src/processor-issuer-handler.ts';
import {serviceBindingSubjectIssuer,subjectAudienceFor} from '../apps/mcp-server/src/processor-issuer-client.ts';
import {createProcessorGateway} from '../apps/processor-gateway/gateway.ts';
import {AUD,PROVIDER,ISS,SUB,issuerKey,issuerEnv,stsSimulate} from './helpers/processor-issuer-fixtures.ts';

const request=(init:RequestInit={},url=ISSUER_INTERNAL_URL)=>new Request(url,{method:'POST',headers:{'x-webc-issuer-purpose':ISSUER_REQUEST_PURPOSE},...init});
const tokenOf=async(response:Response)=>{assert.equal(response.status,200);return (await response.json() as {subject_token:string}).subject_token;};

test('F9B issuer signs ES256 tokens with exact fixed claims and a 300-second lifetime',async()=>{
 const now=1_700_000_000_000,{priv,pub}=await issuerKey('k1'),handler=createIssuerHandler(()=>now),env=issuerEnv([priv],'k1');
 const response=await handler(request(),env);
 assert.equal(response.headers.get('cache-control'),'no-store');assert.equal(response.headers.get('content-type'),'application/json');
 const token=await tokenOf(response),second=await tokenOf(await handler(request(),env));
 const payload=await stsSimulate(token,{keys:[pub]},now);
 assert.deepEqual(Object.keys(payload).sort(),['aud','env','exp','iat','iss','jti','sub']);
 assert.equal(payload.exp!-payload.iat!,300);assert.equal(payload.iat,now/1000);
 assert.notEqual(payload.jti,(await stsSimulate(second,{keys:[pub]},now)).jti);
 assert.deepEqual(JSON.parse(Buffer.from(token.split('.')[0]!,'base64url').toString()),{alg:'ES256',typ:'JWT',kid:'k1'});
 assert.equal(JSON.stringify(await (await handler(request(),env)).clone().text()).includes('"d"'),false);
});

test('F9B issuer accepts only the internal binding request; callers cannot influence claims',async()=>{
 const {priv}=await issuerKey('k1'),handler=createIssuerHandler(()=>1_700_000_000_000),env=issuerEnv([priv],'k1');
 const rejected=[request({method:'GET'}),request({},ISSUER_INTERNAL_URL+'?sub=attacker'),request({},'https://processor-issuer.internal/v1/other'),
  request({body:JSON.stringify({sub:'attacker',aud:'x'})}),new Request(ISSUER_INTERNAL_URL,{method:'POST'})];
 for(const name of ['origin','cookie','authorization','cf-connecting-ip','x-forwarded-for','cf-ray'])
  rejected.push(new Request(ISSUER_INTERNAL_URL,{method:'POST',headers:{'x-webc-issuer-purpose':ISSUER_REQUEST_PURPOSE,[name]:'x'}}));
 for(const r of rejected)assert.equal((await handler(r,env)).status,404);
});

test('F9B issuer fails closed when disabled or misconfigured, and rate limits per isolate',async()=>{
 const {priv}=await issuerKey('k1'),{priv:other}=await issuerKey('k2'),handler=createIssuerHandler(()=>1_700_000_000_000);
 const p384=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-384'},true,['sign']);
 const bad:Record<string,string|undefined>[]=[{PROCESSOR_ISSUER_ENABLED:'false'},{PROCESSOR_ISSUER_ENABLED:undefined},{APP_ENV:'production'},
  {PROCESSOR_ISSUER_URI:'http://processor-issuer.example'},{PROCESSOR_ISSUER_URI:'https://localhost'},{PROCESSOR_ISSUER_URI:ISS+'?x=1'},
  {PROCESSOR_ISSUER_AUDIENCE:PROVIDER},{PROCESSOR_ISSUER_AUDIENCE:'https://sts.googleapis.com'},{PROCESSOR_ISSUER_SUBJECT:'*'},
  {PROCESSOR_ISSUER_SUBJECT:'cf-worker:a:b:c'},{PROCESSOR_ISSUER_ACTIVE_KID:'missing'},{PROCESSOR_ISSUER_ACTIVE_KID:'bad kid'},
  {PROCESSOR_ISSUER_PRIVATE_KEYS:undefined},{PROCESSOR_ISSUER_PRIVATE_KEYS:'not-json'},
  {PROCESSOR_ISSUER_PRIVATE_KEYS:JSON.stringify({keys:[priv,other,{...priv,kid:'k3'}]})},
  {PROCESSOR_ISSUER_PRIVATE_KEYS:JSON.stringify({keys:[priv,{...other,kid:'k1'}]})},
  {PROCESSOR_ISSUER_PRIVATE_KEYS:JSON.stringify({keys:[priv,{...priv,kid:'k2'}]})},
  {PROCESSOR_ISSUER_PRIVATE_KEYS:JSON.stringify({keys:[{...priv,d:undefined}]})},
  {PROCESSOR_ISSUER_PRIVATE_KEYS:JSON.stringify({keys:[{...priv,alg:'HS256'}]})},
  {PROCESSOR_ISSUER_PRIVATE_KEYS:JSON.stringify({keys:[{...priv,extra:'x'}]})},
  {PROCESSOR_ISSUER_PRIVATE_KEYS:JSON.stringify({keys:[{...await crypto.subtle.exportKey('jwk',p384.privateKey),kid:'k1'}]})},
  {PROCESSOR_ISSUER_PRIVATE_KEYS:JSON.stringify({keys:[priv],extra:1})}];
 for(const patch of bad){
  assert.equal((await handler(request(),issuerEnv([priv],'k1',patch))).status,503,JSON.stringify(Object.keys(patch)));
  await assert.rejects(processorIssuerFromEnv(issuerEnv([priv],'k1',patch)),/Processor issuer unavailable/);
 }
 const limited=createIssuerHandler(()=>1_700_000_000_000),env=issuerEnv([priv],'k1');
 for(let i=0;i<30;i++)assert.equal((await limited(request(),env)).status,200);
 assert.equal((await limited(request(),env)).status,429);
});

test('F9B rotation: overlap JWKS accepts both kids; removing the old kid rejects its tokens',async()=>{
 const now=1_700_000_000_000,handler=createIssuerHandler(()=>now),a=await issuerKey('2026-11-a'),b=await issuerKey('2026-11-b');
 const oldToken=await tokenOf(await handler(request(),issuerEnv([a.priv,b.priv],'2026-11-a')));
 const newToken=await tokenOf(await handler(request(),issuerEnv([a.priv,b.priv],'2026-11-b')));
 assert.equal(JSON.parse(Buffer.from(newToken.split('.')[0]!,'base64url').toString()).kid,'2026-11-b');
 await stsSimulate(oldToken,{keys:[a.pub,b.pub]},now);await stsSimulate(newToken,{keys:[a.pub,b.pub]},now);
 await assert.rejects(stsSimulate(oldToken,{keys:[b.pub]},now));await stsSimulate(newToken,{keys:[b.pub]},now);
 await assert.rejects(stsSimulate(newToken,{keys:[b.pub]},now+301_000),/exp/);
});

test('F9B forged, altered or mis-scoped subject tokens are rejected by STS-equivalent verification',async()=>{
 const now=1_700_000_000_000,real=await issuerKey('k1'),attacker=await issuerKey('k1'),jwks={keys:[real.pub]};
 const token=await tokenOf(await createIssuerHandler(()=>now)(request(),issuerEnv([real.priv],'k1')));
 const [h,p,s]=token.split('.') as [string,string,string];
 const payload=JSON.parse(Buffer.from(p,'base64url').toString());
 const enc=(v:unknown)=>Buffer.from(JSON.stringify(v)).toString('base64url');
 const forged=[
  [h,enc({...payload,sub:'cf-worker:other:worker'}),s].join('.'),
  [enc({alg:'none',typ:'JWT'}),p,''].join('.'),
  await new SignJWT(payload).setProtectedHeader({alg:'HS256',kid:'k1'}).sign(new TextEncoder().encode(real.pub.x!)),
  await tokenOf(await createIssuerHandler(()=>now)(request(),issuerEnv([attacker.priv],'k1'))),
  await tokenOf(await createIssuerHandler(()=>now)(request(),issuerEnv([real.priv],'k1',{PROCESSOR_ISSUER_SUBJECT:'cf-worker:webc-agent-staging:other'}))),
  await new SignJWT({...payload,exp:payload.iat+90000}).setProtectedHeader({alg:'ES256',kid:'k1'})
   .sign(await crypto.subtle.importKey('jwk',{...real.priv,kid:undefined} as JsonWebKey,{name:'ECDSA',namedCurve:'P-256'},false,['sign']))];
 for(const t of forged)await assert.rejects(stsSimulate(t,jwks,now));
 await stsSimulate(token,jwks,now);
 await assert.rejects(stsSimulate(token,jwks,now,{sub:SUB,env:'production'}));
});

test('F9B issuer client sanity-checks the binding response and fails closed',async()=>{
 const now=1_700_000_000_000,{priv}=await issuerKey('k1'),handler=createIssuerHandler(()=>now);
 const binding=(env=issuerEnv([priv],'k1'))=>({fetch:async(input:unknown,init?:unknown)=>handler(new Request(input as string,init as RequestInit),env)}) as never;
 const expected={issuer:ISS,subject:SUB,providerAudience:PROVIDER},signal=new AbortController().signal;
 assert.match(await serviceBindingSubjectIssuer(binding(),expected,()=>now)(signal),/^[\w-]+\.[\w-]+\.[\w-]+$/);
 assert.equal(subjectAudienceFor(PROVIDER),AUD);assert.throws(()=>subjectAudienceFor(AUD));
 const reject=async(b:never,e=expected,clock=()=>now,s=signal)=>assert.rejects(serviceBindingSubjectIssuer(b,e,clock)(s),/subject token unavailable/);
 await reject(binding(issuerEnv([priv],'k1',{PROCESSOR_ISSUER_ENABLED:'false'})));
 await reject(binding(),{...expected,subject:'cf-worker:webc-agent-staging:other'});
 await reject(binding(),{...expected,issuer:'https://other.example.invalid'});
 await reject(binding(issuerEnv([priv],'k1',{PROCESSOR_ISSUER_AUDIENCE:AUD.replace('123456789','987654321')})));
 await reject(binding(),expected,()=>now+60_000);
 const aborted=new AbortController();aborted.abort();await reject(binding(),expected,()=>now,aborted.signal);
 for(const response of [new Response('x',{status:302,headers:{location:'https://evil.example'}}),Response.json({subject_token:'a.b.c',expires_in:300},{status:500}),
  new Response(JSON.stringify({subject_token:'x'.repeat(5000)}),{headers:{'content-type':'application/json'}}),
  new Response('{"subject_token":"a.b.c","expires_in":300}',{headers:{'content-type':'text/plain'}}),
  Response.json({subject_token:'not-a-jwt',expires_in:300})])
  await reject({fetch:async()=>response} as never);
 await reject({fetch:async()=>{throw Error('binding down');}} as never);
 assert.throws(()=>serviceBindingSubjectIssuer(binding(),{...expected,providerAudience:AUD}));
 assert.throws(()=>serviceBindingSubjectIssuer(binding(),{...expected,subject:'*'}));
});

test('F9B gateway records platform signature redaction as canary evidence and still denies',async()=>{
 let calls=0;
 const gateway=createProcessorGateway('staging',{verifyCaller:async()=>{throw Error();},enabled:()=>true,ready:async()=>true,
  binding:{fetch:async()=>{calls++;throw Error();}}});
 const header='Bearer eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiIxIn0.SIGNATURE_REMOVED_BY_GOOGLE';
 assert.equal((await gateway.fetch(new Request('https://p.a.run.app/readyz',{headers:{authorization:header}}))).status,401);
 assert.equal((await gateway.fetch(new Request('https://p.a.run.app/readyz',{headers:{authorization:'Bearer a.b.c'}}))).status,401);
 assert.deepEqual([gateway.diagnostics().authRejected,gateway.diagnostics().signatureRedacted,calls],[2,1,0]);
});

test('F9B infrastructure templates stay inert, route-less and least-privilege',async()=>{
 const issuer=JSON.parse(await readFile('infra/processor/wrangler.issuer.json','utf8'));
 assert.equal(issuer.workers_dev,false);assert.equal(issuer.preview_urls,false);assert.equal(issuer.observability.enabled,false);
 for(const k of ['routes','route','account_id','services','d1_databases','r2_buckets'])assert.equal(issuer[k],undefined,k);
 assert.equal(issuer.vars.PROCESSOR_ISSUER_ENABLED,'false');assert.equal(issuer.vars.PROCESSOR_ISSUER_PRIVATE_KEYS,undefined);
 assert.match(issuer.vars.PROCESSOR_ISSUER_AUDIENCE,/^https:\/\/iam\.googleapis\.com\/projects\/0+\//);
 assert.equal(issuer.vars.PROCESSOR_ISSUER_SUBJECT,SUB);
 const authority=JSON.parse(await readFile('infra/processor/wrangler.authority.json','utf8'));
 assert.equal(authority.workers_dev,false);assert.equal(authority.preview_urls,false);
 assert.equal(authority.vars.PROCESSOR_AUTHORITY_ENABLED,'false');
 assert.deepEqual(authority.routes,[{pattern:new URL(authority.vars.PROCESSOR_AUTHORITY_ORIGIN).hostname,custom_domain:true}]);
 assert.equal(authority.vars.PROCESSOR_AUTHORITY_ORIGIN,'https://processor-authority.webc-staging.aiwebc.in');
 for(const k of ['PROCESSOR_GRANT_KEY','PROCESSOR_CHANNEL_KEY'])assert.equal(authority.vars[k],undefined);
 const run=await readFile('infra/processor/cloud-run.gateway.yaml','utf8');
 const runConfig=run.split(/\r?\n/).filter(line=>!line.trimStart().startsWith('#')).join('\n');
 assert.match(runConfig,/run\.googleapis\.com\/ingress: all\n/);assert.match(runConfig,/invoker-iam-disabled: 'false'/);
 assert.doesNotMatch(runConfig,/ingress: internal|allUsers|allAuthenticatedUsers|processor-grant/);
 assert.match(runConfig,/mountPath: \/var\/run\/secrets\/processor-channel/);
 assert.match(await readFile('apps/processor-gateway/main.ts','utf8'),/\/var\/run\/secrets\/processor-channel\/key/);
 const staging=JSON.parse(await readFile('infra/cloudflare/wrangler.staging.json','utf8'));
 assert.deepEqual(staging.services,[{binding:'PROCESSOR_ISSUER',service:'webc-processor-issuer-staging'},{binding:'PROCESSOR_AUTHORITY',service:'webc-processor-authority-staging'}]);
 assert.equal(staging.vars.TRUSTED_MEDIA_PROCESSING_ENABLED,'false');
 assert.equal(staging.vars.PROCESSOR_ISSUER_URI,issuer.vars.PROCESSOR_ISSUER_URI);
 assert.equal(staging.vars.PROCESSOR_ISSUER_SUBJECT,issuer.vars.PROCESSOR_ISSUER_SUBJECT);
 assert.equal('https:'+staging.vars.PROCESSOR_PROVIDER_AUDIENCE,issuer.vars.PROCESSOR_ISSUER_AUDIENCE);
 assert.equal(staging.vars.PROCESSOR_AUTHORITY_ORIGIN,authority.vars.PROCESSOR_AUTHORITY_ORIGIN);
 assert.equal(staging.vars.INSTAGRAM_MEDIA_EGRESS_ENABLED,'false');assert.equal(staging.vars.INSTAGRAM_PUBLISHING_ENABLED,'false');
});

test('F9B bundled issuer runs in workerd behind a real service binding and its token verifies',async()=>{
 const {build}=await import('esbuild');
 const {Miniflare,convertV4MiniflareOptions}=await import('miniflare');
 const out='work/m3-f9b/workerd-issuer/issuer.mjs';
 await build({entryPoints:['apps/mcp-server/src/processor-issuer-worker.ts'],bundle:true,format:'esm',platform:'neutral',
  target:'es2022',outfile:out,logLevel:'silent'});
 const {priv,pub}=await issuerKey('workerd-k1'),env=issuerEnv([priv],'workerd-k1');
 const caller=`export default {async fetch(request,env){
  if(new URL(request.url).pathname==='/direct')return env.ISSUER.fetch(new Request('https://processor-issuer.internal/v1/subject-token',
   {method:'POST',headers:{'x-webc-issuer-purpose':'processor-subject-v1','cf-connecting-ip':'203.0.113.9'}}));
  return env.ISSUER.fetch('https://processor-issuer.internal/v1/subject-token',{method:'POST',headers:{'x-webc-issuer-purpose':'processor-subject-v1'}});}}`;
 const mf=new Miniflare(convertV4MiniflareOptions({workers:[
  {name:'caller',modules:true,script:caller,serviceBindings:{ISSUER:'issuer'}},
  {name:'issuer',modules:true,scriptPath:out,bindings:env}]} as never));
 try{
  const response=await mf.dispatchFetch('http://localhost/');
  const token=await tokenOf(response as unknown as Response);
  const payload=await stsSimulate(token,{keys:[pub]},Date.now());
  assert.equal(payload.sub,SUB);assert.equal(payload.exp!-payload.iat!,300);
  assert.equal((await mf.dispatchFetch('http://localhost/direct')).status,404,'Proxied/public-looking request refused inside workerd');
 }finally{await mf.dispose();}
});

test('F9B owner key tooling keeps private keys outside the repository and emits public-only JWKS',async()=>{
 const tool=await import('../scripts/processor-issuer-keys.mjs' as string) as {
  generate:(o:object)=>Promise<{kid:string}>;bundle:(o:object)=>Promise<{kids:string[]}>;jwks:(o:object)=>Promise<{kids:string[]}>};
 const dir=await mkdtemp(join(tmpdir(),'webc-f9b-keys-'));
 try{
  await assert.rejects(tool.generate({kid:'k1',privateOut:'work/should-not-exist.json',publicOut:join(dir,'x.json')}),/outside the repository/);
  await assert.rejects(stat('work/should-not-exist.json'));
  await assert.rejects(tool.generate({kid:'bad kid',privateOut:join(dir,'p.json'),publicOut:join(dir,'q.json')}),/Invalid kid/);
  await tool.generate({kid:'a',privateOut:join(dir,'a.private.json'),publicOut:join(dir,'a.public.json')});
  await tool.generate({kid:'b',privateOut:join(dir,'b.private.json'),publicOut:join(dir,'b.public.json')});
  await assert.rejects(tool.generate({kid:'a',privateOut:join(dir,'a.private.json'),publicOut:join(dir,'a2.json')}),/EEXIST/);
  const pub=JSON.parse(await readFile(join(dir,'a.public.json'),'utf8'));
  assert.equal(pub.keys.length,1);assert.equal(pub.keys[0].d,undefined);assert.equal(pub.keys[0].alg,'ES256');
  assert.deepEqual((await tool.bundle({inputs:[join(dir,'a.private.json'),join(dir,'b.private.json')],privateOut:join(dir,'secret.json')})).kids,['a','b']);
  await assert.rejects(tool.bundle({inputs:[join(dir,'a.private.json'),join(dir,'b.private.json'),join(dir,'secret.json')],privateOut:join(dir,'s2.json')}),/Duplicate kid/);
  await assert.rejects(tool.bundle({inputs:[join(dir,'a.private.json')],privateOut:'work/secret.json'}),/outside the repository/);
  await tool.jwks({inputs:[join(dir,'secret.json')],publicOut:join(dir,'jwks.json')});
  const jwks=JSON.parse(await readFile(join(dir,'jwks.json'),'utf8'));
  assert.equal(JSON.stringify(jwks).includes('"d"'),false);assert.deepEqual(jwks.keys.map((k:JWK)=>k.kid),['a','b']);
  const now=1_700_000_000_000,secret=await readFile(join(dir,'secret.json'),'utf8');
  const token=await tokenOf(await createIssuerHandler(()=>now)(request(),{...issuerEnv([],'b'),PROCESSOR_ISSUER_PRIVATE_KEYS:secret}));
  await stsSimulate(token,jwks,now);
 }finally{await rm(dir,{recursive:true,force:true});}
});
