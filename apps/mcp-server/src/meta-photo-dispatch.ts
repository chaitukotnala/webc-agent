import type {D1Database} from '@cloudflare/workers-types';
import type {Identity} from '@aiwebc/identity';
import {PhotoPublishingStore} from '@aiwebc/data';
import {MetaInstagramPhotoAdapter} from '@aiwebc/integrations';
import {PhotoDispatcher} from './photo-dispatcher.ts';
import type {MediaDeliveryService} from './media-delivery.ts';
import {loadMediaDelivery,type MediaDeliveryEnv} from './media-delivery-config.ts';
import {trustedJpegVerifier} from './trusted-media.ts';
import {stagingConfig} from './staging.ts';

export const META_PHOTO_ENDPOINT='https://graph.instagram.com/v25.0/';
interface DispatchInput {
  db:D1Database;identity:Identity;photo:PhotoPublishingStore;mediaDelivery:MediaDeliveryService;
  organizationId:string;jobId:string;now?:()=>number;
}
/** Only injected, in-process responses are wired in D3. No global fetch fallback, route or scheduler. */
export function createSimulatedMetaPhotoDispatcher(input:DispatchInput,transport:{kind:'simulated';fetch:typeof fetch}):PhotoDispatcher {
  if(transport.kind!=='simulated')throw new Error('Photo transport unavailable');
  const {db,identity,photo,mediaDelivery,organizationId:org,jobId:job}=input,now=input.now??Date.now;
  const provider=new MetaInstagramPhotoAdapter({kind:'meta',fetch:transport.fetch,async authorize(context,path,params){
    try {
      let proof=await photo.dispatchProof(org,job);
      if(proof.manifest.kind!=='PHOTO')return false;
      if(params.image_url&&!await mediaDelivery.authorizesPhotoUrl(identity,org,job,params.image_url,proof.digest))return false;
      // Capability verification awaited crypto/D1; repeat authorization before the final SQL fence.
      proof=await photo.dispatchProof(org,job);
      if(context.accountId!==proof.context.accountId||context.accessToken!==proof.context.accessToken||!context.dispatchLease)return false;
      const f=proof.fence;
      const e=await db.prepare(`SELECT state,container_id,media_id FROM photo_executions WHERE organization_id=? AND job_id=?
        AND mode='meta' AND lease_token=? AND lease_until>? AND cancel_requested=0 AND reads<=20
        AND ${f.query} AND EXISTS(SELECT 1 FROM photo_jobs j JOIN photo_approvals a ON a.organization_id=j.organization_id AND a.id=j.approval_id
          WHERE j.organization_id=? AND j.id=? AND j.actor_id=? AND j.state IN ('queued','scheduled') AND j.completed_at IS NULL
          AND j.due_at<=? AND j.expires_at>? AND a.state='consumed' AND a.expires_at>? AND a.digest=?
          AND a.live_connection_id=a.connection_id AND a.live_grant_id=a.connection_id
          AND NOT EXISTS(SELECT 1 FROM photo_job_invalidations i WHERE i.organization_id=j.organization_id AND i.job_id=j.id)
          AND EXISTS(SELECT 1 FROM media_references r WHERE r.organization_id=j.organization_id AND r.asset_id=j.asset_id AND r.reference_type='job' AND r.reference_id=j.id)
          AND EXISTS(SELECT 1 FROM photo_budget_reservations b WHERE b.organization_id=j.organization_id AND b.job_id=j.id AND b.state='held'))`)
        .bind(org,job,context.dispatchLease,now(),...f.args,org,job,identity.subject,now(),now(),now(),proof.digest)
        .first<{state:string;container_id:string|null;media_id:string|null}>();
      if(!e)return false;
      const account=proof.context.accountId;
      if(path===account+'/content_publishing_limit')return ['claimed','processing'].includes(e.state)&&params.fields==='config,quota_usage';
      if(path===account+'/media')return e.state==='creating'&&!!params.image_url&&params.caption===proof.manifest.caption;
      if(path===account+'/media_publish')return e.state==='publishing'&&!!e.container_id&&params.creation_id===e.container_id;
      if(path===e.container_id)return ['processing','publish_unknown','published_reference_pending'].includes(e.state)&&params.fields==='status_code';
      if(path===e.media_id)return e.state==='published_reference_pending'&&params.fields==='id,owner,media_type';
      return false;
    }catch{return false;}
  }});
  return new PhotoDispatcher({...input,mode:'meta',provider});
}

export interface RealPhotoEnv extends MediaDeliveryEnv {INSTAGRAM_PHOTO_API_BASE?:string;LOCAL_STUDIO_MOCK?:string}
/** Server-only D4 activation boundary. No environment flag can manufacture outstanding release acceptance. */
export async function realPhotoReadiness(env:RealPhotoEnv,url:URL):Promise<{enabled:false;reason:string}> {
  try {
    if(env.INSTAGRAM_PUBLISHING_ENABLED!=='true')return {enabled:false,reason:'disabled'};
    if(env.APP_ENV!=='staging'||env.ALLOW_TEST_IDENTITY==='true'||env.LOCAL_STUDIO_MOCK==='true')return {enabled:false,reason:'environment'};
    const staging=stagingConfig(env);
    if(!staging||staging.origin!==url.origin||env.INSTAGRAM_PHOTO_API_BASE!==META_PHOTO_ENDPOINT)return {enabled:false,reason:'configuration'};
    if(!env.INSTAGRAM_CREDENTIAL_KEY||!env.INSTAGRAM_CREDENTIAL_KEY_ID||!env.MEDIA_EGRESS_KEYS||!env.MEDIA_EGRESS_ACTIVE_KID)return {enabled:false,reason:'secrets'};
    if(!trustedJpegVerifier||trustedJpegVerifier.assurance!=='trusted'||!await loadMediaDelivery(env,url))return {enabled:false,reason:'trusted_media'};
    // Deliberately not configurable: independent H031 security and live OAuth acceptance are outstanding.
    // A future reviewed activation change must also compose per-job proof checks above, never a basic token.
    return {enabled:false,reason:'independent_acceptance_pending'};
  }catch{return {enabled:false,reason:'configuration'};}
}
