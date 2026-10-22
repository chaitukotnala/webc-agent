/**
 * Meta signed_request verification for the deauthorize and data-deletion callbacks.
 * Contract (official Data Deletion Request Callback page): signed_request = <b64url sig>.<b64url payload>,
 * sig = HMAC-SHA256(payload as encoded, app secret); payload JSON carries algorithm, issued_at, user_id.
 */
export const META_SIGNED_REQUEST_MAX_LENGTH = 4096;
export const META_SIGNED_REQUEST_MAX_AGE_MS = 7 * 86_400_000;
export const META_SIGNED_REQUEST_MAX_SKEW_MS = 5 * 60_000;

export interface MetaSignedRequest {
  /** Instagram app-scoped user ID as a decimal string. Never log or persist it in plaintext. */
  readonly userId: string;
  /** issued_at in milliseconds. */
  readonly issuedAt: number;
  /** SHA-256 (hex) of the encoded payload; a replay-stable, non-reversible request identifier. */
  readonly requestHash: string;
}

const invalid = () => new Error('Invalid signed request');
const segment = /^[A-Za-z0-9_-]+={0,2}$/;
const encoder = new TextEncoder();

function decode(value: string): Uint8Array<ArrayBuffer> {
  if (!segment.test(value)) throw invalid();
  const plain = value.replace(/=+$/, '').replaceAll('-', '+').replaceAll('_', '/');
  if (plain.length % 4 === 1) throw invalid();
  try { return Uint8Array.from(atob(plain + '='.repeat((4 - plain.length % 4) % 4)), c => c.charCodeAt(0)); }
  catch { throw invalid(); }
}

async function sha256Hex(value: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(value)));
  return Array.from(digest, b => b.toString(16).padStart(2, '0')).join('');
}

/** Non-extractable, verify-only HMAC key. The app secret itself is not retained by the caller's runtime. */
export async function importMetaSignedRequestKey(appSecret: string): Promise<CryptoKey> {
  if (!appSecret) throw new Error('Invalid Instagram configuration');
  return crypto.subtle.importKey('raw', encoder.encode(appSecret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
}

/** Domain-separated, app-scoped lookup key for provider-initiated callbacks; the raw ID is never stored. */
export async function hashInstagramUserId(userId: string): Promise<string> {
  if (!/^\d{1,32}$/.test(userId)) throw new Error('Invalid Instagram user');
  return sha256Hex('webc-instagram-asid-v1:' + userId);
}

/**
 * Parses an x-www-form-urlencoded body. Like Meta's reference parser, only signed_request is read and other
 * fields are ignored (they are not covered by the HMAC); a duplicated signed_request is ambiguous and rejected.
 * The signature is verified before the payload is decoded or parsed.
 */
export async function verifyMetaSignedRequest(body: string, key: CryptoKey, now: number): Promise<MetaSignedRequest> {
  if (body.length > META_SIGNED_REQUEST_MAX_LENGTH + 64) throw invalid();
  const form = new URLSearchParams(body);
  const values = form.getAll('signed_request');
  if (values.length !== 1) throw invalid();
  const signed = values[0]!;
  if (!signed || signed.length > META_SIGNED_REQUEST_MAX_LENGTH) throw invalid();
  const parts = signed.split('.');
  if (parts.length !== 2) throw invalid();
  const [encodedSig, encodedPayload] = parts as [string, string];
  const signature = decode(encodedSig);
  if (signature.byteLength !== 32 || !segment.test(encodedPayload)) throw invalid();
  if (!await crypto.subtle.verify('HMAC', key, signature, encoder.encode(encodedPayload))) throw invalid();

  let payload: unknown;
  try { payload = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(decode(encodedPayload))); }
  catch { throw invalid(); }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw invalid();
  const { algorithm, issued_at: issuedAt, user_id: rawUser } = payload as Record<string, unknown>;
  // Meta documents user_id as a string; a JSON number is accepted only when it is exact (same rule as the exchange).
  const userId = typeof rawUser === 'number' && Number.isSafeInteger(rawUser) && rawUser > 0 ? String(rawUser) : rawUser;
  if (typeof algorithm !== 'string' || algorithm.toUpperCase() !== 'HMAC-SHA256') throw invalid();
  if (typeof userId !== 'string' || !/^\d{1,32}$/.test(userId)) throw invalid();
  if (typeof issuedAt !== 'number' || !Number.isSafeInteger(issuedAt) || issuedAt <= 0) throw invalid();
  const issuedMs = issuedAt * 1000;
  if (issuedMs > now + META_SIGNED_REQUEST_MAX_SKEW_MS || issuedMs < now - META_SIGNED_REQUEST_MAX_AGE_MS) throw invalid();
  return { userId, issuedAt: issuedMs, requestHash: await sha256Hex(encodedPayload.replace(/=+$/, '')) };
}
