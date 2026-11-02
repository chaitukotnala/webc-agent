import type {D1Database} from '@cloudflare/workers-types';
import {Store,MediaStore,type MediaStorageAdapter,type PhotoPublishingStore} from '@aiwebc/data';
import {HttpError,type Identity} from '@aiwebc/identity';
import {computeMediaHash,validateSourceJpeg,validateInstagramDerivative} from '@aiwebc/security';
import {assertPrivateJpegEnvelope} from './jpeg-privacy-envelope.ts';
import {JPEG_PROCESSING_POLICY} from './jpeg-processing-candidate.ts';
import {mediaEvidenceHash} from './media-verification.ts';

export interface NormalizedCandidate {
 bytes:Uint8Array; sourceHash:string; outputHash:string; width:number; height:number;
 policy:string; providerVersion:string; assurance:'unaccepted'; publishEligible:false;
}
export interface RawNormalizer {
 version:string;
 normalize(source:Uint8Array,context:{tenant:string;job:string;lease?:string}):Promise<NormalizedCandidate>;
}
interface Job {
 id:string;actor_id:string;raw_intent:string;output_intent:string;source_key:string;source_hash:string;source_bytes:number;
 state:string;policy:string;processor_version:string;attempts:number;lease:string|null;lease_until:number;
 output_asset:string|null;output_key:string|null;output_hash:string|null;created_at:number;
}
/** Server composition only. No client-selected normalizer.
 * Raw storage shares the existing quota/intent and immutable storage boundary, never media_assets.
 * Completion is candidate evidence, not an accepted publishing attestation.
 */
export class RawMediaProcessing {
 private db:D1Database;private identity:Identity;private storage:MediaStorageAdapter;
 private normalizer:RawNormalizer;private enabled:()=>boolean;private now:()=>number;
 constructor(db:D1Database,identity:Identity,storage:MediaStorageAdapter,
   normalizer:RawNormalizer,enabled:()=>boolean,now:()=>number=Date.now){
   this.db=db;this.identity=identity;this.storage=storage;this.normalizer=normalizer;this.enabled=enabled;this.now=now;
 }
 private sql(query:string,args:unknown[]=[]){return this.db.prepare(query).bind(...args);}
 private media(){return new MediaStore(this.db,this.identity,this.storage,this.now);}
 private gate=`EXISTS(SELECT 1 FROM organization_memberships m JOIN users u ON u.id=m.user_id
 JOIN organizations o ON o.id=m.organization_id WHERE m.organization_id=? AND m.user_id=?
 AND m.status='active' AND u.status='active' AND o.status='active' AND m.role='owner')`;
 private async authorize(org:string){
   if(!this.enabled()||this.identity.execution)throw new HttpError(503,'Processing unavailable');
   await new Store(this.db,this.identity).principal(org,'manage');
 }
 private async job(org:string,id:string){
   await this.authorize(org);
   const row=await this.sql(`SELECT * FROM media_processing_jobs WHERE organization_id=? AND id=? AND actor_id=? AND ${this.gate}`,
    [org,id,this.identity.subject,org,this.identity.subject]).first<Job>();
   if(!row)throw new HttpError(404,'Processing unavailable');return row;
 }
 private object(j:Job){return {key:j.source_key,sha256:j.source_hash,bytes:j.source_bytes};}
 /** Existing private assets are read through current ownership + integrity checks.
  * H1-stripped originals without ICC must fail normalization; missing provenance is never invented.
  */
 async requestAsset(org:string,assetId:string){
   await this.authorize(org);
   const {asset,bytes}=await this.media().readAssetBytes(org,assetId);
   if(asset.mime_type!=='image/jpeg')throw new HttpError(400,'JPEG processing only');
   const existing=await this.sql('SELECT id FROM media_processing_jobs WHERE organization_id=? AND original_asset=? AND actor_id=? AND policy=? AND processor_version=?',
     [org,assetId,this.identity.subject,JPEG_PROCESSING_POLICY,this.normalizer.version]).first<{id:string}>();
   if(existing)return {id:existing.id,publishEligible:false as const};
   const intent=await this.media().createIntent(org);
   return this.uploadSource(org,intent.id,bytes,'image/jpeg',assetId);
 }
 /** Add processing provenance alongside the existing preview; its canonical manifest and
  * draft/approval/hash fences remain owned by PhotoPublishingStore, not this processor.
  */
 async previewPhoto(org:string,id:string,photo:PhotoPublishingStore,input:Omit<Parameters<PhotoPublishingStore['preview']>[1],'assetId'>){
   const result=await this.completed(org,await this.job(org,id));
   return {preview:await photo.preview(org,{...input,assetId:result.asset.id}),
     processing:{jobId:id,state:'processed_candidate' as const,assurance:'unaccepted' as const,sha256:result.asset.sha256_hash,publishEligible:false as const}};
 }
 async upload(org:string,intent:string,source:Uint8Array,mime:string){
   return this.uploadSource(org,intent,source,mime,null);
 }
 private async uploadSource(org:string,intent:string,source:Uint8Array,mime:string,originalAsset:string|null){
   await this.authorize(org);
   if(mime!=='image/jpeg'||source.length>2_000_000)throw new HttpError(400,'Invalid raw image');
   source=source.slice();validateSourceJpeg(source);
   const hash=await computeMediaHash(source);
   let job=await this.sql(`SELECT * FROM media_processing_jobs WHERE organization_id=? AND raw_intent=? AND actor_id=?`,
    [org,intent,this.identity.subject]).first<Job>();
   if(!job){
     // Any interruption before the following transaction leaves an unconsumed output reservation,
     // reclaimed by existing intent expiry. No object has been written at that point.
     const output=await this.media().createIntent(org),id=crypto.randomUUID(),at=this.now();
     const tenant=await computeMediaHash(new TextEncoder().encode(org));
     await this.db.batch([
       this.sql(`INSERT INTO media_processing_jobs(organization_id,id,actor_id,raw_intent,output_intent,source_key,source_hash,
         source_bytes,original_asset,state,policy,processor_version,created_at,updated_at)
         SELECT ?,?,?,?,?,?,?,?,?,'raw_pending',?,?,?,? WHERE ${this.gate}
         AND EXISTS(SELECT 1 FROM media_upload_intents i JOIN media_quota_reservations r
           ON r.organization_id=i.organization_id AND r.intent_id=i.id WHERE i.organization_id=? AND i.id=?
           AND i.actor_id=? AND i.consumed=0 AND i.expires_at>? AND i.expected_mime='image/jpeg' AND i.max_bytes>=? AND r.state='held')
         ON CONFLICT DO NOTHING`,
         [org,id,this.identity.subject,intent,output.id,`media/raw/v1/${tenant}/${id}/${hash}`,hash,source.length,originalAsset,
          JPEG_PROCESSING_POLICY,this.normalizer.version,at,at,org,this.identity.subject,org,intent,this.identity.subject,at,source.length]),
       this.sql(`UPDATE media_upload_intents SET consumed=1 WHERE organization_id=? AND id=? AND EXISTS
         (SELECT 1 FROM media_processing_jobs WHERE organization_id=? AND id=?)`,[org,intent,org,id])
     ]);
     job=await this.sql('SELECT * FROM media_processing_jobs WHERE organization_id=? AND (raw_intent=? OR (original_asset=? AND policy=? AND processor_version=?)) AND actor_id=?',
       [org,intent,originalAsset,JPEG_PROCESSING_POLICY,this.normalizer.version,this.identity.subject]).first<Job>();
   }
   if(!job||job.source_hash!==hash||job.source_bytes!==source.length||job.state==='deleted')throw new HttpError(409,'Raw upload conflict');
   await this.authorize(org);
   if(job.state==='raw_pending'){
     const result=await this.storage.createOnce(this.object(job),source); // neutral MIME for untrusted raw
     if(result.kind==='conflict'||!await this.storage.readVerified(this.object(job)))throw new HttpError(503,'Raw upload pending recovery');
     await this.transition(org,job.id,'raw_pending','raw_ready',null);
   }
   return {id:job.id,publishEligible:false as const};
 }
 private async transition(org:string,id:string,from:string,to:string,lease:string|null){
   await this.authorize(org);const at=this.now();
   const result=await this.db.batch([
     this.sql(`UPDATE media_processing_jobs SET state=?,updated_at=? WHERE organization_id=? AND id=? AND state=?
       AND lease IS ? AND (lease IS NULL OR lease_until>?) AND ${this.gate}`,[to,at,org,id,from,lease,at,org,this.identity.subject]),
     this.sql(`INSERT INTO media_processing_events SELECT ?,?,?,?,? WHERE changes()=1`,[org,id,crypto.randomUUID(),to,at])
   ]);
   if(!result[0]?.meta.changes)throw new HttpError(409,'Processing claim unavailable');
 }
 async process(org:string,id:string,signal?:AbortSignal){
   if(signal?.aborted)throw new HttpError(409,'Processing cancelled');
   let j=await this.job(org,id);
   if(j.state==='complete')return this.completed(org,j);
   if(j.state==='deleted'||j.state==='raw_pending'||j.attempts>=3||j.lease_until>this.now())throw new HttpError(409,'Processing unavailable');
   const lease=crypto.randomUUID(),at=this.now();
   const claim=await this.sql(`UPDATE media_processing_jobs SET state='processing',lease=?,lease_until=?,attempts=attempts+1,updated_at=?
     WHERE organization_id=? AND id=? AND state IN ('raw_ready','processing','received','verified','failed') AND lease_until<=? AND attempts<3 AND ${this.gate}`,
     [lease,at+60_000,at,org,id,at,org,this.identity.subject]).run();
   if(!claim.meta.changes)throw new HttpError(409,'Processing claim unavailable');
   try{
     j=await this.job(org,id);
     if(j.policy!==JPEG_PROCESSING_POLICY||j.processor_version!==this.normalizer.version)throw new Error();
     const source=await this.storage.readVerified(this.object(j));if(!source)throw new Error();
     const candidate=await this.normalizer.normalize(source,{tenant:await computeMediaHash(new TextEncoder().encode(org)),job:id,lease});
     if(signal?.aborted)throw new Error();
     if(candidate.sourceHash!==j.source_hash||candidate.outputHash!==await computeMediaHash(candidate.bytes)||
       candidate.policy!==j.policy||candidate.providerVersion!==j.processor_version||candidate.publishEligible!==false||candidate.assurance!=='unaccepted')throw new Error();
     await this.transition(org,id,'processing','received',lease);
     const shape=validateInstagramDerivative(candidate.bytes);assertPrivateJpegEnvelope(candidate.bytes);
     if(shape.width!==candidate.width||shape.height!==candidate.height)throw new Error();
     await this.transition(org,id,'received','verified',lease);
     await this.authorize(org);
     if(signal?.aborted)throw new Error();
     // Existing journal makes repeated finalization use the same output asset/object.
     const asset=await this.media().finalizeUpload(org,j.output_intent,'normalized.jpg',candidate.bytes);
     if(signal?.aborted)throw new Error();
     if(asset.sha256_hash!==candidate.outputHash||asset.storage_key===j.source_key)throw new Error();
     const result=await this.db.batch([this.sql(`UPDATE media_processing_jobs SET state='complete',output_asset=?,output_key=?,output_hash=?,width=?,height=?,
       lease=NULL,lease_until=0,updated_at=? WHERE organization_id=? AND id=? AND state='verified' AND lease=? AND lease_until>? AND ${this.gate}`,
       [asset.id,asset.storage_key,asset.sha256_hash,asset.width,asset.height,this.now(),org,id,lease,this.now(),org,this.identity.subject]),
       this.sql(`INSERT INTO media_processing_evidence SELECT organization_id,id,output_asset,source_key,source_hash,output_key,output_hash,
         ?,policy,processor_version,1,'unaccepted',? FROM media_processing_jobs WHERE organization_id=? AND id=? AND state='complete' AND changes()=1`,
         [await mediaEvidenceHash(asset),this.now(),org,id]),
       this.sql('INSERT INTO media_processing_events SELECT ?,?,?,?,? WHERE changes()=1',[org,id,crypto.randomUUID(),'complete',this.now()])]);
     if(!result[0]?.meta.changes)throw new Error();
     return this.completed(org,await this.job(org,id));
   }catch{
     await this.sql(`UPDATE media_processing_jobs SET state='failed',lease=NULL,lease_until=?,updated_at=?
       WHERE organization_id=? AND id=? AND lease=? AND state<>'complete' AND ${this.gate}`,
       [this.now()+1000,this.now(),org,id,lease,org,this.identity.subject]).run().catch(()=>{});
     throw new HttpError(503,'Processing pending recovery');
   }
 }
 private async completed(org:string,j:Job){
   await this.authorize(org);
   if(j.state!=='complete'||!j.output_asset)throw new Error('Processing unavailable');
   const asset=await this.media().getAsset(org,j.output_asset);
   if(asset.sha256_hash!==j.output_hash||asset.storage_key!==j.output_key)throw new Error('Processing unavailable');
   const evidence=await this.sql(`SELECT 1 FROM media_processing_evidence WHERE organization_id=? AND job_id=? AND output_asset=?
     AND source_key=? AND source_hash=? AND output_key=? AND output_hash=? AND metadata_hash=? AND policy=? AND processor_version=? AND evidence_version=1`,
     [org,j.id,asset.id,j.source_key,j.source_hash,asset.storage_key,asset.sha256_hash,await mediaEvidenceHash(asset),j.policy,j.processor_version]).first();
   if(!evidence)throw new Error('Processing evidence unavailable');
   return {asset,jobId:j.id,assurance:'unaccepted' as const,publishEligible:false as const};
 }
 /** Owner-only tombstone, repeatable to remove late writes. Keep reservation held during retention. */
 async discard(org:string,id:string){
   const j=await this.job(org,id);
   if(j.lease_until>this.now())throw new HttpError(409,'Processing still leased');
   const tombstone=await this.sql(`UPDATE media_processing_jobs SET state='deleted',lease=NULL,updated_at=? WHERE organization_id=? AND id=? AND lease_until<=? AND ${this.gate}`,
     [this.now(),org,id,this.now(),org,this.identity.subject]).run();
   if(!tombstone.meta.changes)throw new HttpError(409,'Processing still leased');
   const output=await this.sql('SELECT asset_id FROM media_object_operations WHERE organization_id=? AND intent_id=?',[org,j.output_intent]).first<{asset_id:string}>();
   if(output)await this.media().deleteAsset(org,output.asset_id); // existing reference guards
   await this.storage.remove(j.source_key);
   // Never release raw quota automatically: a delayed write could reappear. Repeated cleanup
   // and a confirmed quiescence window are required before a future maintenance release.
   return {deleted:true,quotaHeld:true};
 }

 /** Owner diagnostics expose state, not private keys, raw object paths or credentials. */
 async cancel(org:string,id:string){
  await this.job(org,id);
  await this.sql(`UPDATE media_processing_jobs SET state='failed',attempts=3,lease=NULL,lease_until=0,updated_at=?
   WHERE organization_id=? AND id=? AND state NOT IN ('complete','deleted') AND ${this.gate}`,
   [this.now(),org,id,org,this.identity.subject]).run();
  return this.diagnostics(org,id);
 }
 async diagnostics(org:string,id:string){
  const j=await this.job(org,id);
  const reservation=await this.sql('SELECT state FROM media_quota_reservations WHERE organization_id=? AND intent_id=?',
   [org,j.raw_intent]).first<{state:string}>();
  const output=await this.sql('SELECT state FROM media_object_operations WHERE organization_id=? AND intent_id=?',
   [org,j.output_intent]).first<{state:string}>();
  return {jobId:j.id,state:j.state,attempts:j.attempts,leaseActive:j.lease_until>this.now(),
   writers:{raw:j.state==='raw_pending'?'possibly_in_flight':'not_proven_quiescent',output:output?.state??'not_started'},
   recovery:{quiescenceProven:false,quotaReleaseBlocked:true,action:'Retain raw quota; reconcile and obtain an all-writer barrier.'},
   rawQuotaHeld:reservation?.state==='held',publishEligible:false as const};
 }
 /** Reconcile a lost raw-write acknowledgement without writing again or inventing proof. */
 async reconcileRaw(org:string,id:string){
  const j=await this.job(org,id);
  if(j.state!=='raw_pending')return this.diagnostics(org,id);
  if(!await this.storage.readVerified(this.object(j)))throw new HttpError(503,'Raw upload pending recovery');
  await this.transition(org,id,'raw_pending','raw_ready',null);
  return this.diagnostics(org,id);
 }
 /** Only a server-injected durable writer barrier may authorize quota release.
  * It must fence ALL existing and future raw/output writers for this tombstoned job.
  * A timestamp, expired lease, HTTP timeout or decoder-only termination is insufficient.
  * No runtime supplies this authority by default.
  */
 async releaseDiscardedQuota(org:string,id:string,quiescence?:{
  confirm(input:Readonly<{organizationId:string;jobId:string;sourceKey:string;outputIntent:string}>):Promise<boolean>
 }){
  const j=await this.job(org,id);
  if(j.state!=='deleted')throw new HttpError(409,'Discard required');
  if(!quiescence||!await quiescence.confirm(Object.freeze({organizationId:org,jobId:id,sourceKey:j.source_key,outputIntent:j.output_intent})))
   return {released:false,quotaHeld:true};
  // Uses existing output reference checks; never targets original_asset.
  await this.discard(org,id);
  if(await this.storage.stat(j.source_key))throw new HttpError(503,'Cleanup pending recovery');
  await this.authorize(org);
  const result=await this.db.batch([
   this.sql(`UPDATE media_quota_reservations SET state='released' WHERE organization_id=? AND intent_id=? AND state='held'
    AND EXISTS(SELECT 1 FROM media_processing_jobs WHERE organization_id=? AND id=? AND state='deleted' AND lease IS NULL)
    AND ${this.gate}`,[org,j.raw_intent,org,id,org,this.identity.subject]),
   this.sql('INSERT INTO media_processing_events SELECT ?,?,?,?,? WHERE changes()=1',
    [org,id,crypto.randomUUID(),'raw_quota_released',this.now()])
  ]);
  const state=await this.sql('SELECT state FROM media_quota_reservations WHERE organization_id=? AND intent_id=?',
   [org,j.raw_intent]).first<{state:string}>();
  return {released:result[0]?.meta.changes===1,quotaHeld:state?.state!=='released'};
 }
}
