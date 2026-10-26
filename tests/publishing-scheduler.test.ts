import {test} from 'node:test';
import assert from 'node:assert/strict';
import {metaFixture} from './helpers/meta-photo-fixtures.ts';
import {runMockPublishingSchedule,scheduledPublishing} from '../apps/mcp-server/src/publishing-scheduler.ts';
import {localPhotoProvider} from '../apps/mcp-server/src/local-studio.ts';
import {PhotoPublishingStore} from '@aiwebc/data';

test('D4 UTC due time, concurrent schedules, durable restart and verified mock result',async()=>{
  const c=await metaFixture();try{
    await c.photo.cancel(c.org,c.job.id);
    const input={draftId:c.draft.id,connectionId:c.connection,assetId:c.asset.id,scheduledUtc:new Date(c.clock()+60000).toISOString(),timeZone:'UTC'};
    const p=await c.photo.preview(c.org,input),a=await c.photo.approve(c.org,input,p.digest,'photo-publish-v1'),j=await c.photo.enqueue(c.org,a.id,'scheduled-job-1',p.digest);
    const run=()=>runMockPublishingSchedule({db:c.db,storage:c.storage,cipher:c.cipher,provider:localPhotoProvider,now:c.clock});
    assert.equal((await run()).attempted,0);c.advance(60000);
    await Promise.all([run(),run()]);
    assert.equal(await c.db.prepare("SELECT COUNT(*) AS n FROM photo_dispatch_events WHERE job_id=? AND operation='create' AND phase='intent'").bind(j.id).first('n'),1);
    c.advance(60000);await run();await run();await run();await run();
    assert.equal(await c.db.prepare('SELECT state FROM photo_executions WHERE job_id=?').bind(j.id).first('state'),'published');
    assert.equal(await c.db.prepare("SELECT COUNT(*) AS n FROM photo_dispatch_events WHERE job_id=? AND operation='publish' AND phase='intent'").bind(j.id).first('n'),1);
    assert.equal(await c.db.prepare('SELECT COUNT(*) AS n FROM publishing_scheduler_runs WHERE finished_at IS NULL').first('n'),0);
  }finally{await c.mf.dispose();}
});

test('D4 revoked owner and expired approval invalidate safely without provider effects',async()=>{
  for(const reason of ['owner','expiry']){
    const c=await metaFixture();try{
      if(reason==='owner'){await c.base.setMember(c.org,c.admin.subject,'owner');await c.base.setMember(c.org,c.owner.subject,'admin');}
      else c.advance(900001);
      const result=await runMockPublishingSchedule({db:c.db,storage:c.storage,cipher:c.cipher,provider:()=>{throw new Error('No provider');},now:c.clock});
      assert.equal(result.attempted,1);assert.equal(await c.db.prepare('SELECT state FROM photo_jobs').first('state'),'canceled');
      assert.equal(await c.db.prepare("SELECT COUNT(*) AS n FROM media_references WHERE reference_type='job'").first('n'),0);
    }finally{await c.mf.dispose();}
  }
});

test('D4 delegation cannot create approvals, cross jobs or survive expiry; configuration fails closed',async()=>{
  const c=await metaFixture();try{
    const run=crypto.randomUUID();await c.db.prepare("INSERT INTO publishing_scheduler_runs VALUES(?,'local-mock-scheduler',?,?,?,?,?,NULL,NULL)")
      .bind(run,c.org,c.job.id,c.owner.subject,c.clock(),c.clock()+1000).run();
    const identity={...c.owner,execution:{kind:'scheduled' as const,organizationId:c.org,jobId:c.job.id,runId:run}};
    const scoped=new PhotoPublishingStore(c.db,identity,c.media,c.cipher,c.clock);
    await scoped.dispatchProof(c.org,c.job.id);await assert.rejects(scoped.job(c.org,crypto.randomUUID()));
    await assert.rejects(scoped.cancel(c.org,c.job.id));await assert.rejects(scoped.releaseApproval(c.org,c.approval.id));
    await assert.rejects(scoped.expireApprovals(c.org));await assert.rejects(scoped.jobs(c.org));
    assert.equal(await c.db.prepare('SELECT state FROM photo_jobs WHERE id=?').bind(c.job.id).first('state'),'queued');
    await assert.rejects(scoped.approve(c.org,{draftId:c.draft.id,connectionId:c.connection,assetId:c.asset.id,scheduledUtc:null,timeZone:'UTC'},'x','photo-publish-v1'));
    c.advance(1001);await assert.rejects(scoped.dispatchProof(c.org,c.job.id));
    for(const APP_ENV of ['local','test','staging','preview','production'])assert.equal((await scheduledPublishing({APP_ENV,PUBLISHING_SCHEDULER_MOCK:'true'})).enabled,false);
    await c.db.prepare('DELETE FROM publishing_scheduler_schema').run();
    assert.equal((await runMockPublishingSchedule({db:c.db,storage:c.storage,cipher:c.cipher,provider:localPhotoProvider,now:c.clock})).reason,'schema');
  }finally{await c.mf.dispose();}
});

test('D4 rate limit and unknown creation backoff survive invocation restart',async()=>{
  const c=await metaFixture();try{
    const base=localPhotoProvider();let quotaCalls=0,creates=0;
    const provider=()=>({mode:'mock' as const,quota:async()=>{quotaCalls++;return quotaCalls===1?{kind:'rejected' as const,reason:'rate_limit' as const,retryAfter:120000}:base.quota({accountId:'2222',accessToken:'synthetic-publish'});},
      createPhoto:async()=>{creates++;return {kind:'unknown' as const,reason:'transport' as const};},
      container:base.container.bind(base),publish:base.publish.bind(base),verifyMedia:base.verifyMedia.bind(base)});
    const run=()=>runMockPublishingSchedule({db:c.db,storage:c.storage,cipher:c.cipher,provider,now:c.clock,limit:1});
    await run();assert.equal((await run()).attempted,0);assert.equal(creates,0);c.advance(120000);
    await run();await run();c.advance(900001);await run();
    assert.equal(creates,1);assert.equal(await c.db.prepare("SELECT COUNT(*) AS n FROM media_references WHERE reference_type='job' AND reference_id=?").bind(c.job.id).first('n'),1);
  }finally{await c.mf.dispose();}
});
