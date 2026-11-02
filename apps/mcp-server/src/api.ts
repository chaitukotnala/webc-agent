import { AccessDenied } from '@aiwebc/security';
import { Store, MediaStore, PhotoPublishingStore, ContentGenerationStore, type PhotoInput, type DraftInput, type Role, type MediaStorageAdapter } from '@aiwebc/data';
import { HttpError, type Identity } from '@aiwebc/identity';
import { listMockConnections, previewPost, MockContentGenerationAdapter } from '@aiwebc/integrations';
import { handleM3 } from './m3-routes.ts';
import { handleMedia } from './media-routes.ts';
import {loadAppProcessor,type ProcessorAppEnv} from './processor-app-config.ts';
import {mediaOperationalStatus,maintainMediaEvidence} from './media-operations.ts';
import { mediaStorageConfig, type MediaEnv } from './media-config.ts';
import type { D1Database } from '@cloudflare/workers-types';
import type { InstagramSetup } from './instagram-config.ts';
import {localStudioEnabled,localPublishingProvider,type LocalStudioEnv} from './local-studio.ts';
import {MockPhotoDispatcher} from './photo-dispatcher.ts';
import {
  completeInstagramConnection, startInstagramConnection,
  listInstagramConnections, getInstagramConnectionStatus,
  refreshInstagramConnection, getInstagramProfile,
  disconnectInstagramConnection,
  startInstagramPublishingUpgrade, completeInstagramPublishingUpgrade,
  getInstagramPublishingCapability
} from './instagram-routes.ts';

export interface ApiEnv extends MediaEnv, LocalStudioEnv, ProcessorAppEnv { DB?: D1Database;PUBLISHING_SCHEDULER_MOCK?:string }
export interface ApiOptions {
  instagram?: InstagramSetup;
  mediaStorage?: MediaStorageAdapter;
  now?: () => number;
  processorTransport?:typeof fetch;
}

function json(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: { 'cache-control': 'no-store' } });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function object(value: unknown): Record<string, unknown> {
  if (!isRecord(value)) throw new HttpError(400, 'Invalid request');
  return value;
}

function isRole(value: unknown): value is Role {
  return value === 'owner' || value === 'admin' || value === 'member';
}

async function body(request: Request): Promise<Record<string, unknown>> {
  try { return object(await request.json()); }
  catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(400, 'Invalid JSON');
  }
}

function draftInput(value: Record<string, unknown>): DraftInput {
  if (Object.keys(value).some(key => key !== 'title' && key !== 'body') ||
      typeof value.title !== 'string' || typeof value.body !== 'string')
    throw new HttpError(400, 'Invalid draft');
  return { title: value.title, body: value.body };
}

function safeSegment(value: string): string {
  try {
    const decoded = decodeURIComponent(value);
    if (!decoded || decoded.length > 200 || decoded.includes('/') || decoded.includes('\0'))
      throw new HttpError(400, 'Invalid identifier');
    return decoded;
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(400, 'Invalid identifier');
  }
}

function version(value: unknown): number {
  if (!Number.isSafeInteger(value) || typeof value !== 'number' || value < 1)
    throw new HttpError(400, 'Invalid draft version');
  return value;
}

export async function handleApiRequest(
  request: Request,
  env: ApiEnv,
  identity: Identity,
  options: ApiOptions = {}
): Promise<Response> {
  if (!env.DB) throw new HttpError(503, 'Data store is not configured');
  const db = env.DB;
  const store = new Store(env.DB, identity);
  const url = new URL(request.url);
  const path = url.pathname.split('/').filter(Boolean).map(safeSegment);
  const method = request.method;

  try {
    if (path.length === 2 && path[1] === 'organizations' && method === 'GET') {
      await store.registerSelf();
      return json({ organizations: await store.organizations() });
    }
    if (path.length === 2 && path[1] === 'organizations' && method === 'POST') {
      const input = await body(request);
      if (Object.keys(input).some(key => key !== 'name') || typeof input.name !== 'string')
        throw new HttpError(400, 'Invalid organization');
      await store.registerSelf();
      return json({ organization: await store.createOrganization(input.name) }, 201);
    }
    if (path.length < 3 || path[1] !== 'organizations')
      return json({ error: 'Not found' }, 404);

    const organizationId = path[2]!;
    await store.registerSelf();
    if(path[3]==='operations'){
      if(path.length===4&&method==='GET')return json(await mediaOperationalStatus(db,identity,organizationId,options.now?.()));
      if(path.length===5&&path[4]==='maintain'&&method==='POST'){
        if(!['local','test'].includes(env.APP_ENV??'')||!['127.0.0.1','localhost'].includes(url.hostname))throw new HttpError(403,'Maintenance is local only');
        return json(await maintainMediaEvidence(db,identity,organizationId,options.now?.()));
      }
      throw new HttpError(405,'Method not allowed');
    }

    if(path.length>=6 && path[3]==='instagram' && path[4]==='publishing' && ['previews','approvals','jobs'].includes(path[5]!)) {
      if(!['local','test'].includes(env.APP_ENV??'') || !['127.0.0.1','localhost'].includes(url.hostname))
        return json({error:'Photo publishing preparation is local only'},403);
      if(options.instagram?.status!=='ready') return json({error:'Publishing credential service unavailable'},503);
      const storage=mediaStorageConfig(env,options.mediaStorage);
      if(!storage.available) return json({error:'Media storage unavailable'},503);
      if(!await db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='photo_recovery_schema'").first() ||
        !await db.prepare('SELECT 1 FROM photo_recovery_schema WHERE version=1').first())
        return json({error:'Photo recovery schema unavailable'},503);
      const photo=new PhotoPublishingStore(db,identity,new MediaStore(db,identity,storage.storage,options.now),options.instagram.runtime.cipher,options.now);
      const synthetic=localStudioEnabled(env,url);
      const dispatcher=()=>new MockPhotoDispatcher({mode:'mock',db,identity,photo,provider:localPublishingProvider(),...(options.now?{now:options.now}:{})});
      const action=path[5];
      if(path.length===8 && action==='jobs' && ['execution','history','step'].includes(path[7]!)) {
        if(!synthetic)return json({error:'Local synthetic dispatch unavailable'},403);
        const d=dispatcher();
        if(method==='GET'&&path[7]==='execution')return json({execution:await d.status(organizationId,path[6]!)});
        if(method==='GET'&&path[7]==='history')return json({history:await d.history(organizationId,path[6]!)});
        if(method==='POST'&&path[7]==='step'&&Object.keys(await body(request)).length===0)return json({execution:await d.step(organizationId,path[6]!)});
        throw new HttpError(405,'Method not allowed');
      }
      if(path.length===6 && action==='jobs' && method==='GET') return json({jobs:await photo.jobs(organizationId),dispatchEnabled:false,mockExecutionAvailable:synthetic,schedulerAvailable:synthetic&&env.PUBLISHING_SCHEDULER_MOCK==='true'});
      if(path.length===7 && action==='jobs' && method==='GET') return json({job:await photo.job(organizationId,path[6]!),dispatchEnabled:false});
      if(method!=='POST') throw new HttpError(405,'Method not allowed');
      const input=await body(request);
      if(path.length===7 && action==='approvals' && path[6]==='recover' && Object.keys(input).length===0)
        return json(await photo.expireApprovals(organizationId));
      if(path.length===6 && (action==='previews'||action==='approvals')) {
        const allowed=['kind','draftId','connectionId','assetId','assetIds','scheduledUtc','timeZone','localTime',...(action==='approvals'?['digest','consent']:[])];
        if(Object.keys(input).some(key=>!allowed.includes(key))) throw new HttpError(400,'Invalid photo request');
        const selection=input as unknown as PhotoInput;
        if(action==='previews') return json(await photo.preview(organizationId,selection));
        return json(await photo.approve(organizationId,selection,String(input.digest??''),input.consent),201);
      }
      if(path.length===6 && action==='jobs') {
        if(Object.keys(input).some(key=>!['approvalId','idempotencyKey','digest'].includes(key))) throw new HttpError(400,'Invalid job request');
        return json({job:await photo.enqueue(organizationId,String(input.approvalId??''),String(input.idempotencyKey??''),String(input.digest??''))},201);
      }
      if(path.length===8 && path[7]==='cancel' && Object.keys(input).length===0) {
        if(action==='jobs') {
          if(synthetic) {const execution=await dispatcher().cancel(organizationId,path[6]!);return json({job:await photo.job(organizationId,path[6]!),execution});}
          return json({job:await photo.cancel(organizationId,path[6]!)});
        }
        if(action==='approvals') return json(await photo.releaseApproval(organizationId,path[6]!));
      }
      return json({error:'Not found'},404);
    }

    if (path.length === 5 && path[3] === 'm3') {
      if (!['local','test'].includes(env.APP_ENV ?? '') || !['127.0.0.1','localhost'].includes(url.hostname))
        return json({ error: 'M3 simulation is local only' }, 403);
      return await handleM3(request,db,identity,organizationId,path[4]!,options.now ?? Date.now);
    }

    if (path.length >= 4 && path[3] === 'media') {
      const media = mediaStorageConfig(env, options.mediaStorage);
      const processing = path[4]==='processing';
      const processor = processing && media.available ? await loadAppProcessor(env,options.now,options.processorTransport) : null;
      return await handleMedia(request, url, db, identity, organizationId, path.slice(4), {
        ...options,
        mediaStorage: media.storage,
        storageAvailable: media.available,
        processor,
        processingEnabled:env.APP_ENV==='staging'&&env.TRUSTED_MEDIA_PROCESSING_ENABLED==='true',
        appEnv: env.APP_ENV
      });
    }

    if (path.length === 4 && path[3] === 'drafts' && method === 'GET')
      return json({ drafts: await store.drafts(organizationId) });
    if (path.length === 5 && path[3] === 'drafts' && path[4] === 'generate' && method === 'POST') {
      await store.principal(organizationId, 'write');
      const genStore = new ContentGenerationStore(db, identity, options.now);
      const input = await body(request);
      const adapter = new MockContentGenerationAdapter();
      let output;
      try {
        output = await adapter.generate(input);
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'Invalid generation input';
        throw new HttpError(400, message);
      }
      const quota = await genStore.consumeQuotaAndLog(organizationId, {
        promptHash: output.metadata.promptHash,
        language: output.metadata.language,
        tone: String(input.tone ?? 'engaging'),
        variantsCount: output.variants.length
      });
      return json({
        variants: output.variants,
        metadata: output.metadata,
        quota
      });
    }
    if (path.length === 5 && path[3] === 'drafts' && path[4] === 'quota' && method === 'GET') {
      const genStore = new ContentGenerationStore(db, identity, options.now);
      return json({ quota: await genStore.getQuota(organizationId) });
    }
    if (path.length === 4 && path[3] === 'drafts' && method === 'POST')
      return json({ draft: await store.createDraft(organizationId, draftInput(await body(request))) }, 201);
    if (path.length === 5 && path[3] === 'drafts' && method === 'PATCH') {
      const input = await body(request);
      const versionNumber = version(input.version);
      delete input.version;
      return json({ draft: await store.updateDraft(organizationId, path[4]!, draftInput(input), versionNumber) });
    }
    if (path.length === 5 && path[3] === 'drafts' && method === 'DELETE') {
      const input = await body(request);
      if (Object.keys(input).some(key => key !== 'version')) throw new HttpError(400, 'Invalid request');
      await store.deleteDraft(organizationId, path[4]!, version(input.version));
      return json({ deleted: true });
    }
    if (path.length === 4 && path[3] === 'members' && method === 'GET')
      return json({ members: await store.members(organizationId) });
    if (path.length === 4 && path[3] === 'members' && method === 'POST') {
      const input = await body(request);
      if (Object.keys(input).some(key => key !== 'userId' && key !== 'role') ||
          typeof input.userId !== 'string' || !isRole(input.role))
        throw new HttpError(400, 'Invalid membership');
      await store.setMember(organizationId, input.userId, input.role);
      return json({ updated: true });
    }
    if (path.length === 5 && path[3] === 'members' && method === 'DELETE') {
      await store.removeMember(organizationId, path[4]!);
      return json({ removed: true });
    }
    if (path.length === 4 && path[3] === 'audits' && method === 'GET')
      return json({ events: await store.audits(organizationId) });
    if (path.length >= 4 && path[3] === 'instagram') {
      await store.principal(organizationId, 'write');
      const setup = options.instagram ?? { status: 'disabled' };
      const now = options.now ?? Date.now;
      if (path.length === 4 && method === 'GET')
        return json({ provider: 'instagram',
          status: setup.status === 'ready' ? 'configured' : setup.status === 'misconfigured' ? 'misconfigured' : 'not-configured',
          liveOAuthEnabled: setup.status === 'ready' && !localStudioEnabled(env,url),
          syntheticConnectionsAvailable: setup.status === 'ready' && localStudioEnabled(env,url),
          firstAction: 'profile.read', scope: 'instagram_business_basic',
          postAnalysis: false, multilingualCritique: false, generation: false });
      if (setup.status === 'ready') {
        if(localStudioEnabled(env,url)&&['start','callback','upgrade','refresh'].includes(path.at(-1)??''))
          return json({error:'OAuth and token mutations are disabled in the synthetic Studio'},403);
        if (path.length === 5 && method === 'POST' && path[4] === 'start')
          return await startInstagramConnection(request, await body(request), organizationId, db, identity, setup.runtime, now);
        if (path.length === 5 && method === 'POST' && path[4] === 'callback')
          return await completeInstagramConnection(request, await body(request), organizationId, db, identity, setup.runtime, now);
        if (path.length === 5 && method === 'GET' && path[4] === 'connections')
          return await listInstagramConnections(request, organizationId, db, identity, setup.runtime, now);
        if (path.length === 6 && path[4] === 'connections') {
          const connectionId = path[5]!;
          if (method === 'GET')
            return await getInstagramConnectionStatus(request, organizationId, connectionId, db, identity, setup.runtime, now);
          if (method === 'DELETE')
            return await disconnectInstagramConnection(request, organizationId, connectionId, db, identity, setup.runtime, now);
        }
        if (path.length === 6 && path[4] === 'publishing') {
          if (path[5] === 'upgrade' && method === 'POST') {
            const b = await body(request);
            const connectionId = typeof b.connectionId === 'string' ? b.connectionId : '';
            return await startInstagramPublishingUpgrade(request, { consent: b.consent }, organizationId, connectionId, db, identity, setup.runtime, now);
          }
          if (path[5] === 'callback' && method === 'POST')
            return await completeInstagramPublishingUpgrade(request, await body(request), organizationId, db, identity, setup.runtime, now);
          if (path[5] === 'capability' && method === 'GET') {
            const connectionId = url.searchParams.get('connectionId') ?? '';
            return await getInstagramPublishingCapability(request, organizationId, connectionId, db, identity, setup.runtime, now);
          }
        }
        if (path.length === 7 && path[4] === 'connections') {
          const connectionId = path[5]!;
          const action = path[6]!;
          if (action === 'status' && method === 'GET')
            return await getInstagramConnectionStatus(request, organizationId, connectionId, db, identity, setup.runtime, now);
          if (action === 'capability' && method === 'GET')
            return await getInstagramPublishingCapability(request, organizationId, connectionId, db, identity, setup.runtime, now);
          if (action === 'upgrade' && method === 'POST')
            return await startInstagramPublishingUpgrade(request, await body(request), organizationId, connectionId, db, identity, setup.runtime, now);
          if (action === 'refresh' && method === 'POST')
            return await refreshInstagramConnection(request, organizationId, connectionId, db, identity, setup.runtime, now);
          if (action === 'profile' && method === 'POST')
            return await getInstagramProfile(request, organizationId, connectionId, db, identity, setup.runtime, now);
        }
      }
      return json({ error: 'Live Instagram connection is not enabled' }, 503);
    }
    if (path.length === 4 && path[3] === 'connections' && method === 'GET') {
      const principal = await store.principal(organizationId);
      return json({ connections: listMockConnections(principal) });
    }
    if (path.length === 4 && path[3] === 'preview' && method === 'POST') {
      const principal = await store.principal(organizationId);
      return json({ preview: previewPost(principal, await body(request)) });
    }
    return json({ error: 'Not found' }, 404);
  } catch (error) {
    if (error instanceof HttpError)
      return json({ error: error.message }, error.status);
    if (error instanceof AccessDenied)
      return json({ error: 'Forbidden' }, 403);
    return json({ error: 'Request failed' }, 500);
  }
}
