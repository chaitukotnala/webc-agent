import type {D1Database} from '@cloudflare/workers-types';
import {HttpError,type Identity} from '@aiwebc/identity';
import {Store,PhotoPublishingStore,photoDigest} from '@aiwebc/data';
import type {PhotoProvider,PhotoOutcome} from '@aiwebc/integrations';
import type {MediaDeliveryService} from './media-delivery.ts';

type State='claimed'|'creating'|'processing'|'publishing'|'published'|'failed'|'blocked'|'canceled'|'create_unknown'|'publish_unknown'|'published_reference_pending';
interface Execution {mode:'mock'|'meta';state:State;lease_token:string|null;lease_until:number|null;next_at:number;reads:number;container_id:string|null;media_id:string|null;cancel_requested:number;reason:string}
const terminal=(s:State)=>['published','failed','blocked','canceled'].includes(s);
const uncertain=(s:State)=>['creating','publishing','create_unknown','publish_unknown','published_reference_pending'].includes(s);

export interface PhotoDispatchStatus {
  children?:{ordinal:number;state:string}[];
  mode: 'mock'|'meta';
  dispatchEnabled: false;
  publishEligible: false;
  state: State | 'not_started';
  reason: string;
  cancelRequested: boolean;
  mediaId: string | null;
}

export interface PhotoDispatchEvent {
  attempt_id: string;
  phase: string;
  operation: string;
  fingerprint: string;
  outcome: string;
  created_at: number;
}

/** Shared durable state machine. Meta transport has no live route, cron or MCP activation in D3. */
export class PhotoDispatcher {
  private readonly db:D1Database;private readonly identity:Identity;private readonly photo:PhotoPublishingStore;
  private readonly provider:PhotoProvider;private readonly now:()=>number;
  private readonly mediaDelivery:MediaDeliveryService|undefined;
  constructor(input:{mode:'mock'|'meta';db:D1Database;identity:Identity;photo:PhotoPublishingStore;provider:PhotoProvider;now?:()=>number;mediaDelivery?:MediaDeliveryService}) {
    if(input.mode!==input.provider.mode||input.mode==='meta'&&!input.mediaDelivery)throw new Error('Photo dispatch unavailable');
    this.db=input.db;this.identity=input.identity;this.photo=input.photo;this.provider=input.provider;this.now=input.now??Date.now;
    this.mediaDelivery=input.mediaDelivery;
  }
  private sql(q:string,a:unknown[]=[]) {return this.db.prepare(q).bind(...a);}
  private gate() {return `EXISTS(SELECT 1 FROM organization_memberships m JOIN users u ON u.id=m.user_id JOIN organizations o ON o.id=m.organization_id
    WHERE m.organization_id=? AND m.user_id=? AND m.role='owner' AND m.status='active' AND u.status='active' AND o.status='active')`;}
  private async owner(org:string) {await new Store(this.db,this.identity).principal(org,'manage');}
  private async checkSchema() {
    const hasSchema=await this.sql("SELECT 1 FROM sqlite_master WHERE type='table' AND name='photo_dispatch_schema'").first();
    if(this.provider.mode==='meta'&&(!await this.sql("SELECT 1 FROM sqlite_master WHERE type='table' AND name='photo_meta_dispatch_schema'").first()||
      !await this.sql('SELECT version FROM photo_meta_dispatch_schema WHERE version=1').first()))throw new HttpError(503,'Meta dispatch schema unavailable');
    if(!hasSchema || !await this.sql('SELECT version FROM photo_dispatch_schema WHERE version=1').first())throw new HttpError(503,'Dispatch schema unavailable');
  }
  private read(org:string,id:string) {return this.sql('SELECT * FROM photo_executions WHERE organization_id=? AND job_id=?',[org,id]).first<Execution>();}
  async status(org:string,id:string):Promise<PhotoDispatchStatus> {
    await this.owner(org);const job=await this.photo.job(org,id);await this.checkSchema();const r=await this.read(org,id);
    const carousel=await this.sql("SELECT 1 FROM photo_approvals WHERE organization_id=? AND id=? AND json_extract(manifest,'$.kind')='CAROUSEL'",[org,job.approval_id]).first();
    const children=carousel?(await this.sql('SELECT ordinal,state FROM carousel_children WHERE organization_id=? AND job_id=? ORDER BY ordinal',[org,id]).all<{ordinal:number;state:string}>()).results:undefined;
    return {mode:r?.mode??this.provider.mode,dispatchEnabled:false,publishEligible:false,
      ...(children?{children}:{}),
      state:r?.state??(job.state==='canceled'?'canceled':'not_started'),reason:r?.reason??'none',
      cancelRequested:!!r?.cancel_requested,mediaId:r?.state==='published'?r.media_id:null};
  }
  async history(org:string,id:string):Promise<PhotoDispatchEvent[]> {
    await this.owner(org);await this.photo.job(org,id);await this.checkSchema();
    const result=await this.sql(`SELECT attempt_id,phase,operation,fingerprint,outcome,created_at
      FROM photo_dispatch_events WHERE organization_id=? AND job_id=? ORDER BY created_at,rowid`,[org,id])
      .all<PhotoDispatchEvent>();
    return result.results??[];
  }
  private event(org:string,id:string,attempt:string,phase:string,op:string,fingerprint:string,outcome:string) {
    return this.sql(`INSERT INTO photo_dispatch_events SELECT ?,?,?,?,?,?,?,?,?,? WHERE changes()=1`,
      [org,crypto.randomUUID(),id,this.identity.subject,attempt,phase,op,fingerprint,outcome,this.now()]);
  }
  /** SQL fence repeated at the last conditional write after asynchronous media/credential checks. */
  private eligible(org:string,id:string,proof:Awaited<ReturnType<PhotoPublishingStore['dispatchProof']>>) {
    return {q:`${proof.fence.query} AND EXISTS(SELECT 1 FROM photo_jobs j JOIN photo_approvals a
      ON a.organization_id=j.organization_id AND a.id=j.approval_id WHERE j.organization_id=? AND j.id=? AND j.actor_id=?
      AND j.state IN ('queued','scheduled') AND j.completed_at IS NULL AND j.expires_at>? AND j.due_at<=?
      AND a.digest=? AND a.state='consumed' AND a.live_connection_id=a.connection_id AND a.live_grant_id=a.connection_id
      AND NOT EXISTS(SELECT 1 FROM photo_job_invalidations i WHERE i.organization_id=j.organization_id AND i.job_id=j.id)
      AND EXISTS(SELECT 1 FROM media_references r WHERE r.organization_id=j.organization_id AND r.asset_id=j.asset_id AND r.reference_type='job' AND r.reference_id=j.id)
      AND EXISTS(SELECT 1 FROM photo_budget_reservations b WHERE b.organization_id=j.organization_id AND b.job_id=j.id AND b.state='held'))`,
      a:[...proof.fence.args,org,id,this.identity.subject,this.now(),this.now(),proof.digest]};
  }
  private async finish(org:string,id:string,lease:string,state:State,reason:string,attempt=crypto.randomUUID(),operation='recover',phase='recovery',extra:{container?:string;media?:string;delay?:number;child?:{ordinal:number;container:string;state:'processing'|'finished'}}={}) {
    await this.db.batch([
      ...(extra.child?[this.sql(`UPDATE carousel_children SET container_id=?,state=? WHERE organization_id=? AND job_id=? AND ordinal=?
        AND EXISTS(SELECT 1 FROM photo_executions WHERE organization_id=? AND job_id=? AND lease_token=?)`,
        [extra.child.container,extra.child.state,org,id,extra.child.ordinal,org,id,lease])]:[]),
      this.sql(`UPDATE photo_executions SET state=?,reason=?,container_id=CASE WHEN ? THEN NULL ELSE COALESCE(?,container_id) END,media_id=COALESCE(?,media_id),
      lease_token=NULL,lease_until=NULL,next_at=?,updated_at=? WHERE organization_id=? AND job_id=? AND lease_token=?`,
      [state,reason,extra.child?.state==='finished'?1:0,extra.container??null,extra.media??null,this.now()+(extra.delay??0),this.now(),org,id,lease]),
      this.event(org,id,attempt,phase,operation,await photoDigest({org,id,attempt,operation}),reason)]);
  }
  async cancel(org:string,id:string):Promise<PhotoDispatchStatus> {
    await this.owner(org);await this.photo.job(org,id);await this.checkSchema();
    const e=await this.read(org,id);
    if(!e){await this.photo.cancel(org,id);return this.status(org,id);}
    if(!terminal(e.state))await this.db.batch([this.sql(`UPDATE photo_executions SET cancel_requested=1,updated_at=?
      WHERE organization_id=? AND job_id=? AND state NOT IN ('published','failed','blocked','canceled') AND cancel_requested=0 AND ${this.gate()}`,
      [this.now(),org,id,org,this.identity.subject]),this.event(org,id,crypto.randomUUID(),'cancel','cancel',await photoDigest({org,id}),'requested')]);
    return this.status(org,id);
  }
  async step(org:string,id:string):Promise<PhotoDispatchStatus> {
    await this.owner(org);await this.photo.job(org,id);await this.checkSchema();
    let e=await this.read(org,id);if(e&&e.mode!==this.provider.mode)throw new HttpError(409,'Dispatch mode mismatch');
    if(e&&(terminal(e.state)||e.next_at>this.now()||(e.lease_until??0)>this.now()))return this.status(org,id);
    const lease=crypto.randomUUID();
    if(!e) {
      const p=await this.photo.dispatchProof(org,id),f=this.eligible(org,id,p);
      await this.db.batch([this.sql(`INSERT INTO photo_executions(organization_id,job_id,mode,state,lease_token,lease_until,next_at,updated_at)
        SELECT ?,?,?,'claimed',?,?,?,? WHERE ${f.q} AND EXISTS(SELECT 1 FROM photo_jobs WHERE organization_id=? AND id=? AND attempts=0 AND lease_token IS NULL)
        ON CONFLICT DO NOTHING`,[org,id,this.provider.mode,lease,this.now()+30_000,this.now(),this.now(),...f.a,org,id]),
        this.event(org,id,lease,'claim','claim',p.digest,'claimed'),
        this.sql(`UPDATE photo_jobs SET lease_token=?,lease_until=?,attempts=attempts+1 WHERE organization_id=? AND id=?
          AND EXISTS(SELECT 1 FROM photo_executions WHERE organization_id=? AND job_id=? AND lease_token=?)`,[lease,this.now()+30_000,org,id,org,id,lease])]);
    } else {
      await this.db.batch([this.sql(`UPDATE photo_executions SET lease_token=?,lease_until=?,updated_at=? WHERE organization_id=? AND job_id=?
        AND (lease_until IS NULL OR lease_until<=?) AND next_at<=? AND state NOT IN ('published','failed','blocked','canceled') AND ${this.gate()}`,
        [lease,this.now()+30_000,this.now(),org,id,this.now(),this.now(),org,this.identity.subject]),
        this.event(org,id,lease,'claim','claim',await photoDigest({org,id}),'reclaimed')]);
    }
    e=await this.read(org,id);if(!e||e.lease_token!==lease)return this.status(org,id);
    if(e.state==='creating'||e.state==='publishing') {
      await this.finish(org,id,lease,e.state==='creating'?'create_unknown':'publish_unknown','interrupted_intent');return this.status(org,id);
    }
    if(e.state==='create_unknown'){await this.finish(org,id,lease,'create_unknown','operator_review',undefined,'recover','recovery',{delay:86_400_000});return this.status(org,id);}
    let proof:Awaited<ReturnType<PhotoPublishingStore['dispatchProof']>>;
    try{proof=await this.photo.dispatchProof(org,id);}catch{
      await this.finish(org,id,lease,uncertain(e.state)?e.state:'blocked','authorization_or_media');return this.status(org,id);
    }
    if(e.cancel_requested) {
      await this.finish(org,id,lease,uncertain(e.state)?e.state:'canceled','cancellation_requested',undefined,'recover','recovery',{delay:60_000});return this.status(org,id);
    }
    if(e.reads>=(proof.manifest.kind==='CAROUSEL'?64:20)){await this.finish(org,id,lease,uncertain(e.state)?e.state:'blocked','read_budget',undefined,'recover','recovery',{delay:86_400_000});return this.status(org,id);}
    if(proof.manifest.kind==='REEL'&&(this.provider.mode!=='mock'||!this.provider.reel)){
      await this.finish(org,id,lease,'blocked','reel_mock_only');return this.status(org,id);
    }
    if(proof.manifest.kind==='CAROUSEL'){
      if(this.provider.mode!=='mock'||!this.provider.carousel){await this.finish(org,id,lease,'blocked','carousel_mock_only');return this.status(org,id);}
      const child=await this.sql("SELECT ordinal,container_id,state FROM carousel_children WHERE organization_id=? AND job_id=? AND state<>'finished' ORDER BY ordinal LIMIT 1",[org,id])
        .first<{ordinal:number;container_id:string|null;state:string}>();
      if(child){await this.carouselChild(org,id,lease,e,proof,child);return this.status(org,id);}
    }
    // One provider operation per durable intent. Reads are also bounded and recorded.
    let op:'quota'|'create'|'container'|'publish'|'verify';
    if(e.state==='claimed')op='quota';
    else if(e.state==='processing'||e.state==='publish_unknown'||e.state==='published_reference_pending')op=e.media_id?'verify':'container';
    else return this.status(org,id);
    // Quota is read immediately before each mutation, never treated as a provider reservation.
    if(op==='quota'||op==='container'&&e.reason==='ready_to_publish') {
      const q=await this.call(org,id,lease,proof,'quota',()=>this.provider.quota({...proof.context,dispatchLease:lease}));
      if(!q)return this.status(org,id);
      if(q.kind!=='success'||q.value.usage>=q.value.total) {
        await this.finish(org,id,lease,e.state,q.kind==='success'?'provider_quota':q.kind==='rejected'?q.reason:'quota_unknown',undefined,'recover','recovery',{delay:q.kind==='rejected'?q.retryAfter:60_000});return this.status(org,id);
      }
      op=e.state==='claimed'?'create':'publish';
      try{proof=await this.photo.dispatchProof(org,id);}catch{await this.finish(org,id,lease,'blocked','authorization_or_media');return this.status(org,id);}
    }
    if(op==='create') {
      let imageUrl='https://media.invalid/photo/'+id;
      if(this.mediaDelivery&&proof.manifest.kind==='PHOTO') {
        try {imageUrl=await this.mediaDelivery.issue(this.identity,org,id,lease);}
        catch {await this.finish(org,id,lease,'blocked','media_delivery_unavailable');return this.status(org,id);}
        // Issuance may await storage/validation. Repeat the exact authorization proof before create intent.
        try {proof=await this.photo.dispatchProof(org,id);}
        catch {await this.finish(org,id,lease,'blocked','authorization_or_media');return this.status(org,id);}
      }
      const children=proof.manifest.kind==='CAROUSEL'?(await this.sql('SELECT container_id FROM carousel_children WHERE organization_id=? AND job_id=? ORDER BY ordinal',[org,id]).all<{container_id:string}>()).results.map(c=>c.container_id):[];
      const r=await this.call(org,id,lease,proof,op,()=>proof.manifest.kind==='REEL'?
        this.provider.reel!.create({...proof.context,dispatchLease:lease},{assetId:proof.manifest.assetId,assetHash:proof.manifest.assetSha256,caption:proof.manifest.caption,mediaType:'REELS',shareToFeed:false}):proof.manifest.kind==='CAROUSEL'?
        this.provider.carousel!.createParent({...proof.context,dispatchLease:lease},{children,caption:proof.manifest.caption}):
        this.provider.createPhoto({...proof.context,dispatchLease:lease},{caption:proof.manifest.caption,imageUrl}));
      if(r)await this.finish(org,id,lease,r.kind==='success'?'processing':r.kind==='unknown'?'create_unknown':'failed',r.kind==='success'?'container_created':r.kind==='unknown'?'create_unknown':r.reason,undefined,'recover','recovery',r.kind==='success'?{container:r.value.containerId,delay:60_000}:{});
    }else if(op==='publish') {
      if(!e.container_id)throw new Error('Container unavailable');
      const r=await this.call(org,id,lease,proof,op,()=>this.provider.publish({...proof.context,dispatchLease:lease},e.container_id!));
      if(r)await this.finish(org,id,lease,r.kind==='success'?'published_reference_pending':r.kind==='unknown'?'publish_unknown':'failed',r.kind==='success'?'verify_pending':r.kind==='unknown'?'publish_unknown':r.reason,undefined,'recover','recovery',r.kind==='success'?{media:r.value.mediaId}:{});
    }else if(op==='container') {
      if(!e.container_id)throw new Error('Container unavailable');
      const r=await this.call(org,id,lease,proof,op,()=>this.provider.container({...proof.context,dispatchLease:lease},e.container_id!));
      if(r) {
        const status=r.kind==='success'?r.value.status:null;
        const state:State=status==='PUBLISHED'?'published_reference_pending':uncertain(e.state)?e.state:status==='ERROR'||status==='EXPIRED'?'failed':'processing';
        await this.finish(org,id,lease,state,status==='FINISHED'&&!uncertain(e.state)?'ready_to_publish':status??(r.kind==='rejected'?r.reason:'read_unknown'),undefined,'recover','recovery',{delay:status==='FINISHED'?0:r.kind==='rejected'?r.retryAfter:60_000});
      }
    }else if(op==='verify') {
      const r=await this.call(org,id,lease,proof,op,()=>proof.manifest.kind==='REEL'?this.provider.reel!.verify({...proof.context,dispatchLease:lease},e.media_id!):proof.manifest.kind==='CAROUSEL'?this.provider.carousel!.verify({...proof.context,dispatchLease:lease},e.media_id!):this.provider.verifyMedia({...proof.context,dispatchLease:lease},e.media_id!));
      if(r)await this.finish(org,id,lease,r.kind==='success'&&r.value.mediaId===e.media_id&&r.value.accountId===proof.context.accountId?'published':'published_reference_pending',r.kind==='success'?'verified':'verification_pending',undefined,'recover','recovery',{delay:r.kind==='rejected'?r.retryAfter:60_000});
    }
    return this.status(org,id);
  }
  private async carouselChild(org:string,id:string,lease:string,e:Execution,p:Awaited<ReturnType<PhotoPublishingStore['dispatchProof']>>,child:{ordinal:number;container_id:string|null;state:string}) {
    const item=p.manifest.items?.[child.ordinal];
    if(!item){await this.finish(org,id,lease,'blocked','carousel_manifest');return;}
    if(child.state==='pending'){
      const quota=await this.call(org,id,lease,p,'quota',()=>this.provider.quota(p.context));
      if(!quota)return;
      if(quota.kind!=='success'||quota.value.usage>=quota.value.total){await this.finish(org,id,lease,e.state,'provider_quota',undefined,'recover','recovery',{delay:quota.kind==='rejected'?quota.retryAfter:60000});return;}
      try{p=await this.photo.dispatchProof(org,id);}catch{await this.finish(org,id,lease,'blocked','authorization_or_media');return;}
      const result=await this.call(org,id,lease,p,'create',()=>this.provider.carousel!.createChild(p.context,{assetId:item.assetId,assetHash:item.assetSha256,ordinal:child.ordinal}));
      if(result)await this.finish(org,id,lease,result.kind==='success'?'processing':result.kind==='unknown'?'create_unknown':'failed',result.kind==='success'?'child_created':result.kind==='unknown'?'create_unknown':result.reason,undefined,'recover','recovery',
        result.kind==='success'?{container:result.value.containerId,delay:60000,child:{ordinal:child.ordinal,container:result.value.containerId,state:'processing'}}:{});
    }else{
      if(!child.container_id){await this.finish(org,id,lease,'create_unknown','child_reference_missing');return;}
      const result=await this.call(org,id,lease,p,'container',()=>this.provider.container(p.context,child.container_id!));
      if(!result)return;
      if(result.kind==='success'&&result.value.status==='FINISHED')await this.finish(org,id,lease,'claimed','child_finished',undefined,'recover','recovery',
        {child:{ordinal:child.ordinal,container:child.container_id,state:'finished'}});
      else await this.finish(org,id,lease,result.kind==='success'&&['ERROR','EXPIRED'].includes(result.value.status)?'failed':result.kind==='success'&&result.value.status==='PUBLISHED'?'create_unknown':'processing',
        result.kind==='success'?result.value.status:'child_pending',undefined,'recover','recovery',{delay:result.kind==='rejected'?result.retryAfter:60000});
    }
  }
  private async call<T>(org:string,id:string,lease:string,p:Awaited<ReturnType<PhotoPublishingStore['dispatchProof']>>,op:string,action:()=>Promise<PhotoOutcome<T>>):Promise<PhotoOutcome<T>|null> {
    const f=this.eligible(org,id,p),attempt=crypto.randomUUID(),fingerprint=await photoDigest({digest:p.digest,op});
    const result=await this.db.batch([this.sql(`UPDATE photo_executions SET state=CASE WHEN ?='create' THEN 'creating' WHEN ?='publish' THEN 'publishing' ELSE state END,
      reads=reads+1,updated_at=? WHERE organization_id=? AND job_id=? AND lease_token=? AND lease_until>? AND cancel_requested=0 AND reads<? AND ${f.q} RETURNING job_id`,
      [op,op,this.now(),org,id,lease,this.now(),p.manifest.kind==='CAROUSEL'?64:20,...f.a]),this.event(org,id,attempt,'intent',op,fingerprint,'pending')]);
    if(!result[0]?.results.length)return null;
    let outcome:PhotoOutcome<T>;try{outcome=await action();}catch{outcome={kind:'unknown',reason:'transport'};}
    // Result journal and provider identifiers must commit together before the next operation.
    const value=outcome.kind==='success'?outcome.value as Record<string,unknown>:{};
    await this.db.batch([this.sql(`UPDATE photo_executions SET container_id=COALESCE(?,container_id),media_id=COALESCE(?,media_id),updated_at=?
      WHERE organization_id=? AND job_id=? AND lease_token=?`,[typeof value.containerId==='string'?value.containerId:null,typeof value.mediaId==='string'?value.mediaId:null,this.now(),org,id,lease]),
      this.event(org,id,attempt,'result',op,fingerprint,outcome.kind)]);
    return outcome;
  }
}

/** Existing synthetic Studio entry point cannot select the Meta transport. */
export class MockPhotoDispatcher extends PhotoDispatcher {
  constructor(input:ConstructorParameters<typeof PhotoDispatcher>[0]) {
    if(input.mode!=='mock'||input.provider.mode!=='mock')throw new Error('Live publishing disabled');
    super(input);
  }
}
