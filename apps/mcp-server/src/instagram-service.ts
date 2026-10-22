import { InstagramStore } from '@aiwebc/data';
import { HttpError } from '@aiwebc/identity';
import { CredentialCipher, hashOAuthState, newOAuthState, createInstagramBrowserProof,
  readInstagramBrowserProof, validateInstagramCallback, requireInstagramRedirect } from '@aiwebc/security';
import type { InstagramReadAdapter, InstagramProfile } from '@aiwebc/integrations';

/** Constructed per request by instagram-routes.ts only when the server-side Instagram config is complete.
 * Only a verified server Identity may construct its InstagramStore. No model-supplied principals. */
export class InstagramService {
  readonly #store: InstagramStore;
  readonly #cipher: CredentialCipher;
  readonly #adapter: InstagramReadAdapter;
  readonly #redirect: string;
  readonly #now: () => number;
  constructor(store: InstagramStore, cipher: CredentialCipher, adapter: InstagramReadAdapter,
    redirect: string, now: () => number = Date.now) {
    requireInstagramRedirect(redirect);
    this.#store = store; this.#cipher = cipher; this.#adapter = adapter; this.#redirect = redirect; this.#now = now;
  }
  async begin(org: string, consent: unknown): Promise<{ authorizationUrl: string; headers: Headers }> {
    await this.#store.authorize(org);
    if (consent !== 'profile-v1') throw new HttpError(400, 'Explicit profile consent required');
    await this.#store.reserve(org, this.#now());
    const state = newOAuthState();
    const authorizationUrl = this.#adapter.authorizeUrl(state);
    const proof = createInstagramBrowserProof(state);
    await this.#store.start(org, await hashOAuthState(state), this.#redirect, crypto.randomUUID(), this.#now(), await hashOAuthState(proof.nonce));
    // Server-only transport contract: never serialize these headers into API/tool data.
    return { authorizationUrl, headers: new Headers({ 'set-cookie': proof.setCookie,
      'cache-control': 'no-store', 'referrer-policy': 'no-referrer' }) };
  }
  async complete(org: string, callback: unknown, cookieHeader: string | null): Promise<{ id: string; status: 'connected' }> {
    let input: ReturnType<typeof validateInstagramCallback>;
    let browserNonce: string;
    try {
      input = validateInstagramCallback(callback);
      browserNonce = readInstagramBrowserProof(cookieHeader, input.state);
    } catch { throw new HttpError(400, 'Invalid Instagram callback'); }
    const pending = await this.#store.consume(org, await hashOAuthState(input.state), this.#redirect,
      this.#now(), await hashOAuthState(browserNonce));
    if (input.denied) throw new HttpError(400, 'Instagram connection cancelled');
    if (!input.code) throw new HttpError(400, 'Missing authorization response');
    await this.#store.reserve(org, this.#now());
    const grant = await this.#adapter.exchange(input.code);
    // Conservative short-lived grant; refresh/long-lived exchange intentionally not implemented.
    const ciphertext = await this.#cipher.seal(org, pending.connection_id, grant.accessToken);
    await this.#store.save(org, pending, ciphertext, this.#now() + 30 * 60_000, this.#now());
    return { id: pending.connection_id, status: 'connected' };
  }
  async profile(org: string, id: string): Promise<InstagramProfile> {
    const row = await this.#store.credential(org, id, this.#now());
    const token = await this.#cipher.open(org, id, row.ciphertext);
    await this.#store.reserve(org, this.#now(), id);
    const profile = await this.#adapter.profile(token);
    // Drop in-flight results if membership, consent or connection changed.
    await this.#store.credential(org, id, this.#now());
    return profile;
  }
  async disconnect(org: string, id: string): Promise<void> {
    await this.#store.disconnect(org, id);
    // Local destruction only: provider-side revocation remains an explicit M2 gate.
  }
}
