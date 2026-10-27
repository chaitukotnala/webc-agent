import type { R2Bucket, R2Object } from '@cloudflare/workers-types';
import { MAX_UPLOAD_BYTES } from '@aiwebc/security';
import { MediaIntegrityError, matchesObject, verifyMediaBytes, storedObjectContentType,
  type DurableMediaStorage, type ObjectIdentity, type ObjectReceipt, type CreateOutcome,
  type StoredMediaContentType } from './media-storage.ts';

function receipt(object: R2Object): ObjectReceipt {
  const checksum = object.checksums.sha256;
  if (!checksum || object.size <= 0 || object.size > MAX_UPLOAD_BYTES) throw new MediaIntegrityError();
  const sha256 = Array.from(new Uint8Array(checksum), byte => byte.toString(16).padStart(2, '0')).join('');
  if (sha256.length !== 64 || object.customMetadata?.sha256 !== sha256) throw new MediaIntegrityError();
  return { key: object.key, bytes: object.size, sha256, etag: object.etag };
}

/** Private binding only. No fetch(), public URL, S3 credential or caller-chosen host. */
export class R2MediaStorageAdapter implements DurableMediaStorage {
  readonly kind = 'r2' as const;
  readonly isDurable = true;
  readonly #bucket: R2Bucket;
  readonly #timeoutMs: number;
  constructor(bucket: R2Bucket, timeoutMs = 10_000) {
    if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 10_000) throw new Error('Invalid R2 timeout');
    this.#bucket = bucket; this.#timeoutMs = timeoutMs;
  }
  async #bounded<T>(operation: Promise<T>, timeoutMs = this.#timeoutMs): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([operation, new Promise<never>((_,reject) => {
        timer=setTimeout(()=>reject(new Error('Media storage deadline exceeded')),Math.max(1,timeoutMs));
      })]);
    } finally { if (timer) clearTimeout(timer); }
  }
  async createOnce(object: ObjectIdentity, bytes: Uint8Array, contentType?: StoredMediaContentType): Promise<CreateOutcome> {
    const copy = bytes.slice();
    await verifyMediaBytes(object, copy);
    try {
      const result = await this.#bounded(this.#bucket.put(object.key, copy, {
        onlyIf: { etagDoesNotMatch: '*' }, sha256: object.sha256,
        customMetadata: { sha256: object.sha256 },
        // Metadata only; the bucket stays private and the authenticated route still sets response headers.
        httpMetadata: { contentType: storedObjectContentType(contentType), cacheControl: 'private, no-store' }
      }));
      const stored = result ? receipt(result) : await this.stat(object.key);
      if (!stored) return { kind: 'unknown' };
      if (!matchesObject(stored, object)) return { kind: 'conflict' };
      // Read actual bytes as well as provider checksum metadata before acknowledging.
      if (!await this.readVerified(object)) return { kind: 'unknown' };
      return { kind: result ? 'created' : 'already_matching', receipt: stored };
    } catch (error) {
      return { kind: error instanceof MediaIntegrityError ? 'conflict' : 'unknown' };
    }
  }
  async stat(key: string): Promise<ObjectReceipt | null> {
    const object = await this.#bounded(this.#bucket.head(key));
    return object ? receipt(object) : null;
  }
  async readVerified(expected: ObjectIdentity): Promise<Uint8Array | null> {
    const deadline = Date.now()+this.#timeoutMs;
    const object = await this.#bounded(this.#bucket.get(expected.key));
    if (!object) return null;
    const reader = object.body.getReader();
    try {
      if (!matchesObject(receipt(object), expected)) throw new MediaIntegrityError();
      const output = new Uint8Array(expected.bytes);
      let offset = 0;
      for (;;) {
        if (Date.now()>=deadline) throw new Error('Media storage deadline exceeded');
        const part = await this.#bounded(reader.read(),deadline-Date.now());
        if (part.done) break;
        if (offset + part.value.byteLength > output.length) throw new MediaIntegrityError();
        output.set(part.value, offset); offset += part.value.byteLength;
      }
      if (offset !== output.length) throw new MediaIntegrityError();
      await verifyMediaBytes(expected, output);
      return output;
    } finally { await this.#bounded(reader.cancel()).catch(() => {}); }
  }
  async remove(key: string): Promise<void> { await this.#bounded(this.#bucket.delete(key)); }
}
