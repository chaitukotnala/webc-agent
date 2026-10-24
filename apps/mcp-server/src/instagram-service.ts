import { InstagramStore, type InstagramLifecycle, type InstagramPublishingCapability } from '@aiwebc/data';
import { HttpError } from '@aiwebc/identity';
import { CredentialCipher, hashOAuthState, newOAuthState, createInstagramBrowserProof,
  readInstagramBrowserProof, validateInstagramCallback, requireInstagramRedirect, hashInstagramUserId,
  INSTAGRAM_PUBLISHING_CIPHER_PURPOSE } from '@aiwebc/security';
import { type InstagramReadAdapter, type InstagramProfile, type InstagramPublishAdapter, InstagramProviderError } from '@aiwebc/integrations';

/** Stored expiry ends 10 minutes early: local receipt time is later than the provider's issuance. */
export const INSTAGRAM_EXPIRY_MARGIN_MS = 10 * 60_000;
const expiryFrom = (received: number, expiresIn: number) => received + expiresIn * 1000 - INSTAGRAM_EXPIRY_MARGIN_MS;

export type InstagramCompletionStage =
  | 'authorization_code_exchange'
  | 'provider_user_id_validation'
  | 'long_lived_token_exchange'
  | 'credential_encryption'
  | 'credential_storage'
  | 'profile_read';

export class InstagramCompletionFailure extends Error {
  readonly stage: InstagramCompletionStage;
  constructor(stage: InstagramCompletionStage) {
    super('Instagram completion failed');
    this.name = 'InstagramCompletionFailure';
    this.stage = stage;
  }
}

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
    let grant: Awaited<ReturnType<InstagramReadAdapter['exchange']>>;
    try { grant = await this.#adapter.exchange(input.code); }
    catch (error) {
      if (error instanceof HttpError) throw error;
      throw new InstagramCompletionFailure('authorization_code_exchange');
    }
    let providerUserHash: string;
    try { providerUserHash = await hashInstagramUserId(grant.userId); }
    catch { throw new InstagramCompletionFailure('provider_user_id_validation'); }
    // Upgrade before storing: the short-lived token never reaches D1; failure stores nothing (fail closed).
    await this.#store.reserve(org, this.#now());
    let token: Awaited<ReturnType<InstagramReadAdapter['longLived']>>;
    try { token = await this.#adapter.longLived(grant.accessToken); }
    catch (error) {
      if (error instanceof HttpError) throw error;
      throw new InstagramCompletionFailure('long_lived_token_exchange');
    }
    const received = this.#now();
    let ciphertext: string;
    try { ciphertext = await this.#cipher.seal(org, pending.connection_id, token.accessToken); }
    catch { throw new InstagramCompletionFailure('credential_encryption'); }
    try {
      await this.#store.save(org, pending, ciphertext, expiryFrom(received, token.expiresIn), received, providerUserHash);
    } catch (error) {
      if (error instanceof HttpError) throw error;
      throw new InstagramCompletionFailure('credential_storage');
    }
    return { id: pending.connection_id, status: 'connected' };
  }
  /** Owner/admin-initiated, single-flight refresh. Any failure keeps the previous credential. */
  async refresh(org: string, id: string): Promise<{ id: string; expiresAt: number }> {
    const claim = await this.#store.claimRefresh(org, id, this.#now());
    try {
      const current = await this.#cipher.open(org, id, claim.ciphertext);
      await this.#store.reserve(org, this.#now());
      const token = await this.#adapter.refresh(current);
      const received = this.#now();
      const ciphertext = await this.#cipher.seal(org, id, token.accessToken);
      const expiresAt = expiryFrom(received, token.expiresIn);
      // If disconnect, revocation or lease takeover happened in flight, this throws and the new token is dropped.
      await this.#store.commitRefresh(org, id, claim, ciphertext, expiresAt, received);
      return { id, expiresAt };
    } catch (error) {
      await this.#store.releaseRefresh(org, id, claim).catch(() => undefined);
      throw error;
    }
  }
  async connections(org: string): Promise<InstagramLifecycle[]> {
    return this.#store.connections(org, this.#now());
  }
  async lifecycle(org: string, id: string): Promise<InstagramLifecycle> {
    return this.#store.lifecycle(org, id, this.#now());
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
  async beginPublishingUpgrade(org: string, connectionId: string, consent: unknown): Promise<{ authorizationUrl: string; headers: Headers }> {
    if (consent !== 'publishing-v1') throw new HttpError(400, 'Explicit publishing consent required');
    const publishAdapter = this.#adapter as unknown as Partial<InstagramPublishAdapter>;
    if (!publishAdapter.authorizePublishUrl) throw new HttpError(503, 'Publishing authorization unavailable');
    await this.#store.reserve(org, this.#now(), connectionId);
    const state = newOAuthState();
    const authorizationUrl = publishAdapter.authorizePublishUrl(state);
    const proof = createInstagramBrowserProof(state);
    await this.#store.startPublishingUpgrade(
      org,
      connectionId,
      await hashOAuthState(state),
      this.#redirect,
      this.#now(),
      await hashOAuthState(proof.nonce)
    );
    return {
      authorizationUrl,
      headers: new Headers({
        'set-cookie': proof.setCookie,
        'cache-control': 'no-store',
        'referrer-policy': 'no-referrer'
      })
    };
  }
  async completePublishingUpgrade(org: string, callback: unknown, cookieHeader: string | null): Promise<{ connectionId: string; status: 'verified'; accountType: string }> {
    let input: ReturnType<typeof validateInstagramCallback>;
    let browserNonce: string;
    try {
      input = validateInstagramCallback(callback);
      browserNonce = readInstagramBrowserProof(cookieHeader, input.state);
    } catch { throw new HttpError(400, 'Invalid Instagram callback'); }

    const pending = await this.#store.consumePublishingUpgrade(
      org,
      await hashOAuthState(input.state),
      this.#redirect,
      this.#now(),
      await hashOAuthState(browserNonce)
    );

    if (input.denied) throw new HttpError(400, 'Instagram connection cancelled');
    if (!input.code) throw new HttpError(400, 'Missing authorization response');

    const publishAdapter = this.#adapter as unknown as Partial<InstagramPublishAdapter>;
    if (!publishAdapter.exchangePublish || !publishAdapter.profilePublish) {
      throw new HttpError(503, 'Publishing authorization unavailable');
    }

    await this.#store.reserve(org, this.#now());
    let grant: Awaited<ReturnType<InstagramPublishAdapter['exchangePublish']>>;
    try {
      grant = await publishAdapter.exchangePublish(input.code);
    } catch (error) {
      if (error instanceof InstagramProviderError && error.reason === 'missing_permission') {
        await this.#store.recordPublishingFailure(org, pending, 'missing_permission', this.#now()).catch(() => undefined);
        throw new HttpError(403, 'Required Instagram publishing permissions were not granted');
      }
      if (error instanceof HttpError) throw error;
      throw new InstagramCompletionFailure('authorization_code_exchange');
    }

    let exchangeUserHash: string;
    try {
      exchangeUserHash = await hashInstagramUserId(grant.userId);
    } catch {
      throw new InstagramCompletionFailure('provider_user_id_validation');
    }

    // Account mismatch: user logged in as a different IG user on Meta
    if (exchangeUserHash !== pending.provider_user_hash) {
      throw new HttpError(409, 'Instagram account does not match connected account');
    }

    // Verify Business or Creator account type
    await this.#store.reserve(org, this.#now(), pending.connection_id);
    let profile: Awaited<ReturnType<InstagramPublishAdapter['profilePublish']>>;
    try {
      profile = await publishAdapter.profilePublish(grant.accessToken);
    } catch (error) {
      if (error instanceof InstagramProviderError && error.reason === 'account_type_ineligible') {
        await this.#store.recordPublishingFailure(org, pending, 'identity_unverified', this.#now()).catch(() => undefined);
        throw new HttpError(400, 'Instagram account must be a Business or Creator account');
      }
      if (error instanceof HttpError) throw error;
      throw new InstagramCompletionFailure('profile_read');
    }

    if (profile.appScopedUserId !== grant.userId) throw new HttpError(409, 'Instagram account identity unverified');

    // Upgrade to long-lived token
    await this.#store.reserve(org, this.#now());
    let token: Awaited<ReturnType<InstagramReadAdapter['longLived']>>;
    try {
      token = await this.#adapter.longLived(grant.accessToken);
    } catch (error) {
      if (error instanceof HttpError) throw error;
      throw new InstagramCompletionFailure('long_lived_token_exchange');
    }

    const received = this.#now();
    // The credential being stored must represent the same verified account after token exchange.
    await this.#store.reserve(org, this.#now(), pending.connection_id);
    let longProfile: Awaited<ReturnType<InstagramPublishAdapter['profilePublish']>>;
    try { longProfile = await publishAdapter.profilePublish(token.accessToken); }
    catch { throw new InstagramCompletionFailure('profile_read'); }
    if (longProfile.appScopedUserId !== grant.userId || longProfile.userId !== profile.userId || longProfile.accountType !== profile.accountType)
      throw new HttpError(409, 'Instagram account identity unverified');
    let ciphertext: string;
    try {
      ciphertext = await this.#cipher.seal(org, pending.connection_id, token.accessToken, INSTAGRAM_PUBLISHING_CIPHER_PURPOSE);
    } catch {
      throw new InstagramCompletionFailure('credential_encryption');
    }

    try {
      await this.#store.savePublishingGrant(
        org,
        pending,
        exchangeUserHash,
        grant,
        profile,
        ciphertext,
        expiryFrom(received, token.expiresIn),
        this.#now()
      );
    } catch (error) {
      if (error instanceof HttpError) throw error;
      throw new InstagramCompletionFailure('credential_storage');
    }

    return { connectionId: pending.connection_id, status: 'verified', accountType: profile.accountType };
  }
  async publishingCapability(org: string, connectionId: string): Promise<InstagramPublishingCapability> {
    return this.#store.publishingCapability(org, connectionId, this.#now(), async (grant, expectedUserHash) => {
      try {
        if (!grant.app_scoped_user_id || !grant.ciphertext || await hashInstagramUserId(grant.app_scoped_user_id) !== expectedUserHash) return false;
        const token = await this.#cipher.open(org, connectionId, grant.ciphertext, INSTAGRAM_PUBLISHING_CIPHER_PURPOSE);
        return token.length > 0 && token.length <= 8192;
      } catch { return false; }
    });
  }
}
