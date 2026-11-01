/** M3-F9B route-less subject-token issuer for Google Workload Identity Federation.
 * Claims are fixed by server configuration; callers cannot influence sub, aud, lifetime or kid.
 */
export const ISSUER_INTERNAL_URL='https://processor-issuer.internal/v1/subject-token';
export const ISSUER_TOKEN_LIFETIME_SECONDS=300;
export const ISSUER_MAX_KEYS=2;
const AUDIENCE=/^https:\/\/iam\.googleapis\.com\/projects\/[0-9]{1,20}\/locations\/global\/workloadIdentityPools\/[a-z0-9-]{4,32}\/providers\/[a-z0-9-]{4,32}$/;
const SUBJECT=/^cf-worker:[a-z0-9-]{1,63}:[a-z0-9-]{1,63}$/;
const KID=/^[A-Za-z0-9._-]{1,64}$/;
const B64URL=/^[A-Za-z0-9_-]+$/;
export interface IssuerEnv {
 APP_ENV?:string;PROCESSOR_ISSUER_ENABLED?:string;PROCESSOR_ISSUER_URI?:string;PROCESSOR_ISSUER_SUBJECT?:string;
 PROCESSOR_ISSUER_AUDIENCE?:string;PROCESSOR_ISSUER_ACTIVE_KID?:string;PROCESSOR_ISSUER_PRIVATE_KEYS?:string;
}
export interface IssuerClaims {iss:string;sub:string;aud:string;env:'staging'}
export class IssuerUnavailable extends Error {constructor(){super('Processor issuer unavailable');}}
const fail=():never=>{throw new IssuerUnavailable();};
export function isProviderAudience(value:unknown):value is string{return typeof value==='string'&&AUDIENCE.test(value);}
export function isIssuerSubject(value:unknown):value is string{return typeof value==='string'&&SUBJECT.test(value);}
export function isIssuerUri(value:unknown):value is string{
 if(typeof value!=='string'||value.length>200)return false;
 try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password&&!u.search&&!u.hash&&!u.port&&
  u.href.replace(/\/$/,'')===value&&!/^(localhost|127\.|\[::1\])/.test(u.hostname)&&u.hostname.includes('.');}catch{return false;}
}
function b64url(bytes:Uint8Array){let s='';for(const b of bytes)s+=String.fromCharCode(b);return btoa(s).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');}
const json64=(v:unknown)=>b64url(new TextEncoder().encode(JSON.stringify(v)));
/** Validates a private P-256 JWK without returning or logging key material. */
function privateJwk(value:unknown):JsonWebKey & {kid:string}{
 const k=value as Record<string,unknown>;
 if(!k||typeof k!=='object'||Array.isArray(k))fail();
 const allowed=new Set(['kty','crv','x','y','d','kid','alg','use','key_ops','ext']);
 if(Object.keys(k).some(n=>!allowed.has(n)))fail();
 if(k.kty!=='EC'||k.crv!=='P-256'||typeof k.kid!=='string'||!KID.test(k.kid)||
  (k.alg!==undefined&&k.alg!=='ES256')||(k.use!==undefined&&k.use!=='sig'))fail();
 for(const f of ['x','y','d'] as const)if(typeof k[f]!=='string'||!B64URL.test(k[f] as string)||(k[f] as string).length!==43)fail();
 return {kty:'EC',crv:'P-256',x:k.x as string,y:k.y as string,d:k.d as string,kid:k.kid as string};
}
/** Parses the issuer secret: {"keys":[privateJwk,...]} with at most two distinct kids (rotation overlap). */
export function parseIssuerKeys(secret:string|undefined){
 if(typeof secret!=='string'||secret.length===0||secret.length>4096)fail();
 let parsed:unknown;try{parsed=JSON.parse(secret!);}catch{fail();}
 const root=parsed as {keys?:unknown};
 if(!root||typeof root!=='object'||Object.keys(root).join()!=='keys'||!Array.isArray(root.keys)||
  root.keys.length<1||root.keys.length>ISSUER_MAX_KEYS)fail();
 const keys=(root.keys as unknown[]).map(privateJwk);
 if(new Set(keys.map(k=>k.kid)).size!==keys.length||new Set(keys.map(k=>k.x+'.'+k.y)).size!==keys.length)fail();
 return keys;
}
export interface ProcessorIssuer {readonly kid:string;readonly claims:Readonly<IssuerClaims>;sign():Promise<string>}
/** Builds a signer from environment; any missing or malformed value fails closed. */
export async function processorIssuerFromEnv(env:IssuerEnv,now:()=>number=Date.now):Promise<ProcessorIssuer>{
 if(env.APP_ENV!=='staging'||env.PROCESSOR_ISSUER_ENABLED!=='true'||!isIssuerUri(env.PROCESSOR_ISSUER_URI)||
  !isIssuerSubject(env.PROCESSOR_ISSUER_SUBJECT)||!isProviderAudience(env.PROCESSOR_ISSUER_AUDIENCE)||
  typeof env.PROCESSOR_ISSUER_ACTIVE_KID!=='string'||!KID.test(env.PROCESSOR_ISSUER_ACTIVE_KID))fail();
 const keys=parseIssuerKeys(env.PROCESSOR_ISSUER_PRIVATE_KEYS),kid=env.PROCESSOR_ISSUER_ACTIVE_KID!;
 const jwk=keys.find(k=>k.kid===kid);if(!jwk)fail();
 let key:CryptoKey;
 try{
  const {kid:_kid,...material}=jwk!;
  key=await crypto.subtle.importKey('jwk',material,{name:'ECDSA',namedCurve:'P-256'},false,['sign']);
 }catch{return fail();}
 const claims=Object.freeze({iss:env.PROCESSOR_ISSUER_URI!,sub:env.PROCESSOR_ISSUER_SUBJECT!,aud:env.PROCESSOR_ISSUER_AUDIENCE!,env:'staging' as const});
 return Object.freeze({kid,claims,async sign(){
  const iat=Math.floor(now()/1000);
  if(!Number.isSafeInteger(iat)||iat<=0)fail();
  const input=json64({alg:'ES256',typ:'JWT',kid})+'.'+json64({...claims,iat,exp:iat+ISSUER_TOKEN_LIFETIME_SECONDS,jti:crypto.randomUUID()});
  const signature=new Uint8Array(await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},key,new TextEncoder().encode(input)));
  if(signature.length!==64)fail();
  return input+'.'+b64url(signature);
 }});
}
