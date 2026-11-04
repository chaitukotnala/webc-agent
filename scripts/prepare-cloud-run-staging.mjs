// F12 local renderer only: no network, CLI execution, credentials, secrets or activation.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {validateGatewayConfig} from '../apps/processor-gateway/config.ts';
import {decoderConfig} from '../apps/processor-decoder/config.ts';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {loadPublicRelease,validateRelease} from './processor-release-preflight.mjs';
const root=new URL('../',import.meta.url);
export const acceptedDigests={
 gateway:['sha256:1c142a9491ea9bd0fb4a0ef6c3678603fe1518ea6ca71db52af4842666c9e600','sha256:470b1e1d0c848e2bf420ba4fa39e6f9bed04578cce0fe4dd8ad8f6cf43e02b83'],
 decoder:['sha256:c36ab723db481a3cb783acdc75707ad5c35a72725b97b6c425ad4980b605ba2d','sha256:706e406a87f09663362cf62e899a0d702d0e4f447cbb3ad98316c6285bde2bd0']
};
const keys=['schema','deploymentId','gatewayImageDigest','decoderImageDigest','decoderServiceAccount','network','subnet','gatewayOrigin','decoderOrigin','invokerSubject','gatewayRuntimeSubject','gatewayConfigSecret','gatewayConfigVersion','gatewayChannelSecret','gatewayChannelVersion','channelKeyId','channelKeyNotAfter'];
function renderPlan(plan,base,now,configurationOnly=false,diagnostics=false){
 try{
  validateRelease(base);assert.equal(typeof diagnostics,'boolean');assert.deepEqual(Object.keys(plan).sort(),[...keys].sort());assert.equal(plan.schema,1);
  assert.match(plan.deploymentId,/^f12-[a-z0-9](?:[a-z0-9-]{0,18}[a-z0-9])?$/);
  for(const kind of ['gateway','decoder'])assert.ok(acceptedDigests[kind].includes(plan[kind+'ImageDigest']));
  assert.match(plan.decoderServiceAccount,/^[a-z][a-z0-9-]{4,28}[a-z0-9]@aiwebc-processor-staging\.iam\.gserviceaccount\.com$/);
  assert.ok(![base.plan.invoker,base.plan.gatewayRuntime,'103844758157-compute@developer.gserviceaccount.com'].includes(plan.decoderServiceAccount));
  for(const name of ['network','subnet']){assert.match(plan[name],/^[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/);}
  const bootstrap=plan.gatewayOrigin===null&&plan.decoderOrigin===null;
  if(!bootstrap)for(const name of ['gatewayOrigin','decoderOrigin'])assert.match(plan[name],/^https:\/\/[a-z0-9-]+\.a\.run\.app$/);
  if(!bootstrap)assert.notEqual(plan.gatewayOrigin,plan.decoderOrigin);
  for(const name of ['invokerSubject','gatewayRuntimeSubject'])assert.match(plan[name],/^[1-9][0-9]{0,31}$/);
  assert.notEqual(plan.invokerSubject,plan.gatewayRuntimeSubject);
  for(const name of ['gatewayConfigSecret','gatewayChannelSecret'])assert.match(plan[name],/^[A-Za-z0-9_-]{1,255}$/);
  assert.notEqual(plan.gatewayConfigSecret,plan.gatewayChannelSecret);
  for(const name of ['gatewayConfigVersion','gatewayChannelVersion']){
   if(configurationOnly&&name==='gatewayConfigVersion'&&plan[name]===null)continue;
   assert.match(plan[name],/^[1-9][0-9]{0,15}$/);
  }
  assert.match(plan.channelKeyId,/^[\w.-]{1,64}$/);
  assert.ok(Number.isSafeInteger(plan.channelKeyNotAfter)&&plan.channelKeyNotAfter>now+600_000,'Unexpired existing channel metadata required');
  const gateway=structuredClone(base.gateway),decoder=structuredClone(base.decoder),gc=structuredClone(base.gatewayConfig),dc=structuredClone(base.decoderConfig);
  gc.diagnosticsEnabled=diagnostics;
  gc.audience=plan.gatewayOrigin??gc.audience;gc.callerSubject=plan.invokerSubject;gc.keyId=plan.channelKeyId;gc.keyNotAfter=plan.channelKeyNotAfter;
  Object.assign(gc.decoder,{serviceOrigin:plan.decoderOrigin??dc.audience,runtimeSubject:plan.gatewayRuntimeSubject,artifactDigest:plan.decoderImageDigest});
  Object.assign(dc,{audience:gc.decoder.serviceOrigin,callerSubject:plan.gatewayRuntimeSubject,artifactDigest:plan.decoderImageDigest});
  // Import the same validators as the image entrypoints, without starting either service.
  validateGatewayConfig(gc);decoderConfig(dc);
  // main.ts additionally requires an unexpired config and a readable 32-byte channel mount.
  // Expiry is checked above with a 10-minute margin; key bytes/access are never inspected here.
  if(configurationOnly)return gc;
  const registry=base.plan.registry;
  for(const [kind,svc] of [['gateway',gateway],['decoder',decoder]]){
   svc.spec.template.metadata.name=svc.metadata.name+'-'+plan.deploymentId;
   svc.spec.traffic=[{latestRevision:true,percent:100}];
   svc.spec.template.spec.containers[0].image=registry+'/'+kind+'@'+plan[kind+'ImageDigest'];
   svc.spec.template.metadata.annotations['run.googleapis.com/network-interfaces']=JSON.stringify([{network:plan.network,subnetwork:plan.subnet,tags:[kind==='gateway'?'webc-gateway-staging':'webc-decoder-deny-egress']}]);
  }
  decoder.spec.template.spec.serviceAccountName=plan.decoderServiceAccount;
  const env=decoder.spec.template.spec.containers[0].env;
  env.find(x=>x.name==='DECODER_PUBLIC_CONFIG').value=JSON.stringify(dc);
  env.find(x=>x.name==='DECODER_ARTIFACT_DIGEST').value=dc.artifactDigest;
  for(const [name,secret,version] of [['config',plan.gatewayConfigSecret,plan.gatewayConfigVersion],['channel',plan.gatewayChannelSecret,plan.gatewayChannelVersion]]){
   const volume=gateway.spec.template.spec.volumes.find(x=>x.name===name);volume.secret.secretName=secret;volume.secret.items[0].key=version;
  }
  return {gateway,decoder,'gateway-config-required':gc,'decoder-config':dc,summary:{schema:1,mode:bootstrap?'bootstrap-disabled':'exact-origins-disabled',activationReady:false,remoteVerified:false,gatewayRevision:gateway.spec.template.metadata.name,decoderRevision:decoder.spec.template.metadata.name,gatewayConfigVerification:'REQUIRED_OWNER_COMPARISON',channelKeyNotAfter:gc.keyNotAfter}};
 }catch{throw Error('F12 disabled configuration rejected; verify public inputs and existing prerequisites');}
}
const serialize=value=>JSON.stringify(value,null,2)+'\n';
const sha256=value=>createHash('sha256').update(value).digest('hex');
export function renderConfiguration(plan,base,now=Date.now(),diagnostics=false){
 const config=renderPlan(plan,base,now,true,diagnostics);
 // Stable field order; only the config version may be supplied after phase one.
 const publicInputs=Object.fromEntries(keys.map(k=>[k,k==='gatewayConfigVersion'?null:plan[k]]));
 return {'gateway-config-required':config,summary:{schema:1,mode:'configuration-only-disabled',activationReady:false,remoteVerified:false,
  publicInputsSha256:sha256(serialize(publicInputs)),configurationSha256:sha256(serialize(config)),
  runtimeSchemaValidated:true,channelKeyNotAfter:config.keyNotAfter,
  startupPrerequisites:'EXISTING_32_BYTE_CHANNEL_MOUNT_AND_SECRET_ACCESS_NOT_VERIFIED'}};
}
export function renderDisabled(plan,base,now=Date.now(),evidence,diagnostics=false){
 try{
  const rendered=renderPlan(plan,base,now,false,diagnostics);
  const expected=renderConfiguration(plan,base,now,diagnostics);
  assert.deepEqual(Object.keys(evidence).sort(),['configuration','summary','version','payload'].sort());
  assert.deepEqual(evidence.summary,expected.summary);
  for(const bytes of [evidence.configuration,evidence.payload]){
   assert.ok(Buffer.isBuffer(bytes));
   assert.equal(sha256(bytes),expected.summary.configurationSha256);
  }
  assert.deepEqual(evidence.version,{
   name:'projects/103844758157/secrets/'+plan.gatewayConfigSecret+'/versions/'+plan.gatewayConfigVersion,state:'ENABLED'
  });
  Object.assign(rendered.summary,{gatewayConfigVerification:'OWNER_SNAPSHOT_REFERENCE_AND_BYTES_MATCH',
   configurationSha256:expected.summary.configurationSha256,configSecretVersion:evidence.version.name,
   runtimeSchemaValidated:true,startupPrerequisites:expected.summary.startupPrerequisites});
  return rendered;
 }catch{throw Error('F12 manifests rejected; verify phase-one inputs, public config bytes and pinned ENABLED version metadata');}
}
async function writeReview(output,rendered){
 await mkdir(output); // exclusive directory; preserve partial/earlier output on failure
 for(const [name,value] of Object.entries(rendered))await writeFile(new URL(name+'.json',output),serialize(value),{flag:'wx'});
}
function validateReviewId(action,reviewId){
 if(reviewId===undefined)return;
 if(action!=='--prepare-disabled'||typeof reviewId!=='string'||!/^[a-z][a-z0-9-]{0,31}$/.test(reviewId))throw Error('Invalid F12 review ID');
}
// Fixed public input filenames only. Review ID selects an exclusive output sibling, never a path.
export async function prepareLocal(action,directory,base,now=Date.now(),reviewId,diagnostics=false){
 if(!['--prepare-config','--prepare-disabled'].includes(action))throw Error('Unsupported F12 arguments');
 validateReviewId(action,reviewId);
 const read=async name=>readFile(new URL(name,directory));
 const json=async name=>JSON.parse((await read(name)).toString('utf8'));
 const configOnly=action==='--prepare-config';
 const plan=await json(configOnly?'owner-inputs.json':'manifest-inputs.json');
 const rendered=configOnly?renderConfiguration(plan,base,now,diagnostics):renderDisabled(plan,base,now,{
  configuration:await read('config-review/gateway-config-required.json'),summary:await json('config-review/summary.json'),
  version:await json('config-verification/version.json'),payload:await read('config-verification/gateway-config-public.json')
 },diagnostics);
 const output=new URL(configOnly?'config-review/':reviewId===undefined?'owner-review/':'owner-review-'+reviewId+'/',directory);
 await writeReview(output,rendered);
 return {...rendered.summary,output:fileURLToPath(output)};
}
export async function main(args=[]){
 if(args.length===0)return {mode:'offline-plan',activationReady:false,remoteVerified:false,input:'work/m3-f12/owner-inputs.json',
  commands:['--prepare-config','--prepare-disabled','--prepare-disabled --review-id ID'],requiredPublicFields:keys,configurationVersionMayBeNullInPhaseOne:true};
 const reviewId=args.length===3&&args[0]==='--prepare-disabled'&&args[1]==='--review-id'?args[2]:undefined;
 if(!(args.length===1&&['--prepare-config','--prepare-disabled'].includes(args[0]))&&reviewId===undefined)throw Error('Unsupported F12 arguments');
 validateReviewId(args[0],reviewId);
 return prepareLocal(args[0],new URL('work/m3-f12/',root),await loadPublicRelease(),Date.now(),reviewId);
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){try{console.log(JSON.stringify(await main(process.argv.slice(2)),null,2));}catch{console.error('F12 preparation refused. No cloud action performed.');process.exitCode=1;}}
