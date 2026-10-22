import { HttpError, type Identity } from '@aiwebc/identity';

export interface StagingEnv {
  APP_ENV?: string;
  APP_ORIGIN?: string;
  CLERK_AUDIENCE?: string;
  STAGING_ALLOWED_USER_IDS?: string;
  ALLOW_TEST_IDENTITY?: string;
  ASSETS?: { fetch(request: Request): Promise<Response> };
}
export interface StagingConfig { origin: string; allowedUsers: ReadonlySet<string> }

/** Explicit, isolated staging; never infer the deployment origin from Host or forwarded headers. */
export function stagingConfig(env: StagingEnv): StagingConfig | null {
  if (env.APP_ENV !== 'staging') return null;
  try {
    const origin = env.APP_ORIGIN ?? '';
    const url = new URL(origin);
    const users = (env.STAGING_ALLOWED_USER_IDS ?? '').split(',');
    if (url.origin !== origin || url.protocol !== 'https:' || url.port ||
        !/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/.test(url.hostname) ||
        url.hostname.endsWith('.localhost') || env.CLERK_AUDIENCE !== origin ||
        env.ALLOW_TEST_IDENTITY === 'true' || users.length > 10 ||
        users.some(id => !/^user_[A-Za-z0-9]{1,128}$/.test(id))) throw new Error();
    return { origin, allowedUsers: new Set(users) };
  } catch { throw new HttpError(503, 'Staging is not configured'); }
}

export function authorizeStaging(identity: Identity, config: StagingConfig | null): Identity {
  if (config && !config.allowedUsers.has(identity.subject)) throw new HttpError(403, 'Access unavailable');
  return identity;
}

export function stagingHeaders(response: Response): Response {
  const headers = new Headers(response.headers);
  headers.set('strict-transport-security', 'max-age=31536000');
  headers.set('x-content-type-options', 'nosniff');
  headers.set('referrer-policy', 'no-referrer');
  headers.set('x-frame-options', 'DENY');
  headers.set('x-robots-tag', 'noindex, nofollow');
  headers.set('permissions-policy', 'camera=(), microphone=(), geolocation=()');
  headers.set('cache-control', 'no-store');
  // Clerk development instances load scripts/frames remotely. A strict source policy must be
  // tested against the owner's chosen instance; these directives do not break its login flow.
  if (!headers.has('content-security-policy'))
    headers.set('content-security-policy', "base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self' https://*.clerk.accounts.dev");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}
