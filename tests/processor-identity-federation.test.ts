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
import {signProcessorGrant,type ProcessorGrant} from '../apps/mcp-server/src/processor-authorization.ts';
import {stagingProcessorClientWithIssuer} from '../apps/mcp-server/src/processor-staging-client.ts';
import {importStagingProcessorKeys,isStagingAuthorityOrigin} from '../apps/mcp-server/src/processor-staging-keys.ts';
import {createAuthorityHandler} from '../apps/mcp-server/src/processor-authority-handler.ts';
import {createIssuerHandler} from '../apps/mcp-server/src/processor-issuer-handler.ts';
import {googleCallerVerifier} from '../apps/processor-gateway/google-identity.ts';
import {createProcessorGateway} from '../apps/processor-gateway/gateway.ts';
import {ISS,SUB,PROVIDER,issuerKey,issuerEnv,stsSimulate} from './helpers/processor-issuer-fixtures.ts';

const service='https://processor-test.a.run.app',email='webc-processor-invoker@test-project.iam.gserviceaccount.com',numeric='123456';
const b64=(fill:number)=>Buffer.from(new Uint8Array(32).fill(fill)).toString('base64');
async function googleIdentity(now:()=>number){
 const pair=await generateKeyPair('RS256'),jwk={...await exportJWK(pair.publicKey),kid:'google',alg:'RS256'};
 const token=()=>new SignJWT({iss:'https://accounts.google.com',aud:service,sub:numeric,email,email_verified:true,
  iat:Math.floor(now()/1000),exp:Math.floor(now()/1000)+3600}).setProtectedHeader({alg:'RS256',kid:'google'}).sign(pair.privateKey);
 return {token,verify:googleCallerVerifier({audience:service,email,subject:numeric},async()=>({keys:[jwk]}),now)};
}

test('F9B end-to-end: issuer → STS JWKS/condition → IAM → gateway → split-key authority; fails closed on every missing link',async()=>{
 const c=await fixture();try{
  const signer=await issuerKey('2026-11-a'),google=await googleIdentity(c.clock);
  const keys=await importStagingProcessorKeys({grant:b64(1),channel:b64(2),keyId:'staging',notAfter:String(c.clock()+600_000)},c.clock);
  let issuerEnabled='true',stsCondition={sub:SUB,env:'staging'},authorityEnabled=true,decodes=0,stsCalls=0,revoked=false;
  const issuerHandler=createIssuerHandler(c.clock);
  const issuerBinding={fetch:async(input:unknown,init?:unknown)=>issuerHandler(new Request(input as string,init as RequestInit),
   issuerEnv([signer.priv],'2026-11-a',{PROCESSOR_ISSUER_ENABLED:issuerEnabled}))};
  const authority=sharedProcessorAuthority(c.db,keys.grant,()=>authorityEnabled,c.clock,keys.channel);
  const authorityFetch:typeof fetch=async(input,init)=>authority(new Request(input,init));
  // The gateway is constructed with the channel key map only; it never receives the grant key.
  const remote=new RemoteProcessorAuthority('https://processor-authority.webc-staging.example.invalid',keys.channel,authorityFetch,c.clock);
  const output=new Uint8Array(await readFile('tests/fixtures/jpeg/normalized-srgb.jpg'));
  const decoder={async decode(bytes:Uint8Array){
   decodes++;if(revoked)await c.db.prepare("UPDATE users SET status='disabled' WHERE id=?").bind(c.owner.subject).run();
   return {bytes:output,sourceHash:await computeMediaHash(bytes),outputHash:await computeMediaHash(output),width:640,height:480,
    policy:'jpeg-srgb-normalize-v1',providerVersion:'synthetic-f9b',assurance:'unaccepted' as const,publishEligible:false as const};
  }};
  const gateway=createProcessorGateway('staging',{verifyCaller:google.verify,enabled:()=>true,ready:async()=>true,
   binding:new ProcessorBrokerBinding(new ProcessorBroker(remote,decoder),keys.channel,c.clock)});
  let lastGatewayRequest:Request|undefined;
  const transport:typeof fetch=async(input,init)=>{
   const url=String(input);
   if(url==='https://sts.googleapis.com/v1/token'){
    stsCalls++;const body=JSON.parse(String(init?.body));
    assert.equal(body.audience,PROVIDER);
    try{await stsSimulate(body.subjectToken,{keys:[signer.pub]},c.clock(),stsCondition);}catch{return new Response('{"error":"invalid_grant"}',{status:400});}
    return Response.json({access_token:'synthetic-federated',token_type:'Bearer',issued_token_type:'urn:ietf:params:oauth:token-type:access_token',expires_in:3600});
   }
   if(url.startsWith('https://iamcredentials.googleapis.com/'))return Response.json({token:await google.token()});
   assert.equal(url,service+'/v1/jpeg/normalize');lastGatewayRequest=new Request(input,init);return gateway.fetch(lastGatewayRequest.clone());
  };
  const client=stagingProcessorClientWithIssuer({providerAudience:PROVIDER,serviceAccount:email,serviceAccountSubject:numeric,serviceOrigin:service},
   {issuer:ISS,subject:SUB},issuerBinding as never,keys,'synthetic-f9b',transport,c.clock);
  const flow=new RawMediaProcessing(c.db,c.owner,c.storage,client,()=>true,c.clock);
  const source=new Uint8Array(await readFile('tests/fixtures/jpeg/baseline.jpg'));
  const upload=async()=>{const i=await c.store.createIntent(c.org);return flow.upload(c.org,i.id,source,'image/jpeg');};
  const evidence=async()=>Number(await c.db.prepare('SELECT COUNT(*) AS n FROM media_processing_evidence').first('n'));

  const result=await flow.process(c.org,(await upload()).id);
  assert.equal(result.publishEligible,false);assert.equal(decodes,1);assert.equal(stsCalls,1);assert.equal(await evidence(),1);
  // Replay of the exact gateway request (valid Google token, consumed grant) cannot decode again.
  assert.notEqual((await gateway.fetch(lastGatewayRequest!.clone())).status,200);assert.equal(decodes,1);

  issuerEnabled='false';await assert.rejects(flow.process(c.org,(await upload()).id));
  assert.equal(stsCalls,1,'Disabled issuer stops before Google');issuerEnabled='true';
  stsCondition={sub:'cf-worker:webc-agent-staging:other',env:'staging'};await assert.rejects(flow.process(c.org,(await upload()).id));
  assert.equal(decodes,1,'STS attribute-condition mismatch denies before decode');stsCondition={sub:SUB,env:'staging'};
  authorityEnabled=false;await assert.rejects(flow.process(c.org,(await upload()).id));assert.equal(decodes,1);authorityEnabled=true;
  revoked=true;await assert.rejects(flow.process(c.org,(await upload()).id));assert.equal(decodes,2,'Post-decode recheck withholds output');
  assert.equal(await evidence(),1);
 }finally{await c.mf.dispose();}
});

test('F9B/F6 a gateway holding only the channel key cannot forge an accepted grant',async()=>{
 const c=await fixture();try{
  const keys=await importStagingProcessorKeys({grant:b64(3),channel:b64(4),keyId:'staging',notAfter:String(c.clock()+600_000)},c.clock);
  const source=new Uint8Array(await readFile('tests/fixtures/jpeg/baseline.jpg'));
  const flow=new RawMediaProcessing(c.db,c.owner,c.storage,{version:'test',async normalize(){throw Error();}},()=>true,c.clock);
  const job=await flow.upload(c.org,(await c.store.createIntent(c.org)).id,source,'image/jpeg'),lease=crypto.randomUUID();
  await c.db.prepare("UPDATE media_processing_jobs SET state='processing',lease=?,lease_until=? WHERE id=?").bind(lease,c.clock()+60000,job.id).run();
  const grant:ProcessorGrant={environment:'staging',tenant:await computeMediaHash(new TextEncoder().encode(c.org)),job:job.id,lease,
   nonce:crypto.randomUUID(),issuedAt:c.clock()/1000,sourceHash:await computeMediaHash(source),keyId:'staging',policy:'jpeg-srgb-normalize-v1',processorVersion:'test'};
  const authority=sharedProcessorAuthority(c.db,keys.grant,()=>true,c.clock,keys.channel);
  const remote=new RemoteProcessorAuthority('https://processor-authority.webc-staging.example.invalid',keys.channel,async(i,init)=>authority(new Request(i,init)),c.clock);
  await assert.rejects(remote.consume(grant,await signProcessorGrant(keys.channelKey,grant),source));
  await remote.consume(grant,await signProcessorGrant(keys.grantKey,grant),source);
  // Acknowledgements are channel-keyed: a verifier holding only the grant key rejects them.
  const grantOnly=new RemoteProcessorAuthority('https://processor-authority.webc-staging.example.invalid',keys.grant,async(i,init)=>authority(new Request(i,init)),c.clock);
  await assert.rejects(grantOnly.recheck(grant,await signProcessorGrant(keys.grantKey,grant),source));
 }finally{await c.mf.dispose();}
});

test('F9B authority Worker entry starts in workerd and fails closed without configuration',async()=>{
 const {build}=await import('esbuild');
 const {Miniflare,convertV4MiniflareOptions}=await import('miniflare');
 const out='work/m3-f9b/workerd-authority/authority.mjs';
 await build({entryPoints:['apps/mcp-server/src/processor-authority-worker.ts'],bundle:true,format:'esm',platform:'neutral',
  target:'es2022',outfile:out,logLevel:'silent',external:['node:*']});
 const mf=new Miniflare(convertV4MiniflareOptions({modules:true,scriptPath:out,compatibilityFlags:['nodejs_compat'],
  bindings:{APP_ENV:'staging',PROCESSOR_AUTHORITY_ENABLED:'false',PROCESSOR_AUTHORITY_ORIGIN:'https://processor-authority.webc-staging.example.invalid'}} as never));
 try{
  const response=await mf.dispatchFetch('https://processor-authority.webc-staging.example.invalid/v1/consume',{method:'POST'});
  assert.equal(response.status,503);assert.equal(response.headers.get('cache-control'),'no-store');
 }finally{await mf.dispose();}
});

test('F9B staging keys and authority Worker reject shared keys, wrong origins and missing configuration',async()=>{
 const now=()=>1_000_000;
 await assert.rejects(importStagingProcessorKeys({grant:b64(5),channel:b64(5),keyId:'k',notAfter:'2000000'},now));
 for(const bad of [{grant:undefined},{channel:'short'},{grant:b64(5).replace('=','')},{keyId:'bad id'},{notAfter:'1'},{notAfter:'x'}])
  await assert.rejects(importStagingProcessorKeys({grant:b64(5),channel:b64(6),keyId:'k',notAfter:'2000000',...bad},now));
 for(const origin of ['https://aiwebc.in','https://www.aiwebc.in','http://processor-authority.example','https://x.workers.dev',
  'https://processor-authority.example/path','https://localhost','https://processor-authority.example:8443'])assert.equal(isStagingAuthorityOrigin(origin),false,origin);
 assert.equal(isStagingAuthorityOrigin('https://processor-authority.webc-staging.example.invalid'),true);
 const c=await fixture();try{
  const origin='https://processor-authority.webc-staging.example.invalid',handler=createAuthorityHandler(c.clock);
  const env={APP_ENV:'staging',PROCESSOR_AUTHORITY_ENABLED:'true',PROCESSOR_AUTHORITY_ORIGIN:origin,DB:c.db,
   PROCESSOR_GRANT_KEY:b64(7),PROCESSOR_CHANNEL_KEY:b64(8),PROCESSOR_GRANT_KEY_ID:'staging',PROCESSOR_GRANT_KEY_NOT_AFTER:String(c.clock()+600_000)};
  const post=(url=origin+'/v1/consume')=>new Request(url,{method:'POST',headers:{'content-type':'image/jpeg'},body:new Uint8Array([1])});
  assert.equal((await handler(post(),env)).status,403,'Configured authority reaches grant validation and rejects a malformed grant');
  assert.equal((await handler(post('https://webc-processor-authority-staging.example.workers.dev/v1/consume'),env)).status,404);
  for(const patch of [{PROCESSOR_AUTHORITY_ENABLED:'false'},{APP_ENV:'production'},{PROCESSOR_AUTHORITY_ORIGIN:'https://aiwebc.in'},
   {PROCESSOR_CHANNEL_KEY:undefined},{PROCESSOR_CHANNEL_KEY:b64(7)},{PROCESSOR_GRANT_KEY_NOT_AFTER:'0'},{DB:undefined}])
   assert.equal((await handler(post(),{...env,...patch})).status,503,JSON.stringify(Object.keys(patch)));
 }finally{await c.mf.dispose();}
});
