// Local template preparation only. Reads tracked templates; never reads owner files or secrets.
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
export function relocate(config,templatePath){
 if(config.vars?.APP_ENV!=='staging'||!config.name?.endsWith('-staging')||config.vars.ALLOW_TEST_IDENTITY==='true')throw Error('Staging configuration required');
 const copy=structuredClone(config),base=dirname(resolve(root,templatePath));
 copy.main=resolve(base,copy.main);
 for(const db of copy.d1_databases??[])db.migrations_dir=resolve(base,db.migrations_dir);
 if(copy.assets)copy.assets.directory=resolve(root,'work/staging/web');
 for(const flag of ['PROCESSOR_ISSUER_ENABLED','PROCESSOR_AUTHORITY_ENABLED','TRUSTED_MEDIA_PROCESSING_ENABLED'])
  if(flag in copy.vars)copy.vars[flag]='false';
 for(const flag of ['INSTAGRAM_MEDIA_EGRESS_ENABLED','INSTAGRAM_PUBLISHING_ENABLED'])if(flag in copy.vars)copy.vars[flag]='false';
 copy.workers_dev=false;copy.preview_urls=false;
 if(copy.triggers?.crons?.length)throw Error('Cron refused');
 return copy;
}
export async function prepare(args=[]){
 if(args.length)throw Error('No arguments accepted');
 const destination=resolve(root,'work/m3-f9d/disabled-templates');await mkdir(destination,{recursive:true});
 for(const [name,path] of Object.entries({issuer:'infra/processor/wrangler.issuer.json',authority:'infra/processor/wrangler.authority.json',main:'infra/cloudflare/wrangler.staging.json'})){
  const config=relocate(JSON.parse(await readFile(resolve(root,path),'utf8')),path);
  await writeFile(resolve(destination,name+'.json'),JSON.stringify(config,null,2)+'\n',{flag:'wx'});
 }
 return {generated:true,activationReady:false,containsPlaceholders:true};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 try{console.log(JSON.stringify(await prepare(process.argv.slice(2))));}
 catch{console.error('Template preparation refused; existing files preserved.');process.exitCode=1;}
}
