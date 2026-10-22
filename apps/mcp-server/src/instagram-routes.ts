import { InstagramStore } from '@aiwebc/data';
import { HttpError, type Identity } from '@aiwebc/identity';
import { AccessDenied, clearInstagramBrowserCookie, clearInstagramCallbackResultCookie, instagramCookieName,
  parseInstagramCallback, readInstagramBrowserProof, readInstagramCallbackResult,
  sealInstagramCallbackResult } from '@aiwebc/security';
import type { D1Database } from '@cloudflare/workers-types';
import type { InstagramRuntime } from './instagram-config.ts';
import { InstagramService } from './instagram-service.ts';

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

function toErrorResponse(error: unknown, fallback = 'Instagram request failed'): Response {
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
    const [status, message] = error instanceof HttpError ? [error.status, error.message]
      : error instanceof AccessDenied ? [403, 'Forbidden'] : [502, 'Instagram connection failed'];
    return new Response(JSON.stringify({ error: message }), { status, headers });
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
