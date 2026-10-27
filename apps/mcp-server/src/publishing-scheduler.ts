import type {D1Database} from '@cloudflare/workers-types';
import {MediaStore,PhotoPublishingStore,type MediaStorageAdapter} from '@aiwebc/data';
import type {CredentialCipher} from '@aiwebc/security';
import type {Identity} from '@aiwebc/identity';
import type {PhotoProvider} from '@aiwebc/integrations';
import {MockPhotoDispatcher} from './photo-dispatcher.ts';
import {localStudioEnabled,localStudioSetup,localPublishingProvider,type LocalStudioEnv} from './local-studio.ts';
import {mediaStorageConfig,type MediaEnv} from './media-config.ts';

export interface SchedulerEnv extends LocalStudioEnv,MediaEnv {DB?:D1Database;PUBLISHING_SCHEDULER_MOCK?:string;INSTAGRAM_PUBLISHING_ENABLED?:string}
/** One bounded invocation, no timer or polling loop. Claims remain in the existing dispatcher. */
export async function runMockPublishingSchedule(input:{db:D1Database;storage:MediaStorageAdapter;cipher:CredentialCipher;
  provider:()=>PhotoProvider;now?:()=>number;limit?:number}) {
  const {db,storage,cipher}=input,now=input.now??Date.now,start=Date.now(),limit=Math.min(5,Math.max(1,input.limit??3));
  if(storage.kind!=='r2'||!storage.isDurable)return {enabled:false,attempted:0,reason:'storage'};
  try{
    if(!await db.prepare('SELECT version FROM publishing_scheduler_schema WHERE version=1').first()||
      !await db.prepare('SELECT version FROM photo_meta_dispatch_schema WHERE version=1').first()||
      !await db.prepare('SELECT version FROM media_hardening_schema WHERE version=1').first())return {enabled:false,attempted:0,reason:'schema'};
  }catch{return {enabled:false,attempted:0,reason:'schema'};}
  await db.prepare(`UPDATE publishing_scheduler_runs SET finished_at=?,outcome='interrupted' WHERE id IN
    (SELECT id FROM publishing_scheduler_runs WHERE finished_at IS NULL AND expires_at<=? ORDER BY expires_at LIMIT 20)`).bind(now(),now()).run();
  const rows=(await db.prepare(`SELECT j.organization_id,j.id,j.actor_id FROM photo_jobs j
    LEFT JOIN photo_executions e ON e.organization_id=j.organization_id AND e.job_id=j.id
    LEFT JOIN publishing_scheduler_backoff b ON b.organization_id=j.organization_id AND b.job_id=j.id
    WHERE j.state IN ('queued','scheduled') AND j.completed_at IS NULL AND j.due_at<=?
    AND (e.mode IS NULL OR e.mode='mock') AND (e.next_at IS NULL OR e.next_at<=?) AND (e.lease_until IS NULL OR e.lease_until<=?)
    AND (e.state IS NULL OR e.state NOT IN ('published','failed','blocked','canceled'))
    AND (b.next_at IS NULL OR b.next_at<=?)
    ORDER BY COALESCE(e.next_at,j.due_at),COALESCE(b.updated_at,0),j.created_at,j.id LIMIT ?`).bind(now(),now(),now(),now(),limit).all<{organization_id:string;id:string;actor_id:string}>()).results;
  let attempted=0;
  for(const row of rows){
    if(Date.now()-start>20000)break;
    const run=crypto.randomUUID(),time=now();
    const reserve=await db.prepare(`INSERT INTO publishing_scheduler_backoff(organization_id,job_id,next_at,updated_at) VALUES(?,?,?,?)
      ON CONFLICT(organization_id,job_id) DO UPDATE SET next_at=excluded.next_at,updated_at=excluded.updated_at WHERE publishing_scheduler_backoff.next_at<=?`)
      .bind(row.organization_id,row.id,time+60000,time,time).run();
    if(!reserve.meta.changes)continue;
    // Expired approvals or removed authority are durable invalidations, never deletion of history.
    // Existing trigger cancels only never-dispatched jobs. Uncertain executions retain their pins.
    await db.prepare(`INSERT INTO photo_job_invalidations SELECT j.organization_id,j.id,a.connection_id,a.connection_generation,'authorization_removed',?
      FROM photo_jobs j JOIN photo_approvals a ON a.organization_id=j.organization_id AND a.id=j.approval_id
      WHERE j.organization_id=? AND j.id=? AND (j.expires_at<=? OR NOT EXISTS(
        SELECT 1 FROM organization_memberships m JOIN users u ON u.id=m.user_id JOIN organizations o ON o.id=m.organization_id
        WHERE m.organization_id=j.organization_id AND m.user_id=j.actor_id AND m.role='owner' AND m.status='active' AND u.status='active' AND o.status='active'))
      ON CONFLICT DO NOTHING`).bind(time,row.organization_id,row.id,time).run();
    await db.prepare(`UPDATE photo_executions SET state='blocked',reason='scheduler_authorization_removed',lease_token=NULL,lease_until=NULL,updated_at=?
      WHERE organization_id=? AND job_id=? AND state IN ('claimed','processing') AND (lease_until IS NULL OR lease_until<=?)
      AND EXISTS(SELECT 1 FROM photo_job_invalidations WHERE organization_id=? AND job_id=?)`)
      .bind(time,row.organization_id,row.id,time,row.organization_id,row.id).run();
    await db.prepare(`UPDATE photo_executions SET next_at=?,updated_at=? WHERE organization_id=? AND job_id=?
      AND state IN ('creating','publishing','create_unknown','publish_unknown','published_reference_pending')
      AND (lease_until IS NULL OR lease_until<=?) AND EXISTS(SELECT 1 FROM photo_job_invalidations WHERE organization_id=? AND job_id=?)`)
      .bind(time+86400000,time,row.organization_id,row.id,time,row.organization_id,row.id).run();
    await db.prepare(`INSERT INTO publishing_scheduler_runs VALUES(?,'local-mock-scheduler',?,?,?,?,?,NULL,NULL)`)
      .bind(run,row.organization_id,row.id,row.actor_id,time,time+60000).run();
    const identity:Identity={subject:row.actor_id,tokenId:'service:local-mock-scheduler',execution:{kind:'scheduled',organizationId:row.organization_id,jobId:row.id,runId:run}};
    let outcome='unavailable';
    try{
      const photo=new PhotoPublishingStore(db,identity,new MediaStore(db,identity,storage,now),cipher,now);
      const dispatcher=new MockPhotoDispatcher({mode:'mock',db,identity,photo,provider:input.provider(),now});
      outcome=(await dispatcher.step(row.organization_id,row.id)).state;
    }catch{/* No raw credentials, provider errors or job content in scheduler evidence. */}
    await db.prepare('UPDATE publishing_scheduler_runs SET finished_at=?,outcome=? WHERE id=? AND finished_at IS NULL').bind(now(),outcome,run).run();
    await db.prepare(`UPDATE publishing_scheduler_backoff SET failures=CASE WHEN ?='unavailable' THEN MIN(8,failures+1) ELSE 0 END,
      next_at=CASE WHEN ?='unavailable' THEN ?+MIN(300000,30000*(1 << MIN(failures+1,8))) ELSE 0 END,updated_at=? WHERE organization_id=? AND job_id=?`)
      .bind(outcome,outcome,now(),now(),row.organization_id,row.id).run();
    attempted++;
  }
  return {enabled:true,attempted,reason:'local_simulation'};
}

/** Worker entry is deliberately inert outside explicit local synthetic composition. */
export async function scheduledPublishing(env:SchedulerEnv) {
  const url=new URL('http://127.0.0.1:8788');
  if(env.PUBLISHING_SCHEDULER_MOCK!=='true'||!localStudioEnabled(env,url)||env.INSTAGRAM_PUBLISHING_ENABLED==='true'||!env.DB)
    return {enabled:false,attempted:0,reason:'disabled'};
  const setup=await localStudioSetup(env,url),storage=mediaStorageConfig(env);
  if(setup.status!=='ready'||!storage.available)return {enabled:false,attempted:0,reason:'configuration'};
  const localNow=env.LOCAL_STUDIO_NOW?Number(env.LOCAL_STUDIO_NOW):Date.now();
  if(!Number.isSafeInteger(localNow)||localNow<=0)return {enabled:false,attempted:0,reason:'clock'};
  return runMockPublishingSchedule({db:env.DB,storage:storage.storage,cipher:setup.runtime.cipher,provider:localPublishingProvider,
    now:env.LOCAL_STUDIO_NOW?()=>localNow:Date.now});
}
