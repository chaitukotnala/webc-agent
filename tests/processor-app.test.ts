import {createCanaryProbes,type SubjectFault,type TransportFault} from '../tools/processor-canary/probes.ts';
import {Store} from '@aiwebc/data';
import worker,{type Env} from '../apps/mcp-server/src/index.ts';
import {handleApiRequest,type ApiEnv} from '../apps/mcp-server/src/api.ts';
import {loadAppProcessor} from '../apps/mcp-server/src/processor-app-config.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {generateKeyPair,exportJWK,exportSPKI,SignJWT,importJWK} from 'jose';
import {fixture} from './helpers/media-fixtures.ts';
import {computeMediaHash} from '@aiwebc/security';
import {ProcessorBroker} from '../apps/mcp-server/src/processor-broker.ts';
import {ProcessorBrokerBinding} from '../apps/mcp-server/src/processor-broker-transport.ts';
import {sharedProcessorAuthority,RemoteProcessorAuthority} from '../apps/mcp-server/src/processor-shared-authority.ts';
import {importStagingProcessorKeys} from '../apps/mcp-server/src/processor-staging-keys.ts';
import {createIssuerHandler} from '../apps/mcp-server/src/processor-issuer-handler.ts';
import {googleCallerVerifier} from '../apps/processor-gateway/google-identity.ts';
import {createProcessorGateway} from '../apps/processor-gateway/gateway.ts';
import {AUD,ISS,SUB,PROVIDER,issuerKey,issuerEnv,stsSimulate} from './helpers/processor-issuer-fixtures.ts';

const service='https://processor-test.a.run.app',email='webc-processor-invoker@test-project.iam.gserviceaccount.com',numeric='123456';
const b64=(fill:number)=>Buffer.from(new Uint8Array(32).fill(fill)).toString('base64');
async function googleIdentity(now:()=>number){
 const pair=await generateKeyPair('RS256'),jwk={...await exportJWK(pair.publicKey),kid:'google',alg:'RS256'};
 const token=()=>new SignJWT({iss:'https://accounts.google.com',aud:service,sub:numeric,email,email_verified:true,
  iat:Math.floor(now()/1000),exp:Math.floor(now()/1000)+3600}).setProtectedHeader({alg:'RS256',kid:'google'}).sign(pair.privateKey);
 return {token,verify:googleCallerVerifier({audience:service,email,subject:numeric},async()=>({keys:[jwk]}),now)};
}

test('F9E controlled negative probes and F9C application API end-to-end: issuer → STS JWKS/condition → IAM → gateway → split-key authority; fails closed on every missing link',async()=>{
 const c=await fixture();try{
  const signer=await issuerKey('2026-11-a'),google=await googleIdentity(c.clock);
  const probes=createCanaryProbes({environment:'staging',enabled:true,serviceOrigin:service});
  const negativeSigner=await importJWK(signer.priv,'ES256');
  let subjectFault:SubjectFault|undefined;
  const keys=await importStagingProcessorKeys({grant:b64(1),channel:b64(2),keyId:'staging',notAfter:String(c.clock()+600_000_000)},c.clock);
  let issuerEnabled='true',stsCondition={sub:SUB,env:'staging'},authorityEnabled=true,decodes=0,stsCalls=0,revoked=false;
  let fault='';let decodeHook:(()=>Promise<void>)|undefined;
  const issuerHandler=createIssuerHandler(c.clock);
  const issuerBinding={fetch:async(input:unknown,init?:unknown)=>{if(fault==='issuer')throw Error();return issuerHandler(new Request(input as string,init as RequestInit),
   issuerEnv([signer.priv],'2026-11-a',{PROCESSOR_ISSUER_ENABLED:issuerEnabled}));}};
  const authorityDb=new Proxy(c.db,{get(target,prop){
   if(prop==='prepare')return (...args:Parameters<typeof target.prepare>)=>{if(fault==='d1-unavailable')throw Error('Canary D1 unavailable');return target.prepare(...args);};
   const value=Reflect.get(target,prop,target);return typeof value==='function'?value.bind(target):value;
  }});
  const authority=sharedProcessorAuthority(authorityDb,keys.grant,()=>authorityEnabled,c.clock,keys.channel);
  const authorityFetch:typeof fetch=async(input,init)=>{
   const real:typeof fetch=async(i,n)=>authority(new Request(i,n));
   return fault==='authority-rejected'?probes.transport(fault as TransportFault,real)(input,init):real(input,init);
  };
  // The gateway is constructed with the channel key map only; it never receives the grant key.
  const remote=new RemoteProcessorAuthority('https://processor-authority.webc-staging.aiwebc.in',keys.channel,authorityFetch,c.clock);
  const output=new Uint8Array(await readFile('tests/fixtures/jpeg/normalized-srgb.jpg'));
  const decoder={async decode(bytes:Uint8Array){
   decodes++;if(fault==='decoder')await probes.decoderUnavailable();if(decodeHook)await probes.duringDecode(decodeHook);if(revoked)await probes.duringDecode(async()=>{await c.db.prepare("UPDATE users SET status='disabled' WHERE id=?").bind(c.owner.subject).run();});
   return {bytes:output,sourceHash:await computeMediaHash(bytes),outputHash:await computeMediaHash(output),width:640,height:480,
    policy:'jpeg-srgb-normalize-v1',providerVersion:'synthetic-f9b',assurance:'unaccepted' as const,publishEligible:false as const};
  }};
  const gateway=createProcessorGateway('staging',{verifyCaller:google.verify,enabled:()=>true,ready:async()=>true,
   binding:new ProcessorBrokerBinding(new ProcessorBroker(remote,decoder),keys.channel,c.clock)});
  let captureNext=true;
  const realTransport:typeof fetch=async(input,init)=>{
   const url=String(input);
   if(fault==='cloud'&&url.startsWith(service))return new Response(null,{status:503});
   if(url==='https://sts.googleapis.com/v1/token'){
    stsCalls++;const body=JSON.parse(String(init?.body));
    assert.equal(body.audience,PROVIDER);
    if(subjectFault)body.subjectToken=await probes.subjectToken(subjectFault,{iss:ISS,sub:SUB,aud:AUD},c.clock(),payload=>new SignJWT(payload).setProtectedHeader({alg:'ES256',kid:'2026-11-a'}).sign(negativeSigner));
    try{await stsSimulate(body.subjectToken,{keys:[signer.pub]},c.clock(),stsCondition);}catch{return new Response('{"error":"invalid_grant"}',{status:400});}
    return Response.json({access_token:'synthetic-federated',token_type:'Bearer',issued_token_type:'urn:ietf:params:oauth:token-type:access_token',expires_in:3600});
   }
   if(url.startsWith('https://iamcredentials.googleapis.com/'))return Response.json({token:await google.token()});
   assert.equal(url,service+'/v1/jpeg/normalize');const request=new Request(input,init);
   if(captureNext){await probes.capture(request);captureNext=false;}return gateway.fetch(request);
  };
  const transport:typeof fetch=(input,init)=>['sts','iam','cloud-timeout'].includes(fault)?probes.transport(fault as TransportFault,realTransport)(input,init):realTransport(input,init);
  const db=new Proxy(c.db,{get(target,prop){
   if(prop==='prepare')return (sql:string)=>target.prepare(fault==='evidence'?sql.replace('INSERT INTO media_processing_evidence','INSERT INTO synthetic_missing_evidence'):sql);
   const value=Reflect.get(target,prop,target);return typeof value==='function'?value.bind(target):value;
  }});
  const bucket=new Proxy(c.bucket,{get(target,prop){if(prop==='put')return (...args:Parameters<typeof target.put>)=>{if(fault==='r2')throw Error();return target.put(...args);};
   const value=Reflect.get(target,prop,target);return typeof value==='function'?value.bind(target):value;}});
  const env:ApiEnv={APP_ENV:'staging',DB:db,MEDIA_BUCKET:bucket,MEDIA_STORAGE_MODE:'r2',MEDIA_UPLOADS_ENABLED:'true',
   TRUSTED_MEDIA_PROCESSING_ENABLED:'true',PROCESSOR_ISSUER:issuerBinding as never,PROCESSOR_AUTHORITY:{fetch:async()=>new Response(null,{status:503})} as never,
   PROCESSOR_AUTHORITY_ORIGIN:'https://processor-authority.webc-staging.aiwebc.in',PROCESSOR_PROVIDER_AUDIENCE:PROVIDER,
   PROCESSOR_SERVICE_ACCOUNT:email,PROCESSOR_SERVICE_ACCOUNT_SUBJECT:numeric,PROCESSOR_SERVICE_ORIGIN:service,
   PROCESSOR_ISSUER_URI:ISS,PROCESSOR_ISSUER_SUBJECT:SUB,PROCESSOR_GRANT_KEY:b64(1),PROCESSOR_CHANNEL_KEY:b64(2),
   PROCESSOR_GRANT_KEY_ID:'staging',PROCESSOR_GRANT_KEY_NOT_AFTER:String(c.clock()+600000000),PROCESSOR_VERSION:'synthetic-f9b'};
  let requestSignal:AbortSignal|undefined;
  const call=async(path:string,method='POST',body:BodyInit='{}',mime='application/json')=>{
   const response=await handleApiRequest(new Request('https://webc-staging.example.invalid/api/organizations/'+c.org+'/media/'+path,
    {method,signal:requestSignal??null,headers:{'content-type':mime},...(method==='GET'?{}:{body})}),env,c.owner,{now:c.clock,processorTransport:transport});
   if(response.status>=400)throw Error('synthetic route failure');return response.json() as Promise<{job:{id:string};intent:{id:string};derivative:{id:string};jobId:string;rawAsset:null;assurance:string;publishEligible:false;recovery:{quiescenceProven:boolean};attempts:number;processingEnabled:boolean}>;
  };
  const source=new Uint8Array(await readFile('tests/fixtures/jpeg/baseline.jpg'));
  const upload=async()=>{c.advance(901000);const {intent}=await call('intent','POST',JSON.stringify({expectedMime:'image/jpeg'}));
   return (await call('processing/upload?intent='+intent.id,'POST',source as BodyInit,'image/jpeg')).job;};
  const flow={process:async(_org:string,id:string)=>call('processing/'+id+'/process')};
  const evidence=async()=>Number(await c.db.prepare('SELECT COUNT(*) AS n FROM media_processing_evidence').first('n'));

  const result=await flow.process(c.org,(await upload()).id);
  assert.equal(result.publishEligible,false);assert.equal(result.assurance,'unaccepted');assert.ok(result.derivative.id);assert.equal(result.rawAsset,null);assert.equal(decodes,1);assert.equal(stsCalls,1);assert.equal(await evidence(),1);
  // Replay of the exact gateway request (valid Google token, consumed grant) cannot decode again.
  assert.equal((await probes.replay(async(i,n)=>gateway.fetch(new Request(i,n)))).rejected,true);assert.equal(decodes,1);
  await assert.rejects(probes.replay(async()=>{throw Error();}));probes.dispose();

  const repeated=await flow.process(c.org,result.jobId);assert.equal(repeated.derivative.id,result.derivative.id);assert.equal(decodes,1);
  for(const kind of ['issuer','sts','iam','cloud','cloud-timeout','authority-rejected','d1-unavailable','decoder','evidence','r2']){
   const j=await upload();fault=kind;await assert.rejects(flow.process(c.org,j.id),kind);fault='';assert.equal(await evidence(),1,kind);
   assert.equal((await call('processing/'+j.id,'GET')).publishEligible,false);
  }
  for(const kind of ['wrong-subject','wrong-environment','wrong-audience','expired','future'] as SubjectFault[]){
   const j=await upload();subjectFault=kind;await assert.rejects(flow.process(c.org,j.id),kind);subjectFault=undefined;
   assert.equal(await evidence(),1,kind);assert.equal((await call('processing/'+j.id,'GET')).publishEligible,false);
  }
  decodes=1;stsCalls=1; // Assertions below count the original F9B cases separately.
  const completed=await call('processing/'+result.jobId,'GET');assert.equal(completed.recovery.quiescenceProven,false);
  issuerEnabled='false';await assert.rejects(flow.process(c.org,(await upload()).id));
  assert.equal(stsCalls,1,'Disabled issuer stops before Google');issuerEnabled='true';
  stsCondition={sub:'cf-worker:webc-agent-staging:other',env:'staging'};await assert.rejects(flow.process(c.org,(await upload()).id));
  assert.equal(decodes,1,'STS attribute-condition mismatch denies before decode');stsCondition={sub:SUB,env:'staging'};
  authorityEnabled=false;await assert.rejects(flow.process(c.org,(await upload()).id));assert.equal(decodes,1);authorityEnabled=true;
  const cancelJob=await upload();decodeHook=async()=>{await call('processing/'+cancelJob.id+'/cancel');};
  await assert.rejects(flow.process(c.org,cancelJob.id));decodeHook=undefined;
  assert.equal((await call('processing/'+cancelJob.id,'GET')).attempts,3);assert.equal(await evidence(),1);
  const aborted=await upload(),controller=new AbortController();requestSignal=controller.signal;
  decodeHook=async()=>{controller.abort();};await assert.rejects(flow.process(c.org,aborted.id));decodeHook=undefined;requestSignal=undefined;
  assert.equal(await evidence(),1);
  const stale=await upload();decodeHook=async()=>{await c.db.prepare('UPDATE media_processing_jobs SET lease_until=0 WHERE id=?').bind(stale.id).run();};
  await assert.rejects(flow.process(c.org,stale.id));decodeHook=undefined;assert.equal(await evidence(),1);
  const cross=await upload();const other=await handleApiRequest(new Request('https://webc-staging.example.invalid/api/organizations/'+c.org2+'/media/processing/'+cross.id),env,c.other,{now:c.clock,processorTransport:transport});
  assert.equal(other.status,404);assert.equal(await evidence(),1);
  const missing=await upload();
  for(const patch of [{PROCESSOR_ISSUER:undefined},{PROCESSOR_AUTHORITY:undefined},{PROCESSOR_CHANNEL_KEY:b64(1)},{PROCESSOR_AUTHORITY_ORIGIN:'https://aiwebc.in'}]){
   const response=await handleApiRequest(new Request('https://webc-staging.example.invalid/api/organizations/'+c.org+'/media/processing/'+missing.id),{...env,...patch} as ApiEnv,c.owner,{now:c.clock,processorTransport:transport});
   assert.equal(response.status,503);
  }
  env.TRUSTED_MEDIA_PROCESSING_ENABLED='false';const before=stsCalls;assert.equal((await call('','GET')).processingEnabled,false);
  await assert.rejects(flow.process(c.org,missing.id));assert.equal(stsCalls,before);env.TRUSTED_MEDIA_PROCESSING_ENABLED='true';
  decodes=1;
  revoked=true;await assert.rejects(flow.process(c.org,(await upload()).id));assert.equal(decodes,2,'Post-decode recheck withholds output');
  assert.equal(await evidence(),1);
 }finally{await c.mf.dispose();}
});


test('F9C disabled config makes no calls; enabled missing bindings, production, wrong keys/origin fail closed',async()=>{
 let calls=0;const transport:typeof fetch=async()=>{calls++;throw Error();};
 assert.equal(await loadAppProcessor({},Date.now,transport),null);
 assert.equal(await loadAppProcessor({APP_ENV:'production',TRUSTED_MEDIA_PROCESSING_ENABLED:'false'},Date.now,transport),null);
 for(const APP_ENV of ['staging','production','test'])await assert.rejects(loadAppProcessor({APP_ENV,TRUSTED_MEDIA_PROCESSING_ENABLED:'true'},Date.now,transport));
 await assert.rejects(loadAppProcessor({APP_ENV:'staging',TRUSTED_MEDIA_PROCESSING_ENABLED:'TRUE'},Date.now,transport));
 assert.equal(calls,0);
});

test('F9C real staging Worker authenticates binary processing ingress; disabled ordinary uploads work and enabled missing composition fails closed',async()=>{
 const c=await fixture();try{
  const identity={subject:'user_F9COwner',tokenId:'synthetic'};const store=new Store(c.db,identity);await store.registerSelf();const org=(await store.createOrganization('F9C staging ingress')).id;
  const origin='https://webc-staging.example.invalid',iss='https://fixture.clerk.accounts.dev',pair=await generateKeyPair('RS256');
  const now=Math.floor(Date.now()/1000);
  const token=await new SignJWT({sub:identity.subject,iss,aud:origin,azp:origin,jti:'synthetic',iat:now,nbf:now-1,exp:now+300})
   .setProtectedHeader({alg:'RS256',typ:'JWT'}).sign(pair.privateKey);
  const env:Env={APP_ENV:'staging',APP_ORIGIN:origin,CLERK_ISSUER:iss,CLERK_AUDIENCE:origin,CLERK_JWT_KEY:await exportSPKI(pair.publicKey),
   STAGING_ALLOWED_USER_IDS:identity.subject,DB:c.db,MEDIA_BUCKET:c.bucket,MEDIA_UPLOADS_ENABLED:'true',MEDIA_STORAGE_MODE:'r2',TRUSTED_MEDIA_PROCESSING_ENABLED:'false'};
  const prefix=origin+'/api/organizations/'+org+'/media';
  const call=(path:string,body:BodyInit,mime='application/json',auth=true)=>worker.fetch(new Request(prefix+path,{method:'POST',
   headers:{'content-type':mime,...(auth?{authorization:'Bearer '+token}:{})},body}),env);
  const source=new Uint8Array(await readFile('tests/fixtures/jpeg/baseline.jpg'));
  const intentResponse=await call('/intent','{}');assert.equal(intentResponse.status,201,await intentResponse.clone().text());
  const intent=await intentResponse.json() as {intent:{id:string}};
  assert.equal((await call('/upload?intent='+intent.intent.id,source as BodyInit,'image/jpeg')).status,201);
  assert.equal((await call('/processing/upload?intent='+intent.intent.id,source as BodyInit,'image/jpeg')).status,503);
  env.TRUSTED_MEDIA_PROCESSING_ENABLED='true';
  assert.equal((await call('/processing/upload?intent='+intent.intent.id,source as BodyInit,'image/jpeg',false)).status,401);
  assert.equal((await call('/processing/upload?intent='+intent.intent.id,source as BodyInit,'image/jpeg')).status,503);
  assert.equal(await c.db.prepare('SELECT COUNT(*) AS n FROM media_processing_evidence').first('n'),0);
 }finally{await c.mf.dispose();}
});
