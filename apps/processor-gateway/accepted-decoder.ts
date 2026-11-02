import {googleCallerVerifier,googlePublicKeys} from './google-identity.ts';
import {deadline,readBounded} from '../mcp-server/src/processor-http-utils.ts';
import {computeMediaHash} from '@aiwebc/security';
import {candidate,unpack,FRAME_LIMIT,ORIGIN,DIGEST,VERSION} from '../processor-decoder/contract.ts';
import type {DecoderReceipt} from '../processor-decoder/contract.ts';
export interface RemoteDecoderConfig {enabled:boolean;isolationAccepted:boolean;serviceOrigin:string;runtimeSubject:string;runtimeEmail:string;artifactDigest:string}
export function remoteDecoderConfig(value:unknown):RemoteDecoderConfig{
 try{const c=value as RemoteDecoderConfig;
 if(!c||Object.keys(c).sort().join(',')!==['enabled','isolationAccepted','serviceOrigin','runtimeSubject','runtimeEmail','artifactDigest'].sort().join(',')||typeof c.enabled!=='boolean'||typeof c.isolationAccepted!=='boolean'||!ORIGIN.test(c.serviceOrigin)||!/^\d{1,32}$/.test(c.runtimeSubject)||!/^[a-z0-9-]+@[a-z0-9-]+\.iam\.gserviceaccount\.com$/.test(c.runtimeEmail)||!DIGEST.test(c.artifactDigest)||(c.enabled&&/^sha256:0+$/.test(c.artifactDigest)))throw Error();
 return Object.freeze({...c});}catch{throw Error('Decoder configuration rejected');}
}
export function createAcceptedDecoder(value:unknown,options:{transport?:typeof fetch;now?:()=>number}={}){
 const config=remoteDecoderConfig(value),transport=options.transport??fetch,now=options.now??Date.now;
 const request=async(url:string,init:RequestInit,signal:AbortSignal)=>{
  if(signal.aborted)throw Error();
  return new Promise<Response>((resolve,reject)=>{
   const abort=()=>reject(Error('Decoder unavailable'));signal.addEventListener('abort',abort,{once:true});
   const pending=transport(url,init);
   pending.then(response=>{signal.removeEventListener('abort',abort);if(signal.aborted){void response.body?.cancel().catch(()=>{});reject(Error('Decoder unavailable'));}else resolve(response);},()=>{signal.removeEventListener('abort',abort);reject(Error('Decoder unavailable'));});
  });
 };
 const verify=googleCallerVerifier({audience:config.serviceOrigin,subject:config.runtimeSubject,email:config.runtimeEmail},googlePublicKeys(transport,now),now);
 const enabled=()=>config.enabled&&config.isolationAccepted;
 const token=async(signal:AbortSignal)=>{
  const url=new URL('http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/identity');url.searchParams.set('audience',config.serviceOrigin);url.searchParams.set('format','full');
  return deadline(async inner=>{
   const response=await request(url.href,{headers:{'Metadata-Flavor':'Google'},redirect:'manual',signal:inner},inner);
   if(response.status!==200){await response.body?.cancel();throw Error();}
   const jwt=new TextDecoder('utf-8',{fatal:true}).decode(await readBounded(response,16384,inner));await verify('Bearer '+jwt);
   if(inner.aborted||signal.aborted)throw Error();return jwt;
  },signal,2000);
 };
 return {async ready(){
  if(!enabled())return false;
  try{return await deadline(async signal=>{
   const jwt=await token(signal);const response=await request(config.serviceOrigin+'/readyz',{headers:{authorization:'Bearer '+jwt},redirect:'manual',signal},signal);
   await response.body?.cancel();return !signal.aborted&&response.status===204&&response.headers.get('x-webc-decoder-artifact')===config.artifactDigest;
  },undefined,3000);}catch{return false;}
 },decoder:{async decode(input:Uint8Array,parent?:AbortSignal){
  if(!enabled()||parent?.aborted||input.length<1||input.length>2_000_000)throw Error('Decoder unavailable');
  const source=input.slice(),sourceHash=await computeMediaHash(source),requestId=crypto.randomUUID(),started=now();
  try{return await deadline(async signal=>{
   const jwt=await token(signal);if(signal.aborted)throw Error();
   const response=await request(config.serviceOrigin+'/v1/jpeg/normalize',{method:'POST',headers:{authorization:'Bearer '+jwt,'content-type':'image/jpeg','x-webc-decode-request':requestId,'x-webc-decode-deadline':String(started+7000)},body:source as BodyInit,redirect:'manual',signal},signal);
   if(response.status!==200||response.headers.get('content-type')!=='application/octet-stream'){await response.body?.cancel();throw Error();}
   const frame=await readBounded(response,FRAME_LIMIT,signal);if(signal.aborted||parent?.aborted||now()>=started+7000)throw Error();
   const {receipt,bytes}=unpack(frame),r=receipt as DecoderReceipt;
   const expected=['schema','requestId','issuedAt','artifactDigest','sourceHash','outputHash','width','height','policy','providerVersion','assurance','publishEligible'].sort().join(',');
   if(!r||Object.keys(r).sort().join(',')!==expected||r.schema!==1||r.requestId!==requestId||r.artifactDigest!==config.artifactDigest||!Number.isSafeInteger(r.issuedAt)||r.issuedAt<started||r.issuedAt>now()||r.providerVersion!==VERSION)throw Error();
   const result=await candidate(r,bytes,sourceHash);if(signal.aborted||parent?.aborted||now()>=started+7000)throw Error();return result;
  },parent,7000);}catch{throw Error('Decoder unavailable');}
 }}};
}
