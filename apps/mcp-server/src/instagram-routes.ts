import { InstagramProviderStore, InstagramStore } from '@aiwebc/data';
import { HttpError, type Identity } from '@aiwebc/identity';
import { AccessDenied, clearInstagramBrowserCookie, clearInstagramCallbackResultCookie, instagramCookieName,
  parseInstagramCallback, readInstagramBrowserProof, readInstagramCallbackResult,
  sealInstagramCallbackResult, hashInstagramUserId, verifyMetaSignedRequest } from '@aiwebc/security';
import type { D1Database } from '@cloudflare/workers-types';
import { INSTAGRAM_DATA_DELETION_PATH, INSTAGRAM_DEAUTHORIZE_PATH, INSTAGRAM_DELETION_STATUS_PATH,
  type InstagramRuntime, type InstagramProviderRuntime } from './instagram-config.ts';
import { InstagramCompletionFailure, InstagramService } from './instagram-service.ts';

export const INSTAGRAM_RETURN_PATH = '/?instagram=return';
export const INSTAGRAM_FAILED_PATH = '/?instagram=failed';

function sensitiveHeaders(): Headers {
  return new Headers({ 'cache-control': 'no-store', 'referrer-policy': 'no-referrer',
    'content-security-policy': "default-src 'none'; frame-ancestors 'none'", 'x-content-type-options': 'nosniff' });
}

function requireAppOrigin(request: Request, runtime: InstagramRuntime): void {
  if (new URL(request.url).origin !== runtime.origin)
    throw new HttpError(409, 'Instagram connection requires the configured HTTPS origin');
}

function service(db: D1Database, identity: Identity, runtime: InstagramRuntime, now: () => number): InstagramService {
  return new InstagramService(new InstagramStore(db, identity), runtime.cipher, runtime.adapter, runtime.redirectUri, now);
}

function safeDiagnostic(error: unknown): string {
  if (error instanceof InstagramCompletionFailure) return error.stage;
  if (error instanceof HttpError) return `http_${error.status}`;
  if (error instanceof AccessDenied) return 'access_denied';
  return 'internal_failure';
}

function toErrorResponse(error: unknown, fallback = 'Instagram request failed'): Response {
  console.error(`[Instagram OAuth] request failed: ${safeDiagnostic(error)}`);
  const [status, message] = error instanceof HttpError ? [error.status, error.message]
    : error instanceof AccessDenied ? [403, 'Forbidden'] : [502, fallback];
  const headers = sensitiveHeaders();
  headers.set('content-type', 'application/json');
  return new Response(JSON.stringify({ error: message }), { status, headers });
}

/**
 * Unauthenticated provider return. No D1 write, provider call or logging happens here: the parsed result is
 * sealed into a short-lived cookie and the browser is sent to a fixed clean path without code/state.
 */
export async function handleInstagramCallbackRedirect(request: Request, runtime: InstagramRuntime,
  now: number): Promise<Response> {
  const headers = sensitiveHeaders();
  let location = INSTAGRAM_FAILED_PATH;
  try {
    const callback = parseInstagramCallback(request, runtime.redirectUri);
    const browserNonce = readInstagramBrowserProof(request.headers.get('cookie'), callback.state);
    headers.append('set-cookie', await sealInstagramCallbackResult(runtime.cipher, callback, browserNonce, now));
    location = INSTAGRAM_RETURN_PATH;
  } catch {
    // Generic outcome only; provider error text and query values are never reflected.
  }
  headers.set('location', location);
  return new Response(null, { status: 303, headers });
}

export async function startInstagramConnection(request: Request, input: Record<string, unknown>, org: string,
  db: D1Database, identity: Identity, runtime: InstagramRuntime, now: () => number): Promise<Response> {
  requireAppOrigin(request, runtime);
  if (Object.keys(input).length !== 1 || !Object.hasOwn(input, 'consent')) throw new HttpError(400, 'Invalid request');
  const { authorizationUrl, headers } = await service(db, identity, runtime, now).begin(org, input.consent);
  for (const [key, value] of sensitiveHeaders()) if (!headers.has(key)) headers.set(key, value);
  headers.set('content-type', 'application/json');
  return new Response(JSON.stringify({ authorizationUrl }), { status: 201, headers });
}

/** Authenticated completion: the verified Bearer identity, not the provider redirect, finishes the grant. */
export async function completeInstagramConnection(request: Request, input: Record<string, unknown>, org: string,
  db: D1Database, identity: Identity, runtime: InstagramRuntime, now: () => number): Promise<Response> {
  requireAppOrigin(request, runtime);
  const state = input.state;
  if (Object.keys(input).length !== 1 || typeof state !== 'string') throw new HttpError(400, 'Invalid request');
  try { instagramCookieName(state); } catch { throw new HttpError(400, 'Invalid request'); }
  const headers = sensitiveHeaders();
  headers.set('content-type', 'application/json');
  // Single-use cookies are cleared whatever the outcome; a failed attempt must be restarted.
  headers.append('set-cookie', clearInstagramBrowserCookie(state));
  headers.append('set-cookie', clearInstagramCallbackResultCookie(state));
  const cookieHeader = request.headers.get('cookie');
  try {
    let callback;
    try { callback = await readInstagramCallbackResult(runtime.cipher, cookieHeader, state, now()); }
    catch { throw new HttpError(400, 'Invalid Instagram callback'); }
    const connection = await service(db, identity, runtime, now).complete(org, callback, cookieHeader);
    return new Response(JSON.stringify({ connection }), { status: 201, headers });
  } catch (error) {
    console.error(`[Instagram OAuth] completion failed: ${safeDiagnostic(error)}`);
    const [status, message] = error instanceof HttpError ? [error.status, error.message]
      : error instanceof AccessDenied ? [403, 'Forbidden'] : [502, 'Instagram connection failed'];
    return new Response(JSON.stringify({ error: message }), { status, headers });
  }
}

export async function startInstagramPublishingUpgrade(request: Request, input: Record<string, unknown>, org: string,
  connectionId: string, db: D1Database, identity: Identity, runtime: InstagramRuntime, now: () => number): Promise<Response> {
  requireAppOrigin(request, runtime);
  if (!connectionId || typeof connectionId !== 'string') throw new HttpError(400, 'Invalid request');
  if (Object.keys(input).length !== 1 || !Object.hasOwn(input, 'consent')) throw new HttpError(400, 'Invalid request');
  const { authorizationUrl, headers } = await service(db, identity, runtime, now).beginPublishingUpgrade(org, connectionId, input.consent);
  for (const [key, value] of sensitiveHeaders()) if (!headers.has(key)) headers.set(key, value);
  headers.set('content-type', 'application/json');
  return new Response(JSON.stringify({ authorizationUrl }), { status: 201, headers });
}

export async function completeInstagramPublishingUpgrade(request: Request, input: Record<string, unknown>, org: string,
  db: D1Database, identity: Identity, runtime: InstagramRuntime, now: () => number): Promise<Response> {
  requireAppOrigin(request, runtime);
  const state = input.state;
  if (Object.keys(input).length !== 1 || typeof state !== 'string') throw new HttpError(400, 'Invalid request');
  try { instagramCookieName(state); } catch { throw new HttpError(400, 'Invalid request'); }
  const headers = sensitiveHeaders();
  headers.set('content-type', 'application/json');
  headers.append('set-cookie', clearInstagramBrowserCookie(state));
  headers.append('set-cookie', clearInstagramCallbackResultCookie(state));
  const cookieHeader = request.headers.get('cookie');
  try {
    let callback;
    try { callback = await readInstagramCallbackResult(runtime.cipher, cookieHeader, state, now()); }
    catch { throw new HttpError(400, 'Invalid Instagram callback'); }
    const grant = await service(db, identity, runtime, now).completePublishingUpgrade(org, callback, cookieHeader);
    return new Response(JSON.stringify({ grant }), { status: 201, headers });
  } catch (error) {
    console.error(`[Instagram Publishing] completion failed: ${safeDiagnostic(error)}`);
    const [status, message] = error instanceof HttpError ? [error.status, error.message]
      : error instanceof AccessDenied ? [403, 'Forbidden'] : [502, 'Instagram publishing upgrade failed'];
    return new Response(JSON.stringify({ error: message }), { status, headers });
  }
}

export async function getInstagramPublishingCapability(request: Request, org: string, connectionId: string,
  db: D1Database, identity: Identity, runtime: InstagramRuntime, now: () => number): Promise<Response> {
  requireAppOrigin(request, runtime);
  if (!connectionId || typeof connectionId !== 'string') throw new HttpError(400, 'Connection ID required');
  try {
    const capability = await service(db, identity, runtime, now).publishingCapability(org, connectionId);
    const headers = sensitiveHeaders();
    headers.set('content-type', 'application/json');
    return new Response(JSON.stringify({ capability }), { status: 200, headers });
  } catch (error) {
    return toErrorResponse(error, 'Publishing capability unavailable');
  }
}

export async function listInstagramConnections(request: Request, org: string,
  db: D1Database, identity: Identity, runtime: InstagramRuntime, now: () => number): Promise<Response> {
  requireAppOrigin(request, runtime);
  try {
    const connections = await service(db, identity, runtime, now).connections(org);
    const headers = sensitiveHeaders();
    headers.set('content-type', 'application/json');
    return new Response(JSON.stringify({ connections }), { status: 200, headers });
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function getInstagramConnectionStatus(request: Request, org: string, id: string,
  db: D1Database, identity: Identity, runtime: InstagramRuntime, now: () => number): Promise<Response> {
  requireAppOrigin(request, runtime);
  try {
    const connection = await service(db, identity, runtime, now).lifecycle(org, id);
    const headers = sensitiveHeaders();
    headers.set('content-type', 'application/json');
    return new Response(JSON.stringify({ connection, status: connection }), { status: 200, headers });
  } catch (error) {
    return toErrorResponse(error, 'Connection unavailable');
  }
}

export async function refreshInstagramConnection(request: Request, org: string, id: string,
  db: D1Database, identity: Identity, runtime: InstagramRuntime, now: () => number): Promise<Response> {
  requireAppOrigin(request, runtime);
  try {
    const refreshed = await service(db, identity, runtime, now).refresh(org, id);
    const headers = sensitiveHeaders();
    headers.set('content-type', 'application/json');
    return new Response(JSON.stringify({ refreshed: true, connection: refreshed }), { status: 200, headers });
  } catch (error) {
    return toErrorResponse(error, 'Credential refresh unavailable');
  }
}

export async function getInstagramProfile(request: Request, org: string, id: string,
  db: D1Database, identity: Identity, runtime: InstagramRuntime, now: () => number): Promise<Response> {
  requireAppOrigin(request, runtime);
  try {
    const profile = await service(db, identity, runtime, now).profile(org, id);
    const headers = sensitiveHeaders();
    headers.set('content-type', 'application/json');
    return new Response(JSON.stringify({ profile }), { status: 200, headers });
  } catch (error) {
    return toErrorResponse(error, 'Instagram profile request failed');
  }
}

export async function disconnectInstagramConnection(request: Request, org: string, id: string,
  db: D1Database, identity: Identity, runtime: InstagramRuntime, now: () => number): Promise<Response> {
  requireAppOrigin(request, runtime);
  try {
    await service(db, identity, runtime, now).disconnect(org, id);
    const headers = sensitiveHeaders();
    headers.set('content-type', 'application/json');
    return new Response(JSON.stringify({ disconnected: true }), { status: 200, headers });
  } catch (error) {
    return toErrorResponse(error, 'Connection unavailable');
  }
}

const providerPaths = new Set([INSTAGRAM_DEAUTHORIZE_PATH, INSTAGRAM_DATA_DELETION_PATH, INSTAGRAM_DELETION_STATUS_PATH]);
export function isInstagramProviderPath(pathname: string): boolean { return providerPaths.has(pathname); }

function providerJson(body: unknown, status: number): Response {
  const headers = sensitiveHeaders();
  headers.set('content-type', 'application/json');
  return new Response(JSON.stringify(body), { status, headers });
}

const statusPage = (title: string, message: string) => `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${title}</title></head>
<body><main><h1>${title}</h1><p>${message}</p></main></body></html>`;

/**
 * Meta-initiated deauthorize / data-deletion callbacks and the public deletion status page. These are not
 * authenticated by Clerk: the only principal is a valid HMAC-SHA256 signed_request from Meta. Responses never
 * contain tenant, connection, user or credential data, and errors are generic.
 */
export async function handleInstagramProviderRequest(request: Request, url: URL, body: Uint8Array | null,
  db: D1Database, runtime: InstagramProviderRuntime, now: number): Promise<Response> {
  const store = new InstagramProviderStore(db);
  if (url.pathname === INSTAGRAM_DELETION_STATUS_PATH) {
    if (request.method !== 'GET') return providerJson({ error: 'Method not allowed' }, 405);
    const params = [...url.searchParams.keys()];
    const code = url.searchParams.get('id') ?? '';
    const record = params.length === 1 && params[0] === 'id' ? await store.deletionStatus(code) : null;
    const headers = sensitiveHeaders();
    headers.set('content-type', 'text/html; charset=utf-8');
    // Only the server-generated, already-validated hex code is reflected.
    return record
      ? new Response(statusPage('Data deletion completed', `Confirmation code ${record.confirmationCode}: the Instagram ` +
          'connection data held by WebC Agent for this account has been deleted.'), { status: 200, headers })
      : new Response(statusPage('Request not found', 'No deletion request matches this confirmation code.'), { status: 404, headers });
  }
  if (request.method !== 'POST') return providerJson({ error: 'Method not allowed' }, 405);
  if (request.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() !== 'application/x-www-form-urlencoded' || !body)
    return providerJson({ error: 'Invalid request' }, 400);
  let signed;
  let userHash: string;
  try {
    signed = await verifyMetaSignedRequest(new TextDecoder('utf-8', { fatal: true }).decode(body), runtime.signedRequestKey, now);
    userHash = await hashInstagramUserId(signed.userId);
  } catch { return providerJson({ error: 'Invalid request' }, 400); }
  try {
    if (!runtime.idsVerified) {
      await store.observe(url.pathname === INSTAGRAM_DEAUTHORIZE_PATH ? 'deauthorize' : 'data-deletion',
        userHash, signed.issuedAt, now);
      // Never acknowledge deletion when the app's ID namespace is unverified. Meta may retry.
      return providerJson({ error: 'Request unavailable' }, 503);
    }
    if (url.pathname === INSTAGRAM_DEAUTHORIZE_PATH) {
      await store.deauthorize(userHash, signed.issuedAt, signed.requestHash, now);
      return providerJson({}, 200);
    }
    const record = await store.deleteData(userHash, signed.issuedAt, signed.requestHash, now);
    return providerJson({ url: `${runtime.origin}${INSTAGRAM_DELETION_STATUS_PATH}?id=${record.confirmationCode}`,
      confirmation_code: record.confirmationCode }, 200);
  } catch { return providerJson({ error: 'Request unavailable' }, 503); }
}
