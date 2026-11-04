import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
const label=process.argv[2];
if(process.argv.length>3||(label!==undefined&&!/^[a-z][a-z0-9-]{0,31}$/.test(label)))throw Error('Invalid evidence label');
const evidence=label?'work/m3-final/container-'+label:'work/m3-f10';
if(label)await mkdir(evidence); // exclusive output; preserve previous acceptance evidence

const raw=await readFile('work/m3-f10/gateway-image-id.txt');const image=(raw[0]===255?raw.toString('utf16le'):raw.toString()).replace(/^\uFEFF/,'').trim();assert.match(image,/^sha256:[a-f0-9]{64}$/);
const profile=['run','--rm','--pull=never','--network=none','--read-only','--user=65532:65532','--cap-drop=ALL','--security-opt=no-new-privileges','--pids-limit=16','--memory=512m','--memory-swap=512m','--cpus=1'];
let r=spawnSync('docker',[...profile,image],{encoding:'utf8',windowsHide:true,timeout:10000});assert.equal(r.status,1);assert.match(r.stderr,/Processor startup rejected/);console.log('PASS gateway startup rejects missing mounted config/channel');
const code=`const {createAcceptedDecoder}=await import('/opt/processor/accepted-decoder.mjs');const adapter=createAcceptedDecoder({enabled:false,isolationAccepted:false,serviceOrigin:'https://decoder-test.a.run.app',runtimeSubject:'0',runtimeEmail:'required@required-project.iam.gserviceaccount.com',artifactDigest:'sha256:'+'0'.repeat(64)});if(await adapter.ready())throw Error('readiness bypass');try{await adapter.decoder.decode(new Uint8Array([1]));throw Error('decoder bypass');}catch(error){if(error.message!=='Decoder unavailable')throw error;}console.log('PASS default-disabled remote adapter');`;
r=spawnSync('docker',[...profile,'--entrypoint=node',image,'--v8-pool-size=1','--max-old-space-size=64','--input-type=module','-e',code],{encoding:'utf8',windowsHide:true,timeout:10000});assert.equal(r.status,0);assert.match(r.stdout,/PASS default-disabled remote adapter/);console.log('PASS gateway bundled adapter stays unavailable without enablement/accepted isolation');
await writeFile(evidence+'/gateway-container-results.json',JSON.stringify({image,passed:2,cloudAccepted:false},null,2));
