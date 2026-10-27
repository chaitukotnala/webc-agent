import {inspectPrivateMp4,type VideoMetadata} from './video-validation.ts';
import type { D1Database } from '@cloudflare/workers-types';
import { HttpError, type Identity } from '@aiwebc/identity';
import { validateJpeg, stripJpegMetadata, computeMediaHash, MediaValidationError, MAX_UPLOAD_BYTES } from '@aiwebc/security';
import { Store } from './index.ts';
import { sharedMediaStorage, MediaIntegrityError, type MediaStorageAdapter, type ObjectIdentity } from './media-storage.ts';
export { MemoryMediaStorageAdapter, sharedMediaStorage, type MediaStorageAdapter } from './media-storage.ts';

export interface MediaAssetRecord {
  id: string; organization_id: string; actor_id: string; filename: string; mime_type: 'image/jpeg'|'video/mp4'; video?:VideoMetadata;
  byte_size: number; width: number; height: number; aspect_ratio: number; sha256_hash: string;
  storage_key: string; status: 'quarantined' | 'ready' | 'deleted'; created_at: number;
  updated_at: number; deleted_at?: number | null;
}
export interface MediaUploadIntent {
  id: string; organization_id: string; actor_id: string; max_bytes: number;
  expected_mime: 'image/jpeg'|'video/mp4'; expires_at: number; consumed: number; created_at: number;
}
interface Operation {
  id: string; asset_id: string; intent_id: string | null; actor_id: string; storage_key: string;
  sha256_hash: string; byte_size: number; fingerprint: string;
  state: 'reserved' | 'writing' | 'uncertain' | 'ready' | 'missing' | 'corrupt' | 'delete_pending' | 'deleted';
  lease_token: string | null; lease_until: number; attempts: number; next_attempt_at: number;
  tombstoned_at: number | null; created_at: number;
}
export interface MediaLimits { assets: number; bytes: number; pendingPerActor: number; pendingPerOrg: number }
const defaults: MediaLimits = { assets: 50, bytes: 100_000_000, pendingPerActor: 5, pendingPerOrg: 10 };
const roles = { read: "'owner','admin','member'", write: "'owner','admin'", manage: "'owner'" } as const;
const unavailable = () => new HttpError(404, 'Resource unavailable');
const pending = () => new HttpError(503, 'Media operation pending recovery; retry the same upload intent');
const leaseMs = 30_000;
const tombstoneMs = 7 * 86_400_000;
function object(record: { storage_key: string; sha256_hash: string; byte_size: number }): ObjectIdentity {
  return { key: record.storage_key, sha256: record.sha256_hash, bytes: record.byte_size };
}

/** Tenant authorization + D1 journal. No external mutation occurs before a durable intent. */
export class MediaStore {
  readonly #db: D1Database;
  readonly #identity: Identity;
  readonly #storage: MediaStorageAdapter;
  readonly #now: () => number;
  readonly #limits: MediaLimits;
  constructor(db: D1Database, identity: Identity, storage: MediaStorageAdapter = sharedMediaStorage,
    now: () => number = Date.now, limits: MediaLimits = defaults) {
    this.#db = db; this.#identity = identity; this.#storage = storage; this.#now = now;
    if (Object.values(limits).some(value => !Number.isSafeInteger(value) || value < 1) ||
        limits.assets > defaults.assets || limits.bytes > defaults.bytes ||
        limits.pendingPerActor > defaults.pendingPerActor || limits.pendingPerOrg > defaults.pendingPerOrg)
      throw new Error('Invalid media limits');
    this.#limits = { ...limits };
  }
  #gate(operation: keyof typeof roles): string {
    return `EXISTS (SELECT 1 FROM organization_memberships m JOIN users u ON u.id=m.user_id
      JOIN organizations o ON o.id=m.organization_id WHERE m.organization_id=? AND m.user_id=?
      AND m.status='active' AND u.status='active' AND o.status='active' AND m.role IN (${roles[operation]}))`;
  }
  #sql(query: string, args: unknown[] = []) { return this.#db.prepare(query).bind(...args); }
  #principal(org: string, role: keyof typeof roles) { if(this.#identity.execution&&role!=='read')throw unavailable(); return new Store(this.#db, this.#identity).principal(org, role); }
  #actor() { return 'user:' + this.#identity.subject; }
  async schemaReady(): Promise<boolean> {
    try {
      await this.#sql('SELECT state FROM media_object_operations LIMIT 0').all();
      await this.#sql('SELECT state FROM media_quota_reservations LIMIT 0').all();
      return (await this.#sql('SELECT version FROM media_storage_schema WHERE version=1').first()) !== null;
    } catch { return false; }
  }
  async #operation(org: string, assetId: string): Promise<Operation | null> {
    return this.#sql(`SELECT * FROM media_object_operations WHERE organization_id=? AND asset_id=?
      AND ${this.#gate('read')}`, [org, assetId, org, this.#identity.subject]).first<Operation>();
  }
  async #videoReady() {
    if(this.#storage.kind!=='r2'||!this.#storage.isDurable)throw new HttpError(503,'Private video storage unavailable');
    try {if(await this.#sql('SELECT version FROM reels_schema WHERE version=1').first())return;}catch{/* Missing migration denies video use. */}
    throw new HttpError(503,'Private video schema unavailable');
  }
  async createIntent(org: string, maxBytes = MAX_UPLOAD_BYTES, expectedMime:'image/jpeg'|'video/mp4'='image/jpeg') {
    await this.#principal(org, 'write');
    if (!Number.isSafeInteger(maxBytes) || maxBytes <= 0 || maxBytes > MAX_UPLOAD_BYTES)
      throw new HttpError(400, 'Invalid maximum byte size (must be 1 to 2,000,000 bytes)');
    if(!['image/jpeg','video/mp4'].includes(expectedMime))throw new HttpError(400,'Unsupported media format');
    if(expectedMime==='video/mp4')await this.#videoReady();
    const now = this.#now(), expiresAt = now + 900_000, id = crypto.randomUUID();
    // Reservations cover pending uploads, live assets and recently deleted physical objects.
    // Expired unconsumed intents never created an object (operation insert consumes the intent atomically),
    // so their reservations are released here; staging has no autonomous or remote recovery trigger.
    const result = await this.#db.batch([
      this.#sql(`UPDATE media_quota_reservations SET state='released'
        WHERE organization_id=? AND state='held' AND EXISTS(SELECT 1 FROM media_upload_intents i
          WHERE i.organization_id=? AND i.id=media_quota_reservations.intent_id AND i.consumed=0 AND i.expires_at<=?)
        AND NOT EXISTS(SELECT 1 FROM media_object_operations o WHERE o.organization_id=? AND o.intent_id=media_quota_reservations.intent_id)
        AND ${this.#gate('write')}`, [org,org,now,org,org,this.#identity.subject]),
      this.#sql(`INSERT INTO media_upload_intents(organization_id,id,actor_id,max_bytes,expected_mime,expires_at,created_at)
        SELECT ?,?,?,?,?,?,? WHERE ${this.#gate('write')}
        AND (SELECT COUNT(*) FROM media_quota_reservations WHERE organization_id=? AND state='held') +
          (SELECT COUNT(*) FROM media_object_operations WHERE organization_id=? AND intent_id IS NULL AND state<>'deleted') < ?
        AND (SELECT COALESCE(SUM(bytes),0) FROM media_quota_reservations WHERE organization_id=? AND state='held') +
          (SELECT COALESCE(SUM(byte_size),0) FROM media_object_operations WHERE organization_id=? AND intent_id IS NULL AND state<>'deleted') + ? <= ?
        AND (SELECT COUNT(*) FROM media_upload_intents WHERE organization_id=? AND consumed=0 AND expires_at>?) < ?
        AND (SELECT COUNT(*) FROM media_upload_intents WHERE organization_id=? AND actor_id=? AND consumed=0 AND expires_at>?) < ?`,
        [org,id,this.#identity.subject,maxBytes,expectedMime,expiresAt,now,org,this.#identity.subject,
          org,org,this.#limits.assets,org,org,maxBytes,this.#limits.bytes,
          org,now,this.#limits.pendingPerOrg,org,this.#identity.subject,now,this.#limits.pendingPerActor]),
      this.#sql(`INSERT INTO media_quota_reservations(organization_id,intent_id,bytes,state,created_at)
        SELECT ?,?,?,'held',? WHERE EXISTS(SELECT 1 FROM media_upload_intents WHERE organization_id=? AND id=?)`,
        [org,id,maxBytes,now,org,id]),
      this.#sql(`INSERT INTO media_audit_events(organization_id,id,actor_id,action,resource_id,created_at)
        SELECT ?,?,?,'intent.created',?,? WHERE EXISTS(SELECT 1 FROM media_upload_intents WHERE organization_id=? AND id=?)`,
        [org,crypto.randomUUID(),this.#identity.subject,id,now,org,id])
    ]);
    if (!result[1]?.meta.changes) throw new HttpError(409, 'Upload intent unavailable or media quota reached');
    return { id, expiresAt, maxBytes, expectedMime };
  }

  async finalizeUpload(org: string, intentId: string, filename: string, rawBytes: Uint8Array): Promise<MediaAssetRecord> {
    await this.#principal(org, 'write');
    const intent = await this.#sql(`SELECT * FROM media_upload_intents WHERE organization_id=? AND id=? AND actor_id=?
      AND ${this.#gate('write')}`, [org,intentId,this.#identity.subject,org,this.#identity.subject]).first<MediaUploadIntent>();
    if (!intent) throw new HttpError(409, 'Upload intent unavailable');
    if(intent.expected_mime==='video/mp4')await this.#videoReady();
    if (rawBytes.length > MAX_UPLOAD_BYTES || rawBytes.length > intent.max_bytes) throw new HttpError(400, 'Upload exceeds byte limit');
    let validation; let video:VideoMetadata|undefined; let bytes:Uint8Array;
    try { if(intent.expected_mime==='video/mp4'){video=inspectPrivateMp4(rawBytes);validation={width:video.width,height:video.height,aspectRatio:video.width/video.height};bytes=rawBytes;}
      else { validation = validateJpeg(rawBytes); bytes = stripJpegMetadata(rawBytes); } }
    catch (error) {
      if (error instanceof MediaValidationError) throw new HttpError(400, error.message);
      throw error;
    }
    const hash = await computeMediaHash(bytes);
    const cleanName = filename.trim().slice(0,100).replace(/[^a-zA-Z0-9._-]/g,'_') || 'image.jpg';
    const fingerprint = await computeMediaHash(new TextEncoder().encode(JSON.stringify([hash,bytes.length,cleanName])));
    let op = await this.#sql(`SELECT * FROM media_object_operations WHERE organization_id=? AND intent_id=?
      AND actor_id=? AND ${this.#gate('write')}`, [org,intentId,this.#identity.subject,org,this.#identity.subject]).first<Operation>();
    if (!op) {
      if (intent.consumed || intent.expires_at <= this.#now()) throw new HttpError(409, 'Upload intent expired or consumed');
      const id = crypto.randomUUID(), opId = crypto.randomUUID(), now = this.#now();
      const tenantKey = await computeMediaHash(new TextEncoder().encode(org));
      const key = `media/v1/${tenantKey}/${id}/${opId}/${hash}.${video?'mp4':'jpg'}`;
      await this.#db.batch([
        this.#sql(`INSERT INTO media_assets(organization_id,id,actor_id,filename,mime_type,byte_size,width,height,aspect_ratio,
          sha256_hash,storage_key,status,created_at,updated_at)
          SELECT ?,?,?,?,?,?,?,?,?,?,?,'quarantined',?,? WHERE ${this.#gate('write')}
          AND EXISTS(SELECT 1 FROM media_upload_intents i JOIN media_quota_reservations r
            ON r.organization_id=i.organization_id AND r.intent_id=i.id WHERE i.organization_id=? AND i.id=?
            AND i.actor_id=? AND i.consumed=0 AND i.expires_at>? AND r.state='held')`,
          [org,id,this.#identity.subject,cleanName,intent.expected_mime,bytes.length,validation.width,validation.height,validation.aspectRatio,hash,key,
            now,now,org,this.#identity.subject,org,intentId,this.#identity.subject,now]),
        this.#sql(`INSERT INTO media_object_operations(organization_id,id,asset_id,intent_id,actor_id,storage_key,sha256_hash,
          byte_size,fingerprint,state,last_actor,created_at,updated_at)
          SELECT ?,?,?,?,?,?,?,?,?,'reserved',?,?,? WHERE EXISTS(SELECT 1 FROM media_assets WHERE organization_id=? AND id=?)`,
          [org,opId,id,intentId,this.#identity.subject,key,hash,bytes.length,fingerprint,this.#actor(),now,now,org,id]),
        ...(video?[this.#sql('INSERT INTO video_properties(organization_id,asset_id,metadata) SELECT ?,?,? WHERE EXISTS(SELECT 1 FROM media_assets WHERE organization_id=? AND id=?)',[org,id,JSON.stringify(video),org,id])]:[]),
        this.#sql(`UPDATE media_upload_intents SET consumed=1 WHERE organization_id=? AND id=?
          AND EXISTS(SELECT 1 FROM media_object_operations WHERE organization_id=? AND id=?)`, [org,intentId,org,opId])
      ]);
      op = await this.#sql(`SELECT * FROM media_object_operations WHERE organization_id=? AND intent_id=?
        AND actor_id=? AND ${this.#gate('write')}`, [org,intentId,this.#identity.subject,org,this.#identity.subject]).first<Operation>();
    }
    if (!op || op.fingerprint !== fingerprint) throw new HttpError(409, 'Upload intent conflicts with existing operation');
    if (op.state === 'ready') return this.getAsset(org, op.asset_id);
    if (!['reserved','writing','uncertain'].includes(op.state) || intent.expires_at <= this.#now())
      throw new HttpError(409, 'Upload requires recovery or a new intent');
    const token = await this.#claim(org, op, 'write');
    if (!token) throw new HttpError(409, 'Upload is already processing or retry budget exhausted');
    try {
      const outcome = await this.#storage.createOnce(object(op), bytes, video ? 'video/mp4' : 'image/jpeg');
      if (outcome.kind === 'conflict') {
        await this.#recordFailure(org,op,token,'corrupt','integrity'); throw pending();
      }
      if (outcome.kind === 'unknown' || !await this.#storage.readVerified(object(op))) {
        await this.#recordFailure(org,op,token,'uncertain','write_unknown'); throw pending();
      }
      if (!await this.#finish(org,op,token)) throw pending();
    } catch (error) {
      // If this D1 write also fails, the pre-existing writing intent survives for recovery.
      if (!(error instanceof HttpError)) {
        await this.#recordFailure(org,op,token,error instanceof MediaIntegrityError ? 'corrupt' : 'uncertain',
          error instanceof MediaIntegrityError ? 'integrity' : 'write_unknown').catch(() => {});
        throw pending();
      }
      throw error;
    }
    return this.getAsset(org,op.asset_id);
  }

  async #claim(org: string, op: Operation, role: 'write' | 'manage'): Promise<string | null> {
    const token = crypto.randomUUID(), now = this.#now();
    const result = await this.#sql(`UPDATE media_object_operations SET state='writing',lease_token=?,lease_until=?,
      attempts=attempts+1,updated_at=?,last_actor=? WHERE organization_id=? AND id=?
      AND state IN ('reserved','writing','uncertain','missing') AND lease_until<=? AND next_attempt_at<=?
      AND attempts<8 AND ${this.#gate(role)}`,
      [token,now+leaseMs,now,this.#actor(),org,op.id,now,now,org,this.#identity.subject]).run();
    return result.meta.changes ? token : null;
  }
  async #recordFailure(org: string, op: Operation, token: string, state: 'uncertain' | 'corrupt', reason: string) {
    await this.#sql(`UPDATE media_object_operations SET state=?,lease_token=NULL,lease_until=0,last_reason=?,
      next_attempt_at=?,updated_at=?,last_actor=? WHERE organization_id=? AND id=? AND lease_token=? AND state='writing'
      AND ${this.#gate('write')}`, [state,reason,this.#now()+Math.min(60_000,1000*2**Math.min(op.attempts,6)),
      this.#now(),this.#actor(),org,op.id,token,org,this.#identity.subject]).run();
  }
  async #finish(org: string, op: Operation, token: string): Promise<boolean> {
    const now = this.#now();
    const results = await this.#db.batch([
      this.#sql(`UPDATE media_object_operations SET state='ready',lease_token=NULL,lease_until=0,last_reason='',updated_at=?,last_actor=?
        WHERE organization_id=? AND id=? AND state='writing' AND lease_token=? AND lease_until>?
        AND ${this.#gate('write')} AND ${this.#gate('write')}
        AND (intent_id IS NULL OR EXISTS(SELECT 1 FROM media_upload_intents i WHERE i.organization_id=? AND i.id=media_object_operations.intent_id AND i.expires_at>?))`,
        [now,this.#actor(),org,op.id,token,now,org,this.#identity.subject,org,op.actor_id,org,now]),
      this.#sql(`UPDATE media_assets SET status='ready',updated_at=? WHERE organization_id=? AND id=? AND status='quarantined'
        AND EXISTS(SELECT 1 FROM media_object_operations WHERE organization_id=? AND id=? AND state='ready')`,
        [now,org,op.asset_id,org,op.id]),
      this.#sql(`INSERT INTO media_audit_events(organization_id,id,actor_id,action,resource_id,created_at)
        SELECT ?,?,?,'upload.completed',?,? WHERE changes()=1`, [org,crypto.randomUUID(),this.#identity.subject,op.asset_id,now]),
      this.#sql(`UPDATE media_quota_reservations SET bytes=? WHERE organization_id=? AND intent_id=?
        AND EXISTS(SELECT 1 FROM media_object_operations WHERE organization_id=? AND id=? AND state='ready')`,
        [op.byte_size,org,op.intent_id,org,op.id])
    ]);
    return !!results[0]?.meta.changes;
  }

  async #metadata(org: string, id: string): Promise<MediaAssetRecord> {
    const asset = await this.#sql(`SELECT a.* FROM media_assets a JOIN media_object_operations p
      ON p.organization_id=a.organization_id AND p.asset_id=a.id WHERE a.organization_id=? AND a.id=?
      AND a.status='ready' AND p.state='ready' AND ${this.#gate('read')}`, [org,id,org,this.#identity.subject]).first<MediaAssetRecord>();
    if (!asset) throw unavailable();
    if(asset.mime_type==='video/mp4'){
      await this.#videoReady();
      const evidence=await this.#sql("SELECT metadata FROM video_properties WHERE organization_id=? AND asset_id=? AND verification_state='unverified' AND verifier='mp4-structure-v1'",[org,id]).first<{metadata:string}>();
      if(!evidence)throw unavailable();asset.video=JSON.parse(evidence.metadata) as VideoMetadata;
    }
    return asset;
  }
  async getAsset(org: string, id: string): Promise<MediaAssetRecord> { return (await this.readAssetBytes(org,id)).asset; }
  async readAssetBytes(org: string, id: string): Promise<{ asset: MediaAssetRecord; bytes: Uint8Array }> {
    await this.#principal(org,'read');
    const scope=this.#identity.execution;
    if(scope&&!await this.#sql(`SELECT 1 FROM publishing_scheduler_runs r JOIN photo_jobs j ON j.organization_id=r.organization_id AND j.id=r.job_id
      JOIN media_references p ON p.organization_id=j.organization_id AND p.reference_id=j.id AND p.reference_type='job'
      WHERE r.id=? AND r.organization_id=? AND r.job_id=? AND r.owner_id=? AND r.expires_at>? AND r.finished_at IS NULL AND p.asset_id=?`,[scope.runId,org,scope.jobId,this.#identity.subject,this.#now(),id]).first())throw unavailable();
    const asset = await this.#metadata(org,id);
    let bytes: Uint8Array | null;
    try { bytes = await this.#storage.readVerified(object(asset)); }
    catch (error) {
      if (!(error instanceof MediaIntegrityError)) throw new HttpError(503,'Media storage temporarily unavailable');
      await this.#invalidate(org,id,'corrupt'); throw new HttpError(409,'Media integrity verification failed');
    }
    if (!bytes) {
      await this.#invalidate(org,id,'missing');
      throw new HttpError(404,'Media binary content unavailable (storage uninitialized or restarted)');
    }
    if(asset.mime_type==='video/mp4'&&JSON.stringify(inspectPrivateMp4(bytes))!==JSON.stringify(asset.video)){
      await this.#invalidate(org,id,'corrupt');throw new HttpError(409,'Video evidence mismatch');
    }
    // Authorization and deletion are checked again after the storage await.
    await this.#metadata(org,id);
    return { asset, bytes };
  }
  async #invalidate(org: string, id: string, state: 'missing' | 'corrupt') {
    await this.#db.batch([
      this.#sql(`UPDATE media_object_operations SET state=?,last_reason=?,updated_at=?,last_actor=?
        WHERE organization_id=? AND asset_id=? AND state='ready' AND ${this.#gate('read')}`,
        [state,state,this.#now(),this.#actor(),org,id,org,this.#identity.subject]),
      this.#sql(`UPDATE media_assets SET status='quarantined',updated_at=? WHERE organization_id=? AND id=? AND status='ready'
        AND EXISTS(SELECT 1 FROM media_object_operations WHERE organization_id=? AND asset_id=? AND state IN ('missing','corrupt'))`,
        [this.#now(),org,id,org,id])
    ]);
  }
  async listAssets(org: string): Promise<MediaAssetRecord[]> {
    if(this.#identity.execution)throw unavailable();
    await this.#principal(org,'read');
    const rows = await this.#sql(`SELECT id FROM media_assets WHERE organization_id=? AND status='ready'
      AND ${this.#gate('read')} ORDER BY created_at DESC LIMIT 50`, [org,org,this.#identity.subject]).all<{ id: string }>();
    const verified: MediaAssetRecord[] = [];
    for (const row of rows.results) {
      try { verified.push(await this.getAsset(org,row.id)); }
      catch (error) { if (!(error instanceof HttpError) || ![404,409].includes(error.status)) throw error; }
    }
    await this.#principal(org,'read');
    return verified;
  }

  /** Safe operator status: no object keys, credentials or leased capability tokens. */
  async operationStatus(org: string) {
    await this.#principal(org,'manage');
    const result = await this.#sql(`SELECT asset_id,state,attempts,next_attempt_at,last_reason,updated_at
      FROM media_object_operations WHERE organization_id=? AND state NOT IN ('ready','deleted')
      AND ${this.#gate('manage')} ORDER BY updated_at DESC,id LIMIT 50`,
      [org,org,this.#identity.subject]).all<{
        asset_id:string; state:string; attempts:number; next_attempt_at:number; last_reason:string; updated_at:number;
      }>();
    return result.results;
  }

  async deleteAsset(org: string, id: string): Promise<{ deleted: true; cleanupPending?: boolean }> {
    await this.#principal(org,'manage');
    const op = await this.#operation(org,id);
    if (!op) throw unavailable();
    if (!['delete_pending','deleted'].includes(op.state)) {
      const now = this.#now();
      const result = await this.#db.batch([
        this.#sql(`UPDATE media_assets SET status='deleted',deleted_at=?,updated_at=? WHERE organization_id=? AND id=?
          AND status<>'deleted' AND ${this.#gate('manage')} AND NOT EXISTS
          (SELECT 1 FROM media_references WHERE organization_id=? AND asset_id=?)`,
          [now,now,org,id,org,this.#identity.subject,org,id]),
        this.#sql(`UPDATE media_object_operations SET state='delete_pending',tombstoned_at=?,lease_token=NULL,
          lease_until=0,next_attempt_at=0,updated_at=?,last_actor=? WHERE organization_id=? AND id=?
          AND EXISTS(SELECT 1 FROM media_assets WHERE organization_id=? AND id=? AND status='deleted')`,
          [now,now,this.#actor(),org,op.id,org,id]),
        this.#sql(`INSERT INTO media_audit_events(organization_id,id,actor_id,action,resource_id,created_at)
          SELECT ?,?,?,'asset.deleted',?,? WHERE changes()=1`, [org,crypto.randomUUID(),this.#identity.subject,id,now])
      ]);
      if (!result[0]?.meta.changes) throw new HttpError(409,'Asset is referenced or unavailable and cannot be deleted');
    }
    const refreshed = await this.#operation(org,id);
    const removed = refreshed ? await this.#removeObject(org,refreshed) : false;
    await this.#principal(org,'manage');
    return removed ? { deleted: true } : { deleted: true, cleanupPending: true };
  }
  async #removeObject(org: string, op: Operation): Promise<boolean> {
    await this.#principal(org,'manage');
    if (!['delete_pending','deleted'].includes(op.state)) return false;
    try {
      await this.#storage.remove(op.storage_key);
      if (await this.#storage.stat(op.storage_key)) throw new Error('Deletion not confirmed');
      const now = this.#now();
      await this.#db.batch([
        this.#sql(`UPDATE media_object_operations SET state='deleted',last_reason='',updated_at=?,next_attempt_at=?,last_actor=?
          WHERE organization_id=? AND id=? AND state IN ('delete_pending','deleted') AND ${this.#gate('manage')}`,
          [now,now+3_600_000,this.#actor(),org,op.id,org,this.#identity.subject]),
        this.#sql(`UPDATE media_quota_reservations SET state='released' WHERE organization_id=? AND intent_id=?
          AND EXISTS(SELECT 1 FROM media_object_operations WHERE organization_id=? AND id=? AND state='deleted'
            AND tombstoned_at<=?) AND ${this.#gate('manage')}`,
          [org,op.intent_id,org,op.id,now-tombstoneMs,org,this.#identity.subject])
      ]);
      return true;
    } catch {
      await this.#sql(`UPDATE media_object_operations SET last_reason='delete_retry',next_attempt_at=?,updated_at=?,last_actor=?
        WHERE organization_id=? AND id=? AND state IN ('delete_pending','deleted') AND ${this.#gate('manage')}`,
        [this.#now()+60_000,this.#now(),this.#actor(),org,op.id,org,this.#identity.subject]).run().catch(() => {});
      return false;
    }
  }

  /** Explicit owner maintenance, bounded to 10 operations. No timer or impersonated principal. */
  async cleanup(org: string): Promise<{ cleanedIntents: number; deletedAssets: number; processed: number }> {
    await this.#principal(org,'manage');
    const now = this.#now();
    const released = await this.#sql(`UPDATE media_quota_reservations SET state='released'
      WHERE organization_id=? AND state='held' AND EXISTS(SELECT 1 FROM media_upload_intents i
        WHERE i.organization_id=? AND i.id=media_quota_reservations.intent_id AND i.consumed=0 AND i.expires_at<=?) AND ${this.#gate('manage')}`,
      [org,org,now,org,this.#identity.subject]).run();
    const rows = await this.#sql(`SELECT * FROM media_object_operations WHERE organization_id=? AND state<>'ready'
      AND next_attempt_at<=? AND lease_until<=? AND ${this.#gate('manage')}
      ORDER BY next_attempt_at,created_at,id LIMIT 10`, [org,now,now,org,this.#identity.subject]).all<Operation>();
    let deletedAssets = 0;
    for (const op of rows.results) {
      await this.#principal(org,'manage');
      if (['delete_pending','deleted'].includes(op.state)) {
        if (await this.#removeObject(org,op)) deletedAssets++;
        continue;
      }
      // Previously-ready missing/corrupt assets can have live references. Never auto-delete them.
      if (op.state === 'missing' || op.state === 'corrupt') {
        await this.#sql(`UPDATE media_object_operations SET next_attempt_at=?,last_reason='manual_recovery_required'
          WHERE organization_id=? AND id=? AND ${this.#gate('manage')}`,
          [now+3_600_000,org,op.id,org,this.#identity.subject]).run();
        continue;
      }
      const eligible = await this.#sql(`SELECT 1 AS ok WHERE ${this.#gate('write')}
        AND (? IS NULL OR EXISTS(SELECT 1 FROM media_upload_intents WHERE organization_id=? AND id=? AND expires_at>?))`,
        [org,op.actor_id,op.intent_id,org,op.intent_id,this.#now()]).first();
      if (!eligible) { await this.deleteAsset(org,op.asset_id); continue; }
      if (op.attempts >= 8) {
        await this.#sql(`UPDATE media_object_operations SET next_attempt_at=?,last_reason='manual_recovery_required'
          WHERE organization_id=? AND id=? AND ${this.#gate('manage')}`,
          [now+3_600_000,org,op.id,org,this.#identity.subject]).run();
        continue;
      }
      const token = await this.#claim(org,op,'manage');
      if (!token) continue;
      try {
        const bytes = await this.#storage.readVerified(object(op));
        if (bytes) {
          const type=await this.#sql('SELECT mime_type FROM media_assets WHERE organization_id=? AND id=?',[org,op.asset_id]).first<string>('mime_type');
          if(type==='video/mp4')inspectPrivateMp4(bytes);else validateJpeg(bytes);
          if (!await this.#finish(org,op,token)) await this.#recordFailure(org,op,token,'uncertain','finalize_blocked');
        } else await this.#recordFailure(org,op,token,'uncertain','object_not_observed');
      } catch (error) {
        await this.#recordFailure(org,op,token,error instanceof MediaIntegrityError || error instanceof MediaValidationError
          ? 'corrupt' : 'uncertain','recovery_failed').catch(() => {});
      }
    }
    return { cleanedIntents: released.meta.changes || 0, deletedAssets, processed: rows.results.length };
  }

  async addReference(org: string, id: string, type: 'draft' | 'job' | 'approval', refId: string): Promise<void> {
    await this.#principal(org,'write');
    // H022 synthetic approvals/jobs cannot pin real media. H025-B must integrate pins atomically.
    if (type !== 'draft') throw new HttpError(409,'Real publishing references are not enabled');
    await this.getAsset(org,id);
    const result = await this.#sql(`INSERT INTO media_references(organization_id,asset_id,reference_type,reference_id,created_at)
      SELECT ?,?,'draft',?,? WHERE ${this.#gate('write')}
      AND EXISTS(SELECT 1 FROM content_drafts WHERE organization_id=? AND id=?)
      AND EXISTS(SELECT 1 FROM media_assets a JOIN media_object_operations p ON p.organization_id=a.organization_id AND p.asset_id=a.id
        WHERE a.organization_id=? AND a.id=? AND a.status='ready' AND p.state='ready')
      ON CONFLICT DO NOTHING`, [org,id,refId,this.#now(),org,this.#identity.subject,org,refId,org,id]).run();
    if (!result.meta.changes) {
      const existing = await this.#sql(`SELECT 1 FROM media_references WHERE organization_id=? AND asset_id=? AND reference_type='draft'
        AND reference_id=? AND ${this.#gate('write')}`, [org,id,refId,org,this.#identity.subject]).first();
      if (!existing) throw unavailable();
    }
  }
  async removeReference(org: string, id: string, type: 'draft' | 'job' | 'approval', refId: string): Promise<void> {
    await this.#principal(org,'write');
    if (type !== 'draft') throw new HttpError(409,'Real publishing references are not enabled');
    await this.#sql(`DELETE FROM media_references WHERE organization_id=? AND asset_id=? AND reference_type=? AND reference_id=?
      AND ${this.#gate('write')}`, [org,id,type,refId,org,this.#identity.subject]).run();
    await this.#principal(org,'write');
  }
}
