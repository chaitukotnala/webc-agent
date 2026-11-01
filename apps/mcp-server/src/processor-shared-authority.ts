import type {D1Database} from '@cloudflare/workers-types';
import {computeMediaHash} from '@aiwebc/security';
import {ProcessorAuthorization,type ProcessorGrant} from './processor-authorization.ts';
import {ProcessorReplayStore} from './processor-replay.ts';
import {processorMac} from './authenticated-jpeg-processor.ts';
import {deadline,readBounded} from './processor-http-utils.ts';
export type ProcessorKeys=ReadonlyMap<string,{key:CryptoKey;notAfter:number}>;
const proof=(op:string,challenge:string,signature:string)=>['f9a-authority-v1',op,challenge,signature].join('\n');
/** Dedicated server binding; no route is added to the existing application.
 * proofKeys (channel keys) sign acknowledgements; they default to the grant keys for F9A compatibility.
 */
export function sharedProcessorAuthority(db:D1Database,keys:ProcessorKeys,enabled:()=>boolean,now:()=>number=Date.now,proofKeys:ProcessorKeys=keys){
 const current=async(g:ProcessorGrant)=>{
  if(!enabled())return false;
  const rows=(await db.prepare(`SELECT j.organization_id FROM media_processing_jobs j
   JOIN organization_memberships m ON m.organization_id=j.organization_id AND m.user_id=j.actor_id
   JOIN users u ON u.id=m.user_id JOIN organizations o ON o.id=m.organization_id
   WHERE j.id=? AND j.source_hash=? AND j.policy=? AND j.processor_version=? AND j.lease=? AND j.lease_until>?
   AND j.state='processing' AND m.role='owner' AND m.status='active' AND u.status='active' AND o.status='active' LIMIT 2`)
   .bind(g.job,g.sourceHash,g.policy,g.processorVersion,g.lease,now()).all<{organization_id:string}>()).results;
  return rows.length===1&&g.tenant===await computeMediaHash(new TextEncoder().encode(rows[0]!.organization_id))&&enabled();
 };
 const auth=new ProcessorAuthorization('staging',keys,new ProcessorReplayStore(db,'staging',now),current,now);
 return async(request:Request):Promise<Response>=>{
  try{return await deadline(async signal=>{
   const path=new URL(request.url).pathname,op=path==='/v1/consume'?'consume':path==='/v1/recheck'?'recheck':'';
   if(!enabled()||!op||request.method!=='POST'||request.headers.has('origin')||request.headers.has('cookie')||
    request.headers.get('content-type')!=='image/jpeg')throw Error();
   const encoded=request.headers.get('x-processing-grant')??'',signature=request.headers.get('x-processing-auth')??'';
   const challenge=request.headers.get('x-authority-challenge')??'';
   if(encoded.length>2048||! /^[a-f0-9-]{36}$/.test(challenge))throw Error();
   const grant=JSON.parse(encoded) as ProcessorGrant,bytes=await readBounded(request,2000000,signal);
   if(signal.aborted)throw Error();
   await auth[op](grant,signature,bytes);
   if(op==='recheck'&&!await db.prepare('SELECT 1 FROM processor_replay_claims WHERE environment=? AND nonce=?')
    .bind('staging',grant.nonce).first())throw Error();
   const key=keys.get(grant.keyId),proofKey=proofKeys.get(grant.keyId);
   if(!key||key.notAfter<=now()||!proofKey||proofKey.notAfter<=now()||!enabled()||signal.aborted)throw Error();
   return new Response(null,{status:204,headers:{'cache-control':'no-store','x-authority-proof':await processorMac(proofKey.key,proof(op,challenge,signature))}});
  },request.signal,5000);}catch{return new Response(null,{status:403,headers:{'cache-control':'no-store'}});}
 };
}
/** Fixed trusted HTTPS authority; raw bytes are transferred privately, never a URL to R2.
 * No D1 binding is assumed in Cloud Run. Missing/unreachable authority denies both phases.
 */
export class RemoteProcessorAuthority {
 private origin:string;private keys:ProcessorKeys;private transport:typeof fetch;private now:()=>number;
 constructor(origin:string,keys:ProcessorKeys,transport:typeof fetch,now:()=>number=Date.now){
  const url=new URL(origin);
  if(url.protocol!=='https:'||url.origin!==origin||url.username||url.password)throw Error('Authority configuration rejected');
  this.origin=origin;this.keys=keys;this.transport=transport;this.now=now;
 }
 private async call(op:'consume'|'recheck',g:ProcessorGrant,signature:string,source:Uint8Array){
  const grant=Object.freeze({...g}),bytes=source.slice();
  await deadline(async signal=>{
   const key=this.keys.get(grant.keyId),challenge=crypto.randomUUID();
   if(!key||key.notAfter<=this.now()||bytes.length>2000000)throw Error();
   const response=await this.transport(this.origin+'/v1/'+op,{method:'POST',redirect:'manual',signal,
    headers:{'content-type':'image/jpeg','x-processing-grant':JSON.stringify(grant),'x-processing-auth':signature,'x-authority-challenge':challenge},
    body:bytes as BodyInit});
   await response.body?.cancel().catch(()=>{});
   const mac=response.headers.get('x-authority-proof')??'';
   if(response.status!==204||! /^[a-f0-9]{64}$/.test(mac)||signal.aborted||this.keys.get(grant.keyId)!==key||key.notAfter<=this.now())throw Error();
   if(!await crypto.subtle.verify('HMAC',key.key,Uint8Array.from(mac.match(/../g)!,x=>parseInt(x,16)),
    new TextEncoder().encode(proof(op,challenge,signature))))throw Error();
  },undefined,5000);
 }
 consume(g:ProcessorGrant,s:string,b:Uint8Array){return this.call('consume',g,s,b);}
 recheck(g:ProcessorGrant,s:string,b:Uint8Array){return this.call('recheck',g,s,b);}
}
