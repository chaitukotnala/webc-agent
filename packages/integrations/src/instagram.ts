export const INSTAGRAM_SCOPE = 'instagram_business_basic' as const;
export const INSTAGRAM_PUBLISHING_SCOPES = [
  'instagram_business_basic',
  'instagram_business_content_publish'
] as const;
export type InstagramAccountType = 'BUSINESS' | 'CREATOR';
export interface InstagramConfig { appId: string; appSecret: string; redirectUri: string }
export interface InstagramProfile { userId: string; username: string }
export interface InstagramGrant { accessToken: string; scope: typeof INSTAGRAM_SCOPE; userId: string }
export interface InstagramPublishGrant { accessToken: string; scopes: readonly string[]; userId: string }
export interface InstagramPublishProfile { userId: string; appScopedUserId: string; username: string; accountType: InstagramAccountType }
/** Long-lived token as returned by Meta; expiresIn is in seconds from the provider's response. */
export interface InstagramLongLivedToken { accessToken: string; expiresIn: number }
export const INSTAGRAM_MIN_EXPIRES_IN = 3600;
export const INSTAGRAM_MAX_EXPIRES_IN = 61 * 86_400;
type ProviderOperation = 'authorization_code_exchange' | 'long_lived_token_exchange' | 'token_refresh' | 'profile_read';
class ProviderRequestFailure extends Error {}
export class InstagramProviderError extends Error {
  readonly reason: string;
  readonly operation: ProviderOperation;
  constructor(operation: ProviderOperation, reason: string, message: string) {
    super(message);
    this.name = 'Error';
    this.operation = operation;
    this.reason = reason;
  }
}
export interface InstagramReadAdapter {
  authorizeUrl(state: string): string;
  exchange(code: string): Promise<InstagramGrant>;
  longLived(shortLivedToken: string): Promise<InstagramLongLivedToken>;
  refresh(longLivedToken: string): Promise<InstagramLongLivedToken>;
  profile(token: string): Promise<InstagramProfile>;
}

export interface InstagramPublishAdapter extends InstagramReadAdapter {
  authorizePublishUrl(state: string): string;
  exchangePublish(code: string): Promise<InstagramPublishGrant>;
  profilePublish(token: string): Promise<InstagramPublishProfile>;
}

function invalidProviderResponse(operation: ProviderOperation, reason = 'invalid_response',
  message = 'Provider request failed'): InstagramProviderError {
  console.error(`[Instagram Provider] ${operation} failed: ${reason}`);
  return new InstagramProviderError(operation, reason, message);
}

class ProviderDiagnostic extends Error {
  readonly reason: string;
  constructor(reason: string) { super('Provider request failed'); this.reason = reason; }
}

// Meta can send Instagram-scoped IDs as JSON numbers above 2^53. Keep the exact wire digits
// (JSON.parse source text access) instead of a rounded double; non-integer literals stay numbers and fail.
function preserveIdDigits(key: string, value: unknown, context?: { source?: unknown }): unknown {
  return typeof value === 'number' && (key === 'user_id' || key === 'id') &&
    typeof context?.source === 'string' && /^\d{1,32}$/.test(context.source) ? context.source : value;
}

function instagramUserId(raw: unknown): { userId: string } | { reason: string } {
  if (raw === undefined || raw === null || raw === '') return { reason: 'user_id_missing' };
  if (typeof raw === 'number' && Number.isInteger(raw) && raw > 0 && !Number.isSafeInteger(raw))
    return { reason: 'user_id_unsafe_number' };
  const userId = typeof raw === 'number' && Number.isSafeInteger(raw) && raw > 0 ? String(raw) : raw;
  return typeof userId === 'string' && /^\d{1,32}$/.test(userId) ? { userId } : { reason: 'user_id_invalid_format' };
}

/** Fixed official endpoints; transport is injected explicitly. Not wired to live application routes. */
export class MetaInstagramAdapter implements InstagramPublishAdapter {
  readonly #config: InstagramConfig;
  readonly #fetch: typeof fetch;
  constructor(config: InstagramConfig, transport: typeof fetch) {
    const redirect = new URL(config.redirectUri);
    if (!/^\d+$/.test(config.appId) || !config.appSecret ||
      redirect.protocol !== 'https:' || redirect.username || redirect.password || redirect.search || redirect.hash)
      throw new Error('Invalid Instagram configuration');
    this.#config = Object.freeze({ ...config });
    this.#fetch = transport;
  }
  authorizeUrl(state: string): string {
    if (!/^[\w-]{43}$/.test(state)) throw new Error('Invalid connection state');
    const url = new URL('https://www.instagram.com/oauth/authorize');
    url.search = new URLSearchParams({ client_id: this.#config.appId, redirect_uri: this.#config.redirectUri,
      response_type: 'code', scope: INSTAGRAM_SCOPE, state, enable_fb_login: 'false' }).toString();
    return url.href;
  }
  authorizePublishUrl(state: string): string {
    if (!/^[\w-]{43}$/.test(state)) throw new Error('Invalid connection state');
    const url = new URL('https://www.instagram.com/oauth/authorize');
    url.search = new URLSearchParams({ client_id: this.#config.appId, redirect_uri: this.#config.redirectUri,
      response_type: 'code', scope: INSTAGRAM_PUBLISHING_SCOPES.join(','), state, enable_fb_login: 'false' }).toString();
    return url.href;
  }
  async #request(url: string, init: RequestInit, operation: ProviderOperation): Promise<Record<string, unknown>> {
    try {
      const response = await this.#fetch(url, { ...init, redirect: 'manual', signal: AbortSignal.timeout(10_000) });
      if ((response.status >= 300 && response.status < 400) || response.type === 'opaqueredirect') {
        await response.body?.cancel().catch(() => undefined);
        console.error(`[Instagram Provider] ${operation} failed: redirect_rejected`);
        throw new ProviderRequestFailure();
      }
      if (!response.ok) {
        let errorCategory = `HTTP ${response.status}`;
        try {
          const reader = response.body?.getReader();
          if (reader) {
            let errSize = 0;
            const errChunks: Uint8Array[] = [];
            let truncated = false;
            for (;;) {
              const { value, done } = await reader.read();
              if (done) break;
              if (errSize + value.byteLength > 4096) {
                truncated = true;
                await reader.cancel();
                break;
              }
              errSize += value.byteLength;
              errChunks.push(value);
            }
            reader.releaseLock();
            if (!truncated) {
              const errBuffer = new Uint8Array(errSize);
              let errOffset = 0;
              for (const chunk of errChunks) { errBuffer.set(chunk, errOffset); errOffset += chunk.length; }
              const errJson = JSON.parse(new TextDecoder().decode(errBuffer));
              if (errJson && typeof errJson === 'object' && !Array.isArray(errJson)) {
                const root = errJson as Record<string, unknown>;
                const err = root.error && typeof root.error === 'object' && !Array.isArray(root.error)
                  ? root.error as Record<string, unknown> : root;
                const rawType = err.error_type ?? err.type;
                const type = typeof rawType === 'string' && /^[\w]+$/.test(rawType) ? rawType : '';
                const code = typeof err.code === 'number' && Number.isSafeInteger(err.code) ? String(err.code) : '';
                const subcode = typeof err.error_subcode === 'number' && Number.isSafeInteger(err.error_subcode)
                  ? `:${err.error_subcode}` : '';
                if (type || code) errorCategory += ` (${type || 'Error'}:${code}${subcode})`;
              }
            }
          }
        } catch {
          await response.body?.cancel().catch(() => undefined);
        }
        console.error(`[Instagram Provider] ${operation} failed: ${errorCategory}`);
        throw new ProviderRequestFailure();
      }
      const reader = response.body?.getReader();
      if (!reader) throw new ProviderDiagnostic('response_body_missing');
      let size = 0;
      const chunks: Uint8Array[] = [];
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          size += value.byteLength;
          if (size > 32_768) { await reader.cancel(); throw new ProviderDiagnostic('response_too_large'); }
          chunks.push(value);
        }
      } finally { reader.releaseLock(); }
      const buffer = new Uint8Array(size);
      let offset = 0;
      for (const chunk of chunks) { buffer.set(chunk, offset); offset += chunk.length; }
      let parsed: unknown;
      try { parsed = JSON.parse(new TextDecoder().decode(buffer), preserveIdDigits); } catch {
        throw new ProviderDiagnostic('response_not_json');
      }
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new ProviderDiagnostic('response_not_object');
      return parsed as Record<string, unknown>;
    } catch (error) {
      if (error instanceof ProviderRequestFailure) throw new Error('Provider request failed');
      const reason = error instanceof ProviderDiagnostic ? error.reason : 'transport_or_invalid_response';
      console.error(`[Instagram Provider] ${operation} failed: ${reason}`);
      throw new Error('Provider request failed');
    }
  }
  async exchange(code: string): Promise<InstagramGrant> {
    if (!code || code.length > 4096) throw new Error('Invalid authorization response');
    const body = new FormData();
    for (const [key, value] of Object.entries({ client_id: this.#config.appId, client_secret: this.#config.appSecret,
      grant_type: 'authorization_code', redirect_uri: this.#config.redirectUri, code })) body.set(key, value);
    const response = await this.#request('https://api.instagram.com/oauth/access_token', {
      method: 'POST',
      body
    }, 'authorization_code_exchange');
    const candidate = Array.isArray(response.data) ? response.data[0] : response;
    if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate))
      throw invalidProviderResponse('authorization_code_exchange', 'grant_envelope_invalid', 'Invalid authorization response');
    const grant = candidate as Record<string, unknown>;
    const permissions = typeof grant.permissions === 'string'
      ? grant.permissions.split(',').map(x => x.trim())
      : Array.isArray(grant.permissions)
      ? grant.permissions.filter((x): x is string => typeof x === 'string')
      : null;
    if (permissions && !permissions.includes(INSTAGRAM_SCOPE)) {
      throw invalidProviderResponse('authorization_code_exchange', 'permission_mismatch',
        'Required Instagram permission was not granted');
    }
    if (typeof grant.access_token !== 'string' || !grant.access_token) {
      throw invalidProviderResponse('authorization_code_exchange', 'access_token_missing', 'Invalid authorization response');
    }
    if (grant.access_token.length > 8192) {
      throw invalidProviderResponse('authorization_code_exchange', 'access_token_too_long', 'Invalid authorization response');
    }
    // App-scoped user ID: needed to match Meta deauthorize/data-deletion callbacks. Fail closed without it.
    const user = instagramUserId(grant.user_id);
    if ('reason' in user) throw invalidProviderResponse('authorization_code_exchange', user.reason, 'Invalid authorization response');
    return { accessToken: grant.access_token, scope: INSTAGRAM_SCOPE, userId: user.userId };
  }
  // Meta documents these GETs with the token (and app secret) in the query. Never log or return these URLs.
  async longLived(shortLivedToken: string): Promise<InstagramLongLivedToken> {
    return this.#lifecycle('https://graph.instagram.com/access_token',
      { grant_type: 'ig_exchange_token', client_secret: this.#config.appSecret, access_token: shortLivedToken },
      'long_lived_token_exchange');
  }
  async refresh(longLivedToken: string): Promise<InstagramLongLivedToken> {
    return this.#lifecycle('https://graph.instagram.com/refresh_access_token',
      { grant_type: 'ig_refresh_token', access_token: longLivedToken }, 'token_refresh');
  }
  async #lifecycle(endpoint: string, params: Record<string, string>,
    operation: 'long_lived_token_exchange' | 'token_refresh'): Promise<InstagramLongLivedToken> {
    if (!params.access_token || params.access_token.length > 8192) throw new Error('Credential unavailable');
    const url = new URL(endpoint);
    url.search = new URLSearchParams(params).toString();
    const result = await this.#request(url.href, { method: 'GET' }, operation);
    const expiresIn = result.expires_in;
    if (typeof result.access_token !== 'string' || !result.access_token || result.access_token.length > 8192 ||
      typeof result.token_type !== 'string' || result.token_type.toLowerCase() !== 'bearer' ||
      typeof expiresIn !== 'number' || !Number.isInteger(expiresIn) ||
      expiresIn < INSTAGRAM_MIN_EXPIRES_IN || expiresIn > INSTAGRAM_MAX_EXPIRES_IN)
      throw invalidProviderResponse(operation, 'invalid_response', 'Invalid Instagram token response');
    return { accessToken: result.access_token, expiresIn };
  }
  async profile(token: string): Promise<InstagramProfile> {
    // Token in Authorization, never a URL/query that could enter URL logs.
    const response = await this.#request('https://graph.instagram.com/v25.0/me?fields=user_id,username',
      { method: 'GET', headers: { authorization: 'Bearer ' + token } }, 'profile_read');
    const candidate = Array.isArray(response.data) ? response.data[0] : response;
    if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate))
      throw invalidProviderResponse('profile_read', 'profile_envelope_invalid', 'Invalid Instagram profile');
    const result = candidate as Record<string, unknown>;
    const user = instagramUserId(result.user_id ?? result.id);
    if ('reason' in user) throw invalidProviderResponse('profile_read', user.reason, 'Invalid Instagram profile');
    if (typeof result.username !== 'string' || !/^[\w.]{1,30}$/.test(result.username))
      throw invalidProviderResponse('profile_read', 'username_invalid', 'Invalid Instagram profile');
    return { userId: user.userId, username: result.username };
  }
  async exchangePublish(code: string): Promise<InstagramPublishGrant> {
    if (!code || code.length > 4096) throw new Error('Invalid authorization response');
    const body = new FormData();
    for (const [key, value] of Object.entries({ client_id: this.#config.appId, client_secret: this.#config.appSecret,
      grant_type: 'authorization_code', redirect_uri: this.#config.redirectUri, code })) body.set(key, value);
    const response = await this.#request('https://api.instagram.com/oauth/access_token', {
      method: 'POST',
      body
    }, 'authorization_code_exchange');
    const candidate = Array.isArray(response.data) ? response.data[0] : response;
    if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate))
      throw invalidProviderResponse('authorization_code_exchange', 'grant_envelope_invalid', 'Invalid authorization response');
    const grant = candidate as Record<string, unknown>;
    const permissions: unknown = typeof grant.permissions === 'string'
      ? grant.permissions.split(',').map(x => x.trim()) : grant.permissions;
    if (!Array.isArray(permissions) || !permissions.length ||
      !permissions.every((x): x is string => typeof x === 'string' && /^[a-z_]+$/.test(x)) ||
      new Set(permissions).size !== permissions.length ||
      !permissions.includes('instagram_business_basic') || !permissions.includes('instagram_business_content_publish')) {
      throw invalidProviderResponse('authorization_code_exchange', 'missing_permission',
        'Required Instagram publishing permissions were not granted');
    }
    if (typeof grant.access_token !== 'string' || !grant.access_token) {
      throw invalidProviderResponse('authorization_code_exchange', 'access_token_missing', 'Invalid authorization response');
    }
    if (grant.access_token.length > 8192) {
      throw invalidProviderResponse('authorization_code_exchange', 'access_token_too_long', 'Invalid authorization response');
    }
    const user = instagramUserId(grant.user_id);
    if ('reason' in user) throw invalidProviderResponse('authorization_code_exchange', user.reason, 'Invalid authorization response');
    return { accessToken: grant.access_token, scopes: permissions, userId: user.userId };
  }
  async profilePublish(token: string): Promise<InstagramPublishProfile> {
    const response = await this.#request('https://graph.instagram.com/v25.0/me?fields=id,user_id,username,account_type',
      { method: 'GET', headers: { authorization: 'Bearer ' + token } }, 'profile_read');
    const candidate = Array.isArray(response.data) ? response.data[0] : response;
    if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate))
      throw invalidProviderResponse('profile_read', 'profile_envelope_invalid', 'Invalid Instagram profile');
    const result = candidate as Record<string, unknown>;
    const user = instagramUserId(result.user_id);
    if ('reason' in user) throw invalidProviderResponse('profile_read', user.reason, 'Invalid Instagram profile');
    const appUser = instagramUserId(result.id);
    if ('reason' in appUser) throw invalidProviderResponse('profile_read', 'app_scoped_id_missing_or_invalid', 'Invalid Instagram profile');
    if (typeof result.username !== 'string' || !/^[\w.]{1,30}$/.test(result.username))
      throw invalidProviderResponse('profile_read', 'username_invalid', 'Invalid Instagram profile');
    const rawAccountType = typeof result.account_type === 'string' ? result.account_type.trim().toUpperCase() : '';
    if (rawAccountType !== 'BUSINESS' && rawAccountType !== 'MEDIA_CREATOR') {
      throw invalidProviderResponse('profile_read', 'account_type_ineligible', 'Instagram account must be a Business or Creator account');
    }
    return { userId: user.userId, appScopedUserId: appUser.userId, username: result.username,
      accountType: rawAccountType === 'MEDIA_CREATOR' ? 'CREATOR' : 'BUSINESS' };
  }
}
