// Local offline bundle/context only; never deploys or uploads.
import {build} from 'esbuild';
import {mkdir,readFile,writeFile,copyFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
if(process.argv.length!==2)throw Error('No arguments accepted');
const root='work/m3-f10/decoder-context';await mkdir(root+'/wheelhouse',{recursive:true});
const pins=JSON.parse(await readFile('tools/jpeg-processor/build-inputs.json','utf8'));
const wheel=await readFile('work/m3-f6/linux-wheels/'+pins.linuxWheel);
if(createHash('sha256').update(wheel).digest('hex')!==pins.wheelSha256)throw Error('Pinned wheel rejected');
const result=await build({entryPoints:['apps/processor-decoder/main.ts'],bundle:true,platform:'node',target:'node24',format:'esm',outfile:root+'/decoder-service.mjs',metafile:true,sourcemap:false,logLevel:'warning'});
await writeFile('work/m3-f10/decoder-metafile.json',JSON.stringify(result.metafile,null,2));
for(const name of ['processor.py','runtime.py','worker.py','decoder.py','health.py','requirements.lock'])await copyFile('tools/jpeg-processor/'+name,root+'/'+name);
await writeFile(root+'/wheelhouse/'+pins.linuxWheel,wheel);
await copyFile('infra/processor/Dockerfile.decoder-service',root+'/Dockerfile');await copyFile('infra/processor/decoder-config.example.json',root+'/decoder-config.json');
const joseLicense=await readFile('node_modules/jose/LICENSE.md','utf8');
const xauLicense=await readFile('infra/processor/licenses/libXau-1.0.9-COPYING.txt','utf8');
await writeFile(root+'/NOTICE.txt','Bundled jose6.2.13 license; project code proprietary.\n\n'+joseLicense+'\n\n'+xauLicense);
console.log('Disabled decoder bundle/context prepared; cloud isolation and supply-chain acceptance remain pending.');
