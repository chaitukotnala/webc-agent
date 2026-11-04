// F11 local preparation only. Fixed public inputs; no CLI/network/env/private-config/secret access.
import assert from 'node:assert/strict';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {relocate} from './processor-owner-config.mjs';
import {verifyMigrations,migrationPins} from './processor-staging-preflight.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
const read=async path=>JSON.parse(await readFile(resolve(root,path),'utf8'));
const base='infra/processor/staging/';
export async function loadPublicRelease(){
 const plan=await read(base+'release-plan.example.json');
 return {plan,gateway:await read(base+'gateway.service.example.json'),decoder:await read(base+'decoder.service.example.json'),gatewayConfig:await read(base+'gateway-config.example.json'),decoderConfig:await read(base+'decoder-config.example.json'),
  issuer:await read('infra/processor/wrangler.issuer.json'),authority:await read('infra/processor/wrangler.authority.json'),main:await read('infra/cloudflare/wrangler.staging.json'),egressPolicy:await read('infra/processor/decoder-egress-policy.example.json')};
}
export function validateRelease(v){
 try{
 assert.deepEqual(Object.keys(v).sort(),['plan','gateway','decoder','gatewayConfig','decoderConfig','issuer','authority','main','egressPolicy'].sort());
 const {plan:p,gateway:g,decoder:d,gatewayConfig:gc,decoderConfig:dc}=v;
 assert.equal(p.schema,1);assert.equal(p.environment,'staging');assert.equal(p.activationEnabled,false);
 assert.equal(p.projectId,'aiwebc-processor-staging');assert.equal(p.projectNumber,'103844758157');assert.equal(p.region,'asia-south1');
 assert.equal(p.pool,'webc-staging-pool');assert.equal(p.provider,'cf-worker-issuer');
 assert.deepEqual(p.f10LocalImages,{gateway:'sha256:1c142a9491ea9bd0fb4a0ef6c3678603fe1518ea6ca71db52af4842666c9e600',decoder:'sha256:c36ab723db481a3cb783acdc75707ad5c35a72725b97b6c425ad4980b605ba2d'});
 assert.equal(p.issuer,'https://processor-issuer.webc-staging.aiwebc.in');assert.equal(p.authorityOrigin,'https://processor-authority.webc-staging.aiwebc.in');
 assert.equal(p.subject,'cf-worker:webc-agent-staging:media-processor');assert.equal(p.cloudFactsStatus,'owner-reported-not-independently-verified');
 assert.equal(p.invoker,'webc-processor-invoker@'+p.projectId+'.iam.gserviceaccount.com');assert.equal(p.gatewayRuntime,'webc-processor-runtime@'+p.projectId+'.iam.gserviceaccount.com');
 assert.equal(p.decoderRuntime,'REQUIRED_DISTINCT_ROLELESS_DECODER_SERVICE_ACCOUNT');
 assert.equal(p.registry,'asia-south1-docker.pkg.dev/'+p.projectId+'/webc-processor-staging');
 assert.deepEqual(p.releaseGates,{currentDatabaseImageCve:'BLOCKED',licenseAttribution:'BLOCKED',libXauBinaryProvenance:'BLOCKED',independentF10Qa:'DEFERRED_NOT_WAIVED',deployedIsolation:'NOT_RUN',cloudAC1to13:'NOT_RUN',cloudDC1to13:'NOT_RUN',durableWriterBarrier:'BLOCKED_QUOTA_RETAINED',ownerDeploymentApproval:'NOT_GRANTED',ownerActivationApproval:'NOT_GRANTED'});
 for(const key of ['gatewayOrigin','decoderOrigin','invokerUniqueId','gatewayRuntimeUniqueId','stagingD1Id','network','subnet','gatewayPublishedDigest','decoderPublishedDigest'])assert.equal(p[key],null,'Unverified value: '+key);
 for(const [kind,s] of [['gateway',g],['decoder',d]]){
  assert.equal(s.apiVersion,'serving.knative.dev/v1');assert.equal(s.kind,'Service');assert.equal(s.metadata.name,kind==='gateway'?'webc-processor-staging':'webc-decoder-staging');
  assert.equal(s.metadata.labels['cloud.googleapis.com/location'],p.region);const a=s.metadata.annotations,revision=s.spec.template.metadata.annotations,rs=s.spec.template.spec;
  assert.equal(a['run.googleapis.com/ingress'],kind==='gateway'?'all':'internal');assert.equal(a['run.googleapis.com/invoker-iam-disabled'],'false');
  for(const [k,value] of [['run.googleapis.com/minScale','0'],['run.googleapis.com/maxScale','1']])assert.equal(a[k],value);
  assert.equal(revision['autoscaling.knative.dev/minScale'],'0');assert.equal(revision['autoscaling.knative.dev/maxScale'],'1');
  assert.equal(revision['run.googleapis.com/execution-environment'],'gen2');assert.equal(revision['run.googleapis.com/vpc-access-egress'],'all-traffic');
  assert.equal(revision['run.googleapis.com/cpu-throttling'],'true');assert.equal(revision['run.googleapis.com/startup-cpu-boost'],'false');
  const net=JSON.parse(revision['run.googleapis.com/network-interfaces']);assert.deepEqual(net,[{network:'REQUIRED_STAGING_NETWORK',subnetwork:'REQUIRED_STAGING_SUBNET',tags:[kind==='gateway'?'webc-gateway-staging':'webc-decoder-deny-egress']}]);
  assert.equal(rs.serviceAccountName,kind==='gateway'?p.gatewayRuntime:p.decoderRuntime);assert.equal(rs.containerConcurrency,1);assert.equal(rs.timeoutSeconds,kind==='gateway'?10:8);assert.equal(rs.containers.length,1);
  const c=rs.containers[0];assert.equal(c.image,'REQUIRED_REVIEWED_'+kind.toUpperCase()+'_REGISTRY_IMAGE_SHA256_DIGEST');assert.deepEqual(c.resources.limits,{cpu:'1',memory:'512Mi'});
  const names=new Set(rs.volumes.map(x=>x.name));assert.equal(names.size,rs.volumes.length);
  for(const m of c.volumeMounts)assert.ok(names.has(m.name),'Undeclared volume: '+m.name);
  if(kind==='decoder'){
   assert.deepEqual(rs.volumes,[{name:'scratch',emptyDir:{medium:'Memory',sizeLimit:'16Mi'}}]);assert.deepEqual(c.volumeMounts,[{name:'scratch',mountPath:'/tmp'}]);
   assert.deepEqual(c.env,[{name:'DECODER_PUBLIC_CONFIG',value:JSON.stringify(dc)},{name:'DECODER_ARTIFACT_DIGEST',value:'sha256:'+'0'.repeat(64)}]);
  }else{
   assert.deepEqual(c.volumeMounts,[{name:'config',mountPath:'/var/run/processor'},{name:'channel',mountPath:'/var/run/secrets/processor-channel'}]);
   assert.deepEqual(rs.volumes,['config','channel'].map(name=>({name,secret:{secretName:'REQUIRED_STAGING_'+name.toUpperCase()+'_SECRET',items:[{key:'REQUIRED_PINNED_VERSION',path:name==='config'?'config.json':'key'}]}})));
   assert.equal(c.env,undefined);
  }
 }
 assert.deepEqual(Object.keys(gc).sort(),['environment','enabled','diagnosticsEnabled','audience','callerSubject','callerEmail','authorityOrigin','keyId','keyNotAfter','decoderVersion','decoder'].sort());
 assert.deepEqual(Object.keys(dc).sort(),['environment','enabled','isolationAccepted','audience','callerSubject','callerEmail','artifactDigest','publicKeys','publicKeysNotAfter'].sort());
 assert.equal(gc.environment,'staging');assert.equal(dc.environment,'staging');
 assert.equal(gc.enabled,false);assert.equal(gc.diagnosticsEnabled,false);assert.equal(gc.decoder.enabled,false);assert.equal(gc.decoder.isolationAccepted,false);assert.equal(dc.enabled,false);assert.equal(dc.isolationAccepted,false);
 assert.equal(gc.callerEmail,p.invoker);assert.equal(gc.callerSubject,'0');assert.equal(gc.authorityOrigin,p.authorityOrigin);assert.equal(gc.keyNotAfter,1);
 assert.equal(gc.decoder.runtimeEmail,p.gatewayRuntime);assert.equal(dc.callerEmail,p.gatewayRuntime);assert.equal(gc.decoder.runtimeSubject,dc.callerSubject);assert.equal(dc.callerSubject,'0');
 assert.equal(gc.decoder.serviceOrigin,dc.audience);assert.equal(gc.decoder.artifactDigest,dc.artifactDigest);assert.equal(dc.artifactDigest,'sha256:'+'0'.repeat(64));assert.deepEqual(dc.publicKeys,{keys:[]});assert.equal(dc.publicKeysNotAfter,1);
 assert.equal(v.issuer.vars.PROCESSOR_ISSUER_ENABLED,'false');assert.equal(v.authority.vars.PROCESSOR_AUTHORITY_ENABLED,'false');assert.equal(v.main.vars.TRUSTED_MEDIA_PROCESSING_ENABLED,'false');
 assert.equal(v.authority.vars.PROCESSOR_AUTHORITY_ORIGIN,p.authorityOrigin);assert.equal(v.main.vars.PROCESSOR_AUTHORITY_ORIGIN,p.authorityOrigin);
 assert.deepEqual(v.main.services,[{binding:'PROCESSOR_ISSUER',service:v.issuer.name},{binding:'PROCESSOR_AUTHORITY',service:v.authority.name}]);
 for(const cfg of [v.issuer,v.authority,v.main]){
  assert.equal(cfg.vars.APP_ENV,'staging');assert.equal(cfg.workers_dev,false);assert.equal(cfg.preview_urls,false);assert.equal(cfg.observability.enabled,false);
  assert.ok(!(cfg.triggers?.crons?.length));assert.equal(cfg.vars.ALLOW_TEST_IDENTITY,undefined);
  for(const name of ['PROCESSOR_ISSUER_PRIVATE_KEYS','PROCESSOR_GRANT_KEY','PROCESSOR_CHANNEL_KEY'])assert.equal(cfg.vars[name],undefined);
 }
 assert.equal(v.issuer.routes,undefined);assert.equal(v.issuer.route,undefined);assert.equal(v.issuer.services,undefined);
 assert.deepEqual(v.authority.routes,[{pattern:new URL(p.authorityOrigin).hostname,custom_domain:true}]);
 assert.deepEqual(v.main.r2_buckets,[{binding:'MEDIA_BUCKET',bucket_name:'webc-agent-staging-media'}]);
 for(const name of ['INSTAGRAM_MEDIA_EGRESS_ENABLED','INSTAGRAM_PUBLISHING_ENABLED'])assert.equal(v.main.vars[name],'false');
 assert.equal(v.egressPolicy.disabled,true);assert.deepEqual(v.egressPolicy.destinationRanges,['0.0.0.0/0','::/0']);assert.deepEqual(v.egressPolicy.denied,[{IPProtocol:'all'}]);
 const all=JSON.stringify(v);assert.ok(!all.includes('allUsers')&&!all.includes('allAuthenticatedUsers'));
 return {preparationValid:true,activationReady:false,remoteState:'not-inspected',qa:'deferred-not-waived',unresolvedGates:Object.keys(p.releaseGates)};
 }catch{throw Error('F11 release preparation rejected');}
}
export function plannedWorkers(v){
 validateRelease(v);const p=v.plan,result={};
 for(const [name,path] of Object.entries({main:'infra/cloudflare/wrangler.staging.json',issuer:'infra/processor/wrangler.issuer.json',authority:'infra/processor/wrangler.authority.json'}))result[name]=relocate(v[name],path);
 result.issuer.vars.PROCESSOR_ISSUER_URI=p.issuer;result.issuer.vars.PROCESSOR_ISSUER_AUDIENCE='https://iam.googleapis.com/projects/'+p.projectNumber+'/locations/global/workloadIdentityPools/'+p.pool+'/providers/'+p.provider;
 Object.assign(result.main.vars,{PROCESSOR_ISSUER_URI:p.issuer,PROCESSOR_ISSUER_SUBJECT:p.subject,PROCESSOR_PROVIDER_AUDIENCE:'//iam.googleapis.com/projects/'+p.projectNumber+'/locations/global/workloadIdentityPools/'+p.pool+'/providers/'+p.provider,PROCESSOR_SERVICE_ACCOUNT:p.invoker});
 // One deliberately invalid placeholder until the owner verifies the existing shared DB; no guessed ID.
 for(const cfg of [result.main,result.authority])cfg.d1_databases[0].database_id='00000000-0000-0000-0000-000000000000';
 return result;
}
export async function preflight(args=[]){
 if(args.length>1||(args.length===1&&args[0]!=='--prepare-disabled'))throw Error('Unsupported F11 preflight arguments');
 const v=await loadPublicRelease(),result=validateRelease(v),sources={};for(const pin of migrationPins)sources[pin.file]=await readFile(resolve(root,'migrations',pin.file),'utf8');
 verifyMigrations(sources);const planned=plannedWorkers(v);
 if(args[0]==='--prepare-disabled'){
  const output=resolve(root,'work/m3-f11/disabled-owner-review');await mkdir(output); // exclusive directory; never overwrite owner output
  for(const [name,cfg] of Object.entries(planned))await writeFile(resolve(output,name+'.json'),JSON.stringify(cfg,null,2)+'\n',{flag:'wx'});
  for(const [name,cfg] of Object.entries({gateway:v.gateway,decoder:v.decoder,'gateway-config':v.gatewayConfig,'decoder-config':v.decoderConfig}))await writeFile(resolve(output,name+'.json'),JSON.stringify(cfg,null,2)+'\n',{flag:'wx'});
 }
 return {...result,scope:'offline-public-templates-only',migrations:migrationPins,plannedIssuer:v.plan.issuer,sourceHash:createHash('sha256').update(JSON.stringify(v)).digest('hex'),prepared:args.length===1};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){try{console.log(JSON.stringify(await preflight(process.argv.slice(2)),null,2));}catch{console.error('F11 preflight refused; no cloud action or private configuration accessed.');process.exitCode=1;}}
