// Local bundle only. No deployment, registry login, image build, secrets or network operations.
import {build} from 'esbuild';
if(process.argv.length!==2)throw Error('No arguments accepted');
await build({entryPoints:['apps/processor-gateway/main.ts'],bundle:true,platform:'node',target:'node24',
 format:'esm',outfile:'work/m3-f9a/gateway.mjs',sourcemap:false,logLevel:'warning'});
console.log('Gateway bundle prepared; decoder adapter and cloud acceptance remain blocked.');
