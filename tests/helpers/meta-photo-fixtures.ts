import {CredentialCipher,hashInstagramUserId,INSTAGRAM_PUBLISHING_CIPHER_PURPOSE,computeMediaHash} from '@aiwebc/security';
import {MediaStore,R2MediaStorageAdapter,PhotoPublishingStore} from '@aiwebc/data';
import {MediaCapabilitySigner} from '../../packages/security/src/media-capability.ts';
import {MediaDeliveryService} from '../../apps/mcp-server/src/media-delivery.ts';
import type {TrustedJpegVerifier} from '../../apps/mcp-server/src/trusted-media.ts';
import type {Env} from '../../apps/mcp-server/src/index.ts';
import {fixture,structuralJpeg} from './media-fixtures.ts';
const origin='http://127.0.0.1:8788';
const secret=()=>crypto.getRandomValues(new Uint8Array(32));
const b64=(bytes:Uint8Array)=>Buffer.from(bytes).toString('base64');
export async function metaFixture(through='9999',bytes:Uint8Array=structuralJpeg()) {
  const c=await fixture(through);
  try {
    c.advance(Date.now()-c.clock());
    const credentialKey=secret(),signingKey=secret(),cipher=await CredentialCipher.create(credentialKey,'delivery-test');
    const signer=await MediaCapabilitySigner.create([{kid:'one',key:signingKey}],'one');
    const connection=crypto.randomUUID(),basic=await cipher.seal(c.org,connection,'synthetic-basic');
    await c.db.prepare(`INSERT INTO instagram_credentials(organization_id,id,actor_id,ciphertext,expires_at,scope,consent,provider_user_hash,connected_at)
      VALUES(?,?,?,?,?,'instagram_business_basic','profile-v1',?,?)`).bind(c.org,connection,c.owner.subject,basic,c.clock()+86400000,await hashInstagramUserId('1111'),c.clock()).run();
    await c.db.prepare(`INSERT INTO instagram_publishing_grants(organization_id,connection_id,actor_id,state,granted_scopes,account_type,
      publishing_account_id,app_scoped_user_id,connection_generation,ciphertext,expires_at,issued_at,verified_at,created_at,updated_at)
      VALUES(?,?,?,'verified',?,'BUSINESS','2222','1111',1,?,?,1,1,1,1)`).bind(c.org,connection,c.owner.subject,
      JSON.stringify(['instagram_business_basic','instagram_business_content_publish']),await cipher.seal(c.org,connection,'synthetic-publish',INSTAGRAM_PUBLISHING_CIPHER_PURPOSE),c.clock()+86400000).run();
    const storage=new R2MediaStorageAdapter(c.bucket),media=new MediaStore(c.db,c.owner,storage,c.clock);
    const intent=await media.createIntent(c.org),asset=await media.finalizeUpload(c.org,intent.id,'synthetic.jpg',bytes);
    const draft=await c.base.createDraft(c.org,{title:'Delivery fixture',body:'Synthetic caption'});
    const photo=new PhotoPublishingStore(c.db,c.owner,media,cipher,c.clock);
    const input={draftId:draft.id,connectionId:connection,assetId:asset.id,scheduledUtc:null,timeZone:'UTC'};
    const preview=await photo.preview(c.org,input),approval=await photo.approve(c.org,input,preview.digest,'photo-publish-v1');
    const job=await photo.enqueue(c.org,approval.id,'delivery-request-1',preview.digest);
    const fault={enabled:true,onVerify:undefined as undefined|(()=>Promise<void>)};
    // Explicit test double, not a decoder or sRGB evidence. Production composition cannot select it from env.
    const verifier:TrustedJpegVerifier={id:'synthetic-fixture-v1',assurance:'synthetic',async verify(value){
      await fault.onVerify?.();return await computeMediaHash(value)===asset.sha256_hash;
    }};
    const options={db:c.db,storage,cipher,signer,verifier,origin,enabled:()=>fault.enabled,now:c.clock,synthetic:true};
    const service=new MediaDeliveryService(options),lease=crypto.randomUUID();
    const claim=()=>c.db.batch([c.db.prepare(`INSERT INTO photo_executions(organization_id,job_id,state,lease_token,lease_until,next_at,updated_at)
      VALUES(?,?,'claimed',?,?,?,?)`).bind(c.org,job.id,lease,c.clock()+30000,c.clock(),c.clock()),
      c.db.prepare('UPDATE photo_jobs SET lease_token=?,lease_until=?,attempts=1 WHERE organization_id=? AND id=?')
        .bind(lease,c.clock()+30000,c.org,job.id)]);
    const issue=async()=>{await claim();const url=await service.issue(c.owner,c.org,job.id,lease);
      await c.db.prepare("UPDATE photo_executions SET state='creating' WHERE organization_id=? AND job_id=?").bind(c.org,job.id).run();return url;};
    const env:Env={APP_ENV:'test',ALLOW_TEST_IDENTITY:'true',MEDIA_STORAGE_MODE:'r2',MEDIA_BUCKET:c.bucket,DB:c.db,
      INSTAGRAM_MEDIA_EGRESS_ENABLED:'true',MEDIA_EGRESS_ACTIVE_KID:'one',MEDIA_EGRESS_KEYS:JSON.stringify([{kid:'one',key:b64(signingKey)}]),
      INSTAGRAM_CREDENTIAL_KEY:b64(credentialKey),INSTAGRAM_CREDENTIAL_KEY_ID:'delivery-test'};
    return {...c,credentialKey,signingKey,cipher,signer,connection,basic,storage,media,asset,bytes,draft,photo,approval,job,
      verifier,options,service,lease,claim,issue,env,fault};
  } catch(error){await c.mf.dispose();throw error;}
}

