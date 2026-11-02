import {writeFile,mkdir,readFile,copyFile} from 'node:fs/promises';
// Local bundle only. No deployment, registry login, image build, secrets or network operations.
import {build} from 'esbuild';
if(process.argv.length!==2)throw Error('No arguments accepted');
await mkdir('work/m3-f10',{recursive:true});
const gatewayBuild=await build({entryPoints:['apps/processor-gateway/main.ts'],bundle:true,platform:'node',target:'node24',
 format:'esm',outfile:'work/m3-f9a/gateway.mjs',sourcemap:false,metafile:true,logLevel:'warning'});
await writeFile('work/m3-f10/gateway-metafile.json',JSON.stringify(gatewayBuild.metafile,null,2));
const adapterBuild=await build({entryPoints:['apps/processor-gateway/accepted-decoder.ts'],bundle:true,platform:'node',target:'node24',format:'esm',outfile:'work/m3-f9a/accepted-decoder.mjs',sourcemap:false,metafile:true,logLevel:'warning'});
await writeFile('work/m3-f10/adapter-metafile.json',JSON.stringify(adapterBuild.metafile,null,2));
console.log('Gateway and remote-only decoder adapter bundled; disabled defaults and cloud acceptance gates remain.');

const context='work/m3-f10/gateway-context';await mkdir(context,{recursive:true});
for(const name of ['gateway.mjs','accepted-decoder.mjs'])await copyFile('work/m3-f9a/'+name,context+'/'+name);
await copyFile('infra/processor/Dockerfile.gateway',context+'/Dockerfile');
await writeFile(context+'/NOTICE.txt','Bundled jose6.2.13 license; proprietary project code.\n\n'+await readFile('node_modules/jose/LICENSE.md','utf8'));
