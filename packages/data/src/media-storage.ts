import { computeMediaHash, MAX_UPLOAD_BYTES } from '@aiwebc/security';

export interface ObjectIdentity { key: string; sha256: string; bytes: number }
export interface ObjectReceipt extends ObjectIdentity { etag: string }
export type CreateOutcome = { kind: 'created' | 'already_matching'; receipt: ObjectReceipt }
  | { kind: 'conflict' | 'unknown' };
/** Only server-validated media types may be recorded as object metadata. */
export type StoredMediaContentType = 'image/jpeg' | 'video/mp4';
export const FALLBACK_OBJECT_CONTENT_TYPE = 'application/octet-stream';
export function storedObjectContentType(value: unknown): StoredMediaContentType | typeof FALLBACK_OBJECT_CONTENT_TYPE {
  return value === 'image/jpeg' || value === 'video/mp4' ? value : FALLBACK_OBJECT_CONTENT_TYPE;
}
/** No authorization here: only the tenant-authorized MediaStore may select keys. */
export interface DurableMediaStorage {
  readonly kind: 'memory' | 'r2';
  readonly isDurable: boolean;
  createOnce(object: ObjectIdentity, bytes: Uint8Array, contentType?: StoredMediaContentType): Promise<CreateOutcome>;
  stat(key: string): Promise<ObjectReceipt | null>;
  readVerified(object: ObjectIdentity): Promise<Uint8Array | null>;
  remove(key: string): Promise<void>;
}
export type MediaStorageAdapter = DurableMediaStorage;
export class MediaIntegrityError extends Error {
  constructor() { super('Media integrity verification failed'); }
}
export async function verifyMediaBytes(object: ObjectIdentity, bytes: Uint8Array): Promise<void> {
  if (!Number.isSafeInteger(object.bytes) || object.bytes <= 0 || object.bytes > MAX_UPLOAD_BYTES ||
      bytes.byteLength !== object.bytes || !/^[a-f0-9]{64}$/.test(object.sha256) ||
      await computeMediaHash(bytes) !== object.sha256) throw new MediaIntegrityError();
}
export function matchesObject(a: ObjectIdentity, b: ObjectIdentity): boolean {
  return a.key === b.key && a.bytes === b.bytes && a.sha256 === b.sha256;
}

/** Local-only store; copied buffers prevent caller mutation after verification. */
export class MemoryMediaStorageAdapter implements DurableMediaStorage {
  readonly kind = 'memory' as const;
  readonly isDurable: boolean = false;
  readonly #objects = new Map<string, Uint8Array>();
  async createOnce(object: ObjectIdentity, bytes: Uint8Array): Promise<CreateOutcome> {
    const copy = bytes.slice();
    await verifyMediaBytes(object, copy);
    const previous = this.#objects.get(object.key);
    if (previous) {
      const receipt = await this.stat(object.key);
      return receipt && matchesObject(receipt, object)
        ? { kind: 'already_matching', receipt } : { kind: 'conflict' };
    }
    // No await between the existence check and write.
    this.#objects.set(object.key, copy);
    return { kind: 'created', receipt: { ...object, etag: object.sha256 } };
  }
  async stat(key: string): Promise<ObjectReceipt | null> {
    const bytes = this.#objects.get(key)?.slice();
    if (!bytes) return null;
    const sha256 = await computeMediaHash(bytes);
    return { key, bytes: bytes.length, sha256, etag: sha256 };
  }
  async readVerified(object: ObjectIdentity): Promise<Uint8Array | null> {
    const bytes = this.#objects.get(object.key)?.slice();
    if (!bytes) return null;
    await verifyMediaBytes(object, bytes);
    return bytes;
  }
  async remove(key: string): Promise<void> { this.#objects.delete(key); }
  // Compatibility helpers for existing local fixtures, never used by durable orchestration.
  async write(key: string, bytes: Uint8Array): Promise<void> { this.#objects.set(key, bytes.slice()); }
  async read(key: string): Promise<Uint8Array | null> { return this.#objects.get(key)?.slice() ?? null; }
  async delete(key: string): Promise<boolean> { return this.#objects.delete(key); }
  async exists(key: string): Promise<boolean> { return this.#objects.has(key); }
  clear(): void { this.#objects.clear(); }
}
export const sharedMediaStorage = new MemoryMediaStorageAdapter();
