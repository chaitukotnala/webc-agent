import type {ImagesBinding,Fetcher} from '@cloudflare/workers-types';
import {computeMediaHash,validateInstagramDerivative,stripJpegMetadata} from '@aiwebc/security';
import type {MediaVerificationProvider,VerificationReceipt} from './media-verification.ts';
import {assertPrivateJpegEnvelope} from './jpeg-privacy-envelope.ts';

const unavailable=()=>new Error('Media processor unavailable');
async function bounded(stream:ReadableStream<Uint8Array>|null,limit:number,signal:AbortSignal){
 if(!stream)throw unavailable();const reader=stream.getReader(),parts:Uint8Array[]=[];let size=0;
 const abort=()=>{void reader.cancel().catch(()=>{});};signal.addEventListener('abort',abort,{once:true});
 try{for(;;){if(signal.aborted)throw unavailable();const r=await reader.read();if(r.done)break;size+=r.value.length;if(size>limit)throw unavailable();parts.push(r.value);}
  if(signal.aborted)throw unavailable();const bytes=new Uint8Array(size);let at=0;for(const p of parts){bytes.set(p,at);at+=p.length;}return bytes;
 }finally{signal.removeEventListener('abort',abort);await reader.cancel().catch(()=>{});}
}
/** Candidate normalization only; no transform success can produce trusted evidence. Not wired to runtime. */
export class CloudflareJpegCandidate {
 readonly policy='images-jpeg-candidate-v1';
 private readonly binding:Pick<ImagesBinding,'input'|'info'>;
 constructor(binding:Pick<ImagesBinding,'input'|'info'>){this.binding=binding;}
 async normalize(source:Uint8Array){
  if(source.length>2_000_000)throw unavailable();const input=validateInstagramDerivative(source);
  const controller=new AbortController();let timer:ReturnType<typeof setTimeout>|undefined;
  try{return await Promise.race([(async()=>{
   const info=await this.binding.info(new Blob([source.slice()]).stream() as never);
   if(!('width' in info)||!('height' in info)||info.width*info.height>8_388_608||info.width!==input.width||info.height!==input.height)throw unavailable();
   if(controller.signal.aborted)throw unavailable();
   const result=await this.binding.input(new Blob([source.slice()]).stream() as never).transform({width:input.width,height:input.height,fit:'contain'}).output({format:'image/jpeg',quality:90});
   if(result.contentType()!=='image/jpeg')throw unavailable();
   const output=stripJpegMetadata(await bounded(result.image() as unknown as ReadableStream<Uint8Array>,2_000_000,controller.signal));
   const parsed=validateInstagramDerivative(output);if(parsed.hasExif)throw unavailable();
   assertPrivateJpegEnvelope(output);
   return {bytes:output,sourceHash:await computeMediaHash(source),outputHash:await computeMediaHash(output),policy:this.policy,verified:false as const,publishEligible:false as const};
  })(),new Promise<never>((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(unavailable());},10000);})]);}
  catch{throw unavailable();}finally{clearTimeout(timer);controller.abort();}
 }
}

/** Real service-binding protocol boundary, unaccepted until a pinned isolated implementation is audited.
 * No global fetch, caller URL, customer identifiers or provider credentials are sent. */
export class IsolatedMediaInspectionProvider implements MediaVerificationProvider {
 readonly id='isolated-media';readonly version='protocol-1';readonly assurance='unaccepted' as const;
 private readonly binding:Pick<Fetcher,'fetch'>;
 constructor(binding:Pick<Fetcher,'fetch'>){this.binding=binding;}
 async inspect(bytes:Uint8Array,input:Parameters<MediaVerificationProvider['inspect']>[1],signal:AbortSignal):Promise<VerificationReceipt>{
  if(bytes.length>2_000_000||signal.aborted)throw unavailable();
  try{
   const response=await this.binding.fetch('https://media-verifier.internal/v1/verify',{method:'POST',body:bytes as never,redirect:'manual',signal:signal as never,
    headers:{'content-type':input.mime,'x-request-id':input.requestId,'x-source-sha256':input.sourceHash,'x-metadata-sha256':input.metadataHash,'x-media-policy':input.policy}});
   if(response.status!==200||response.redirected||response.headers.get('content-type')?.split(';')[0]!=='application/json')throw unavailable();
   const value:unknown=JSON.parse(new TextDecoder().decode(await bounded(response.body as unknown as ReadableStream<Uint8Array>,8192,signal)));
   if(!value||typeof value!=='object'||Array.isArray(value))throw unavailable();
   const r=value as Record<string,unknown>;
   if(Object.keys(r).sort().join(',')!=='checks,metadataHash,outputHash,policy,providerVersion,sourceHash'||
    ['sourceHash','outputHash','metadataHash'].some(k=>typeof r[k]!=='string'||!/^[a-f0-9]{64}$/.test(r[k] as string))||typeof r.policy!=='string'||typeof r.providerVersion!=='string'||!r.checks||typeof r.checks!=='object'||Array.isArray(r.checks))throw unavailable();
   const checks=r.checks as Record<string,unknown>;
   if(Object.keys(checks).sort().join(',')!=='codecs,color,container,decoded,orientation,privacy,resources,sync'||Object.values(checks).some(v=>typeof v!=='boolean'))throw unavailable();
   return value as VerificationReceipt;
  }catch{throw unavailable();}
 }
}
