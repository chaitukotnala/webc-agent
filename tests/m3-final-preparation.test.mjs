import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,readFile,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {exactOriginPlan,origins,main} from '../scripts/prepare-m3-final.mjs';
import {loadPublicRelease} from '../scripts/processor-release-preflight.mjs';
import {renderConfiguration,renderDisabled,acceptedDigests} from '../scripts/prepare-cloud-run-staging.mjs';
const now=1800000000000;
const fixture=()=>({schema:1,deploymentId:'f12-test',gatewayImageDigest:acceptedDigests.gateway[0],decoderImageDigest:acceptedDigests.decoder[0],decoderServiceAccount:'webc-processor-decoder@aiwebc-processor-staging.iam.gserviceaccount.com',network:'webc-processor-staging-vpc',subnet:'webc-processor-staging-subnet',gatewayOrigin:null,decoderOrigin:null,invokerSubject:'109157399586521244915',gatewayRuntimeSubject:'103681033275323287110',gatewayConfigSecret:'webc-processor-gateway-config',gatewayConfigVersion:'1',gatewayChannelSecret:'webc-processor-channel',gatewayChannelVersion:'1',channelKeyId:'existing-test',channelKeyNotAfter:now+3600000});
const bytes=v=>JSON.stringify(v,null,2)+'\n';
test('FINAL exact origins preserve original expiry, identities, image digests and channel pin',async()=>{
 const base=await loadPublicRelease(),p=fixture(),before=bytes(p),result=exactOriginPlan(p,base,now);
 assert.deepEqual(result,{...p,...origins,deploymentId:'f12-final-01',gatewayConfigVersion:null});assert.equal(bytes(p),before);
 for(const patch of [{invokerSubject:'7'},{gatewayRuntimeSubject:'8'},{channelKeyNotAfter:now},{gatewayConfigVersion:'latest'},{privateKey:'forbidden'},{decoderImageDigest:acceptedDigests.decoder[1]}])assert.throws(()=>exactOriginPlan({...p,...patch},base,now));
});
test('FINAL exclusive two-phase workspace refuses overwrite, v1, altered inputs and mismatching evidence',async()=>{
 const repo=pathToFileURL((await mkdtemp(join(tmpdir(),'webc-final-')))) ;repo.pathname+='/';
 await mkdir(new URL('work/m3-f12/',repo),{recursive:true});
 await writeFile(new URL('work/m3-f12/manifest-inputs.json',repo),bytes(fixture()));
 await main(['--prepare-config'],repo,now);await assert.rejects(main(['--prepare-config'],repo,now));
 const dir=new URL('work/m3-final/exact-origin/',repo);const plan=JSON.parse(await readFile(new URL('owner-inputs.json',dir),'utf8'));
 const config=await readFile(new URL('config-review/gateway-config-required.json',dir));const gc=JSON.parse(config);
 assert.equal(gc.enabled,false);assert.equal(gc.decoder.enabled,false);assert.equal(gc.decoder.isolationAccepted,false);assert.equal(gc.audience,origins.gatewayOrigin);
 await mkdir(new URL('config-verification/',dir));
 const set=async v=>writeFile(new URL('manifest-inputs.json',dir),bytes({...plan,gatewayConfigVersion:v}));
 await set('1');await assert.rejects(main(['--prepare-disabled'],repo,now));await set('2');
 await writeFile(new URL('config-verification/version.json',dir),bytes({name:'projects/103844758157/secrets/webc-processor-gateway-config/versions/2',state:'ENABLED'}));
 await writeFile(new URL('config-verification/gateway-config-public.json',dir),Buffer.from('mismatch'));await assert.rejects(main(['--prepare-disabled'],repo,now));
 await writeFile(new URL('config-verification/gateway-config-public.json',dir),config);
 const r=await main(['--prepare-disabled'],repo,now);assert.equal(r.activationReady,false);assert.equal(r.remoteVerified,false);
 await assert.rejects(main(['--prepare-disabled'],repo,now));
 const gateway=JSON.parse(await readFile(new URL('owner-review/gateway.json',dir)));assert.equal(gateway.spec.template.spec.volumes.find(v=>v.name==='config').secret.items[0].key,'2');
 assert.equal(await readFile(new URL('work/m3-f12/manifest-inputs.json',repo),'utf8'),bytes(fixture()));
});
test('FINAL CLI has no remote/activation/overwrite operation',async()=>{
 assert.equal((await main()).mode,'offline-plan');for(const args of [['--deploy'],['--prepare-disabled','--force'],['--activate']])await assert.rejects(main(args));
});

test('FINAL diagnostics changes only aggregate logging, is hash-bound, and cannot activate processing',async()=>{
 const base=await loadPublicRelease(),plan={...exactOriginPlan(fixture(),base,now),gatewayConfigVersion:'2'};
 const normal=renderConfiguration(plan,base,now),diag=renderConfiguration(plan,base,now,true);
 assert.deepEqual(diag['gateway-config-required'],{...normal['gateway-config-required'],diagnosticsEnabled:true});
 assert.notEqual(diag.summary.configurationSha256,normal.summary.configurationSha256);
 const configuration=Buffer.from(bytes(diag['gateway-config-required']));
 const evidence={configuration,summary:diag.summary,payload:configuration,version:{name:'projects/103844758157/secrets/webc-processor-gateway-config/versions/2',state:'ENABLED'}};
 assert.throws(()=>renderDisabled(plan,base,now,evidence));
 const r=renderDisabled(plan,base,now,evidence,true);assert.equal(r['gateway-config-required'].enabled,false);assert.equal(r['gateway-config-required'].decoder.isolationAccepted,false);assert.equal(r['decoder-config'].enabled,false);
 assert.throws(()=>renderConfiguration(plan,base,now,'true'));
});
