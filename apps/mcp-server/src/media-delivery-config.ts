import type {D1Database,R2Bucket} from '@cloudflare/workers-types';
import {CredentialCipher} from '@aiwebc/security';
import {R2MediaStorageAdapter} from '@aiwebc/data';
import {MediaCapabilitySigner,type MediaSigningKey} from '../../../packages/security/src/media-capability.ts';
import {MediaDeliveryService} from './media-delivery.ts';
import {trustedJpegVerifier,type TrustedJpegVerifier} from './trusted-media.ts';
import {stagingConfig,type StagingEnv} from './staging.ts';
import type {MediaVerificationService} from './media-verification.ts';

export interface MediaDeliveryEnv extends StagingEnv {
  DB?:D1Database;MEDIA_BUCKET?:R2Bucket;MEDIA_STORAGE_MODE?:string;
  INSTAGRAM_MEDIA_EGRESS_ENABLED?:string;INSTAGRAM_PUBLISHING_ENABLED?:string;
  MEDIA_EGRESS_TTL_SECONDS?:string;MEDIA_EGRESS_ACTIVE_KID?:string;
  /** Secret JSON array of {kid,key (base64 32 bytes),verifyUntil? (Unix seconds)}. */
  MEDIA_EGRESS_KEYS?:string;
  INSTAGRAM_CREDENTIAL_KEY?:string;INSTAGRAM_CREDENTIAL_KEY_ID?:string;
}
function keyBytes(value:unknown):Uint8Array {
  if(typeof value!=='string'||!/^[A-Za-z0-9+/]{43}=$/.test(value))throw new Error();
  return Uint8Array.from(atob(value),c=>c.charCodeAt(0));
}
/** No credential or signing-key fallback. Verifier injection is server composition, never an environment string. */
export async function loadMediaDelivery(env:MediaDeliveryEnv,url:URL,verifier:TrustedJpegVerifier|null=trustedJpegVerifier,verification?:MediaVerificationService):Promise<MediaDeliveryService|null> {
  try {
    if(env.INSTAGRAM_MEDIA_EGRESS_ENABLED!=='true'||!env.DB||!env.MEDIA_BUCKET||env.MEDIA_STORAGE_MODE!=='r2'||(!verifier&&!verification))return null;
    const staging=stagingConfig(env);
    const local=['local','test'].includes(env.APP_ENV??'')&&['http://127.0.0.1:8788','http://localhost:8788'].includes(url.origin);
    if(!local&&env.INSTAGRAM_PUBLISHING_ENABLED!=='true')return null;
    if(!staging&&!local||staging&&staging.origin!==url.origin||!local&&!verification&&verifier?.assurance!=='trusted')return null;
    const serialized=env.MEDIA_EGRESS_KEYS;
    if(!serialized||serialized.length>2048||!env.MEDIA_EGRESS_ACTIVE_KID)return null;
    const values:unknown=JSON.parse(serialized);
    if(!Array.isArray(values)||values.length<1||values.length>3)return null;
    const keys:MediaSigningKey[]=values.map((v:unknown)=>{
      if(!v||typeof v!=='object')throw new Error();
      const entry=v as Record<string,unknown>;
      if(Object.keys(entry).some(k=>!['kid','key','verifyUntil'].includes(k))||typeof entry.kid!=='string'||
        entry.verifyUntil!==undefined&&typeof entry.verifyUntil!=='number')throw new Error();
      return {kid:entry.kid,key:keyBytes(entry.key),...(entry.verifyUntil===undefined?{}:{verifyUntil:entry.verifyUntil as number})};
    });
    const ttl=env.MEDIA_EGRESS_TTL_SECONDS??'900';if(!/^\d{3,4}$/.test(ttl))return null;
    const signer=await MediaCapabilitySigner.create(keys,env.MEDIA_EGRESS_ACTIVE_KID);
    const cipher=await CredentialCipher.create(keyBytes(env.INSTAGRAM_CREDENTIAL_KEY),env.INSTAGRAM_CREDENTIAL_KEY_ID??'');
    return new MediaDeliveryService({db:env.DB,storage:new R2MediaStorageAdapter(env.MEDIA_BUCKET),cipher,signer,verifier,
      origin:staging?.origin??url.origin,enabled:()=>env.INSTAGRAM_MEDIA_EGRESS_ENABLED==='true',ttlSeconds:Number(ttl),
      ...(verification?{verification,publishingEnabled:()=>env.INSTAGRAM_PUBLISHING_ENABLED==='true'}:{}),
      ...(local?{synthetic:true}:{}),...(staging?{allowedActors:staging.allowedUsers}:{})});
  } catch {return null;}
}
