import type {Fetcher} from '@cloudflare/workers-types';
import {PrivateJpegProcessingCandidate,JPEG_PROCESSING_POLICY} from './jpeg-processing-candidate.ts';
import type {RawNormalizer} from './raw-media-processing.ts';
const enc=new TextEncoder();
const hex=(value:ArrayBuffer)=>Array.from(new Uint8Array(value),b=>b.toString(16).padStart(2,'0')).join('');
export async function processorMac(key:CryptoKey,value:string){return hex(await crypto.subtle.sign('HMAC',key,enc.encode(value)));}
export const processorCanonical=(values:string[])=>values.join('\n');
/** Server-only key/config. No URL or tenant supplied by an HTTP client. */
export class AuthenticatedJpegProcessor implements RawNormalizer {
 readonly version:string;
 private binding:Pick<Fetcher,'fetch'>;private key:CryptoKey;private environment:'local'|'staging';private now:()=>number;
 private constructor(binding:Pick<Fetcher,'fetch'>,key:CryptoKey,environment:'local'|'staging',version:string,
   now:()=>number){this.version=version;this.binding=binding;this.key=key;this.environment=environment;this.now=now;}
 static async create(binding:Pick<Fetcher,'fetch'>,secret:Uint8Array,environment:'local'|'staging',version:string,now:()=>number=Date.now){
   if(secret.length!==32||!['local','staging'].includes(environment)||!/^[\w.-]{1,64}$/.test(version))throw new Error('Processor configuration unavailable');
   const key=await crypto.subtle.importKey('raw',secret.slice() as BufferSource,{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
   return new AuthenticatedJpegProcessor(binding,key,environment,version,now);
 }
 async normalize(source:Uint8Array,context:{tenant:string;job:string}){
   if(!/^[a-f0-9]{64}$/.test(context.tenant)||! /^[a-f0-9-]{36}$/.test(context.job))throw new Error('Processor context unavailable');
   const nonce=crypto.randomUUID(),timestamp=String(Math.floor(this.now()/1000));
   const signed:Pick<Fetcher,'fetch'>={fetch:async(input,init)=>{
     const headers=new Headers(init?.headers as HeadersInit);
     const canonical=processorCanonical(['f6-request-v1',this.environment,context.tenant,context.job,nonce,timestamp,
       headers.get('x-source-sha256')!,JPEG_PROCESSING_POLICY,this.version]);
     for(const [name,value] of Object.entries({'x-processing-environment':this.environment,'x-processing-tenant':context.tenant,
       'x-processing-job':context.job,'x-processing-nonce':nonce,'x-processing-time':timestamp,'x-processor-version':this.version,
       'x-processing-auth':await processorMac(this.key,canonical)}))headers.set(name,value);
     const response=await this.binding.fetch(input,{...init,headers});
     const mac=response.headers.get('x-processing-auth')??'';
     if(response.status!==200||!/^[a-f0-9]{64}$/.test(mac)||response.headers.get('x-independent-verified')!=='fresh-process-v1')throw new Error('Processor authentication failed');
     const signedResponse=processorCanonical(['f6-response-v1',canonical,response.headers.get('x-output-sha256')??'','fresh-process-v1']);
     const signature=Uint8Array.from(mac.match(/../g)!,x=>parseInt(x,16));
     if(!await crypto.subtle.verify('HMAC',this.key,signature,enc.encode(signedResponse)))throw new Error('Processor authentication failed');
     return response;
   }};
   return new PrivateJpegProcessingCandidate(signed,this.version).normalize(source);
 }
}
