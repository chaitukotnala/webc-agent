import { verifyToken } from '@clerk/backend';

export interface Identity { readonly subject: string; readonly tokenId: string;
  /** Internal persisted job delegation. Never produced by browser authentication. */
  readonly execution?:{readonly kind:'scheduled';readonly organizationId:string;readonly jobId:string;readonly runId:string};
}
const clockSkewSeconds = 5;
export interface AuthConfig {
  CLERK_JWT_KEY?: string;
  CLERK_ISSUER?: string;
  CLERK_AUDIENCE?: string;
}
export class HttpError extends Error {
  readonly status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}
export const authorizedParties = ['http://127.0.0.1:8788', 'http://localhost:8788',
  'http://127.0.0.1:5173', 'http://localhost:5173'];

/** Bearer-only, first-party session boundary. No unverified claims escape this function.
 * extraParties is server configuration only (the opted-in HTTPS app origin), never request input. */
export async function authenticate(request: Request, config: AuthConfig,
  extraParties: readonly string[] = [], allowLocalParties = true): Promise<Identity> {
  if (extraParties.some(party => !/^https:\/\/[a-z0-9.-]+$/.test(party)))
    throw new HttpError(503, 'Authentication is not configured');
  const parties = [...(allowLocalParties ? authorizedParties : []), ...extraParties];
  const header = request.headers.get('authorization');
  if (!header || !/^Bearer [A-Za-z0-9_.-]+$/.test(header) || header.length > 8192)
    throw new HttpError(401, 'Authentication required');
  if (!config.CLERK_JWT_KEY?.includes('BEGIN PUBLIC KEY') ||
      !config.CLERK_ISSUER?.startsWith('https://') || !config.CLERK_AUDIENCE)
    throw new HttpError(503, 'Authentication is not configured');
  try {
    const token = header.slice(7);
    const claims = await verifyToken(token, {
      jwtKey: config.CLERK_JWT_KEY.replace(/\\n/g, '\n'),
      issuer: config.CLERK_ISSUER,
      audience: config.CLERK_AUDIENCE,
      authorizedParties: parties,
      clockSkewInMs: clockSkewSeconds * 1000,
      headerType: 'JWT'
    });
    const now = Math.floor(Date.now() / 1000);
    // Clerk JWT-template tokens carry no `sid`; require the template's default claims instead.
    const jti: unknown = claims.jti;
    if (typeof claims.sub !== 'string' || !claims.sub.startsWith('user_') ||
        typeof jti !== 'string' || jti.length < 8 || jti.length > 128 ||
        claims.iss !== config.CLERK_ISSUER || typeof claims.azp !== 'string' ||
        !parties.includes(claims.azp) ||
        typeof claims.exp !== 'number' || typeof claims.iat !== 'number' ||
        typeof claims.nbf !== 'number' || claims.exp <= now - clockSkewSeconds ||
        claims.nbf > now + clockSkewSeconds || claims.iat > now + clockSkewSeconds ||
        claims.exp <= claims.iat ||
        (claims.sts !== undefined && claims.sts !== 'active'))
      throw new Error('Invalid session');
    return Object.freeze({ subject: claims.sub, tokenId: jti });
  } catch {
    // Never include SDK error objects: these may contain token/claim details.
    throw new HttpError(401, 'Authentication required');
  }
}
