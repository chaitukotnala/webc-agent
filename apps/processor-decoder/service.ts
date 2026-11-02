import {computeMediaHash} from '@aiwebc/security';
import {deadline,readBounded} from '../mcp-server/src/processor-http-utils.ts';
import type {IsolatedJpegDecoder} from '../mcp-server/src/processor-broker.ts';
import {candidate,pack,UUID,DIGEST,LIMIT} from './contract.ts';
export interface DecoderDependencies {verifyCaller:(header:string|null)=>Promise<void>;enabled:()=>boolean;ready:()=>boolean;decoder:IsolatedJpegDecoder;artifactDigest:string;now?:()=>number}
export function createDecoderService(environment:string,deps:DecoderDependencies){
 if(environment!=='staging'||!DIGEST.test(deps.artifactDigest))throw Error('Decoder configuration rejected');
 let busy=false,stopping=false;const seen=new Map<string,number>();const now=deps.now??Date.now;
 const deny=(status:number)=>new Response(null,{status,headers:{'cache-control':'no-store'}});
 return {stop(){stopping=true;},async fetch(request:Request):Promise<Response>{
 try{return await deadline(async signal=>{
  try{if(request.headers.has('x-serverless-authorization'))throw Error();await deps.verifyCaller(request.headers.get('authorization'));}catch{return deny(401);}
  if(signal.aborted||stopping||!deps.enabled()||!deps.ready())return deny(503);
  const url=new URL(request.url);if(url.search)return deny(400);
  if(request.method==='GET'&&url.pathname==='/readyz')return new Response(null,{status:204,headers:{'cache-control':'no-store','x-webc-decoder-artifact':deps.artifactDigest}});
  if(url.pathname!=='/v1/jpeg/normalize'||request.method!=='POST')return deny(404);
  if(request.headers.get('content-type')!=='image/jpeg'||['origin','cookie','x-processing-grant','x-processing-auth','content-encoding'].some(h=>request.headers.has(h)))return deny(400);
  const id=request.headers.get('x-webc-decode-request')??'',expires=Number(request.headers.get('x-webc-decode-deadline'));
  if(!UUID.test(id)||!Number.isSafeInteger(expires)||expires<=now()||expires>now()+7000)return deny(400);
  const declared=request.headers.get('content-length');if(declared&&(!/^\d+$/.test(declared)||Number(declared)>LIMIT))return deny(413);
  if(busy)return deny(429);for(const [key,until] of seen)if(until<now())seen.delete(key);
  if(seen.has(id))return deny(409);if(seen.size>=64)return deny(503);seen.set(id,now()+15000);busy=true;
  try{
   const jobSignal=AbortSignal.any([signal,AbortSignal.timeout(Math.max(1,expires-now()))]);
   const source=await readBounded(request,LIMIT,jobSignal);if(!source.length||signal.aborted||expires<=now())throw Error();
   const result=await deps.decoder.decode(source,jobSignal);if(jobSignal.aborted||stopping||!deps.enabled()||expires<=now())throw Error();
   const checked=await candidate(result,result.bytes,await computeMediaHash(source));
   const receipt={schema:1,requestId:id,issuedAt:now(),artifactDigest:deps.artifactDigest,...checked};delete (receipt as Partial<typeof receipt>).bytes;
   return new Response(pack(receipt,checked.bytes) as BodyInit,{headers:{'content-type':'application/octet-stream','cache-control':'no-store'}});
  }finally{busy=false;}
 },request.signal,7000);}catch{return deny(503);}
 }};
}
