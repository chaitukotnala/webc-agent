import type {D1Database} from '@cloudflare/workers-types';
import type {Identity} from '@aiwebc/identity';
import {CredentialCipher,computeMediaHash} from '@aiwebc/security';
import {MediaStore,PhotoPublishingStore,type MediaStorageAdapter} from '@aiwebc/data';
import {MediaCapabilitySigner,type MediaCapability} from '../../../packages/security/src/media-capability.ts';
import {verifyDeliveryMedia,type TrustedJpegVerifier} from './trusted-media.ts';

export const MEDIA_EGRESS_PREFIX='/media/egress/';
export function isMediaDeliveryPath(path:string):boolean { return path==='/media/egress'||path.startsWith(MEDIA_EGRESS_PREFIX); }
const unavailable=()=>new Error('Media delivery unavailable');
const tokenHash=(token:string)=>computeMediaHash(new TextEncoder().encode(token));
interface Issuance {
  organization_id:string;job_id:string;token_hash:string;actor_id:string;asset_id:string;asset_hash:string;
  manifest_digest:string;connection_generation:number;kid:string;issued_at:number;expires_at:number;
  validator:string;assurance:string;
}
export interface MediaDeliveryOptions {
  db:D1Database;storage:MediaStorageAdapter;cipher:CredentialCipher;signer:MediaCapabilitySigner;
  verifier:TrustedJpegVerifier|null;origin:string;enabled:()=>boolean;ttlSeconds?:number;now?:()=>number;
  /** Only explicit test composition can use synthetic validation, and only at loopback. */
  synthetic?:boolean;
  allowedActors?:ReadonlySet<string>;
}
export function mediaDeliveryError(request:Request,status=404):Response {
  return new Response(null,{status,headers:{'cache-control':'private, no-store, max-age=0',
    'referrer-policy':'no-referrer','x-content-type-options':'nosniff','x-robots-tag':'noindex, nofollow',
    'content-security-policy':"default-src 'none'; frame-ancestors 'none'",...(status===429?{'retry-after':'60'}:{})}});
}
/** Internal capability broker, never an API/MCP token-minting endpoint or a general URL proxy. */
export class MediaDeliveryService {
  private readonly options:MediaDeliveryOptions;
  private readonly now:()=>number;
  private readonly ttl:number;
  constructor(options:MediaDeliveryOptions) {
    const url=new URL(options.origin);
    if(url.origin!==options.origin || url.username || url.password || url.port && !options.synthetic ||
      (options.synthetic ? url.protocol!=='http:'||!['127.0.0.1','localhost'].includes(url.hostname) : url.protocol!=='https:') ||
      options.storage.kind!=='r2'||!options.storage.isDurable)throw unavailable();
    this.ttl=options.ttlSeconds??900;
    if(!Number.isSafeInteger(this.ttl)||this.ttl<300||this.ttl>3600)throw unavailable();
    this.options=options;this.now=options.now??Date.now;
  }
  private sql(q:string,args:unknown[]=[]) {return this.options.db.prepare(q).bind(...args);}
  private async ready() {
    const v=this.options.verifier;
    if(!this.options.enabled()||!v||v.assurance==='synthetic'&&!this.options.synthetic ||
      !await this.sql('SELECT version FROM media_delivery_schema WHERE version=1').first())throw unavailable();
  }
  /** Both mint and read inherit the original owner's authority; the capability is not a Clerk session. */
  private stores(identity:Identity) {
    const media=new MediaStore(this.options.db,identity,this.options.storage,this.now);
    return {media,photo:new PhotoPublishingStore(this.options.db,identity,media,this.options.cipher,this.now)};
  }
  private lifecycle(org:string,job:string,actor:string,issueLease?:string) {
    return {query:`EXISTS(SELECT 1 FROM photo_jobs j JOIN photo_approvals a ON a.organization_id=j.organization_id AND a.id=j.approval_id
      JOIN photo_executions e ON e.organization_id=j.organization_id AND e.job_id=j.id
      JOIN organization_memberships m ON m.organization_id=j.organization_id AND m.user_id=j.actor_id
      JOIN users u ON u.id=m.user_id JOIN organizations o ON o.id=m.organization_id
      WHERE j.organization_id=? AND j.id=? AND j.actor_id=? AND a.actor_id=j.actor_id
      AND m.role='owner' AND m.status='active' AND u.status='active' AND o.status='active'
      AND j.state IN ('queued','scheduled') AND j.completed_at IS NULL AND j.due_at<=? AND j.expires_at>?
      AND a.state='consumed' AND a.expires_at>? AND a.live_connection_id=a.connection_id AND a.live_grant_id=a.connection_id
      AND e.cancel_requested=0 AND ${issueLease===undefined?"e.state IN ('creating','processing','create_unknown')":"e.state='claimed' AND e.lease_token=? AND e.lease_until>?"}
      AND NOT EXISTS(SELECT 1 FROM photo_job_invalidations i WHERE i.organization_id=j.organization_id AND i.job_id=j.id)
      AND EXISTS(SELECT 1 FROM media_references r WHERE r.organization_id=j.organization_id AND r.asset_id=j.asset_id AND r.reference_type='job' AND r.reference_id=j.id)
      AND EXISTS(SELECT 1 FROM photo_budget_reservations b WHERE b.organization_id=j.organization_id AND b.job_id=j.id AND b.state='held'))`,
      args:[org,job,actor,this.now(),this.now(),this.now(),...(issueLease===undefined?[]:[issueLease,this.now()])]};
  }
  /** One issuance per immutable job. A lost issuance response cannot cause a second URL/container. */
  async issue(identity:Identity,org:string,job:string,lease:string):Promise<string> {
    try {
      await this.ready();const {photo,media}=this.stores(identity);
      if(this.options.allowedActors&&!this.options.allowedActors.has(identity.subject))throw unavailable();
      let proof=await photo.dispatchProof(org,job);const m=proof.manifest;
      if(m.kind!=='PHOTO')throw unavailable();
      const {asset,bytes}=await media.readAssetBytes(org,m.assetId);
      if(!await verifyDeliveryMedia(bytes,asset,this.options.verifier))throw unavailable();
      const fresh=await photo.dispatchProof(org,job);
      if(fresh.digest!==proof.digest)throw unavailable();
      proof=fresh;
      const row=await this.sql('SELECT expires_at FROM photo_jobs WHERE organization_id=? AND id=?',[org,job]).first<{expires_at:number}>();
      if(!row)throw unavailable();
      const issued=Math.floor(this.now()/1000),expires=Math.min(issued+this.ttl,Math.floor(row.expires_at/1000));
      const {token,payload}=await this.options.signer.mint({org,job,asset:m.assetId,hash:m.assetSha256,generation:m.connectionGeneration,issued,expires});
      const hash=await tokenHash(token),f=proof.fence,l=this.lifecycle(org,job,identity.subject,lease);
      if(!this.options.enabled())throw unavailable();
      const result=await this.options.db.batch([
        this.sql(`INSERT INTO media_delivery_capabilities(organization_id,job_id,token_hash,actor_id,asset_id,asset_hash,manifest_digest,
          connection_generation,kid,purpose,issued_at,expires_at,validator,assurance,window_start)
          SELECT ?,?,?,?,?,?,?,?,?,'photo',?,?,?,?,? WHERE ${f.query} AND ${l.query} ON CONFLICT DO NOTHING`,
          [org,job,hash,identity.subject,m.assetId,m.assetSha256,proof.digest,m.connectionGeneration,payload.kid,issued*1000,expires*1000,
            this.options.verifier!.id,this.options.verifier!.assurance,this.now(),...f.args,...l.args]),
        this.sql(`INSERT INTO media_delivery_events SELECT ?,?,?,NULL,'issued','NONE',? WHERE changes()=1`,[crypto.randomUUID(),org,job,this.now()])]);
      if(result[0]?.meta.changes!==1)throw unavailable();
      return this.options.origin+MEDIA_EGRESS_PREFIX+token;
    } catch {throw unavailable();}
  }
  private matches(row:Issuance,p:MediaCapability) {
    return row.organization_id===p.org&&row.job_id===p.job&&row.asset_id===p.asset&&row.asset_hash===p.hash&&
      row.connection_generation===p.generation&&row.kid===p.kid&&row.issued_at===p.issued*1000&&row.expires_at===p.expires*1000&&
      row.validator===this.options.verifier?.id&&row.assurance===this.options.verifier?.assurance;
  }
  /** Internal provider boundary. Does not mint, expose or consume a capability retrieval budget. */
  async authorizesPhotoUrl(identity:Identity,org:string,job:string,value:string,digest:string):Promise<boolean> {
    try {
      await this.ready();
      const url=new URL(value);
      if(url.origin!==this.options.origin||url.username||url.password||url.search||url.hash||
        !url.pathname.startsWith(MEDIA_EGRESS_PREFIX)||url.href!==value)return false;
      const token=url.pathname.slice(MEDIA_EGRESS_PREFIX.length),p=await this.options.signer.verify(token,Math.floor(this.now()/1000));
      if(!p||p.org!==org||p.job!==job)return false;
      const row=await this.sql('SELECT * FROM media_delivery_capabilities WHERE token_hash=?',[await tokenHash(token)]).first<Issuance>();
      return !!row&&this.matches(row,p)&&row.actor_id===identity.subject&&row.manifest_digest===digest&&
        (!this.options.allowedActors||this.options.allowedActors.has(identity.subject))&&this.options.enabled();
    }catch{return false;}
  }
  async fetch(request:Request):Promise<Response> {
    try {
      const url=new URL(request.url);
      if(url.origin!==this.options.origin||!['GET','HEAD'].includes(request.method)||url.search||url.hash||request.headers.has('range')||
        request.headers.has('x-tenant-id')||(request.headers.has('host')&&request.headers.get('host')!==url.host)||!url.pathname.startsWith(MEDIA_EGRESS_PREFIX))return mediaDeliveryError(request);
      await this.ready();
      const token=url.pathname.slice(MEDIA_EGRESS_PREFIX.length),p=await this.options.signer.verify(token,Math.floor(this.now()/1000));
      if(!p)return mediaDeliveryError(request);
      const hash=await tokenHash(token),row=await this.sql('SELECT * FROM media_delivery_capabilities WHERE token_hash=?',[hash]).first<Issuance>();
      if(!row||!this.matches(row,p)||this.options.allowedActors&&!this.options.allowedActors.has(row.actor_id))return mediaDeliveryError(request);
      const requestId=crypto.randomUUID(),l=this.lifecycle(p.org,p.job,row.actor_id),now=this.now();
      // Reserve before R2/decryption. Restart and concurrent requests cannot reset this budget.
      const reserved=await this.options.db.batch([
        this.sql(`UPDATE media_delivery_capabilities SET total_requests=total_requests+1,
          window_requests=CASE WHEN window_start<=? THEN 1 ELSE window_requests+1 END,
          window_start=CASE WHEN window_start<=? THEN ? ELSE window_start END
          WHERE token_hash=? AND expires_at>? AND total_requests<100 AND (window_start<=? OR window_requests<10) AND ${l.query}`,
          [now-60000,now-60000,now,hash,now,now-60000,...l.args]),
        this.sql(`INSERT INTO media_delivery_events SELECT ?,?,?,?,'reserved',?,? WHERE changes()=1`,[crypto.randomUUID(),p.org,p.job,requestId,request.method,now])]);
      if(reserved[0]?.meta.changes!==1) {
        const active=await this.sql(`SELECT 1 WHERE ${l.query}`,l.args).first();
        return mediaDeliveryError(request,active?429:404);
      }
      // Scoped delegation from the persisted owner-issued capability; never accepted by session/API/MCP routes.
      const {photo,media}=this.stores({subject:row.actor_id,tokenId:'media-delivery:'+hash});
      const proof=await photo.dispatchProof(p.org,p.job);
      if(proof.digest!==row.manifest_digest||proof.manifest.assetId!==p.asset||proof.manifest.assetSha256!==p.hash||
        proof.manifest.connectionGeneration!==p.generation)return mediaDeliveryError(request);
      const {asset,bytes}=await media.readAssetBytes(p.org,p.asset);
      if(!await verifyDeliveryMedia(bytes,asset,this.options.verifier))return mediaDeliveryError(request);
      // Revalidate after all async I/O/validation. Never serve before the final durable authorization/audit fence.
      const fresh=await photo.dispatchProof(p.org,p.job),last=this.lifecycle(p.org,p.job,row.actor_id);
      if(fresh.digest!==row.manifest_digest||!this.options.enabled()||
        !await this.options.signer.verify(token,Math.floor(this.now()/1000)))return mediaDeliveryError(request);
      const result=await this.sql(`INSERT INTO media_delivery_events SELECT ?,?,?,?,'verified',?,?
        WHERE ${fresh.fence.query} AND ${last.query} AND EXISTS(SELECT 1 FROM media_delivery_capabilities WHERE token_hash=? AND expires_at>?)`,
        [crypto.randomUUID(),p.org,p.job,requestId,request.method,this.now(),...fresh.fence.args,...last.args,hash,this.now()]).run();
      if(result.meta.changes!==1||!this.options.enabled()||p.expires*1000<=this.now()||request.signal.aborted)return mediaDeliveryError(request);
      const headers=new Headers(mediaDeliveryError(request).headers);
      headers.set('content-type','image/jpeg');headers.set('content-length',String(bytes.length));
      headers.set('content-disposition','inline; filename="photo.jpg"');headers.set('accept-ranges','none');
      return new Response(request.method==='HEAD'?null:bytes as BodyInit,{status:200,headers});
    } catch {return mediaDeliveryError(request,503);}
  }
}
