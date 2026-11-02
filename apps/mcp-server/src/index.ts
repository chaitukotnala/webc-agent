import { localPrincipal } from '@aiwebc/security';
import { MAX_UPLOAD_BYTES } from '@aiwebc/security';
import type { MediaEnv } from './media-config.ts';
import type {ProcessorAppEnv} from './processor-app-config.ts';
import { authenticate, HttpError, type Identity } from '@aiwebc/identity';
import type { D1Database } from '@cloudflare/workers-types';
import { handleApiRequest } from './api.ts';
import {localStudioEnabled,localStudioSetup,type LocalStudioEnv} from './local-studio.ts';
import {scheduledPublishing,type SchedulerEnv} from './publishing-scheduler.ts';
import {isMediaDeliveryPath,mediaDeliveryError} from './media-delivery.ts';
import {loadMediaDelivery,type MediaDeliveryEnv} from './media-delivery-config.ts';
import {trustedJpegVerifier,type TrustedJpegVerifier} from './trusted-media.ts';
import type {MediaVerificationService} from './media-verification.ts';
import { loadInstagramSetup, loadInstagramProviderSetup, type InstagramEnv } from './instagram-config.ts';
import { handleInstagramCallbackRedirect, handleInstagramProviderRequest, isInstagramProviderPath } from './instagram-routes.ts';
import { createAuthenticatedHandler, createHandler } from './server.ts';
import { stagingConfig, authorizeStaging, stagingHeaders, checkStagingIngress, type StagingEnv } from './staging.ts';

export interface Env extends InstagramEnv, StagingEnv, MediaEnv, LocalStudioEnv, MediaDeliveryEnv, SchedulerEnv, ProcessorAppEnv {
  APP_ENV?: string;
  ALLOW_TEST_IDENTITY?: string;
  CLERK_JWT_KEY?: string;
  CLERK_ISSUER?: string;
  CLERK_AUDIENCE?: string;
  DB?: D1Database;
}

const allowedOrigins = new Set([
  'http://127.0.0.1:8788',
  'http://localhost:8788',
  'http://127.0.0.1:5173',
  'http://localhost:5173'
]);
const maxBodyBytes = 16_384;
const maxMediaBytes = MAX_UPLOAD_BYTES;

function json(body: unknown, status: number, headers?: HeadersInit): Response {
  const responseHeaders = new Headers(headers);
  responseHeaders.set('cache-control', 'no-store');
  return Response.json(body, { status, headers: responseHeaders });
}

async function boundedBody(request: Request, limit = maxBodyBytes): Promise<Uint8Array> {
  const reader = request.body?.getReader();
  if (!reader) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) {
        await reader.cancel();
        throw new HttpError(413, 'Request body rejected');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const body = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

function corsHeaders(origin: string | null): Headers {
  const headers = new Headers();
  if (origin && allowedOrigins.has(origin)) {
    headers.set('access-control-allow-origin', origin);
    headers.set('access-control-allow-methods', 'GET, POST, PATCH, DELETE, OPTIONS');
    headers.set('access-control-allow-headers', 'authorization, content-type');
    headers.set('access-control-max-age', '600');
    headers.set('vary', 'Origin');
  }
  return headers;
}

function responseWithCors(response: Response, origin: string | null): Response {
  const headers = new Headers(response.headers);
  for (const [key, value] of corsHeaders(origin)) headers.set(key, value);
  headers.set('cache-control', 'no-store');
  return new Response(response.body, { status: response.status, headers });
}

function isTestIdentityEnabled(env: Env, url: URL): boolean {
  return env.APP_ENV === 'test' && env.ALLOW_TEST_IDENTITY === 'true' &&
    (url.hostname === '127.0.0.1' || url.hostname === 'localhost');
}

async function resolveIdentity(request: Request, env: Env, url: URL,
  extraParties: readonly string[]): Promise<Identity | null> {
  if (isTestIdentityEnabled(env, url)) return null;
  return authorizeStaging(await authenticate(request, env, extraParties, env.APP_ENV !== 'staging'), stagingConfig(env));
}

function createSafeRequest(request: Request, body: Uint8Array, isBinary = false): Request {
  const headers = new Headers(request.headers);
  headers.delete('content-length');
  headers.delete('transfer-encoding');
  const init: RequestInit = { method: request.method, headers };
  if (request.method !== 'GET' && request.method !== 'HEAD')
    init.body = (isBinary ? body : new TextDecoder().decode(body)) as BodyInit;
  init.signal=request.signal;
  return new Request(request.url, init);
}

async function handleRequest(request: Request, env: Env, verifier:TrustedJpegVerifier|null,verification?:MediaVerificationService): Promise<Response> {
    const url = new URL(request.url);
    // Narrow capability ingress precedes Clerk, OAuth setup and SPA fallback. Configuration validates
    // the exact origin independently; no authentication failure can redirect a bearer capability URL.
    if(isMediaDeliveryPath(url.pathname)) {
      const delivery=await loadMediaDelivery(env,url,verifier,verification);
      return delivery?delivery.fetch(request):mediaDeliveryError(request,503);
    }
    const staging = stagingConfig(env);
    const testIdentityEnabled = isTestIdentityEnabled(env, url);
    const synthetic=localStudioEnabled(env,url);
    const instagram = synthetic?await localStudioSetup(env,url):await loadInstagramSetup(env);
    const appOrigin = staging?.origin ?? (!synthetic && instagram.status === 'ready' ? instagram.runtime.origin : null);
    if (staging ? url.origin !== staging.origin : ((!testIdentityEnabled && env.APP_ENV !== 'local') ||
        (!['http://127.0.0.1:8788', 'http://localhost:8788'].includes(url.origin) && url.origin !== appOrigin))
      )
      return json({ error: 'Local prototype only' }, 403);

    if (staging && instagram.status === 'ready' && instagram.runtime.origin !== staging.origin)
      return json({ error: 'Staging is not configured' }, 503);

    const host = request.headers.get('host');
    if (host && host !== url.host) return json({ error: 'Invalid host' }, 403);
    if (staging) {
      const ingressResponse = await checkStagingIngress(request, url, env);
      if (ingressResponse) return ingressResponse;
    }
    if (!synthetic && instagram.status === 'ready' && url.origin === instagram.runtime.origin &&
        url.pathname === instagram.runtime.callbackPath)
      return handleInstagramCallbackRedirect(request, instagram.runtime, Date.now());
    // Meta posts form-encoded server-to-server callbacks without an Origin; HMAC is the only principal.
    const provider = await loadInstagramProviderSetup(env);
    if (provider && url.origin === provider.origin && isInstagramProviderPath(url.pathname)) {
      if (!env.DB) return json({ error: 'Request unavailable' }, 503);
      // Oversize or unreadable bodies arrive as null and get the same generic, hardened 400.
      let providerBody: Uint8Array | null = null;
      if (request.method === 'POST') {
        try { providerBody = await boundedBody(request); }
        catch { providerBody = null; }
      }
      return handleInstagramProviderRequest(request, url, providerBody, env.DB, provider, Date.now());
    }
    const origin = request.headers.get('origin');
    if (origin !== null && (staging ? origin !== appOrigin : !allowedOrigins.has(origin) && origin !== appOrigin))
      return json({ error: 'Invalid origin' }, 403);
    if (testIdentityEnabled && request.headers.has('authorization'))
      return json({ error: 'Test identity does not accept bearer tokens' }, 403);
    if (request.headers.has('x-tenant-id')) return json({ error: 'Invalid tenant selector' }, 403);
    if (url.pathname === '/health' && request.method === 'GET')
      return json({ status: 'ok', mode: staging ? 'staging' : testIdentityEnabled ? 'test' : 'local-mock', codeMode: 'disabled' }, 200);

    const apiRoute = url.pathname === '/api' || url.pathname.startsWith('/api/');
    const routeError = (body: unknown, status: number) => {
      const response = json(body, status);
      return apiRoute ? responseWithCors(response, origin) : response;
    };
    if (apiRoute && request.method === 'OPTIONS')
      return new Response(null, { status: 204, headers: corsHeaders(origin) });
    if (!apiRoute && url.pathname !== '/mcp') {
      // Never serve SPA fallback for OAuth, API-like or MCP-like paths, even with navigation headers.
      if (staging && env.ASSETS && ['GET', 'HEAD'].includes(request.method) &&
          !/^\/(?:oauth|api|mcp|health)(?:\/|$)/.test(url.pathname)) {
        // Static hosting does not need credentials, cookies or query strings (OAuth callback never reaches here).
        const assetUrl = new URL(url); assetUrl.search = '';
        return env.ASSETS.fetch(new Request(assetUrl, { method: request.method }));
      }
      return routeError({ error: 'Not found' }, 404);
    }
    if (apiRoute && !['GET', 'POST', 'PATCH', 'DELETE'].includes(request.method))
      return routeError({ error: 'Method not allowed' }, 405);
    if (!apiRoute && request.method !== 'POST') return routeError({ error: 'POST required' }, 405);
    const isBinaryMediaUpload = apiRoute && request.method === 'POST' &&
      /\/api\/organizations\/[^/]+\/media\/(?:processing\/)?upload(?:\/|$)/.test(url.pathname);

    if (isBinaryMediaUpload) {
      if (!['image/jpeg','video/mp4'].includes(request.headers.get('content-type')?.split(';')[0]?.trim() ?? '')) {
        return routeError({ error: 'JPEG image or local MP4 required' }, 415);
      }
    } else {
      if (request.method !== 'GET' &&
          request.headers.get('content-type')?.split(';')[0]?.trim() !== 'application/json')
        return routeError({ error: 'JSON required' }, 415);
    }

    let body: Uint8Array;
    try {
      body = await boundedBody(request, isBinaryMediaUpload ? maxMediaBytes : maxBodyBytes);
    } catch (error) {
      const status = error instanceof HttpError ? error.status : 413;
      return routeError({ error: 'Request body rejected' }, status);
    }

    const safeRequest = createSafeRequest(request, body, isBinaryMediaUpload);
    let handler: ReturnType<typeof createHandler> | ReturnType<typeof createAuthenticatedHandler> | undefined;
    try {
      if (apiRoute) {
        const identity = await resolveIdentity(safeRequest, env, url, appOrigin ? [appOrigin] : []);
        if (!identity) return responseWithCors(
          json({ error: 'Test identity is not available for application APIs' }, 403), origin);
        const mockNow=synthetic&&env.LOCAL_STUDIO_NOW?Number(env.LOCAL_STUDIO_NOW):Date.now();
        if(!Number.isSafeInteger(mockNow)||mockNow<=0)throw new HttpError(503,'Synthetic clock unavailable');
        return responseWithCors(await handleApiRequest(safeRequest, env, identity, { instagram,...(synthetic?{now:()=>mockNow}:{}) }), origin);
      }

      if (testIdentityEnabled) {
        handler = createHandler(localPrincipal());
      } else {
        if (!env.DB) throw new HttpError(503, 'Data store is not configured');
        const identity = authorizeStaging(await authenticate(safeRequest, env, appOrigin ? [appOrigin] : [], !staging), staging);
        handler = createAuthenticatedHandler(identity, env.DB);
      }
      const response = await handler.fetch(safeRequest);
      const bytes = await response.arrayBuffer();
      const headers = new Headers(response.headers);
      headers.set('cache-control', 'no-store');
      return new Response(bytes, { status: response.status, headers });
    } catch (error) {
      if (error instanceof HttpError) return routeError({ error: error.message }, error.status);
      return routeError({ error: 'Request failed' }, 500);
    } finally {
      if (handler) await handler.close();
    }
}

/** Dependency selection is build-time server composition, never request-controlled. */
export function createWorker(verifier:TrustedJpegVerifier|null=trustedJpegVerifier,verification?:MediaVerificationService) { return {
  async scheduled(_controller:unknown,env:Env) {
    return scheduledPublishing(env);
  },
  async fetch(request: Request, env: Env): Promise<Response> {
    try {
      const response = await handleRequest(request, env, verifier,verification);
      return env.APP_ENV === 'staging' ? stagingHeaders(response, env) : response;
    } catch {
      const response = json({ error: 'Request unavailable' }, 503);
      return env.APP_ENV === 'staging' ? stagingHeaders(response, env) : response;
    }
  }
}; }

export default createWorker();
