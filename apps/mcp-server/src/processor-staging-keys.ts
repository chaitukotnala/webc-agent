import type {ProcessorKeys} from './processor-shared-authority.ts';
/** Decodes exactly 32 random bytes from canonical standard base64; never logs or returns the material. */
function decode32(value:string|undefined):Uint8Array<ArrayBuffer>{
 if(typeof value!=='string'||!/^[A-Za-z0-9+/]{43}=$/.test(value))throw Error('Processor key rejected');
 const bytes=Uint8Array.from(atob(value),c=>c.charCodeAt(0));
 if(bytes.length!==32)throw Error('Processor key rejected');
 return bytes;
}
const hmac=(bytes:Uint8Array<ArrayBuffer>)=>crypto.subtle.importKey('raw',bytes,{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
/** F6: grant signing (main Worker + authority) and channel MACs (authority proofs + gateway responses) use distinct keys. */
export async function importStagingProcessorKeys(env:{grant?:string|undefined;channel?:string|undefined;keyId?:string|undefined;notAfter?:string|undefined},now:()=>number=Date.now){
 if(typeof env.keyId!=='string'||!/^[\w.-]{1,64}$/.test(env.keyId))throw Error('Processor key rejected');
 const notAfter=Number(env.notAfter);
 if(!Number.isSafeInteger(notAfter)||notAfter<=now())throw Error('Processor key rejected');
 const grant=decode32(env.grant),channel=decode32(env.channel);
 try{
  if(grant.every((b,i)=>b===channel[i]))throw Error('Processor key rejected');
  const grantKey=await hmac(grant),channelKey=await hmac(channel);
  const keyId=env.keyId;
  return {keyId,grantKey,channelKey,
   grant:new Map([[keyId,{key:grantKey,notAfter}]]) as ProcessorKeys,
   channel:new Map([[keyId,{key:channelKey,notAfter}]]) as ProcessorKeys};
 }finally{grant.fill(0);channel.fill(0);}
}
const PRODUCTION_HOSTS=new Set(['aiwebc.in','www.aiwebc.in']);
/** F5: the authority must be served only on one exact, approved, non-production HTTPS staging origin. */
export function isStagingAuthorityOrigin(value:unknown):value is string{
 if(typeof value!=='string'||value.length>200)return false;
 try{
  const u=new URL(value);
  return u.protocol==='https:'&&u.origin===value&&!u.port&&!PRODUCTION_HOSTS.has(u.hostname)&&
   !u.hostname.endsWith('.workers.dev')&&u.hostname.includes('.')&&!/^(localhost|127\.|\[)/.test(u.hostname);
 }catch{return false;}
}
