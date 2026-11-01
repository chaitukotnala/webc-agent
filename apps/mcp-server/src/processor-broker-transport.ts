import type {Fetcher} from '@cloudflare/workers-types';
import {processorMac} from './authenticated-jpeg-processor.ts';
import {signProcessorGrant,type ProcessorGrant} from './processor-authorization.ts';
import {ProcessorBroker} from './processor-broker.ts';
import {PrivateJpegProcessingCandidate,JPEG_PROCESSING_POLICY} from './jpeg-processing-candidate.ts';
import type {RawNormalizer} from './raw-media-processing.ts';
type Keys=ReadonlyMap<string,{key:CryptoKey;notAfter:number}>;
const responseText=(g:ProcessorGrant,hash:string)=>['f7-response-v1',g.environment,g.tenant,g.job,g.lease,
 g.nonce,g.issuedAt,g.sourceHash,g.keyId,g.policy,g.processorVersion,hash,'fresh-process-v1'].join('\n');
/** Explicit server binding, not an enabled Worker/HTTP route. Hosting must enforce IAM and body limits.
 * This same binding contract can be wrapped by CloudRunProcessorTransport on the caller side.
 */
export class ProcessorBrokerBinding implements Pick<Fetcher,'fetch'> {
 private broker:ProcessorBroker;private keys:Keys;private now:()=>number;
 constructor(broker:ProcessorBroker,keys:Keys,now:()=>number=Date.now){this.broker=broker;this.keys=keys;this.now=now;}
 fetch:Fetcher['fetch']=async(input,init)=>{
  try{
   if(String(input)!=='https://media-processor.internal/v1/jpeg/normalize'||init?.method!=='POST'||
    !(init.body instanceof Uint8Array)||init.body.length>2_000_000||init.signal?.aborted)throw Error();
   const headers=new Headers(init.headers as HeadersInit),encoded=headers.get('x-processing-grant')??'';
   if(headers.get('content-type')!=='image/jpeg'||encoded.length>2048)throw Error();
   const grant=Object.freeze(JSON.parse(encoded)) as ProcessorGrant;
   const result=await this.broker.process(grant,headers.get('x-processing-auth')??'',init.body,init.signal as AbortSignal|undefined);
   const key=this.keys.get(grant.keyId);
   if(!key||key.notAfter<=this.now()||init.signal?.aborted)throw Error();
   return new Response(result.bytes.slice() as BodyInit,{headers:{'content-type':'image/jpeg',
    'cache-control':'no-store','x-source-sha256':result.sourceHash,'x-output-sha256':result.outputHash,
    'x-processing-policy':result.policy,'x-processor-version':result.providerVersion,
    'x-independent-verified':'fresh-process-v1','x-processing-auth':await processorMac(key.key,responseText(grant,result.outputHash))}}) as never;
  }catch{return new Response('{"error":"processing_rejected"}',{status:422,headers:{'content-type':'application/json','cache-control':'no-store'}}) as never;}
 };
}
/** F7 authenticated client over local binding or the separately injected IAM transport. */
export class RemoteBrokeredJpegProcessor implements RawNormalizer {
 readonly version:string;private binding:Pick<Fetcher,'fetch'>;private key:CryptoKey;private keyId:string;
 private environment:'local'|'staging';private now:()=>number;private responseKey:CryptoKey;
 /** responseKey defaults to the grant key (local/F7). Staging passes a distinct channel key (F9B/F6). */
 constructor(binding:Pick<Fetcher,'fetch'>,key:CryptoKey,keyId:string,environment:'local'|'staging',version:string,now:()=>number=Date.now,responseKey:CryptoKey=key){
  this.binding=binding;this.key=key;this.keyId=keyId;this.environment=environment;this.version=version;this.now=now;this.responseKey=responseKey;
 }
 async normalize(source:Uint8Array,context:{tenant:string;job:string;lease?:string}){
  if(!context.lease)throw Error('Processing lease required');
  const snapshot={...context},nonce=crypto.randomUUID(),issuedAt=Math.floor(this.now()/1000);
  const signed:Pick<Fetcher,'fetch'>={fetch:async(input,init)=>{
   const headers=new Headers(init?.headers as HeadersInit);
   const grant:ProcessorGrant={environment:this.environment,tenant:snapshot.tenant,job:snapshot.job,lease:snapshot.lease!,
    nonce,issuedAt,sourceHash:headers.get('x-source-sha256')!,keyId:this.keyId,policy:JPEG_PROCESSING_POLICY,processorVersion:this.version};
   headers.set('x-processing-grant',JSON.stringify(grant));headers.set('x-processing-auth',await signProcessorGrant(this.key,grant));
   const response=await this.binding.fetch(input,{...init,headers});
   const signature=response.headers.get('x-processing-auth')??'';
   if(response.status!==200||!/^[a-f0-9]{64}$/.test(signature)||response.headers.get('x-independent-verified')!=='fresh-process-v1'){
    await response.body?.cancel().catch(()=>{});throw Error('Processor response rejected');
   }
   const mac=Uint8Array.from(signature.match(/../g)!,v=>parseInt(v,16));
   if(!await crypto.subtle.verify('HMAC',this.responseKey,mac,new TextEncoder().encode(responseText(grant,response.headers.get('x-output-sha256')??'')))){
    await response.body?.cancel().catch(()=>{});throw Error('Processor response rejected');
   }
   return response;
  }};
  return new PrivateJpegProcessingCandidate(signed,this.version).normalize(source);
 }
}
