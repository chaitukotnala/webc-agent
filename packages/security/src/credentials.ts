const encoder = new TextEncoder();
function base64(value: Uint8Array): string { return btoa(String.fromCharCode(...value)); }
function bytes(value: string): Uint8Array<ArrayBuffer> { return Uint8Array.from(atob(value), c => c.charCodeAt(0)); }
function base64url(value: Uint8Array): string { return base64(value).replaceAll('+','-').replaceAll('/','_').replaceAll('=',''); }
function fromBase64url(value: string): Uint8Array<ArrayBuffer> {
  if (!/^[A-Za-z0-9_-]*$/.test(value)) throw new Error();
  return bytes(value.replaceAll('-','+').replaceAll('_','/') + '='.repeat((4 - value.length % 4) % 4));
}

export async function hashOAuthState(state: string): Promise<string> {
  return base64(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(state))));
}
export function newOAuthState(): string {
  return base64(crypto.getRandomValues(new Uint8Array(32))).replaceAll('+','-').replaceAll('/','_').replaceAll('=','');
}

export const INSTAGRAM_BASIC_CIPHER_PURPOSE = 'webc-instagram-v1';
export const INSTAGRAM_PUBLISHING_CIPHER_PURPOSE = 'webc-instagram-publish-v1';

/** AES-GCM with tenant/provider/connection/key-version AAD. Key comes only from a server secret. */
export class CredentialCipher {
  readonly #key: CryptoKey;
  readonly #keyId: string;
  private constructor(key: CryptoKey, keyId: string) { this.#key = key; this.#keyId = keyId; }
  static async create(rawKey: Uint8Array, keyId: string): Promise<CredentialCipher> {
    if (rawKey.length !== 32 || !/^[a-zA-Z0-9_-]{1,32}$/.test(keyId)) throw new Error('Invalid credential key');
    const key = await crypto.subtle.importKey('raw', new Uint8Array(rawKey), 'AES-GCM', false, ['encrypt','decrypt']);
    return new CredentialCipher(key, keyId);
  }
  #aad(org: string, id: string, purpose: string = INSTAGRAM_BASIC_CIPHER_PURPOSE): Uint8Array<ArrayBuffer> {
    return encoder.encode(JSON.stringify([purpose, this.#keyId, org, id]));
  }
  async seal(org: string, id: string, token: string, purpose: string = INSTAGRAM_BASIC_CIPHER_PURPOSE): Promise<string> {
    if (!token || token.length > 8192) throw new Error('Invalid provider credential');
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: this.#aad(org, id, purpose) }, this.#key, encoder.encode(token));
    return JSON.stringify({ v: 1, kid: this.#keyId, iv: base64(iv), data: base64(new Uint8Array(encrypted)) });
  }
  async open(org: string, id: string, envelope: string, purpose: string = INSTAGRAM_BASIC_CIPHER_PURPOSE): Promise<string> {
    try {
      if (envelope.length > 16000) throw new Error();
      const value = JSON.parse(envelope) as { v: unknown; kid: unknown; iv: string; data: string };
      if (value.v !== 1 || value.kid !== this.#keyId || bytes(value.iv).length !== 12) throw new Error();
      const clear = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(value.iv), additionalData: this.#aad(org, id, purpose) },
        this.#key, bytes(value.data));
      return new TextDecoder().decode(clear);
    } catch { throw new Error('Credential unavailable'); }
  }
  // Domain-separated from credential AAD: a callback result can never open as a stored credential.
  #callbackAad(state: string, browserNonce: string): Uint8Array<ArrayBuffer> {
    return encoder.encode(JSON.stringify(['webc-instagram-callback-v1', this.#keyId, state, browserNonce]));
  }
  /** Compact cookie-safe envelope: v1.<keyId>.<iv>.<ciphertext>, all base64url. */
  async sealCallback(state: string, browserNonce: string, payload: string): Promise<string> {
    if (!payload || payload.length > 2600) throw new Error('Invalid callback result');
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: this.#callbackAad(state, browserNonce) },
      this.#key, encoder.encode(payload));
    return ['v1', this.#keyId, base64url(iv), base64url(new Uint8Array(encrypted))].join('.');
  }
  async openCallback(state: string, browserNonce: string, sealed: string): Promise<string> {
    try {
      const parts = sealed.split('.');
      if (sealed.length > 4000 || parts.length !== 4 || parts[0] !== 'v1' || parts[1] !== this.#keyId) throw new Error();
      const iv = fromBase64url(parts[2]!);
      if (iv.length !== 12) throw new Error();
      const clear = await crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData: this.#callbackAad(state, browserNonce) },
        this.#key, fromBase64url(parts[3]!));
      return new TextDecoder().decode(clear);
    } catch { throw new Error('Callback result unavailable'); }
  }
}
