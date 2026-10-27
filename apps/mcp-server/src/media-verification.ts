import type {D1Database} from '@cloudflare/workers-types';
import {HttpError,type Identity} from '@aiwebc/identity';
import {MediaStore,Store,type MediaAssetRecord} from '@aiwebc/data';
import {computeMediaHash,validateInstagramDerivative} from '@aiwebc/security';
import {assertPrivateJpegEnvelope} from './jpeg-privacy-envelope.ts';

export const MEDIA_POLICIES={jpeg:'jpeg-srgb-private-v1',video:'mp4-private-v1'} as const;
export interface VerificationReceipt {
 sourceHash:string;outputHash:string;metadataHash:string;policy:string;providerVersion:string;
 checks:{decoded:boolean;privacy:boolean;resources:boolean;orientation:boolean;color:boolean;container:boolean;codecs:boolean;sync:boolean};
}
/** Server composition chooses identity and assurance. Provider JSON cannot promote either. */
export interface MediaVerificationProvider {
 readonly id:string;readonly version:string;readonly assurance:'trusted'|'synthetic'|'unaccepted';
 inspect(bytes:Uint8Array,input:{requestId:string;sourceHash:string;metadataHash:string;policy:string;mime:string},signal:AbortSignal):Promise<VerificationReceipt>;
}
export interface VerificationRecord {id:string;source_hash:string;metadata_hash:string;policy:string;provider:string;assurance:string;state:string;attempts:number;lease_until:number;next_at:number;expires_at:number|null;output_hash:string|null;reason:string}
const denied=()=>new HttpError(503,'Media verification unavailable');
export const mediaEvidenceHash=(a:MediaAssetRecord)=>computeMediaHash(new TextEncoder().encode(JSON.stringify({mime:a.mime_type,bytes:a.byte_size,width:a.width,height:a.height,video:a.video??null})));
export class MediaVerificationService {
 private readonly options:{db:D1Database;media:(identity:Identity)=>MediaStore;providers:Readonly<Partial<Record<'image/jpeg'|'video/mp4',MediaVerificationProvider>>>;synthetic?:boolean;now?:()=>number};
 constructor(options:MediaVerificationService['options']){this.options=options;}
 private now(){return (this.options.now??Date.now)();}
 private sql(q:string,args:unknown[]=[]){return this.options.db.prepare(q).bind(...args);}
 private policy(a:MediaAssetRecord){return a.mime_type==='image/jpeg'?MEDIA_POLICIES.jpeg:MEDIA_POLICIES.video;}
 private provider(a:MediaAssetRecord){const p=this.options.providers[a.mime_type];
   if(p&&(!/^[a-zA-Z0-9_-]{1,48}$/.test(p.id)||!/^[a-zA-Z0-9_.-]{1,48}$/.test(p.version)))throw denied();return p;}
 private gate(){return `EXISTS(SELECT 1 FROM organization_memberships m JOIN users u ON u.id=m.user_id JOIN organizations o ON o.id=m.organization_id
  WHERE m.organization_id=? AND m.user_id=? AND m.role='owner' AND m.status='active' AND u.status='active' AND o.status='active')`;}
 async ready(){try{return !!await this.sql('SELECT version FROM media_hardening_schema WHERE version=1').first();}catch{return false;}}
 async run(identity:Identity,org:string,id:string):Promise<VerificationRecord>{
  if(identity.execution)throw denied();await new Store(this.options.db,identity).principal(org,'manage');if(!await this.ready())throw denied();
  const media=this.options.media(identity),{asset,bytes}=await media.readAssetBytes(org,id),provider=this.provider(asset),policy=this.policy(asset);
  const providerId=provider?provider.id+'@'+provider.version:'unavailable',assurance=provider?.assurance==='trusted'?'trusted':provider?.assurance==='synthetic'&&this.options.synthetic?'synthetic':'none';
  const metadata=await mediaEvidenceHash(asset),now=this.now(),key=crypto.randomUUID(),args=[org,id,policy,providerId];
  await this.sql(`INSERT INTO media_verifications(organization_id,asset_id,id,source_hash,metadata_hash,policy,provider,assurance,state,created_at,updated_at,reason)
   SELECT ?,?,?,?,?,?,?,?, ?,?,?,? WHERE ${this.gate()}
   AND NOT EXISTS(SELECT 1 FROM media_verifications WHERE organization_id=? AND asset_id=? AND policy=? AND provider=? AND (state<>'verified' OR expires_at>?))`,[org,id,key,asset.sha256_hash,metadata,policy,providerId,assurance,assurance==='none'?'blocked':'pending',now,now,assurance==='none'?'trusted_provider_unavailable':'',org,identity.subject,...args,now]).run();
  const get=async()=>{const row=await this.sql(`SELECT * FROM media_verifications WHERE organization_id=? AND asset_id=? AND policy=? AND provider=? AND ${this.gate()} ORDER BY created_at DESC,id DESC LIMIT 1`,[...args,org,identity.subject]).first<VerificationRecord>();if(!row)throw denied();return row;};
  let row=await get();if(row.source_hash!==asset.sha256_hash||row.metadata_hash!==metadata)throw denied();
  if(['verified','rejected','blocked'].includes(row.state))return row;
  const lease=crypto.randomUUID();const claim=await this.sql(`UPDATE media_verifications SET state='verifying',attempts=attempts+1,lease=?,lease_until=?,updated_at=?
   WHERE organization_id=? AND asset_id=? AND policy=? AND provider=? AND id=? AND state IN ('pending','verifying') AND attempts<3 AND lease_until<=? AND next_at<=? AND ${this.gate()}`,
   [lease,now+30000,now,...args,row.id,now,now,org,identity.subject]).run();
  if(!claim.meta.changes)return get();
  const controller=new AbortController();let timer:ReturnType<typeof setTimeout>|undefined;
  let state='pending',reason='provider_unavailable';
  try{
   const receipt=await Promise.race([provider!.inspect(bytes.slice(),{requestId:row.id,sourceHash:asset.sha256_hash,metadataHash:metadata,policy,mime:asset.mime_type},controller.signal),
    new Promise<never>((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(denied());},10000);})]);
   const checks=receipt.checks;
   const common=checks?.decoded===true&&checks.privacy===true&&checks.resources===true&&checks.container===true;
   const complete=common&&(asset.mime_type==='image/jpeg'?checks.orientation===true&&checks.color===true:checks.codecs===true&&checks.sync===true);
   if(receipt.sourceHash!==asset.sha256_hash||receipt.outputHash!==asset.sha256_hash||receipt.metadataHash!==metadata||receipt.policy!==policy||receipt.providerVersion!==provider!.version||!complete){state='rejected';reason='evidence_rejected';}
   else { // Re-read exact private object after processing, then fence the D1 commit.
    const fresh=await media.readAssetBytes(org,id);
    if(fresh.asset.sha256_hash!==asset.sha256_hash||await computeMediaHash(fresh.bytes)!==receipt.outputHash||await mediaEvidenceHash(fresh.asset)!==metadata)throw denied();
    if(asset.mime_type==='image/jpeg'){const parsed=validateInstagramDerivative(fresh.bytes);if(parsed.width!==asset.width||parsed.height!==asset.height||parsed.hasExif)throw denied();assertPrivateJpegEnvelope(fresh.bytes);}
    state='verified';reason='exact_bytes_verified';
   }
  }catch{/* Errors and provider bodies are deliberately not persisted. */}finally{clearTimeout(timer);controller.abort();}
  row=await get();if(state==='pending'&&row.attempts>=3){state='blocked';reason='retry_exhausted';}
  const at=this.now();await this.options.db.batch([
   this.sql(`UPDATE media_verifications SET state=?,reason=?,lease=NULL,lease_until=0,next_at=?,output_hash=?,verified_at=?,expires_at=?,updated_at=?
    WHERE organization_id=? AND asset_id=? AND policy=? AND provider=? AND id=? AND state='verifying' AND lease=? AND lease_until>? AND ${this.gate()}
    AND EXISTS(SELECT 1 FROM media_assets a JOIN media_object_operations op ON op.organization_id=a.organization_id AND op.asset_id=a.id
      WHERE a.organization_id=? AND a.id=? AND a.sha256_hash=? AND a.status='ready' AND op.state='ready')`,
    [state,reason,at+Math.min(300000,30000*2**row.attempts),state==='verified'?asset.sha256_hash:null,state==='verified'?at:null,state==='verified'?at+86400000:null,at,...args,row.id,lease,at,org,identity.subject,org,id,asset.sha256_hash]),
   this.sql(`INSERT INTO media_verification_events SELECT ?,?,?,?,?,?,? WHERE changes()=1`,[crypto.randomUUID(),org,row.id,identity.subject,state,reason,at])]);
  return get();
 }
 /** Evidence lookup is internal, after caller's authorization and verified R2 read. */
 async attestation(asset:MediaAssetRecord,allowSynthetic=false):Promise<VerificationRecord|null>{
  if(!await this.ready())return null;const p=this.provider(asset);if(!p||p.assurance==='unaccepted')return null;
  const a=await this.sql(`SELECT * FROM media_verifications WHERE organization_id=? AND asset_id=? AND policy=? AND provider=?
    AND state='verified' AND source_hash=? AND output_hash=? AND metadata_hash=? AND expires_at>?`,
    [asset.organization_id,asset.id,this.policy(asset),p.id+'@'+p.version,asset.sha256_hash,asset.sha256_hash,await mediaEvidenceHash(asset),this.now()]).first<VerificationRecord>();
  return a&&(a.assurance==='trusted'&&p.assurance==='trusted'||a.assurance==='synthetic'&&p.assurance==='synthetic'&&this.options.synthetic&&allowSynthetic)?a:null;
 }
}

/** Deliberately no default provider or environment-to-trust promotion. */
export const acceptedMediaProviders:Readonly<Partial<Record<'image/jpeg'|'video/mp4',MediaVerificationProvider>>>=Object.freeze({});
