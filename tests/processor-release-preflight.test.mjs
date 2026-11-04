import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {loadPublicRelease,validateRelease,plannedWorkers,preflight} from '../scripts/processor-release-preflight.mjs';
test('F11 public release bundle validates locally without claiming cloud/QA acceptance',async()=>{
 const value=await loadPublicRelease(),r=validateRelease(value);assert.equal(r.preparationValid,true);assert.equal(r.activationReady,false);assert.equal(r.remoteState,'not-inspected');assert.equal(r.qa,'deferred-not-waived');assert.equal(r.unresolvedGates.length,10);
 const result=await preflight([]);assert.equal(result.migrations.length,2);assert.equal(result.prepared,false);
});
test('F11 decoder undeclared mount, secret/data capability and unsafe service limits are rejected',async()=>{
 const base=await loadPublicRelease();const patches=[
  v=>v.decoder.spec.template.spec.containers[0].volumeMounts.push({name:'config',mountPath:'/var/run/decoder'}),
  v=>v.decoder.spec.template.spec.volumes.push({name:'credentials',secret:{secretName:'forbidden'}}),
  v=>v.gateway.spec.template.spec.serviceAccountName=v.plan.invoker,
  v=>v.decoder.spec.template.spec.serviceAccountName=v.plan.gatewayRuntime,
  v=>v.decoder.spec.template.spec.containerConcurrency=2,
  v=>v.decoder.spec.template.spec.containers[0].resources.limits.memory='1Gi',
  v=>v.gateway.spec.template.spec.containers[0].image='image:latest',
  v=>v.decoder.metadata.annotations['run.googleapis.com/ingress']='all',
  v=>v.gateway.metadata.annotations['run.googleapis.com/invoker-iam-disabled']='true',
  v=>v.decoder.spec.template.metadata.annotations['run.googleapis.com/vpc-access-egress']='private-ranges-only',
 ];for(const patch of patches){const v=structuredClone(base);patch(v);assert.throws(()=>validateRelease(v));}
});
test('F11 enabled features, wrong origins/identities, public members and waived gates fail closed',async()=>{
 const base=await loadPublicRelease();const patches=[
  v=>v.gatewayConfig.enabled=true,v=>v.decoderConfig.isolationAccepted=true,
  v=>v.gatewayConfig.decoder.runtimeEmail=v.plan.invoker,v=>v.gatewayConfig.decoder.serviceOrigin='https://aiwebc.in',
  v=>v.main.vars.INSTAGRAM_MEDIA_EGRESS_ENABLED='true',v=>v.main.vars.INSTAGRAM_PUBLISHING_ENABLED='true',
  v=>v.issuer.routes=[{pattern:'public.example'}],v=>v.main.triggers={crons:['* * * * *']},
  v=>v.plan.pool='other-pool',v=>v.plan.provider='other-provider',v=>v.plan.f10LocalImages.decoder='sha256:'+'f'.repeat(64),
  v=>v.plan.releaseGates.independentF10Qa='WAIVED',v=>v.plan.cloudFactsStatus='verified',v=>v.plan.gatewayOrigin='https://guessed.a.run.app',
  v=>v.decoder.spec.template.spec.serviceAccountName='allUsers',v=>v.gatewayConfig.secret='private',
  v=>v.authority.vars.PROCESSOR_CHANNEL_KEY='private',v=>v.main.r2_buckets[0].bucket_name='production',
 ];for(const patch of patches){const v=structuredClone(base);patch(v);assert.throws(()=>validateRelease(v));}
});
test('F11 planned binding copies reconcile owner-reported issuer/provider and shared DB placeholder while staying disabled',async()=>{
 const base=await loadPublicRelease(),workers=plannedWorkers(base);
 assert.equal(workers.issuer.vars.PROCESSOR_ISSUER_URI,base.plan.issuer);
 assert.equal(workers.main.vars.PROCESSOR_ISSUER_URI,base.plan.issuer);
 assert.equal('https:'+workers.main.vars.PROCESSOR_PROVIDER_AUDIENCE,workers.issuer.vars.PROCESSOR_ISSUER_AUDIENCE);
 assert.ok(workers.issuer.vars.PROCESSOR_ISSUER_AUDIENCE.includes('/103844758157/'));
 assert.equal(workers.main.vars.TRUSTED_MEDIA_PROCESSING_ENABLED,'false');assert.equal(workers.authority.vars.PROCESSOR_AUTHORITY_ENABLED,'false');assert.equal(workers.issuer.vars.PROCESSOR_ISSUER_ENABLED,'false');
 assert.equal(workers.main.d1_databases[0].database_id,workers.authority.d1_databases[0].database_id);
 assert.notEqual(base.issuer.vars.PROCESSOR_ISSUER_URI,base.plan.issuer,'Generic historical template not overwritten');
});
test('F11 default CLI rejects cloud/action/arbitrary configuration arguments',async()=>{
 for(const args of [['--deploy'],['--execute'],['--config','private.json'],['--prepare-disabled','extra']])await assert.rejects(preflight(args));
 const source=await readFile('scripts/processor-release-preflight.mjs','utf8');assert.doesNotMatch(source,/child_process|process\.env|fetch\(/);
});

test('F12C both JSON and YAML service templates use string-array tags; preflight rejects scalar tags',async()=>{
 const base=await loadPublicRelease();
 for(const [kind,tag,yaml] of [['gateway','webc-gateway-staging','cloud-run.activation.example.yaml'],['decoder','webc-decoder-deny-egress','cloud-run.decoder.example.yaml']]){
  const field='run.googleapis.com/network-interfaces';
  const expected=[{network:'REQUIRED_STAGING_NETWORK',subnetwork:'REQUIRED_STAGING_SUBNET',tags:[tag]}];
  assert.deepEqual(JSON.parse(base[kind].spec.template.metadata.annotations[field]),expected);
  const text=await readFile('infra/processor/'+yaml,'utf8');
  const match=text.match(/run\.googleapis\.com\/network-interfaces: '([^'\r\n]+)'/);
  assert.ok(match);assert.deepEqual(JSON.parse(match[1]),expected);
  for(const invalid of [tag,[1],null,[]]){
   const bad=structuredClone(base),net=structuredClone(expected);net[0].tags=invalid;
   bad[kind].spec.template.metadata.annotations[field]=JSON.stringify(net);
   assert.throws(()=>validateRelease(bad));
  }
 }
});
