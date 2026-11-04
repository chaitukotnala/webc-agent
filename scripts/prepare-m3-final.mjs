// Local-only continuation of F12. Never reads key bytes or invokes a cloud CLI.
import assert from 'node:assert/strict';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {prepareLocal,renderConfiguration,acceptedDigests} from './prepare-cloud-run-staging.mjs';
import {loadPublicRelease} from './processor-release-preflight.mjs';
const root=new URL('../',import.meta.url);
export const origins=Object.freeze({gatewayOrigin:'https://webc-processor-staging-obxarzjugq-el.a.run.app',decoderOrigin:'https://webc-decoder-staging-obxarzjugq-el.a.run.app'});
export function exactOriginPlan(previous,base,now=Date.now()) {
 // Validate the original public schema before deriving anything. No private/unknown fields.
 renderConfiguration(previous,base,now);
 assert.equal(previous.gatewayConfigVersion,'1');
 assert.equal(previous.gatewayConfigSecret,'webc-processor-gateway-config');
 assert.equal(previous.gatewayChannelSecret,'webc-processor-channel');
 assert.equal(previous.gatewayChannelVersion,'1');
 assert.equal(previous.invokerSubject,'109157399586521244915');
 assert.equal(previous.gatewayRuntimeSubject,'103681033275323287110');
 assert.equal(previous.decoderServiceAccount,'webc-processor-decoder@aiwebc-processor-staging.iam.gserviceaccount.com');
 assert.equal(previous.network,'webc-processor-staging-vpc');
 assert.equal(previous.subnet,'webc-processor-staging-subnet');
 assert.equal(previous.gatewayImageDigest,acceptedDigests.gateway[0]);
 assert.equal(previous.decoderImageDigest,acceptedDigests.decoder[0]);
 const plan={...previous,...origins,deploymentId:'f12-final-01',gatewayConfigVersion:null};
 renderConfiguration(plan,base,now);
 return plan;
}
export async function main(args=[],repo=root,now=Date.now()) {
 if(args.length===0)return {mode:'offline-plan',cloudVerified:false,activationReady:false,commands:['--prepare-config','--prepare-disabled','--prepare-diagnostics-config','--prepare-diagnostics-disabled']};
 assert.equal(args.length,1);assert.ok(['--prepare-config','--prepare-disabled','--prepare-diagnostics-config','--prepare-diagnostics-disabled'].includes(args[0]));
 const diagnostics=args[0].startsWith('--prepare-diagnostics-'),action=args[0].replace('diagnostics-','');
 const base=await loadPublicRelease(),directory=new URL(diagnostics?'work/m3-final/exact-origin-diagnostics/':'work/m3-final/exact-origin/',repo);
 if(action==='--prepare-config') {
  const previous=JSON.parse(await readFile(new URL('work/m3-f12/manifest-inputs.json',repo),'utf8'));
  const plan=exactOriginPlan(previous,base,now);
  if(diagnostics)plan.deploymentId='f12-final-diag-01';
  await mkdir(new URL('work/m3-final/',repo),{recursive:true});
  await mkdir(directory); // Exclusive: never reuse prior owner evidence.
  await writeFile(new URL('owner-inputs.json',directory),JSON.stringify(plan,null,2)+'\n',{flag:'wx'});
 } else {
  const plan=JSON.parse(await readFile(new URL('manifest-inputs.json',directory),'utf8'));
  assert.match(plan.gatewayConfigVersion,/^[1-9][0-9]*$/);assert.notEqual(plan.gatewayConfigVersion,'1');
  const original=JSON.parse(await readFile(new URL('owner-inputs.json',directory),'utf8'));
  assert.deepEqual({...plan,gatewayConfigVersion:null},original);
 }
 return prepareLocal(action,directory,base,now,undefined,diagnostics);
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){try{console.log(JSON.stringify(await main(process.argv.slice(2)),null,2));}catch{console.error('M3 final preparation refused; preserve evidence and review public inputs. No cloud action performed.');process.exitCode=1;}}
