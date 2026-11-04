import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,readFile,writeFile,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {loadPublicRelease,validateRelease} from '../scripts/processor-release-preflight.mjs';
import {renderDisabled,renderConfiguration,prepareLocal,acceptedDigests,main} from '../scripts/prepare-cloud-run-staging.mjs';
const now=1_800_000_000_000;
const input=()=>({schema:1,deploymentId:'f12-test',gatewayImageDigest:acceptedDigests.gateway[0],decoderImageDigest:acceptedDigests.decoder[1],decoderServiceAccount:'webc-decoder-runtime@aiwebc-processor-staging.iam.gserviceaccount.com',network:'staging-network',subnet:'staging-subnet',gatewayOrigin:null,decoderOrigin:null,invokerSubject:'123456',gatewayRuntimeSubject:'654321',gatewayConfigSecret:'staging-config',gatewayConfigVersion:'2',gatewayChannelSecret:'staging-channel',gatewayChannelVersion:'3',channelKeyId:'staging-reviewed',channelKeyNotAfter:now+3_600_000});
const bytes=value=>Buffer.from(JSON.stringify(value,null,2)+'\n');
const evidence=(p,base)=>{
 const r=renderConfiguration(p,base,now);
 return {configuration:bytes(r['gateway-config-required']),summary:r.summary,
  version:{name:'projects/103844758157/secrets/'+p.gatewayConfigSecret+'/versions/'+p.gatewayConfigVersion,state:'ENABLED'},
  payload:bytes(r['gateway-config-required'])};
};
test('F12 disabled bootstrap and exact origin rendering preserve F11 controls without modifying sources',async()=>{
 const base=await loadPublicRelease(),before=JSON.stringify(base),p=input();
 for(const exact of [false,true]){
  if(exact){p.gatewayOrigin='https://gateway-test.a.run.app';p.decoderOrigin='https://decoder-test.a.run.app';}
  const r=renderDisabled(p,base,now,evidence(p,base));assert.equal(r.summary.mode,exact?'exact-origins-disabled':'bootstrap-disabled');assert.equal(r.summary.activationReady,false);assert.equal(r.summary.remoteVerified,false);
  const gc=r['gateway-config-required'],dc=r['decoder-config'];assert.equal(gc.enabled,false);assert.equal(gc.diagnosticsEnabled,false);assert.equal(gc.decoder.enabled,false);assert.equal(gc.decoder.isolationAccepted,false);assert.equal(dc.enabled,false);assert.equal(dc.isolationAccepted,false);assert.equal(gc.keyNotAfter,p.channelKeyNotAfter);assert.equal(dc.callerSubject,p.gatewayRuntimeSubject);assert.equal(gc.decoder.artifactDigest,dc.artifactDigest);assert.equal(dc.artifactDigest,p.decoderImageDigest);assert.deepEqual(dc.publicKeys,{keys:[]});assert.equal(dc.publicKeysNotAfter,1);
  for(const [kind,s] of [['gateway',r.gateway],['decoder',r.decoder]]){
   assert.deepEqual(JSON.parse(s.spec.template.metadata.annotations['run.googleapis.com/network-interfaces']),[{network:p.network,subnetwork:p.subnet,tags:[kind==='gateway'?'webc-gateway-staging':'webc-decoder-deny-egress']}]);
   assert.equal(s.metadata.annotations['run.googleapis.com/invoker-iam-disabled'],'false');assert.equal(s.metadata.annotations['run.googleapis.com/ingress'],kind==='gateway'?'all':'internal');assert.equal(s.spec.template.spec.containerConcurrency,1);assert.equal(s.spec.template.metadata.annotations['autoscaling.knative.dev/maxScale'],'1');assert.equal(s.spec.template.metadata.annotations['autoscaling.knative.dev/minScale'],'0');assert.deepEqual(s.spec.template.spec.containers[0].resources.limits,{cpu:'1',memory:'512Mi'});assert.match(s.spec.template.spec.containers[0].image,/@sha256:[a-f0-9]{64}$/);assert.deepEqual(s.spec.traffic,[{latestRevision:true,percent:100}]);
  }
  assert.equal(r.decoder.spec.template.spec.volumes.some(x=>x.secret),false);assert.equal(r.gateway.spec.template.spec.volumes.length,2);assert.equal(JSON.stringify(base),before);
 }
});
test('F12 refuses unknown/enabling/secret fields, stale key metadata, wrong digests, mutable versions and shared identities',async()=>{
 const base=await loadPublicRelease();const patches=[p=>p.deploymentId='f12-invalid-',p=>p.enabled=true,p=>p.privateKey='forbidden',p=>p.channelKeyNotAfter=1,p=>p.channelKeyNotAfter=now+1,p=>p.decoderServiceAccount=base.plan.gatewayRuntime,p=>p.decoderServiceAccount=base.plan.invoker,p=>p.gatewayConfigVersion='latest',p=>p.decoderImageDigest='sha256:'+'0'.repeat(64),p=>p.gatewayImageDigest='image:latest',p=>p.gatewayOrigin='https://unreviewed.run.app',p=>p.gatewayOrigin='https://gateway-test.a.run.app',p=>p.network='net;whoami',p=>p.invokerSubject='0',p=>p.gatewayChannelSecret=p.gatewayConfigSecret,p=>p.gatewayRuntimeSubject=p.invokerSubject];
 for(const patch of patches){const p=input();patch(p);assert.throws(()=>renderConfiguration(p,base,now));}
});
test('F12 validates exact gateway/decoder config through existing F10 runtime validators',async()=>{
 const {validateGatewayConfig}=await import('../apps/processor-gateway/config.ts');const {decoderConfig}=await import('../apps/processor-decoder/config.ts');const p=input();p.gatewayOrigin='https://gateway-test.a.run.app';p.decoderOrigin='https://decoder-test.a.run.app';const base=await loadPublicRelease(),r=renderDisabled(p,base,now,evidence(p,base));
 assert.equal(validateGatewayConfig(r['gateway-config-required']).enabled,false);assert.equal(decoderConfig(r['decoder-config']).isolationAccepted,false);
});
test('F12 CLI defaults offline and refuses any deployment or private configuration argument',async()=>{
 assert.equal((await main([])).mode,'offline-plan');for(const args of [['--deploy'],['--execute'],['--config','private.json'],['--prepare-disabled','extra']])await assert.rejects(main(args));
});

test('F12B configuration phase accepts no config version, validates actual startup metadata, and emits no manifests',async()=>{
 const p=input(),base=await loadPublicRelease();p.gatewayConfigVersion=null;
 const r=renderConfiguration(p,base,now);
 assert.deepEqual(Object.keys(r).sort(),['gateway-config-required','summary']);
 assert.equal(r.summary.runtimeSchemaValidated,true);assert.equal(r.summary.remoteVerified,false);
 assert.equal(r['gateway-config-required'].keyNotAfter,p.channelKeyNotAfter);
 assert.match(r.summary.startupPrerequisites,/NOT_VERIFIED/);
 assert.throws(()=>renderDisabled(p,base,now,evidence(p,base)));
 for(const expiry of [now-1,now,now+600_000,Infinity,'1900000000000']){
  assert.throws(()=>renderConfiguration({...p,channelKeyNotAfter:expiry},base,now));
 }
 assert.throws(()=>renderConfiguration({...p,gatewayChannelVersion:null},base,now));
});

test('F12B phase two binds exact enabled secret resource and byte-for-byte uploaded public configuration',async()=>{
 const base=await loadPublicRelease(),p=input();p.gatewayConfigVersion='1';
 const good=evidence(p,base);
 const r=renderDisabled(p,base,now,good);
 assert.equal(r.summary.gatewayConfigVerification,'OWNER_SNAPSHOT_REFERENCE_AND_BYTES_MATCH');
 assert.equal(r.summary.remoteVerified,false);assert.equal(r.summary.activationReady,false);
 assert.equal(r.gateway.spec.template.spec.volumes.find(v=>v.name==='config').secret.items[0].key,'1');
 assert.throws(()=>renderDisabled(p,base,now));
 for(const edit of [e=>e.version.state='DISABLED',e=>e.version.state='DESTROYED',e=>e.version.name=e.version.name.replace('103844758157','999999999999'),
  e=>e.version.name=e.version.name.replace('staging-config','another-config'),e=>e.version.name=e.version.name.replace('/versions/1','/versions/2'),
  e=>e.version.name=e.version.name.replace('/versions/1','/versions/latest'),e=>e.version.extra=true,
  e=>e.payload=Buffer.from('{}'),e=>e.payload=Buffer.concat([e.payload,Buffer.from(' ')]),
  e=>e.configuration=Buffer.from('{}'),e=>e.summary.configurationSha256='0'.repeat(64),e=>delete e.version]){
  const e=evidence(p,base);edit(e);assert.throws(()=>renderDisabled(p,base,now,e));
 }
});

test('F12B original reviewed plan cannot drift, extend expiry or become stale between phases',async()=>{
 const base=await loadPublicRelease(),p=input(),e=evidence(p,base);
 for(const edit of [q=>q.channelKeyNotAfter+=1,q=>q.channelKeyId='another-key',q=>q.gatewayChannelVersion='4',
  q=>q.gatewayImageDigest=acceptedDigests.gateway[1],q=>q.decoderImageDigest=acceptedDigests.decoder[0],
  q=>q.invokerSubject='999999',q=>q.gatewayRuntimeSubject='888888',q=>q.subnet='other-subnet',q=>q.deploymentId='f12-other',
  q=>{q.gatewayOrigin='https://gateway-test.a.run.app';q.decoderOrigin='https://decoder-test.a.run.app';}]){
  const q={...p};edit(q);assert.throws(()=>renderDisabled(q,base,now,e));
 }
 assert.throws(()=>renderDisabled(p,base,p.channelKeyNotAfter-600_000,e));
});

test('F12B actual gateway schema rejects a source value outside its runtime contract',async()=>{
 const base=await loadPublicRelease(),p=input();
 // F11 checks structure/defaults, but leaves decoderVersion syntax to the actual runtime.
 base.gatewayConfig.decoderVersion='invalid version';
 assert.doesNotThrow(()=>validateRelease(base));
 assert.throws(()=>renderConfiguration(p,base,now));
});

test('F12B local two-phase file workflow refuses missing evidence and never overwrites owner inputs or outputs',async()=>{
 const directory=new URL(pathToFileURL(await mkdtemp(join(tmpdir(),'webc-f12b-'))).href+'/');
 const base=await loadPublicRelease(),p=input();p.gatewayConfigVersion=null;
 await writeFile(new URL('owner-inputs.json',directory),bytes(p),{flag:'wx'});
 const original=await readFile(new URL('owner-inputs.json',directory));
 const first=await prepareLocal('--prepare-config',directory,base,now);
 assert.equal(first.mode,'configuration-only-disabled');
 assert.deepEqual((await readdir(new URL('config-review/',directory))).sort(),['gateway-config-required.json','summary.json']);
 await assert.rejects(prepareLocal('--prepare-config',directory,base,now),{code:'EEXIST'});
 p.gatewayConfigVersion='1';await writeFile(new URL('manifest-inputs.json',directory),bytes(p),{flag:'wx'});
 await assert.rejects(prepareLocal('--prepare-disabled',directory,base,now),{code:'ENOENT'});
 await assert.rejects(readdir(new URL('owner-review/',directory)),{code:'ENOENT'});
 await mkdir(new URL('config-verification/',directory));
 const e=evidence(p,base);
 await writeFile(new URL('config-verification/version.json',directory),bytes(e.version),{flag:'wx'});
 await writeFile(new URL('config-verification/gateway-config-public.json',directory),e.payload,{flag:'wx'});
 const second=await prepareLocal('--prepare-disabled',directory,base,now);
 assert.equal(second.remoteVerified,false);assert.equal(second.activationReady,false);
 const gateway=await readFile(new URL('owner-review/gateway.json',directory));
 await assert.rejects(prepareLocal('--prepare-disabled',directory,base,now),{code:'EEXIST'});
 assert.deepEqual(await readFile(new URL('owner-review/gateway.json',directory)),gateway);
 assert.deepEqual(await readFile(new URL('owner-inputs.json',directory)),original);
});

test('F12C named regeneration changes only tags and preserves every existing input/evidence/artifact',async()=>{
 const directory=new URL(pathToFileURL(await mkdtemp(join(tmpdir(),'webc-f12c-'))).href+'/');
 const base=await loadPublicRelease(),p=input(),e=evidence(p,base);
 for(const name of ['config-review/','config-verification/','owner-review/'])await mkdir(new URL(name,directory));
 const old=renderDisabled(p,base,now,e);
 for(const kind of ['gateway','decoder']){
  const a=old[kind].spec.template.metadata.annotations,n=JSON.parse(a['run.googleapis.com/network-interfaces']);
  n[0].tags=n[0].tags[0];a['run.googleapis.com/network-interfaces']=JSON.stringify(n);
 }
 const preserved={
  'owner-inputs.json':bytes({...p,gatewayConfigVersion:null}),'manifest-inputs.json':bytes(p),
  'config-review/gateway-config-required.json':e.configuration,'config-review/summary.json':bytes(e.summary),
  'config-verification/version.json':bytes(e.version),'config-verification/gateway-config-public.json':e.payload,
  ...Object.fromEntries(Object.entries(old).map(([k,v])=>['owner-review/'+k+'.json',bytes(v)]))
 };
 for(const [name,value] of Object.entries(preserved))await writeFile(new URL(name,directory),value,{flag:'wx'});
 const result=await prepareLocal('--prepare-disabled',directory,base,now,'f12c-01');
 assert.equal(result.activationReady,false);assert.equal(result.remoteVerified,false);
 for(const [name,value] of Object.entries(preserved))assert.deepEqual(await readFile(new URL(name,directory)),value);
 for(const [kind,value] of Object.entries(old)){
  const current=JSON.parse(await readFile(new URL('owner-review-f12c-01/'+kind+'.json',directory),'utf8'));
  if(['gateway','decoder'].includes(kind)){
   const a=current.spec.template.metadata.annotations,n=JSON.parse(a['run.googleapis.com/network-interfaces']);
   assert.deepEqual(n,[{network:p.network,subnetwork:p.subnet,tags:[kind==='gateway'?'webc-gateway-staging':'webc-decoder-deny-egress']}]);
   n[0].tags=n[0].tags[0];a['run.googleapis.com/network-interfaces']=JSON.stringify(n);
  }
  assert.deepEqual(current,value,'Every non-tag field/config/summary remains identical');
 }
 await assert.rejects(prepareLocal('--prepare-disabled',directory,base,now,'f12c-01'),{code:'EEXIST'});
 await assert.rejects(prepareLocal('--prepare-disabled',directory,base,p.channelKeyNotAfter,'f12c-expired'));
 await assert.rejects(readdir(new URL('owner-review-f12c-expired/',directory)),{code:'ENOENT'});
 // A new output name cannot bypass phase-two verification.
 await writeFile(new URL('config-verification/gateway-config-public.json',directory),Buffer.from('{}'));
 await assert.rejects(prepareLocal('--prepare-disabled',directory,base,now,'f12c-invalid'));
 await assert.rejects(readdir(new URL('owner-review-f12c-invalid/',directory)),{code:'ENOENT'});
});

test('F12C review IDs cannot become paths, overwrite flags or phase-one shortcuts',async()=>{
 for(const id of ['',null,42,'../old','a/b','a\\b','C:old','--force','A','a'.repeat(33)]){
  await assert.rejects(prepareLocal('--prepare-disabled',undefined,undefined,now,id));
  await assert.rejects(main(['--prepare-disabled','--review-id',id]));
 }
 for(const args of [['--prepare-config','--review-id','fresh'],['--prepare-disabled','--review-id'],['--prepare-disabled','--output','fresh'],['--prepare-disabled','--review-id','fresh','--force']])await assert.rejects(main(args));
});
