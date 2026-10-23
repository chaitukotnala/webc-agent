import type { D1Database } from '@cloudflare/workers-types';
import { HttpError, type Identity } from '@aiwebc/identity';
import { validateJpeg, stripJpegMetadata, computeMediaHash, MediaValidationError } from '@aiwebc/security';
import { Store } from './index.ts';

const unavailable = () => new HttpError(404, 'Resource unavailable');
const roles = { read: "'owner','admin','member'", write: "'owner','admin'", manage: "'owner'" } as const;

export interface MediaAssetRecord {
  id: string;
  organization_id: string;
  actor_id: string;
  filename: string;
  mime_type: 'image/jpeg';
  byte_size: number;
  width: number;
  height: number;
  aspect_ratio: number;
  sha256_hash: string;
  storage_key: string;
  status: 'quarantined' | 'ready' | 'deleted';
  created_at: number;
  updated_at: number;
  deleted_at?: number | null;
}

export interface MediaUploadIntent {
  id: string;
  organization_id: string;
  actor_id: string;
  max_bytes: number;
  expected_mime: 'image/jpeg';
  expires_at: number;
  consumed: number;
  created_at: number;
}

export interface MediaStorageAdapter {
  write(key: string, data: Uint8Array): Promise<void>;
  read(key: string): Promise<Uint8Array | null>;
  delete(key: string): Promise<boolean>;
  exists(key: string): Promise<boolean>;
  readonly isDurable?: boolean;
}

export class MemoryMediaStorageAdapter implements MediaStorageAdapter {
  readonly isDurable = false;
  readonly #store = new Map<string, Uint8Array>();
  async write(key: string, data: Uint8Array): Promise<void> { this.#store.set(key, data); }
  async read(key: string): Promise<Uint8Array | null> { return this.#store.get(key) ?? null; }
  async delete(key: string): Promise<boolean> { return this.#store.delete(key); }
  async exists(key: string): Promise<boolean> { return this.#store.has(key); }
  clear(): void { this.#store.clear(); }
}

/** Global shared in-memory media storage for local server runtime. */
export const sharedMediaStorage = new MemoryMediaStorageAdapter();

export class MediaStore {
  readonly #db: D1Database;
  readonly #identity: Identity;
  readonly #storage: MediaStorageAdapter;
  readonly #now: () => number;

  constructor(db: D1Database, identity: Identity, storage: MediaStorageAdapter = sharedMediaStorage, now: () => number = Date.now) {
    this.#db = db;
    this.#identity = identity;
    this.#storage = storage;
    this.#now = now;
  }

  #gate(operation: 'read' | 'write' | 'manage'): string {
    return `EXISTS (SELECT 1 FROM organization_memberships m
      JOIN users u ON u.id=m.user_id JOIN organizations o ON o.id=m.organization_id
      WHERE m.organization_id=? AND m.user_id=? AND m.status='active'
      AND u.status='active' AND o.status='active' AND m.role IN (${roles[operation]}))`;
  }

  #sql(query: string, args: unknown[]) {
    return this.#db.prepare(query).bind(...args);
  }

  async createIntent(org: string, maxBytes: number = 8 * 1024 * 1024): Promise<{ id: string; expiresAt: number; maxBytes: number; expectedMime: 'image/jpeg' }> {
    await new Store(this.#db, this.#identity).principal(org, 'write');
    if (!Number.isSafeInteger(maxBytes) || maxBytes <= 0 || maxBytes > 8 * 1024 * 1024) {
      throw new HttpError(400, 'Invalid maximum byte size (must be 1 to 8 MB)');
    }

    const now = this.#now();
    const expiresAt = now + 900_000; // 15 minutes TTL
    const id = crypto.randomUUID();

    const result = await this.#db.batch([
      this.#sql(`INSERT INTO media_upload_intents (organization_id, id, actor_id, max_bytes, expected_mime, expires_at, created_at)
        SELECT ?, ?, ?, ?, 'image/jpeg', ?, ? WHERE ${this.#gate('write')}
        AND (SELECT COUNT(*) FROM media_assets WHERE organization_id=? AND status='ready') < 50`,
        [org, id, this.#identity.subject, maxBytes, expiresAt, now, org, this.#identity.subject, org]),
      this.#sql(`INSERT INTO media_audit_events (organization_id, id, actor_id, action, resource_id, created_at)
        SELECT ?, ?, ?, 'intent.created', ?, ? WHERE changes()=1`,
        [org, crypto.randomUUID(), this.#identity.subject, id, now])
    ]);

    if (!result[0]?.meta.changes) {
      throw new HttpError(409, 'Upload intent could not be created or organization media quota reached');
    }

    return { id, expiresAt, maxBytes, expectedMime: 'image/jpeg' };
  }

  async finalizeUpload(org: string, intentId: string, filename: string, rawBytes: Uint8Array): Promise<MediaAssetRecord> {
    await new Store(this.#db, this.#identity).principal(org, 'write');
    const now = this.#now();

    // Verify intent exists, belongs to tenant, is not expired or consumed
    const intent = await this.#sql(`SELECT id, organization_id, actor_id, max_bytes, expected_mime, expires_at, consumed
      FROM media_upload_intents WHERE organization_id=? AND id=? AND actor_id=? AND ${this.#gate('write')}`,
      [org, intentId, this.#identity.subject, org, this.#identity.subject]).first<MediaUploadIntent>();

    if (!intent || intent.consumed === 1 || intent.expires_at <= now) {
      throw new HttpError(409, 'Upload intent is invalid, expired, or already consumed');
    }

    if (rawBytes.length > intent.max_bytes) {
      throw new HttpError(400, `Uploaded file exceeds intent byte limit (${rawBytes.length} > ${intent.max_bytes})`);
    }

    // Validate JPEG
    let validation;
    try {
      validation = validateJpeg(rawBytes);
    } catch (e) {
      await this.#sql(`INSERT INTO media_audit_events (organization_id, id, actor_id, action, resource_id, created_at)
        SELECT ?, ?, ?, 'upload.rejected', ?, ? WHERE ${this.#gate('write')}`,
        [org, crypto.randomUUID(), this.#identity.subject, intentId, now, org, this.#identity.subject]).run();
      if (e instanceof MediaValidationError) {
        throw new HttpError(400, e.message);
      }
      throw e;
    }

    // Strip EXIF / device metadata
    const sanitizedBytes = stripJpegMetadata(rawBytes);
    const hash = await computeMediaHash(sanitizedBytes);

    const assetId = crypto.randomUUID();
    const storageKey = `${org}/${assetId}.jpg`;
    const cleanFilename = filename.trim().slice(0, 100).replace(/[^a-zA-Z0-9._-]/g, '_') || 'image.jpg';

    // Store binary derivative
    await this.#storage.write(storageKey, sanitizedBytes);

    // Atomically insert asset, consume intent, and audit
    const result = await this.#db.batch([
      this.#sql(`INSERT INTO media_assets
        (organization_id, id, actor_id, filename, mime_type, byte_size, width, height, aspect_ratio, sha256_hash, storage_key, status, created_at, updated_at)
        SELECT ?, ?, ?, ?, 'image/jpeg', ?, ?, ?, ?, ?, ?, 'ready', ?, ? WHERE ${this.#gate('write')}
        AND EXISTS (SELECT 1 FROM media_upload_intents WHERE organization_id=? AND id=? AND actor_id=? AND consumed=0 AND expires_at>?)`,
        [org, assetId, this.#identity.subject, cleanFilename, sanitizedBytes.length, validation.width, validation.height,
          validation.aspectRatio, hash, storageKey, now, now, org, this.#identity.subject,
          org, intentId, this.#identity.subject, now]),
      this.#sql(`UPDATE media_upload_intents SET consumed=1 WHERE organization_id=? AND id=? AND actor_id=? AND consumed=0 AND expires_at>?`,
        [org, intentId, this.#identity.subject, now]),
      this.#sql(`INSERT INTO media_audit_events (organization_id, id, actor_id, action, resource_id, created_at)
        SELECT ?, ?, ?, 'upload.completed', ?, ? WHERE changes()=1`,
        [org, crypto.randomUUID(), this.#identity.subject, assetId, now])
    ]);

    if (!result[0]?.meta.changes || !result[1]?.meta.changes) {
      await this.#storage.delete(storageKey);
      throw new HttpError(409, 'Upload intent is invalid, expired, or already consumed');
    }

    return {
      id: assetId,
      organization_id: org,
      actor_id: this.#identity.subject,
      filename: cleanFilename,
      mime_type: 'image/jpeg',
      byte_size: sanitizedBytes.length,
      width: validation.width,
      height: validation.height,
      aspect_ratio: validation.aspectRatio,
      sha256_hash: hash,
      storage_key: storageKey,
      status: 'ready',
      created_at: now,
      updated_at: now
    };
  }

  async listAssets(org: string): Promise<MediaAssetRecord[]> {
    await new Store(this.#db, this.#identity).principal(org, 'read');
    const rows = await this.#sql(`SELECT id, organization_id, actor_id, filename, mime_type, byte_size, width, height,
      aspect_ratio, sha256_hash, storage_key, status, created_at, updated_at
      FROM media_assets WHERE organization_id=? AND status='ready' AND ${this.#gate('read')}
      ORDER BY created_at DESC LIMIT 100`,
      [org, org, this.#identity.subject]).all<MediaAssetRecord>();
    return rows.results;
  }

  async getAsset(org: string, assetId: string): Promise<MediaAssetRecord> {
    await new Store(this.#db, this.#identity).principal(org, 'read');
    const asset = await this.#sql(`SELECT id, organization_id, actor_id, filename, mime_type, byte_size, width, height,
      aspect_ratio, sha256_hash, storage_key, status, created_at, updated_at
      FROM media_assets WHERE organization_id=? AND id=? AND status='ready' AND ${this.#gate('read')}`,
      [org, assetId, org, this.#identity.subject]).first<MediaAssetRecord>();
    if (!asset) throw unavailable();
    return asset;
  }

  async readAssetBytes(org: string, assetId: string): Promise<{ asset: MediaAssetRecord; bytes: Uint8Array }> {
    const asset = await this.getAsset(org, assetId);
    const bytes = await this.#storage.read(asset.storage_key);
    if (!bytes) {
      throw new HttpError(404, 'Media binary content unavailable (storage uninitialized or restarted)');
    }
    return { asset, bytes };
  }

  async deleteAsset(org: string, assetId: string): Promise<{ deleted: true }> {
    // Only owner can delete media assets per security policy
    await new Store(this.#db, this.#identity).principal(org, 'manage');
    const now = this.#now();

    // Check references
    const ref = await this.#sql(`SELECT COUNT(*) AS count FROM media_references
      WHERE organization_id=? AND asset_id=?`, [org, assetId]).first<{ count: number }>();
    if (ref && ref.count > 0) {
      throw new HttpError(409, 'Asset is referenced by active drafts, approvals, or jobs and cannot be deleted');
    }

    const asset = await this.getAsset(org, assetId);

    const result = await this.#db.batch([
      this.#sql(`UPDATE media_assets SET status='deleted', deleted_at=?
        WHERE organization_id=? AND id=? AND status='ready' AND ${this.#gate('manage')}
        AND NOT EXISTS (SELECT 1 FROM media_references WHERE organization_id=? AND asset_id=?)`,
        [now, org, assetId, org, this.#identity.subject, org, assetId]),
      this.#sql(`INSERT INTO media_audit_events (organization_id, id, actor_id, action, resource_id, created_at)
        SELECT ?, ?, ?, 'asset.deleted', ?, ? WHERE changes()=1`,
        [org, crypto.randomUUID(), this.#identity.subject, assetId, now])
    ]);

    if (!result[0]?.meta.changes) {
      const refCheck = await this.#sql(`SELECT COUNT(*) AS count FROM media_references WHERE organization_id=? AND asset_id=?`, [org, assetId]).first<{ count: number }>();
      if (refCheck && refCheck.count > 0) {
        throw new HttpError(409, 'Asset is referenced by active drafts, approvals, or jobs and cannot be deleted');
      }
      throw unavailable();
    }

    await this.#storage.delete(asset.storage_key);
    return { deleted: true };
  }

  async cleanup(org: string): Promise<{ cleanedIntents: number; deletedAssets: number }> {
    await new Store(this.#db, this.#identity).principal(org, 'write');
    const now = this.#now();

    const intentRes = await this.#sql(`DELETE FROM media_upload_intents
      WHERE organization_id=? AND (expires_at < ? OR (consumed=1 AND created_at < ?))
      AND ${this.#gate('write')}`,
      [org, now, now - 86400000, org, this.#identity.subject]).run();

    const deletedAssets = await this.#sql(`SELECT COUNT(*) AS count FROM media_assets
      WHERE organization_id=? AND status='deleted' AND ${this.#gate('write')}`,
      [org, org, this.#identity.subject]).first<{ count: number }>();

    return {
      cleanedIntents: intentRes.meta.changes || 0,
      deletedAssets: deletedAssets?.count || 0
    };
  }

  async addReference(org: string, assetId: string, type: 'draft' | 'job' | 'approval', refId: string): Promise<void> {
    await new Store(this.#db, this.#identity).principal(org, 'write');
    const now = this.#now();
    await this.#sql(`INSERT OR IGNORE INTO media_references (organization_id, asset_id, reference_type, reference_id, created_at)
      SELECT ?, ?, ?, ?, ? WHERE ${this.#gate('write')} AND EXISTS
      (SELECT 1 FROM media_assets WHERE organization_id=? AND id=? AND status='ready')`,
      [org, assetId, type, refId, now, org, this.#identity.subject, org, assetId]).run();
  }

  async removeReference(org: string, assetId: string, type: 'draft' | 'job' | 'approval', refId: string): Promise<void> {
    await new Store(this.#db, this.#identity).principal(org, 'write');
    await this.#sql(`DELETE FROM media_references WHERE organization_id=? AND asset_id=? AND reference_type=? AND reference_id=?`,
      [org, assetId, type, refId]).run();
  }
}

