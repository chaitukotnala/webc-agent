export const INSTAGRAM_SCOPE = 'instagram_business_basic' as const;
export interface InstagramConfig { appId: string; appSecret: string; redirectUri: string }
export interface InstagramProfile { userId: string; username: string }
export interface InstagramGrant { accessToken: string; scope: typeof INSTAGRAM_SCOPE; userId: string }
/** Long-lived token as returned by Meta; expiresIn is in seconds from the provider's response. */
export interface InstagramLongLivedToken { accessToken: string; expiresIn: number }
export const INSTAGRAM_MIN_EXPIRES_IN = 3600;
export const INSTAGRAM_MAX_EXPIRES_IN = 61 * 86_400;
export interface InstagramReadAdapter {
  authorizeUrl(state: string): string;
  exchange(code: string): Promise<InstagramGrant>;
  longLived(shortLivedToken: string): Promise<InstagramLongLivedToken>;
  refresh(longLivedToken: string): Promise<InstagramLongLivedToken>;
  profile(token: string): Promise<InstagramProfile>;
}
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Provider request failed');
  return value as Record<string, unknown>;
}

/** Fixed official endpoints; transport is injected explicitly. Not wired to live application routes. */
export class MetaInstagramAdapter implements InstagramReadAdapter {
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
  async #request(url: string, init: RequestInit): Promise<Record<string, unknown>> {
    try {
      const response = await this.#fetch(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(10_000) });
      if (!response.ok) {
        let errorCategory = `HTTP ${response.status}`;
        try {
          const reader = response.body?.getReader();
          if (reader) {
            let errSize = 0;
            const errChunks: Uint8Array[] = [];
            for (;;) {
              const { value, done } = await reader.read();
              if (done) break;
              errSize += value.byteLength;
              if (errSize > 4096) { await reader.cancel(); break; }
              errChunks.push(value);
            }
            reader.releaseLock();
            const errBuffer = new Uint8Array(errSize);
            let errOffset = 0;
            for (const chunk of errChunks) { errBuffer.set(chunk, errOffset); errOffset += chunk.length; }
            const errJson = JSON.parse(new TextDecoder().decode(errBuffer));
            if (errJson && typeof errJson === 'object' && errJson.error && typeof errJson.error === 'object') {
              const err = errJson.error as Record<string, unknown>;
              const type = typeof err.type === 'string' && /^[\w]+$/.test(err.type) ? err.type : '';
              const code = typeof err.code === 'number' ? String(err.code) : '';
              const subcode = typeof err.error_subcode === 'number' ? `:${err.error_subcode}` : '';
              if (type || code) errorCategory += ` (${type || 'Error'}:${code}${subcode})`;
            }
          }
        } catch {
          await response.body?.cancel().catch(() => undefined);
        }
        console.error(`[Instagram Provider] request failed: ${errorCategory}`);
        throw new Error('Provider request failed');
      }
      const reader = response.body?.getReader();
      if (!reader) throw new Error('Provider request failed');
      let size = 0;
      const chunks: Uint8Array[] = [];
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          size += value.byteLength;
          if (size > 32_768) { await reader.cancel(); throw new Error('Provider request failed'); }
          chunks.push(value);
        }
      } finally { reader.releaseLock(); }
      const buffer = new Uint8Array(size);
      let offset = 0;
      for (const chunk of chunks) { buffer.set(chunk, offset); offset += chunk.length; }
      return object(JSON.parse(new TextDecoder().decode(buffer)));
    } catch (error) {
      if (error instanceof Error && error.message === 'Provider request failed') throw error;
      throw new Error('Provider request failed');
    }
  }
  async exchange(code: string): Promise<InstagramGrant> {
    if (!code || code.length > 4096) throw new Error('Invalid authorization response');
    const body = new URLSearchParams({
      client_id: this.#config.appId,
      client_secret: this.#config.appSecret,
      grant_type: 'authorization_code',
      redirect_uri: this.#config.redirectUri,
      code
    });
    const response = await this.#request('https://api.instagram.com/oauth/access_token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body
    });
    const grant = object(Array.isArray(response.data) ? response.data[0] : response);
    const permissions = typeof grant.permissions === 'string'
      ? grant.permissions.split(',').map(x => x.trim())
      : Array.isArray(grant.permissions)
      ? grant.permissions.filter((x): x is string => typeof x === 'string')
      : null;
    if (permissions && !permissions.includes(INSTAGRAM_SCOPE)) {
      throw new Error('Required Instagram permission was not granted');
    }
    if (typeof grant.access_token !== 'string' || !grant.access_token || grant.access_token.length > 8192) {
      throw new Error('Invalid authorization response');
    }
    // App-scoped user ID: needed to match Meta deauthorize/data-deletion callbacks. Fail closed without it.
    const rawUser = grant.user_id;
    const userId = typeof rawUser === 'number' && Number.isSafeInteger(rawUser) && rawUser > 0 ? String(rawUser) : rawUser;
    if (typeof userId !== 'string' || !/^\d{1,32}$/.test(userId)) throw new Error('Invalid authorization response');
    return { accessToken: grant.access_token, scope: INSTAGRAM_SCOPE, userId };
  }
  // Meta documents these GETs with the token (and app secret) in the query. Never log or return these URLs.
  async longLived(shortLivedToken: string): Promise<InstagramLongLivedToken> {
    return this.#lifecycle('https://graph.instagram.com/access_token',
      { grant_type: 'ig_exchange_token', client_secret: this.#config.appSecret, access_token: shortLivedToken });
  }
  async refresh(longLivedToken: string): Promise<InstagramLongLivedToken> {
    return this.#lifecycle('https://graph.instagram.com/refresh_access_token',
      { grant_type: 'ig_refresh_token', access_token: longLivedToken });
  }
  async #lifecycle(endpoint: string, params: Record<string, string>): Promise<InstagramLongLivedToken> {
    if (!params.access_token || params.access_token.length > 8192) throw new Error('Credential unavailable');
    const url = new URL(endpoint);
    url.search = new URLSearchParams(params).toString();
    const result = await this.#request(url.href, { method: 'GET' });
    const expiresIn = result.expires_in;
    if (typeof result.access_token !== 'string' || !result.access_token || result.access_token.length > 8192 ||
      typeof result.token_type !== 'string' || result.token_type.toLowerCase() !== 'bearer' ||
      typeof expiresIn !== 'number' || !Number.isInteger(expiresIn) ||
      expiresIn < INSTAGRAM_MIN_EXPIRES_IN || expiresIn > INSTAGRAM_MAX_EXPIRES_IN)
      throw new Error('Invalid Instagram token response');
    return { accessToken: result.access_token, expiresIn };
  }
  async profile(token: string): Promise<InstagramProfile> {
    // Token in Authorization, never a URL/query that could enter URL logs.
    const result = await this.#request('https://graph.instagram.com/v25.0/me?fields=user_id,username',
      { method: 'GET', headers: { authorization: 'Bearer ' + token } });
    const rawUser = result.user_id ?? result.id;
    const userId = typeof rawUser === 'string'
      ? rawUser
      : typeof rawUser === 'number' && Number.isInteger(rawUser) && rawUser > 0
      ? String(rawUser)
      : typeof rawUser === 'bigint'
      ? rawUser.toString()
      : null;
    if (!userId || !/^\d{1,32}$/.test(userId) ||
      typeof result.username !== 'string' || !/^[\w.]{1,30}$/.test(result.username))
      throw new Error('Invalid Instagram profile');
    return { userId, username: result.username };
  }
}
