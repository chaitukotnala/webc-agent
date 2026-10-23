import type { D1Database } from '@cloudflare/workers-types';
import { HttpError, type Identity } from '@aiwebc/identity';
import { MediaStore, type MediaStorageAdapter } from '@aiwebc/data';

export interface MediaRouteOptions {
  mediaStorage?: MediaStorageAdapter | undefined;
  now?: (() => number) | undefined;
  appEnv?: string | undefined;
}

function json(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: { 'cache-control': 'no-store' } });
}

export async function handleMedia(
  request: Request,
  url: URL,
  db: D1Database,
  identity: Identity,
  org: string,
  segments: string[],
  options: MediaRouteOptions = {}
): Promise<Response> {
  const isStaging = options.appEnv === 'staging';
  const hasDurableStorage = options.mediaStorage?.isDurable === true;
  const storageAvailable = !isStaging || hasDurableStorage;

  const now = options.now ?? Date.now;
  const store = new MediaStore(db, identity, options.mediaStorage, now);
  const method = request.method;

  // GET /api/organizations/:org/media
  if (segments.length === 0) {
    if (method === 'GET') {
      const assets = await store.listAssets(org);
      return json({
        assets,
        uploadsEnabled: storageAvailable,
        storageStatus: storageAvailable ? 'available' : 'unavailable',
        storageMessage: storageAvailable
          ? undefined
          : 'Media uploads are disabled in staging until durable storage (Cloudflare R2) is configured.'
      });
    }
    throw new HttpError(405, 'Method not allowed');
  }

  // POST /api/organizations/:org/media/intent
  if (segments.length === 1 && segments[0] === 'intent') {
    if (method !== 'POST') throw new HttpError(405, 'Method not allowed');
    if (!storageAvailable) {
      throw new HttpError(503, 'Media uploads are disabled in staging until durable storage (Cloudflare R2) is configured.');
    }
    let input: Record<string, unknown> = {};
    try {
      const parsed = await request.json();
      if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
        input = parsed as Record<string, unknown>;
      }
    } catch {
      throw new HttpError(400, 'Invalid JSON');
    }
    const maxBytes = typeof input.maxBytes === 'number' ? input.maxBytes : 8 * 1024 * 1024;
    const intent = await store.createIntent(org, maxBytes);
    return json({ intent }, 201);
  }

  // POST /api/organizations/:org/media/upload
  if (segments.length === 1 && segments[0] === 'upload') {
    if (method !== 'POST') throw new HttpError(405, 'Method not allowed');
    if (!storageAvailable) {
      throw new HttpError(503, 'Media uploads are disabled in staging until durable storage (Cloudflare R2) is configured.');
    }
    const intentId = url.searchParams.get('intent') || request.headers.get('x-upload-intent');
    if (!intentId || typeof intentId !== 'string') {
      throw new HttpError(400, 'Missing upload intent parameter');
    }
    const filename = url.searchParams.get('filename') || request.headers.get('x-filename') || 'image.jpg';
    const buffer = await request.arrayBuffer();
    const rawBytes = new Uint8Array(buffer);
    if (rawBytes.length === 0) {
      throw new HttpError(400, 'Empty upload body');
    }
    const asset = await store.finalizeUpload(org, intentId, filename, rawBytes);
    return json({ asset }, 201);
  }

  // Single asset routes: :id, :id/file
  if (segments.length === 1) {
    const assetId = segments[0]!;
    if (method === 'GET') {
      const asset = await store.getAsset(org, assetId);
      return json({ asset });
    }
    if (method === 'DELETE') {
      if (!storageAvailable) {
        throw new HttpError(503, 'Media mutations are disabled in staging until durable storage (Cloudflare R2) is configured.');
      }
      const result = await store.deleteAsset(org, assetId);
      return json(result);
    }
    throw new HttpError(405, 'Method not allowed');
  }

  if (segments.length === 2 && segments[1] === 'file') {
    const assetId = segments[0]!;
    if (method !== 'GET') throw new HttpError(405, 'Method not allowed');
    if (!storageAvailable) {
      throw new HttpError(503, 'Media file streaming is unavailable in staging until durable storage (Cloudflare R2) is configured.');
    }
    const { bytes } = await store.readAssetBytes(org, assetId);
    return new Response(bytes as unknown as BodyInit, {
      status: 200,
      headers: {
        'content-type': 'image/jpeg',
        'cache-control': 'private, no-cache',
        'x-content-type-options': 'nosniff'
      }
    });
  }

  throw new HttpError(404, 'Resource unavailable');
}

