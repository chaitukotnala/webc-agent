import {createLocalJWKSet,jwtVerify,type JSONWebKeySet} from 'jose';
import {deadline,readBounded} from '../mcp-server/src/processor-http-utils.ts';
export interface GoogleCaller {audience:string;subject:string;email:string}
export function googlePublicKeys(transport:typeof fetch,now:()=>number=Date.now){
 let cache:{keys:JSONWebKeySet;until:number}|undefined;let pending:Promise<JSONWebKeySet>|undefined;
 return async()=>{
  if(cache&&cache.until>now())return cache.keys;
  if(!pending)pending=deadline(async signal=>{
   const response=await transport('https://www.googleapis.com/oauth2/v3/certs',{redirect:'manual',signal});
   if(response.status!==200){await response.body?.cancel().catch(()=>{});throw Error();}
   const keys=JSON.parse(new TextDecoder().decode(await readBounded(response,65536,signal))) as JSONWebKeySet;
   if(!Array.isArray(keys.keys)||keys.keys.length===0||keys.keys.length>16||keys.keys.some(k=>k.kty!=='RSA'||k.d!==undefined))throw Error();
   cache={keys,until:now()+300000};return keys;
  },undefined,3000).finally(()=>{pending=undefined;});
  return pending;
 };
}
export function googleCallerVerifier(config:GoogleCaller,keys:()=>Promise<JSONWebKeySet>,now:()=>number=Date.now){
 const expected=Object.freeze({...config});
 if(!/^https:\/\/[a-z0-9-]+\.a\.run\.app$/.test(expected.audience)||!/^\d{1,32}$/.test(expected.subject)||
  !/^[a-z0-9-]+@[a-z0-9-]+\.iam\.gserviceaccount\.com$/.test(expected.email))throw Error('Google identity configuration rejected');
 return async(header:string|null)=>{
  try{
   if(!header||header.length>16384||!/^Bearer [A-Za-z0-9_.-]+$/.test(header))throw Error();
   const {payload}=await jwtVerify(header.slice(7),createLocalJWKSet(await keys()),{
    algorithms:['RS256'],issuer:'https://accounts.google.com',audience:expected.audience,subject:expected.subject,
    requiredClaims:['exp','iat','email','email_verified'],currentDate:new Date(now()),clockTolerance:0,maxTokenAge:3600});
   const time=Math.floor(now()/1000);
   if(payload.email!==expected.email||payload.email_verified!==true||typeof payload.iat!=='number'||typeof payload.exp!=='number'||
    payload.iat>time+5||payload.exp-payload.iat>3600||payload.exp<=time||payload.exp<=payload.iat)throw Error();
  }catch{throw Error('Google caller rejected');}
 };
}
