import type {D1Database} from '@cloudflare/workers-types';
import {sharedProcessorAuthority} from './processor-shared-authority.ts';
interface AuthorityEnv {
 APP_ENV?:string;PROCESSOR_AUTHORITY_ENABLED?:string;DB?:D1Database;
 PROCESSOR_GRANT_KEY?:string;PROCESSOR_GRANT_KEY_ID?:string;PROCESSOR_GRANT_KEY_NOT_AFTER?:string;
}
export default {
 async fetch(request:Request,env:AuthorityEnv):Promise<Response>{
  try{
   if(env.APP_ENV!=='staging'||env.PROCESSOR_AUTHORITY_ENABLED!=='true'||!env.DB||
    !env.PROCESSOR_GRANT_KEY||! /^[\w.-]{1,64}$/.test(env.PROCESSOR_GRANT_KEY_ID??''))throw Error();
   const notAfter=Number(env.PROCESSOR_GRANT_KEY_NOT_AFTER);if(!Number.isSafeInteger(notAfter)||notAfter<=Date.now())throw Error();
   // Secret value is base64 of exactly 32 random bytes; never log configuration.
   const bytes=Uint8Array.from(atob(env.PROCESSOR_GRANT_KEY),v=>v.charCodeAt(0));if(bytes.length!==32)throw Error();
   const key=await crypto.subtle.importKey('raw',bytes,{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);bytes.fill(0);
   return sharedProcessorAuthority(env.DB,new Map([[env.PROCESSOR_GRANT_KEY_ID!,{key,notAfter}]]),
    ()=>env.APP_ENV==='staging'&&env.PROCESSOR_AUTHORITY_ENABLED==='true')(request);
  }catch{return new Response(null,{status:503,headers:{'cache-control':'no-store'}});}
 }
};
