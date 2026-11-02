import type { D1Database } from '@cloudflare/workers-types';
import { HttpError, type Identity } from '@aiwebc/identity';
import { MediaStore, Store, type MediaAssetRecord, type MediaStorageAdapter } from '@aiwebc/data';
import { MAX_UPLOAD_BYTES } from '@aiwebc/security';
import {RawMediaProcessing,type RawNormalizer} from './raw-media-processing.ts';

export interface MediaRouteOptions {
  mediaStorage?: MediaStorageAdapter | undefined;
  now?: (() => number) | undefined;
  appEnv?: string | undefined;
  storageAvailable?: boolean;
  processor?:RawNormalizer|null;
  processingEnabled?:boolean;
}

function publicAsset(asset: MediaAssetRecord) {
  const { organization_id: _org, actor_id: _actor, storage_key: _key, ...safe } = asset;
  return { ...safe, validationLevel: asset.mime_type==='video/mp4'?'container-unverified-private':'structural-private', publishEligible: false };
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
  const now = options.now ?? Date.now;
  const store = new MediaStore(db, identity, options.mediaStorage, now);
  await new Store(db,identity).principal(org,'read');
  const storageAvailable = options.storageAvailable === true && await store.schemaReady();
  const method = request.method;

  // GET /api/organizations/:org/media
  if (segments.length === 0) {
    if (method === 'GET') {
      const assets = storageAvailable ? (await store.listAssets(org)).map(publicAsset) : [];
      return json({
        assets,
        processingEnabled:options.processingEnabled===true,
        uploadsEnabled: storageAvailable,
        videoUploadsEnabled: storageAvailable && ['local','test'].includes(options.appEnv ?? ''),
        storageStatus: storageAvailable ? 'available' : 'unavailable',
        storageMessage: storageAvailable
          ? undefined
          : 'Media uploads are disabled in staging or when storage/schema configuration is unavailable.'
      });
    }
    throw new HttpError(405, 'Method not allowed');
  }

  if (!storageAvailable) throw new HttpError(503, 'Media operations are disabled in staging or when storage/schema configuration is unavailable.');

  if(segments[0]==='processing'){
    if(!options.processor||!options.processingEnabled||!options.mediaStorage)throw new HttpError(503,'Processing unavailable');
    const flow=new RawMediaProcessing(db,identity,options.mediaStorage,options.processor,()=>options.processingEnabled===true,now);
    if(segments.length===2&&segments[1]==='upload'&&method==='POST'){
      if(request.headers.get('content-type')?.split(';')[0]!=='image/jpeg')throw new HttpError(415,'JPEG required');
      const intent=url.searchParams.get('intent');if(!intent)throw new HttpError(400,'Upload intent required');
      const reader=request.body?.getReader(),chunks:Uint8Array[]=[];let size=0;
      try{while(reader){const part=await reader.read();if(part.done)break;size+=part.value.length;
        if(size>MAX_UPLOAD_BYTES)throw new HttpError(413,'Upload too large');chunks.push(part.value);}}
      finally{await reader?.cancel();}
      const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
      const job=await flow.upload(org,intent,bytes,'image/jpeg');
      return json({job,rawAsset:null,assurance:'unaccepted',publishEligible:false},201);
    }
    const id=segments[1];if(!id)throw new HttpError(404,'Processing unavailable');
    if(segments.length===2&&method==='GET')return json(await flow.diagnostics(org,id));
    if(segments.length===3&&method==='POST'){
      if(segments[2]==='cancel')return json(await flow.cancel(org,id));
      if(segments[2]==='process'){
        const result=await flow.process(org,id,request.signal);
        return json({jobId:id,state:'processed_candidate',derivative:publicAsset(result.asset),rawAsset:null,
          assurance:'unaccepted',publishEligible:false});
      }
    }
    throw new HttpError(405,'Method not allowed');
  }

  if (segments.length === 1 && segments[0] === 'operations') {
    if (method !== 'GET') throw new HttpError(405,'Method not allowed');
    return json({operations:await store.operationStatus(org)});
  }

  // Explicit, authenticated owner maintenance. No public or autonomous scheduler.
  if (segments.length === 1 && segments[0] === 'recover') {
    if (method !== 'POST') throw new HttpError(405,'Method not allowed');
    if (!['local','test'].includes(options.appEnv ?? '') || !['127.0.0.1','localhost'].includes(url.hostname))
      throw new HttpError(403,'Media recovery trigger is local only');
    return json(await store.cleanup(org));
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
    const maxBytes = typeof input.maxBytes === 'number' ? input.maxBytes : MAX_UPLOAD_BYTES;
    const expectedMime=input.expectedMime??'image/jpeg';
    if(expectedMime!=='image/jpeg'&&expectedMime!=='video/mp4')throw new HttpError(400,'Unsupported media format');
    if(expectedMime==='video/mp4'&&!['local','test'].includes(options.appEnv??''))throw new HttpError(403,'Video uploads are local mock only');
    const intent = await store.createIntent(org, maxBytes,expectedMime);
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
    // Bound even direct calls that bypass the outer Worker ingress in local tests.
    const reader = request.body?.getReader();
    const chunks: Uint8Array[] = []; let size = 0;
    try {
      while (reader) {
        const part = await reader.read(); if (part.done) break;
        size += part.value.length;
        if (size > MAX_UPLOAD_BYTES) throw new HttpError(413,'Media upload exceeds 2,000,000 bytes');
        chunks.push(part.value);
      }
    } finally { await reader?.cancel(); }
    const rawBytes = new Uint8Array(size); let offset = 0;
    for (const chunk of chunks) { rawBytes.set(chunk,offset); offset += chunk.length; }
    if (rawBytes.length === 0) {
      throw new HttpError(400, 'Empty upload body');
    }
    const asset = await store.finalizeUpload(org, intentId, filename, rawBytes);
    return json({ asset: publicAsset(asset) }, 201);
  }

  // Single asset routes: :id, :id/file
  if (segments.length === 1) {
    const assetId = segments[0]!;
    if (method === 'GET') {
      const asset = await store.getAsset(org, assetId);
      return json({ asset: publicAsset(asset) });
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
    const { bytes,asset } = await store.readAssetBytes(org, assetId);
    return new Response(bytes as unknown as BodyInit, {
      status: 200,
      headers: {
        'content-type': asset.mime_type,
        'cache-control': 'private, no-store',
        'x-content-type-options': 'nosniff'
      }
    });
  }

  throw new HttpError(404, 'Resource unavailable');
}

