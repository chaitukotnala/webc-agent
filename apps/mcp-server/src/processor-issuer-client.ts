import type {Fetcher} from '@cloudflare/workers-types';
import type {SubjectTokenIssuer} from './processor-cloud-auth.ts';
import {ISSUER_INTERNAL_URL,ISSUER_TOKEN_LIFETIME_SECONDS,isIssuerSubject,isIssuerUri} from './processor-issuer.ts';
import {ISSUER_REQUEST_PURPOSE} from './processor-issuer-handler.ts';
import {readBounded} from './processor-http-utils.ts';
export interface IssuerExpectation {issuer:string;subject:string;providerAudience:string}
const unavailable=()=>new Error('Processor subject token unavailable');
function claimsOf(token:string){
 const parts=token.split('.');
 if(parts.length!==3||parts.some(p=>!/^[A-Za-z0-9_-]+$/.test(p)))throw unavailable();
 const decode=(p:string)=>JSON.parse(atob(p.replaceAll('-','+').replaceAll('_','/'))) as Record<string,unknown>;
 return {header:decode(parts[0]!),payload:decode(parts[1]!)};
}
/** STS audience uses //iam.googleapis.com/...; the subject token aud must be the https: form (F4). */
export function subjectAudienceFor(providerAudience:string){
 if(!/^\/\/iam\.googleapis\.com\/projects\/[0-9]{1,20}\/locations\/global\/workloadIdentityPools\/[a-z0-9-]{4,32}\/providers\/[a-z0-9-]{4,32}$/.test(providerAudience))throw unavailable();
 return 'https:'+providerAudience;
}
/** Obtains a subject token from the route-less issuer Worker over a service binding.
 * Signature verification is Google STS's job; these checks only reject misconfiguration early.
 */
export function serviceBindingSubjectIssuer(binding:Pick<Fetcher,'fetch'>,expected:IssuerExpectation,now:()=>number=Date.now):SubjectTokenIssuer{
 if(!isIssuerUri(expected.issuer)||!isIssuerSubject(expected.subject))throw unavailable();
 const audience=subjectAudienceFor(expected.providerAudience),fixed=Object.freeze({...expected});
 return async(signal:AbortSignal)=>{
  try{
   if(signal.aborted)throw unavailable();
   const response=await binding.fetch(ISSUER_INTERNAL_URL,{method:'POST',redirect:'manual',signal:signal as never,
    headers:{'x-webc-issuer-purpose':ISSUER_REQUEST_PURPOSE}}) as unknown as Response;
   if(response.status!==200||response.headers.get('content-type')!=='application/json'){await response.body?.cancel().catch(()=>{});throw unavailable();}
   const body=JSON.parse(new TextDecoder().decode(await readBounded(response,4096,signal))) as Record<string,unknown>;
   const token=body.subject_token;
   if(typeof token!=='string'||token.length>2048||body.expires_in!==ISSUER_TOKEN_LIFETIME_SECONDS)throw unavailable();
   const {header,payload}=claimsOf(token),time=Math.floor(now()/1000);
   if(header.alg!=='ES256'||header.typ!=='JWT'||typeof header.kid!=='string'||
    payload.iss!==fixed.issuer||payload.sub!==fixed.subject||payload.aud!==audience||payload.env!=='staging'||
    typeof payload.iat!=='number'||typeof payload.exp!=='number'||typeof payload.jti!=='string'||
    payload.exp-payload.iat!==ISSUER_TOKEN_LIFETIME_SECONDS||Math.abs(payload.iat-time)>30||payload.exp<=time+30||signal.aborted)throw unavailable();
   return token;
  }catch{throw unavailable();}
 };
}
