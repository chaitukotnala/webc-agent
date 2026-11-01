import type {D1Database} from '@cloudflare/workers-types';
import {sharedProcessorAuthority} from './processor-shared-authority.ts';
import {importStagingProcessorKeys,isStagingAuthorityOrigin} from './processor-staging-keys.ts';
export interface AuthorityEnv {
 APP_ENV?:string|undefined;PROCESSOR_AUTHORITY_ENABLED?:string|undefined;PROCESSOR_AUTHORITY_ORIGIN?:string|undefined;DB?:D1Database|undefined;
 PROCESSOR_GRANT_KEY?:string|undefined;PROCESSOR_CHANNEL_KEY?:string|undefined;PROCESSOR_GRANT_KEY_ID?:string|undefined;PROCESSOR_GRANT_KEY_NOT_AFTER?:string|undefined;
}
const unavailable=()=>new Response(null,{status:503,headers:{'cache-control':'no-store'}});
export function createAuthorityHandler(now:()=>number=Date.now){
 return async(request:Request,env:AuthorityEnv):Promise<Response>=>{
  try{
   if(env.APP_ENV!=='staging'||env.PROCESSOR_AUTHORITY_ENABLED!=='true'||!env.DB||
    !isStagingAuthorityOrigin(env.PROCESSOR_AUTHORITY_ORIGIN))return unavailable();
   // Reached only on the single approved origin; workers.dev, preview or extra routes are refused.
   if(new URL(request.url).origin!==env.PROCESSOR_AUTHORITY_ORIGIN)return new Response(null,{status:404,headers:{'cache-control':'no-store'}});
   const keys=await importStagingProcessorKeys({grant:env.PROCESSOR_GRANT_KEY,channel:env.PROCESSOR_CHANNEL_KEY,
    keyId:env.PROCESSOR_GRANT_KEY_ID,notAfter:env.PROCESSOR_GRANT_KEY_NOT_AFTER},now);
   return sharedProcessorAuthority(env.DB,keys.grant,
    ()=>env.APP_ENV==='staging'&&env.PROCESSOR_AUTHORITY_ENABLED==='true',now,keys.channel)(request);
  }catch{return unavailable();}
 };
}
