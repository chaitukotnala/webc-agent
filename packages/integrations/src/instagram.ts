export const INSTAGRAM_SCOPE = 'instagram_business_basic' as const;
export interface InstagramConfig { appId: string; appSecret: string; redirectUri: string }
export interface InstagramProfile { userId: string; username: string }
export interface InstagramGrant { accessToken: string; scope: typeof INSTAGRAM_SCOPE }
export interface InstagramReadAdapter {
  authorizeUrl(state: string): string;
  exchange(code: string): Promise<InstagramGrant>;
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
      if (!response.ok) { await response.body?.cancel(); throw new Error(); }
      const reader = response.body?.getReader();
      if (!reader) throw new Error();
      let size = 0;
      const chunks: Uint8Array[] = [];
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          size += value.byteLength;
          if (size > 32_768) { await reader.cancel(); throw new Error(); }
          chunks.push(value);
        }
      } finally { reader.releaseLock(); }
      const buffer = new Uint8Array(size);
      let offset = 0;
      for (const chunk of chunks) { buffer.set(chunk, offset); offset += chunk.length; }
      return object(JSON.parse(new TextDecoder().decode(buffer)));
    } catch { throw new Error('Provider request failed'); }
  }
  async exchange(code: string): Promise<InstagramGrant> {
    if (!code || code.length > 4096) throw new Error('Invalid authorization response');
    const form = new FormData();
    for (const [key,value] of Object.entries({ client_id: this.#config.appId, client_secret: this.#config.appSecret,
      grant_type: 'authorization_code', redirect_uri: this.#config.redirectUri, code })) form.set(key,value);
    const response = await this.#request('https://api.instagram.com/oauth/access_token', { method: 'POST', body: form });
    const grant = object(Array.isArray(response.data) ? response.data[0] : response);
    const permissions = typeof grant.permissions === 'string' ? grant.permissions.split(',').map(x=>x.trim()) : [];
    if (typeof grant.access_token !== 'string' || !grant.access_token || grant.access_token.length > 8192 ||
      !permissions.includes(INSTAGRAM_SCOPE)) throw new Error('Required Instagram permission was not granted');
    return { accessToken: grant.access_token, scope: INSTAGRAM_SCOPE };
  }
  async profile(token: string): Promise<InstagramProfile> {
    // Token in Authorization, never a URL/query that could enter URL logs.
    const result = await this.#request('https://graph.instagram.com/v25.0/me?fields=user_id,username',
      { method: 'GET', headers: { authorization: 'Bearer ' + token } });
    if (typeof result.user_id !== 'string' || !/^\d{1,32}$/.test(result.user_id) ||
      typeof result.username !== 'string' || !/^[\w.]{1,30}$/.test(result.username))
      throw new Error('Invalid Instagram profile');
    return { userId: result.user_id, username: result.username };
  }
}
