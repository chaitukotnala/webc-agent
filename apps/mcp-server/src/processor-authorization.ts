import {ProcessorReplayStore} from './processor-replay.ts';
import {processorMac} from './authenticated-jpeg-processor.ts';
import {JPEG_PROCESSING_POLICY} from './jpeg-processing-candidate.ts';
export interface ProcessorGrant {
 environment:'local'|'staging';tenant:string;job:string;nonce:string;issuedAt:number;
 sourceHash:string;keyId:string;policy:string;processorVersion:string;lease:string;
}
const canonical=(g:ProcessorGrant)=>['f7-grant-v1',g.environment,g.tenant,g.job,g.nonce,g.issuedAt,
 g.sourceHash,g.keyId,g.policy,g.processorVersion,g.lease].join('\n');
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
export async function signProcessorGrant(key:CryptoKey,grant:ProcessorGrant){return processorMac(key,canonical(grant));}
/** No HTTP route. Keys, current authorization and replay authority are backend-injected. */
export class ProcessorAuthorization {
 private keys:ReadonlyMap<string,{key:CryptoKey;notAfter:number}>;private replay:ProcessorReplayStore;
 private environment:'local'|'staging';private authorized:(g:ProcessorGrant)=>Promise<boolean>;private now:()=>number;
 constructor(environment:'local'|'staging',keys:ReadonlyMap<string,{key:CryptoKey;notAfter:number}>,replay:ProcessorReplayStore,
  authorized:(g:ProcessorGrant)=>Promise<boolean>,now:()=>number=Date.now){
  if(!['local','staging'].includes(environment))throw new Error('Processor configuration unavailable');
  this.environment=environment;this.keys=keys;this.replay=replay;this.authorized=authorized;this.now=now;
 }
 private async validate(grant:ProcessorGrant,signature:string,source:Uint8Array){
  const g=Object.freeze({...grant}),bytes=source.slice(),key=this.keys.get(g.keyId);
  const fresh=()=>Number.isSafeInteger(g.issuedAt)&&g.issuedAt>=Math.floor(this.now()/1000)-30&&g.issuedAt<=Math.floor(this.now()/1000)+5;
  const liveKey=()=>!!key&&this.keys.get(g.keyId)===key&&Number.isFinite(key.notAfter)&&key.notAfter>this.now();
  if(g.environment!==this.environment||!liveKey()||!fresh()||!/^[a-f0-9]{64}$/.test(g.tenant)||
   !uuid.test(g.job)||!uuid.test(g.nonce)||!uuid.test(g.lease)||!/^[\w.-]{1,64}$/.test(g.keyId)||
   g.policy!==JPEG_PROCESSING_POLICY||!/^[\w.-]{1,64}$/.test(g.processorVersion)||!/^[a-f0-9]{64}$/.test(g.sourceHash)||
   !/^[a-f0-9]{64}$/.test(signature)||bytes.length===0||bytes.length>2_000_000)throw new Error('Processor authorization rejected');
  const mac=Uint8Array.from(signature.match(/../g)!,v=>parseInt(v,16));
  if(!await crypto.subtle.verify('HMAC',key!.key,mac,new TextEncoder().encode(canonical(g))))throw new Error('Processor authorization rejected');
  const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('');
  if(digest!==g.sourceHash||!await this.authorized(g))throw new Error('Processor authorization rejected');
  return {g,fresh,liveKey};
 }
 async recheck(grant:ProcessorGrant,signature:string,source:Uint8Array){
  const {fresh,liveKey}=await this.validate(grant,signature,source);
  if(!fresh()||!liveKey())throw new Error('Processor authorization rejected');
 }
 async consume(grant:ProcessorGrant,signature:string,source:Uint8Array){
  const {g,fresh,liveKey}=await this.validate(grant,signature,source);
  await this.replay.claim(g.nonce,g.issuedAt);
  // Store latency or revocation cannot extend authority; consumed nonce is never refunded.
  if(!await this.authorized(g)||!liveKey()||!fresh())throw new Error('Processor authorization rejected');
 }
}
