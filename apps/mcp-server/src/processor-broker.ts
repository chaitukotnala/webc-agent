import type {D1Database} from '@cloudflare/workers-types';
import type {Identity} from '@aiwebc/identity';
import {computeMediaHash} from '@aiwebc/security';
import {ProcessorAuthorization,signProcessorGrant,type ProcessorGrant} from './processor-authorization.ts';
import type {RawNormalizer,NormalizedCandidate} from './raw-media-processing.ts';
import {JPEG_PROCESSING_POLICY} from './jpeg-processing-candidate.ts';

/** Credential-free byte interface. Implementations must independently verify fresh output.
 * No signing keys, access tokens, object paths or grant enter the decoder.
 */
export interface IsolatedJpegDecoder {
 decode(bytes:Uint8Array,signal?:AbortSignal):Promise<NormalizedCandidate>;
}
export class ProcessorBroker {
 private authorization:Pick<ProcessorAuthorization,'consume'> & Partial<Pick<ProcessorAuthorization,'recheck'>>;private decoder:IsolatedJpegDecoder;
 constructor(authorization:Pick<ProcessorAuthorization,'consume'> & Partial<Pick<ProcessorAuthorization,'recheck'>>,decoder:IsolatedJpegDecoder){
  this.authorization=authorization;this.decoder=decoder;
 }
 async process(grant:ProcessorGrant,signature:string,source:Uint8Array,signal?:AbortSignal){
  const snapshot=Object.freeze({...grant}),bytes=source.slice();
  if(signal?.aborted)throw new Error('Processor request canceled');
  await this.authorization.consume(snapshot,signature,bytes);
  if(signal?.aborted)throw new Error('Processor request canceled');
  const result=await this.decoder.decode(bytes,signal);
  if(signal?.aborted)throw new Error('Processor request canceled');
  if(result.sourceHash!==snapshot.sourceHash||result.policy!==snapshot.policy||
   result.providerVersion!==snapshot.processorVersion||result.assurance!=='unaccepted'||
   result.publishEligible!==false||result.outputHash!==await computeMediaHash(result.bytes))throw new Error('Processor result rejected');
  await this.authorization.recheck?.(snapshot,signature,bytes);
  if(signal?.aborted)throw new Error('Processor request canceled');
  return result;
 }
}
/** Local/server-only composition; no application route constructs this capability. */
export class BrokeredJpegProcessor implements RawNormalizer {
 readonly version:string;private broker:ProcessorBroker;private key:CryptoKey;
 private keyId:string;private environment:'local'|'staging';private now:()=>number;
 constructor(broker:ProcessorBroker,key:CryptoKey,keyId:string,environment:'local'|'staging',version:string,now:()=>number=Date.now){
  this.broker=broker;this.key=key;this.keyId=keyId;this.environment=environment;this.version=version;this.now=now;
 }
 async normalize(source:Uint8Array,context:{tenant:string;job:string;lease?:string}){
  const bytes=source.slice();
  if(!context.lease)throw new Error('Processing lease required');
  const grant:ProcessorGrant={environment:this.environment,tenant:context.tenant,job:context.job,lease:context.lease,
   nonce:crypto.randomUUID(),issuedAt:Math.floor(this.now()/1000),sourceHash:await computeMediaHash(bytes),
   keyId:this.keyId,policy:JPEG_PROCESSING_POLICY,processorVersion:this.version};
  return this.broker.process(grant,await signProcessorGrant(this.key,grant),bytes);
 }
}
/** Authorization uses persisted owner/job/lease, never claims of tenancy from an HTTP body. */
export function currentProcessorJob(db:D1Database,identity:Identity,org:string,enabled:()=>boolean,now:()=>number=Date.now){
 return async(g:ProcessorGrant)=>{
  if(identity.execution||!enabled()||g.tenant!==await computeMediaHash(new TextEncoder().encode(org)))return false;
  const row=await db.prepare(`SELECT 1 FROM media_processing_jobs j
   JOIN organization_memberships m ON m.organization_id=j.organization_id AND m.user_id=j.actor_id
   JOIN users u ON u.id=m.user_id JOIN organizations o ON o.id=m.organization_id
   WHERE j.organization_id=? AND j.id=? AND j.actor_id=? AND j.source_hash=? AND j.policy=?
   AND j.processor_version=? AND j.state='processing' AND j.lease=? AND j.lease_until>?
   AND m.role='owner' AND m.status='active' AND u.status='active' AND o.status='active'`)
   .bind(org,g.job,identity.subject,g.sourceHash,g.policy,g.processorVersion,g.lease,now()).first();
  return !!row&&enabled();
 };
}
