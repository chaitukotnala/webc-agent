import type {VideoMetadata} from './video-validation.ts';
import type {D1Database} from '@cloudflare/workers-types';
import {HttpError,type Identity} from '@aiwebc/identity';
import {CredentialCipher,hashInstagramUserId,INSTAGRAM_PUBLISHING_CIPHER_PURPOSE} from '@aiwebc/security';
import {Store} from './index.ts';
import {InstagramStore,type InstagramPublishingGrantRecord} from './instagram.ts';
import {MediaStore} from './media-store.ts';

const day=86_400_000;
const conflict=()=>new HttpError(409,'Photo approval unavailable or changed; review again');
export interface PhotoInput {kind?:'REEL';draftId:string;connectionId:string;assetId:string;assetIds?:string[];scheduledUtc:string|null;timeZone:string;localTime?:string}
export interface PhotoManifest {schemaVersion:1|2|3;kind:'PHOTO'|'CAROUSEL'|'REEL';video?:VideoMetadata;ownerId?:string;items?:{assetId:string;assetSha256:string}[];organizationId:string;draftId:string;draftVersion:number;
  connectionId:string;connectionGeneration:number;publishingAccountId:string;grantVersion:number;
  assetId:string;assetSha256:string;caption:string;scheduledUtc:string|null;timeZone:string;consentVersion:'photo-publish-v1'|'carousel-publish-v1'|'reel-publish-v1'}
export async function photoDigest(value:unknown):Promise<string> {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(value)))),x=>x.toString(16).padStart(2,'0')).join('');
}
/** UTC is the explicit ambiguity choice. A supplied wall time must match it in the chosen IANA zone. */
export function photoSchedule(utc:string|null,zone:string,local:string|undefined,now:number) {
  let formatter:Intl.DateTimeFormat;
  try {formatter=new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});}
  catch {throw new HttpError(400,'Invalid IANA timezone');}
  if(utc===null) {if(local!==undefined) throw new HttpError(400,'Local scheduling requires an explicit UTC instant');return {dueAt:null,timeZone:formatter.resolvedOptions().timeZone,utc:null};}
  if(typeof utc!=='string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(utc)) throw new HttpError(400,'Schedule requires a canonical UTC instant');
  const dueAt=Date.parse(utc);
  if(!Number.isSafeInteger(dueAt) || new Date(dueAt).toISOString()!==utc || dueAt<now || dueAt>now+7*day) throw new HttpError(400,'Schedule must be within seven days');
  if(local!==undefined) {
    const parts=Object.fromEntries(formatter.formatToParts(dueAt).map(p=>[p.type,p.value]));
    const wall=`${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
    if(local!==wall) throw new HttpError(400,'Local time does not match UTC; resolve DST explicitly');
  }
  return {dueAt,timeZone:formatter.resolvedOptions().timeZone,utc};
}
interface Approval {id:string;actor_id:string;manifest:string;digest:string;state:string;expires_at:number}
export interface PhotoJob {id:string;approval_id:string;state:'queued'|'scheduled'|'canceled';due_at:number;expires_at:number;fingerprint:string}
/** B2 has no provider adapter, fetch, delivery URL or dispatcher. Credentials never leave this boundary. */
export class PhotoPublishingStore {
  private readonly db:D1Database;
  private readonly identity:Identity;
  private readonly media:MediaStore;
  private readonly cipher:CredentialCipher;
  private readonly now:()=>number;
  constructor(db:D1Database,identity:Identity,media:MediaStore,cipher:CredentialCipher,now:()=>number=Date.now) {
    this.db=db;this.identity=identity;this.media=media;this.cipher=cipher;this.now=now;
  }
  private sql(query:string,args:unknown[]=[]) {return this.db.prepare(query).bind(...args);}
  private gate() {return `EXISTS(SELECT 1 FROM organization_memberships m JOIN users u ON u.id=m.user_id JOIN organizations o ON o.id=m.organization_id
    WHERE m.organization_id=? AND m.user_id=? AND m.role='owner' AND m.status='active' AND u.status='active' AND o.status='active')`;}
  private async owner(org:string) {
    await new Store(this.db,this.identity).principal(org,'manage');
    const scope=this.identity.execution;
    if(scope&&!await this.sql(`SELECT 1 FROM publishing_scheduler_runs WHERE id=? AND service='local-mock-scheduler'
      AND organization_id=? AND job_id=? AND owner_id=? AND expires_at>? AND finished_at IS NULL`,
      [scope.runId,org,scope.jobId,this.identity.subject,this.now()]).first())throw conflict();
  }
  private audit(org:string,id:string,action:string) {return this.sql(`INSERT INTO photo_audit_events SELECT ?,?,?,?,?,? WHERE changes()=1`,[org,crypto.randomUUID(),this.identity.subject,id,action,this.now()]);}
  private expiryStatements(org:string) {
    const expired=`SELECT id FROM photo_approvals WHERE organization_id=? AND state='active' AND expires_at<=?
      AND ${this.gate()} ORDER BY expires_at,id LIMIT 20`;
    const args=[org,this.now(),org,this.identity.subject];
    return [this.sql(`INSERT INTO photo_audit_events(organization_id,id,actor_id,resource_id,action,created_at)
      SELECT organization_id,lower(hex(randomblob(16))),?,id,'approval_released',? FROM photo_approvals
      WHERE organization_id=? AND id IN (${expired})`,[this.identity.subject,this.now(),org,...args]),
      this.sql(`UPDATE photo_approvals SET state='expired' WHERE organization_id=? AND id IN (${expired}) RETURNING id`,[org,...args])];
  }
  /** Owner maintenance is bounded; expiry releases approval pins, never job pins. */
  async expireApprovals(org:string) {
    if(this.identity.execution)throw conflict();
    await this.owner(org);
    const result=await this.db.batch(this.expiryStatements(org));
    return {expired:result[1]?.results.length??0};
  }
  private async proof(org:string,id:string) {
    let proof:InstagramPublishingGrantRecord|undefined;
    const cap=await new InstagramStore(this.db,this.identity).publishingCapability(org,id,this.now(),async(g,hash)=>{
      try {
        if(!g.ciphertext || !g.app_scoped_user_id || await hashInstagramUserId(g.app_scoped_user_id)!==hash) return false;
        const token=await this.cipher.open(org,id,g.ciphertext,INSTAGRAM_PUBLISHING_CIPHER_PURPOSE);
        if(!token || token.length>8192) return false;
        proof=g;return true;
      } catch {return false;}
    });
    if(!cap.canPublish || !proof) throw conflict();
    return proof;
  }
  private async prepare(org:string,input:PhotoInput,dispatch=false) {
    await this.owner(org);
    if(!input || typeof input!=='object' || [input.draftId,input.connectionId,input.assetId].some(x=>typeof x!=='string'||!x||x.length>200) || typeof input.timeZone!=='string') throw new HttpError(400,'Invalid photo preview');
    if(input.kind!==undefined&&input.kind!=='REEL'||input.kind==='REEL'&&input.assetIds!==undefined)throw new HttpError(400,'Invalid Reel input');
    if(input.kind==='REEL'&&!await this.sql('SELECT version FROM reels_schema WHERE version=1').first())throw new HttpError(503,'Reels schema unavailable');
    if(input.assetIds!==undefined&&(!Array.isArray(input.assetIds)||input.assetIds.length<2||input.assetIds.length>10||
      new Set(input.assetIds).size!==input.assetIds.length||input.assetIds[0]!==input.assetId||input.assetIds.some(x=>typeof x!=='string'||!x||x.length>200)))throw new HttpError(400,'Carousel requires 2-10 distinct ordered images');
    if(input.assetIds&&!await this.sql('SELECT version FROM carousel_schema WHERE version=1').first())throw new HttpError(503,'Carousel schema unavailable');
    const schedule=photoSchedule(input.scheduledUtc,input.timeZone,input.localTime,
      dispatch&&input.scheduledUtc!==null?Math.min(this.now(),Date.parse(input.scheduledUtc)):this.now());
    const draft=await new Store(this.db,this.identity).draft(org,input.draftId);
    const asset=await this.media.getAsset(org,input.assetId);
    if(asset.byte_size>2_000_000)throw conflict();
    if(input.kind==='REEL'){
      if(asset.mime_type!=='video/mp4'||!asset.video||asset.video.verification!=='unverified')throw conflict();
    }else if(asset.mime_type!=='image/jpeg'||asset.aspect_ratio<0.8||asset.aspect_ratio>1.91)throw conflict();
    const grant=await this.proof(org,input.connectionId);
    const caption=draft.body.replace(/\r\n?/g,'\n').normalize('NFC');
    if([...caption].length>2200 || (caption.match(/#[\p{L}\p{N}_]+/gu)?.length??0)>30) throw new HttpError(400,'Caption exceeds supported limits');
    const manifest:PhotoManifest={schemaVersion:1,kind:'PHOTO',organizationId:org,draftId:draft.id,draftVersion:draft.version,
      connectionId:input.connectionId,connectionGeneration:grant.connection_generation,publishingAccountId:grant.publishing_account_id!,grantVersion:grant.version,
      assetId:asset.id,assetSha256:asset.sha256_hash,caption,scheduledUtc:schedule.utc,timeZone:schedule.timeZone,consentVersion:'photo-publish-v1'};
    if(input.kind==='REEL'){manifest.schemaVersion=3;manifest.kind='REEL';manifest.ownerId=this.identity.subject;manifest.video=asset.video!;manifest.consentVersion='reel-publish-v1';}
    if(input.assetIds){
      const items=[];
      for(const id of input.assetIds){const child=await this.media.getAsset(org,id);
        if(child.mime_type!=='image/jpeg'||child.aspect_ratio<0.8||child.aspect_ratio>1.91||child.byte_size>2_000_000)throw conflict();
        if(child.width!==asset.width||child.height!==asset.height)throw new HttpError(400,'Carousel images must have matching dimensions; prepare each image before approval');
        items.push({assetId:child.id,assetSha256:child.sha256_hash});}
      manifest.schemaVersion=2;manifest.kind='CAROUSEL';manifest.ownerId=this.identity.subject;manifest.items=items;manifest.consentVersion='carousel-publish-v1';
    }
    await this.owner(org);
    return {manifest,digest:await photoDigest(manifest),draftBody:draft.body,grant,dueAt:schedule.dueAt};
  }
  private fence(p:Awaited<ReturnType<PhotoPublishingStore['prepare']>>) {
    const m=p.manifest;
    const result={query:`${this.gate()} AND EXISTS(SELECT 1 FROM content_drafts d
      JOIN instagram_credentials c ON c.organization_id=d.organization_id
      JOIN instagram_publishing_grants g ON g.organization_id=c.organization_id AND g.connection_id=c.id
      JOIN media_assets a ON a.organization_id=d.organization_id
      JOIN media_object_operations op ON op.organization_id=a.organization_id AND op.asset_id=a.id
      WHERE d.organization_id=? AND d.id=? AND d.version=? AND d.body=?
      AND c.id=? AND c.connection_generation=? AND c.expires_at>?
      AND g.state='verified' AND g.version=? AND g.connection_generation=c.connection_generation
      AND g.publishing_account_id=? AND g.ciphertext=? AND g.granted_scopes=? AND g.expires_at>?
      AND a.id=? AND a.sha256_hash=? AND a.status='ready' AND op.state='ready')`,args:[m.organizationId,this.identity.subject,
      m.organizationId,m.draftId,m.draftVersion,p.draftBody,m.connectionId,m.connectionGeneration,this.now(),m.grantVersion,m.publishingAccountId,
      p.grant.ciphertext,p.grant.granted_scopes,this.now(),m.assetId,m.assetSha256]};
    for(const item of m.items??[]){result.query+=` AND EXISTS(SELECT 1 FROM media_assets a JOIN media_object_operations op ON op.organization_id=a.organization_id AND op.asset_id=a.id
      WHERE a.organization_id=? AND a.id=? AND a.sha256_hash=? AND a.status='ready' AND op.state='ready')`;
      result.args.push(m.organizationId,item.assetId,item.assetSha256);}
    const scope=this.identity.execution;
    if(m.kind==='REEL'){
      result.query+=" AND EXISTS(SELECT 1 FROM video_properties WHERE organization_id=? AND asset_id=? AND metadata=? AND verification_state='unverified' AND verifier='mp4-structure-v1')";
      result.args.push(m.organizationId,m.assetId,JSON.stringify(m.video));
    }
    if(scope){result.query+=' AND EXISTS(SELECT 1 FROM publishing_scheduler_runs WHERE id=? AND organization_id=? AND job_id=? AND owner_id=? AND expires_at>? AND finished_at IS NULL)';
      result.args.push(scope.runId,m.organizationId,scope.jobId,this.identity.subject,this.now());}
    return result;
  }
  async preview(org:string,input:PhotoInput) {
    if(this.identity.execution)throw conflict();
    const p=await this.prepare(org,input);
    return {manifest:p.manifest,digest:p.digest,publishEligible:false,dispatchEnabled:false,warning:'Private media validation only; Meta delivery remains blocked.'};
  }
  /** Internal credential broker for local B3 only. Never expose this result through a route or log. */
  async dispatchProof(org:string,id:string) {
    if(this.identity.execution&&this.identity.execution.jobId!==id)throw conflict();
    await this.owner(org);
    const row=await this.sql(`SELECT a.manifest,a.digest,a.actor_id FROM photo_jobs j JOIN photo_approvals a
      ON a.organization_id=j.organization_id AND a.id=j.approval_id
      WHERE j.organization_id=? AND j.id=? AND j.actor_id=? AND a.actor_id=j.actor_id AND a.state='consumed'
      AND j.state IN ('queued','scheduled') AND j.due_at<=? AND j.expires_at>?
      AND a.live_connection_id=a.connection_id AND a.live_grant_id=a.connection_id
      AND NOT EXISTS(SELECT 1 FROM photo_job_invalidations i WHERE i.organization_id=j.organization_id AND i.job_id=j.id)
      AND EXISTS(SELECT 1 FROM media_references r WHERE r.organization_id=j.organization_id AND r.asset_id=j.asset_id AND r.reference_type='job' AND r.reference_id=j.id)
      AND EXISTS(SELECT 1 FROM photo_budget_reservations b WHERE b.organization_id=j.organization_id AND b.job_id=j.id AND b.state='held')`,
      [org,id,this.identity.subject,this.now(),this.now()]).first<{manifest:string;digest:string;actor_id:string}>();
    if(!row)throw conflict();
    const m=JSON.parse(row.manifest) as PhotoManifest;
    const p=await this.prepare(org,{draftId:m.draftId,connectionId:m.connectionId,assetId:m.assetId,...(m.kind==='REEL'?{kind:'REEL' as const}:{}),...(m.kind==='CAROUSEL'?{assetIds:m.items?.map(x=>x.assetId)??[]}:{}),scheduledUtc:m.scheduledUtc,timeZone:m.timeZone},true);
    if(p.digest!==row.digest||await photoDigest(m)!==row.digest)throw conflict();
    if(m.kind==='CAROUSEL'){
      const items=await this.sql('SELECT asset_id,asset_hash FROM carousel_approval_assets WHERE organization_id=? AND approval_id=(SELECT approval_id FROM photo_jobs WHERE organization_id=? AND id=?) ORDER BY ordinal',[org,org,id]).all<{asset_id:string;asset_hash:string}>();
      if(JSON.stringify(items.results.map(x=>({assetId:x.asset_id,assetSha256:x.asset_hash})))!==JSON.stringify(m.items))throw conflict();
      const children=await this.sql('SELECT ordinal FROM carousel_children WHERE organization_id=? AND job_id=? ORDER BY ordinal',[org,id]).all<{ordinal:number}>();
      if(children.results.length!==m.items?.length||children.results.some((c,i)=>c.ordinal!==i))throw conflict();
      for(const item of m.items??[])if(!await this.sql("SELECT 1 FROM media_references WHERE organization_id=? AND asset_id=? AND reference_type='job' AND reference_id=?",[org,item.assetId,id]).first())throw conflict();
    }
    const accessToken=await this.cipher.open(org,m.connectionId,p.grant.ciphertext!,INSTAGRAM_PUBLISHING_CIPHER_PURPOSE);
    const fence=this.fence(p);
    for(const item of m.items??[]){fence.query+=" AND EXISTS(SELECT 1 FROM media_references WHERE organization_id=? AND asset_id=? AND reference_type='job' AND reference_id=?)";
      fence.args.push(org,item.assetId,id);}
    return {manifest:p.manifest,digest:p.digest,context:{accountId:m.publishingAccountId,accessToken},fence};
  }
  async approve(org:string,input:PhotoInput,digest:string,consent:unknown) {
    if(this.identity.execution)throw conflict();
    if(consent!==(input.kind==='REEL'?'reel-publish-v1':input.assetIds?'carousel-publish-v1':'photo-publish-v1')) throw new HttpError(400,'Explicit photo publishing consent required');
    const p=await this.prepare(org,input);if(digest!==p.digest) throw conflict();
    const m=p.manifest,id=crypto.randomUUID(),now=this.now(),expires=(p.dueAt??now)+900_000,f=this.fence(p);
    const result=await this.db.batch([
      ...this.expiryStatements(org),
      this.sql(`INSERT INTO photo_approvals(organization_id,id,actor_id,draft_id,draft_version,source_body,connection_id,connection_generation,
        publishing_account_id,grant_version,asset_id,asset_hash,manifest,digest,consent,due_at,expires_at,created_at)
        SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,?,'photo-publish-v1',?,?,? WHERE ${f.query}
        AND (SELECT COUNT(*) FROM photo_approvals WHERE organization_id=? AND state='active')<20
        AND NOT EXISTS(SELECT 1 FROM photo_approvals WHERE organization_id=? AND actor_id=? AND digest=? AND state='active')
        ON CONFLICT DO NOTHING`,
        [org,id,this.identity.subject,m.draftId,m.draftVersion,p.draftBody,m.connectionId,m.connectionGeneration,m.publishingAccountId,m.grantVersion,
          m.assetId,m.assetSha256,JSON.stringify(m),digest,p.dueAt,expires,now,...f.args,org,org,this.identity.subject,digest]),this.audit(org,id,'approved'),
      this.sql(`SELECT id,digest,expires_at FROM photo_approvals WHERE organization_id=? AND actor_id=? AND digest=?
        AND state='active' AND expires_at>? AND ${f.query} ORDER BY created_at,id LIMIT 1`,[org,this.identity.subject,digest,now,...f.args])]);
    const approval=result[result.length-1]?.results[0] as {id:string;digest:string;expires_at:number}|undefined;
    if(!approval) throw conflict();
    return {id:approval.id,digest:approval.digest,expiresAt:approval.expires_at,publishEligible:false};
  }
  private async approval(org:string,id:string) {
    await this.owner(org);
    const row=await this.sql(`SELECT id,actor_id,manifest,digest,state,expires_at FROM photo_approvals WHERE organization_id=? AND id=? AND ${this.gate()}`,[org,id,org,this.identity.subject]).first<Approval>();
    if(!row) throw new HttpError(404,'Approval unavailable');return row;
  }
  async enqueue(org:string,id:string,key:string,digest:string) {
    if(this.identity.execution)throw conflict();
    await this.owner(org);
    if(!/^[A-Za-z0-9_-]{8,100}$/.test(key) || !/^[a-f0-9]{64}$/.test(digest)) throw new HttpError(400,'Invalid job request');
    const fingerprint=await photoDigest({schemaVersion:1,organizationId:org,approvalId:id,digest});
    const existing=async()=>this.sql(`SELECT id,approval_id,state,due_at,expires_at,fingerprint FROM photo_jobs WHERE organization_id=? AND idempotency_key=? AND ${this.gate()}`,[org,key,org,this.identity.subject]).first<PhotoJob>();
    const prior=await existing();if(prior) {if(prior.fingerprint!==fingerprint) throw conflict();return prior;}
    const approval=await this.approval(org,id);
    if(approval.state!=='active' || approval.actor_id!==this.identity.subject || approval.expires_at<=this.now() || approval.digest!==digest) throw conflict();
    const m=JSON.parse(approval.manifest) as PhotoManifest;
    const p=await this.prepare(org,{draftId:m.draftId,connectionId:m.connectionId,assetId:m.assetId,...(m.kind==='REEL'?{kind:'REEL' as const}:{}),...(m.kind==='CAROUSEL'?{assetIds:m.items?.map(x=>x.assetId)??[]}:{}),scheduledUtc:m.scheduledUtc,timeZone:m.timeZone});
    if(p.digest!==digest) throw conflict();
    const f=this.fence(p),jobId=crypto.randomUUID(),now=this.now();
    const result=await this.db.batch([
      this.sql(`INSERT INTO photo_jobs(organization_id,id,actor_id,approval_id,asset_id,idempotency_key,fingerprint,state,due_at,expires_at,created_at)
        SELECT ?,?,?,?,?,?,?,?,?,?,? WHERE ${f.query}
        AND EXISTS(SELECT 1 FROM photo_approvals WHERE organization_id=? AND id=? AND state='active' AND actor_id=? AND digest=? AND expires_at>?)
        AND (SELECT COUNT(*) FROM photo_budget_reservations WHERE organization_id=? AND created_at>?)<10
        AND (SELECT COUNT(*) FROM photo_budget_reservations WHERE account_id=? AND (state='held' OR created_at>?))<10
        AND (SELECT COUNT(*) FROM photo_jobs WHERE organization_id=? AND state IN ('queued','scheduled') AND completed_at IS NULL)<10
        ON CONFLICT DO NOTHING`,[org,jobId,this.identity.subject,id,m.assetId,key,fingerprint,p.dueAt===null?'queued':'scheduled',p.dueAt??now,approval.expires_at,now,
          ...f.args,org,id,this.identity.subject,digest,now,org,now-day,m.publishingAccountId,now-day,org]),this.audit(org,jobId,'enqueued')]);
    const job=await existing();
    if(!job || job.fingerprint!==fingerprint || (!result[0]?.meta.changes && job.approval_id!==id)) throw conflict();return job;
  }
  async jobs(org:string) {
    if(this.identity.execution)throw conflict();
    await this.owner(org);
    return (await this.sql(`SELECT id,approval_id,state,due_at,expires_at,fingerprint FROM photo_jobs WHERE organization_id=? AND ${this.gate()} ORDER BY created_at DESC,id LIMIT 100`,[org,org,this.identity.subject]).all<PhotoJob>()).results;
  }
  async job(org:string,id:string) {
    if(this.identity.execution&&this.identity.execution.jobId!==id)throw conflict();
    await this.owner(org);
    const job=await this.sql(`SELECT id,approval_id,state,due_at,expires_at,fingerprint FROM photo_jobs
      WHERE organization_id=? AND id=? AND ${this.gate()}`,[org,id,org,this.identity.subject]).first<PhotoJob>();
    if(!job) throw new HttpError(404,'Job unavailable');return job;
  }
  async cancel(org:string,id:string) {
    if(this.identity.execution)throw conflict();
    await this.owner(org);
    await this.db.batch([this.sql(`UPDATE photo_jobs SET state='canceled',completed_at=? WHERE organization_id=? AND id=? AND state IN ('queued','scheduled')
      AND lease_token IS NULL AND lease_until IS NULL AND attempts=0 AND ${this.gate()}`,[this.now(),org,id,org,this.identity.subject]),this.audit(org,id,'canceled')]);
    return this.job(org,id);
  }
  async releaseApproval(org:string,id:string) {
    if(this.identity.execution)throw conflict();
    await this.owner(org);await this.approval(org,id);
    await this.db.batch([this.sql(`UPDATE photo_approvals SET state=CASE WHEN expires_at<=? THEN 'expired' ELSE 'canceled' END
      WHERE organization_id=? AND id=? AND state='active' AND ${this.gate()}`,[this.now(),org,id,org,this.identity.subject]),this.audit(org,id,'approval_released')]);
    return {released:true};
  }
}
