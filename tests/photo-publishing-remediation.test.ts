import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PhotoPublishingStore,InstagramStore,InstagramProviderStore,MediaStore} from '@aiwebc/data';
import {CredentialCipher,hashInstagramUserId,INSTAGRAM_PUBLISHING_CIPHER_PURPOSE} from '@aiwebc/security';
import {fixture,structuralJpeg,faultDatabase} from './helpers/media-fixtures.ts';
import {handleApiRequest} from '../apps/mcp-server/src/api.ts';
async function setup(through='9999') {
  const c=await fixture(through);
  try {
    const cipher=await CredentialCipher.create(crypto.getRandomValues(new Uint8Array(32)),'synthetic-b2');
    const id=crypto.randomUUID(),basic=await cipher.seal(c.org,id,'synthetic-basic');
    await c.db.prepare(`INSERT INTO instagram_credentials(organization_id,id,actor_id,ciphertext,expires_at,scope,consent,provider_user_hash,connected_at)
      VALUES(?,?,?, ?,?,'instagram_business_basic','profile-v1',?,?)`).bind(c.org,id,c.owner.subject,basic,c.clock()+9*86_400_000,await hashInstagramUserId('1111'),c.clock()).run();
    await c.db.prepare(`INSERT INTO instagram_publishing_grants(organization_id,connection_id,actor_id,state,granted_scopes,account_type,
      publishing_account_id,app_scoped_user_id,connection_generation,ciphertext,expires_at,issued_at,verified_at,created_at,updated_at)
      VALUES(?,?,?,'verified',?,'BUSINESS','2222','1111',1,?,?,1,1,1,1)`)
      .bind(c.org,id,c.owner.subject,JSON.stringify(['instagram_business_basic','instagram_business_content_publish']),
        await cipher.seal(c.org,id,'synthetic-publish',INSTAGRAM_PUBLISHING_CIPHER_PURPOSE),c.clock()+9*86_400_000).run();
    const draft=await c.base.createDraft(c.org,{title:'Synthetic',body:'Caption'});
    const intent=await c.store.createIntent(c.org),asset=await c.store.finalizeUpload(c.org,intent.id,'synthetic.jpg',structuralJpeg());
    const photo=new PhotoPublishingStore(c.db,c.owner,c.store,cipher,c.clock);
    const input={draftId:draft.id,connectionId:id,assetId:asset.id,scheduledUtc:null,timeZone:'UTC'};
    const approve=async()=>{const preview=await photo.preview(c.org,input);return photo.approve(c.org,input,preview.digest,'photo-publish-v1');};
    return {...c,cipher,id,basic,draft,asset,photo,input,approve};
  }catch(e){await c.mf.dispose();throw e;}
}

test('B2 fix: concurrent identical active approvals recover one ID, pin, audit and original expiry',async()=>{
  const c=await setup();try {
    const p=await c.photo.preview(c.org,c.input);
    const results=await Promise.all(Array.from({length:6},()=>c.photo.approve(c.org,c.input,p.digest,'photo-publish-v1')));
    assert.equal(new Set(results.map(x=>x.id)).size,1);
    assert.equal(await c.db.prepare('SELECT COUNT(*) AS n FROM photo_approvals').first('n'),1);
    assert.equal(await c.db.prepare('SELECT COUNT(*) AS n FROM media_references').first('n'),1);
    assert.equal(await c.db.prepare("SELECT COUNT(*) AS n FROM photo_audit_events WHERE action='approved'").first('n'),1);
    c.advance(60_000);assert.deepEqual(await c.approve(),results[0]);
    await assert.rejects(c.photo.approve(c.org,c.input,'0'.repeat(64),'photo-publish-v1'));
    await c.photo.releaseApproval(c.org,results[0]!.id);
    assert.notEqual((await c.approve()).id,results[0]!.id,'Fresh explicit consent after cancellation is a new lifecycle');
  }finally{await c.mf.dispose();}
});

test('B2 fix: expired approval maintenance releases only approval pins and is transactional and tenant-authorized',async()=>{
  const c=await setup();try {
    const first=await c.approve(),job=await c.photo.enqueue(c.org,first.id,'expiry-held-job',first.digest);
    await c.db.prepare('UPDATE photo_jobs SET lease_token=?,lease_until=?,attempts=1 WHERE id=?').bind('uncertain',c.clock()-1,job.id).run();
    const unused=await c.approve();c.advance(900_001);
    await c.db.prepare("CREATE TRIGGER expiry_fault BEFORE INSERT ON photo_audit_events WHEN NEW.action='approval_released' BEGIN SELECT RAISE(ABORT,'synthetic'); END").run();
    await assert.rejects(c.photo.expireApprovals(c.org));
    assert.equal(await c.db.prepare('SELECT state FROM photo_approvals WHERE id=?').bind(unused.id).first('state'),'active');
    assert.equal(await c.db.prepare('SELECT COUNT(*) AS n FROM media_references').first('n'),2);
    await c.db.prepare('DROP TRIGGER expiry_fault').run();
    assert.deepEqual(await c.photo.expireApprovals(c.org),{expired:1});assert.deepEqual(await c.photo.expireApprovals(c.org),{expired:0});
    assert.equal(await c.db.prepare('SELECT state FROM photo_approvals WHERE id=?').bind(unused.id).first('state'),'expired');
    assert.equal(await c.db.prepare('SELECT reference_type FROM media_references').first('reference_type'),'job');
    assert.equal(await c.db.prepare('SELECT state FROM photo_budget_reservations').first('state'),'held');
    await assert.rejects(c.store.deleteAsset(c.org,c.asset.id));
    const foreign=new PhotoPublishingStore(c.db,c.other,new MediaStore(c.db,c.other,c.storage,c.clock),c.cipher,c.clock);
    await assert.rejects(foreign.expireApprovals(c.org));
    const replacement=await c.approve();assert.notEqual(replacement.id,unused.id);
  }finally{await c.mf.dispose();}
});

test('B2 fix: disconnect racing enqueue cannot leave a dispatchable unleased job',async()=>{
  for(let i=0;i<3;i++) {
    const c=await setup();try {
      const a=await c.approve();
      const result=await Promise.allSettled([c.photo.enqueue(c.org,a.id,'race-disconnect-job',a.digest),new InstagramStore(c.db,c.owner).disconnect(c.org,c.id)]);
      assert.equal(result[1]!.status,'fulfilled');
      assert.equal(await c.db.prepare("SELECT COUNT(*) AS n FROM photo_jobs WHERE state<>'canceled'").first('n'),0);
      assert.equal(await c.db.prepare('SELECT COUNT(*) AS n FROM media_references').first('n'),0);
      assert.equal(await c.db.prepare("SELECT COUNT(*) AS n FROM photo_budget_reservations WHERE state='held'").first('n'),0);
      assert.equal(await c.db.prepare('SELECT COUNT(*) AS n FROM instagram_credentials').first('n'),0);
      assert.equal((await c.db.prepare('PRAGMA foreign_key_check').all()).results.length,0);
    }finally{await c.mf.dispose();}
  }
});

test('B2 fix: provider deauthorization and data deletion invalidate scheduled work exactly once and preserve terminal history',async()=>{
  for(const mode of ['deauthorize','deleteData'] as const) {
    const c=await setup();try {
      const terminalApproval=await c.approve(),terminal=await c.photo.enqueue(c.org,terminalApproval.id,'terminal-history-job',terminalApproval.digest);
      await c.photo.cancel(c.org,terminal.id);
      const input={...c.input,scheduledUtc:new Date(c.clock()+3600_000).toISOString()},p=await c.photo.preview(c.org,input);
      const a=await c.photo.approve(c.org,input,p.digest,'photo-publish-v1'),job=await c.photo.enqueue(c.org,a.id,'callback-scheduled-job',a.digest);
      const provider=new InstagramProviderStore(c.db),hash=await hashInstagramUserId('1111');
      await provider[mode](hash,c.clock(),'a'.repeat(64),c.clock());
      const before=(await c.db.prepare('SELECT * FROM photo_audit_events ORDER BY id').all()).results;
      await provider[mode](hash,c.clock(),'a'.repeat(64),c.clock());
      assert.deepEqual((await c.db.prepare('SELECT * FROM photo_audit_events ORDER BY id').all()).results,before);
      assert.equal((await c.photo.job(c.org,job.id)).state,'canceled');
      assert.equal((await c.photo.job(c.org,terminal.id)).state,'canceled');
      assert.equal(await c.db.prepare('SELECT COUNT(*) AS n FROM photo_job_invalidations').first('n'),1);
      assert.equal(await c.db.prepare('SELECT COUNT(*) AS n FROM media_references').first('n'),0);
      assert.equal(await c.db.prepare("SELECT COUNT(*) AS n FROM photo_budget_reservations WHERE state='held'").first('n'),0);
      assert.equal(await c.db.prepare('SELECT COUNT(*) AS n FROM instagram_credentials').first('n'),0);
      assert.equal(await c.db.prepare('SELECT COUNT(*) AS n FROM instagram_publishing_grants').first('n'),0);
      await assert.rejects(c.db.prepare('UPDATE photo_job_invalidations SET created_at=1').run());
      await assert.rejects(c.db.prepare('DELETE FROM photo_job_invalidations').run());
      await assert.rejects(c.db.prepare("UPDATE photo_jobs SET state='queued' WHERE id=?").bind(job.id).run());
    }finally{await c.mf.dispose();}
  }
});

test('B2 fix: lease history or an attempt retains pins after invalidation and forbids a fresh claim',async()=>{
  for(const mode of ['expired-lease','past-attempt','cleared-lease']) {
    const c=await setup();try {
      const a=await c.approve(),job=await c.photo.enqueue(c.org,a.id,'uncertain-lifecycle-job',a.digest);
      if(mode==='expired-lease')await c.db.prepare('UPDATE photo_jobs SET lease_token=?,lease_until=? WHERE id=?').bind('expired',c.clock()-1,job.id).run();
      if(mode==='past-attempt')await c.db.prepare('UPDATE photo_jobs SET attempts=1 WHERE id=?').bind(job.id).run();
      if(mode==='cleared-lease')await c.db.prepare('UPDATE photo_jobs SET lease_until=? WHERE id=?').bind(c.clock()-1,job.id).run();
      await new InstagramStore(c.db,c.owner).disconnect(c.org,c.id);
      assert.equal((await c.photo.cancel(c.org,job.id)).state,'queued');
      assert.equal(await c.db.prepare('SELECT COUNT(*) AS n FROM photo_job_invalidations').first('n'),1);
      assert.equal(await c.db.prepare('SELECT reference_type FROM media_references').first('reference_type'),'job');
      assert.equal(await c.db.prepare('SELECT state FROM photo_budget_reservations').first('state'),'held');
      await assert.rejects(c.db.prepare('UPDATE photo_jobs SET lease_token=?,lease_until=? WHERE id=?').bind('new-claim',c.clock()+1000,job.id).run());
      await assert.rejects(c.store.deleteAsset(c.org,c.asset.id));
    }finally{await c.mf.dispose();}
  }
});

test('B2 fix: lifecycle journal failure rolls back credential purge, cancellation, pins, reservations and audit',async()=>{
  const c=await setup();try {
    const a=await c.approve(),job=await c.photo.enqueue(c.org,a.id,'rollback-lifecycle-job',a.digest);
    const before=(await c.db.prepare('SELECT * FROM photo_audit_events ORDER BY id').all()).results;
    await c.db.prepare("CREATE TRIGGER lifecycle_fault BEFORE INSERT ON photo_job_invalidations BEGIN SELECT RAISE(ABORT,'synthetic'); END").run();
    await assert.rejects(new InstagramStore(c.db,c.owner).disconnect(c.org,c.id));
    assert.equal(await c.db.prepare('SELECT ciphertext FROM instagram_credentials').first('ciphertext'),c.basic);
    assert.equal(await c.db.prepare('SELECT COUNT(*) AS n FROM instagram_publishing_grants').first('n'),1);
    assert.equal((await c.photo.job(c.org,job.id)).state,'queued');
    assert.equal(await c.db.prepare('SELECT state FROM photo_budget_reservations').first('state'),'held');
    assert.equal(await c.db.prepare('SELECT reference_type FROM media_references').first('reference_type'),'job');
    assert.deepEqual((await c.db.prepare('SELECT * FROM photo_audit_events ORDER BY id').all()).results,before);
    await c.db.prepare('DROP TRIGGER lifecycle_fault').run();await new InstagramStore(c.db,c.owner).disconnect(c.org,c.id);
    assert.equal((await c.photo.job(c.org,job.id)).state,'canceled');
  }finally{await c.mf.dispose();}
});

test('B2 fix: direct cancellation handles rollback, response loss, concurrent retries and tenant isolation',async()=>{
  const c=await setup();try {
    const a=await c.approve(),job=await c.photo.enqueue(c.org,a.id,'direct-cancel-job',a.digest);
    await c.db.prepare("CREATE TRIGGER cancel_fault BEFORE INSERT ON photo_audit_events WHEN NEW.action='canceled' BEGIN SELECT RAISE(ABORT,'synthetic'); END").run();
    await assert.rejects(c.photo.cancel(c.org,job.id));
    assert.equal((await c.photo.job(c.org,job.id)).state,'queued');
    assert.equal(await c.db.prepare('SELECT reference_type FROM media_references').first('reference_type'),'job');
    await c.db.prepare('DROP TRIGGER cancel_fault').run();
    const fault=faultDatabase(c.db);fault.fault.failBatch=1;fault.fault.commitThenThrow=true;
    await assert.rejects(new PhotoPublishingStore(fault.db,c.owner,c.store,c.cipher,c.clock).cancel(c.org,job.id));
    const retry=await Promise.all(Array.from({length:5},()=>c.photo.cancel(c.org,job.id)));
    assert.ok(retry.every(j=>j.id===job.id&&j.state==='canceled'));
    assert.equal(await c.db.prepare("SELECT COUNT(*) AS n FROM photo_audit_events WHERE action='canceled'").first('n'),1);
    assert.equal(await c.db.prepare('SELECT COUNT(*) AS n FROM media_references').first('n'),0);
    await assert.rejects(c.photo.job(c.org2,job.id));await assert.rejects(c.photo.cancel(c.org2,job.id));
  }finally{await c.mf.dispose();}
});

test('B2 fix: basic credential rotation preserves jobs but connection generation replacement invalidates them',async()=>{
  const c=await setup();try {
    const a=await c.approve(),job=await c.photo.enqueue(c.org,a.id,'generation-review-job',a.digest);
    await c.db.prepare('UPDATE instagram_credentials SET version=version+1,expires_at=expires_at+1000').run();
    assert.equal((await c.photo.job(c.org,job.id)).state,'queued');
    assert.equal(await c.db.prepare('SELECT COUNT(*) AS n FROM photo_job_invalidations').first('n'),0);
    await c.db.prepare('UPDATE instagram_credentials SET provider_user_hash=?').bind(await hashInstagramUserId('9999')).run();
    assert.equal((await c.photo.job(c.org,job.id)).state,'canceled');
    assert.equal(await c.db.prepare('SELECT connection_generation FROM photo_approvals WHERE id=?').bind(a.id).first('connection_generation'),1);
    assert.equal(await c.db.prepare('SELECT COUNT(*) AS n FROM photo_job_invalidations').first('n'),1);
  }finally{await c.mf.dispose();}
});

test('B2 fix: exact-job lookup and bounded approval recovery are local authenticated API routes',async()=>{
  const c=await setup();try {
    const a=await c.approve(),job=await c.photo.enqueue(c.org,a.id,'route-recovery-job',a.digest);
    const options={mediaStorage:c.storage,now:c.clock,instagram:{status:'ready' as const,runtime:{cipher:c.cipher,origin:'https://synthetic.test',redirectUri:'https://synthetic.test/oauth/instagram/callback',callbackPath:'/oauth/instagram/callback',adapter:{} as never}}};
    const call=(path:string,method:string,identity=c.owner,appEnv='local')=>handleApiRequest(new Request('http://127.0.0.1:8788/api/organizations/'+c.org+'/instagram/publishing/'+path,
      {method,...(method==='POST'?{headers:{'content-type':'application/json'},body:'{}'}:{})}),{DB:c.db,APP_ENV:appEnv},identity,options);
    assert.equal((await call('jobs/'+job.id,'GET')).status,200);
    assert.equal((await call('jobs/'+job.id,'GET',c.other)).status,404);
    const spare=await c.approve();c.advance(900_001);
    assert.equal((await call('approvals/recover','POST',c.admin)).status,404);
    assert.equal((await call('approvals/recover','POST')).status,200);
    assert.equal(await c.db.prepare('SELECT state FROM photo_approvals WHERE id=?').bind(spare.id).first('state'),'expired');
    assert.equal((await call('approvals/recover','POST',c.owner,'staging')).status,403);
  }finally{await c.mf.dispose();}
});

async function applyRecoveryMigration(c:Awaited<ReturnType<typeof setup>>) {
  const source=(await readFile('migrations/0013_photo_approval_recovery.sql','utf8')).replace(/^--.*$/gm,'');
  for(const sql of source.match(/\s*CREATE TRIGGER[\s\S]*?\nEND;|(?!\s*CREATE TRIGGER)[^;]+;/g)??[])await c.db.prepare(sql).run();
}

test('B2 fix: API fails closed until the lifecycle migration is installed',async()=>{
  const c=await setup('0012');try {
    const options={mediaStorage:c.storage,now:c.clock,instagram:{status:'ready' as const,runtime:{cipher:c.cipher,origin:'https://synthetic.test',redirectUri:'https://synthetic.test/oauth/instagram/callback',callbackPath:'/oauth/instagram/callback',adapter:{} as never}}};
    const request=()=>new Request('http://127.0.0.1:8788/api/organizations/'+c.org+'/instagram/publishing/approvals',
      {method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({...c.input,digest:'0'.repeat(64),consent:'photo-publish-v1'})});
    assert.equal((await handleApiRequest(request(),{DB:c.db,APP_ENV:'local'},c.owner,options)).status,503);
    assert.equal(await c.db.prepare('SELECT COUNT(*) AS n FROM photo_approvals').first('n'),0);
    // A partially applied migration (journal exists, final marker absent) is not readiness.
    await c.db.prepare('CREATE TABLE photo_job_invalidations(dummy TEXT)').run();
    assert.equal((await handleApiRequest(request(),{DB:c.db,APP_ENV:'local'},c.owner,options)).status,503);
    await c.db.prepare('DROP TABLE photo_job_invalidations').run();
    await applyRecoveryMigration(c);
    assert.equal((await handleApiRequest(request(),{DB:c.db,APP_ENV:'local'},c.owner,options)).status,409);
    await c.db.prepare('DELETE FROM photo_recovery_schema').run();
    assert.equal((await handleApiRequest(request(),{DB:c.db,APP_ENV:'local'},c.owner,options)).status,503);
  }finally{await c.mf.dispose();}
});

test('B2 fix: migration 0013 preserves all valid historical table snapshots and ciphertext',async()=>{
  const c=await setup('0012');try {
    const a=await c.approve();await c.photo.enqueue(c.org,a.id,'preserved-migration-job',a.digest);await c.approve();
    await c.db.prepare("INSERT INTO m3_mock_approvals(organization_id,id,draft_id,draft_version,actor_id,digest,due_at,expires_at) VALUES(?,'old-approval',?,1,?,'synthetic',1,2)").bind(c.org,c.draft.id,c.owner.subject).run();
    await c.db.prepare("INSERT INTO m3_mock_jobs(organization_id,id,approval_id,idempotency_key,state,created_at) VALUES(?,'old-job','old-approval','old-key','simulated',1)").bind(c.org).run();
    const names=(await c.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' ORDER BY name").all<{name:string}>()).results.map(x=>x.name);
    const snapshot=async()=>Promise.all(names.map(async name=>[name,(await c.db.prepare('SELECT * FROM '+name+' ORDER BY rowid').all()).results]));
    const before=await snapshot();await applyRecoveryMigration(c);assert.deepEqual(await snapshot(),before);
    assert.equal((await c.db.prepare('PRAGMA foreign_key_check').all()).results.length,0);
    assert.deepEqual((await c.store.readAssetBytes(c.org,c.asset.id)).bytes,structuralJpeg());
    assert.equal(await c.db.prepare('SELECT ciphertext FROM instagram_credentials').first('ciphertext'),c.basic);
    assert.equal(await c.db.prepare('SELECT COUNT(*) AS n FROM photo_job_invalidations').first('n'),0);
    console.log('REMEDIATION migration preservation: '+names.length+' valid historical table snapshots unchanged');
  }finally{await c.mf.dispose();}
});

test('B2 fix: migration backfills duplicate pins and disconnected histories without erasing snapshots or uncertain jobs',async()=>{
  const c=await setup('0012');try {
    const a=await c.approve();
    const row=await c.db.prepare('SELECT * FROM photo_approvals WHERE id=?').bind(a.id).first<Record<string,unknown>>();assert.ok(row);
    const columns=Object.keys(row),copy={...row,id:'duplicate-approval',created_at:c.clock()+1};
    await c.db.prepare('INSERT INTO photo_approvals('+columns.join(',')+') VALUES('+columns.map(()=>'?').join(',')+')').bind(...columns.map(key=>copy[key as keyof typeof copy])).run();
    const before=(await c.db.prepare('SELECT id,manifest,digest,expires_at FROM photo_approvals ORDER BY id').all()).results;
    await applyRecoveryMigration(c);
    assert.deepEqual((await c.db.prepare('SELECT id,manifest,digest,expires_at FROM photo_approvals ORDER BY id').all()).results,before);
    assert.equal(await c.db.prepare("SELECT COUNT(*) AS n FROM photo_approvals WHERE state='active'").first('n'),1);
    assert.equal(await c.db.prepare("SELECT COUNT(*) AS n FROM media_references WHERE reference_type='approval'").first('n'),1);
    assert.equal(await c.db.prepare("SELECT COUNT(*) AS n FROM photo_audit_events WHERE action='approval_released'").first('n'),1);
  }finally{await c.mf.dispose();}

  const d=await setup('0012');try {
    const a=await d.approve(),safe=await d.photo.enqueue(d.org,a.id,'legacy-safe-job',a.digest);
    const b=await d.approve(),uncertain=await d.photo.enqueue(d.org,b.id,'legacy-uncertain-job',b.digest);
    await d.db.prepare('UPDATE photo_jobs SET lease_token=?,lease_until=?,attempts=1 WHERE id=?').bind('old-lease',d.clock()-1,uncertain.id).run();
    await new InstagramStore(d.db,d.owner).disconnect(d.org,d.id);
    assert.equal((await d.photo.job(d.org,safe.id)).state,'queued','Pre-0013 defect fixture');
    const manifests=(await d.db.prepare('SELECT id,manifest,digest FROM photo_approvals ORDER BY id').all()).results;
    await applyRecoveryMigration(d);
    assert.equal((await d.photo.job(d.org,safe.id)).state,'canceled');assert.equal((await d.photo.job(d.org,uncertain.id)).state,'queued');
    assert.equal(await d.db.prepare('SELECT COUNT(*) AS n FROM photo_job_invalidations').first('n'),2);
    assert.equal(await d.db.prepare('SELECT reference_id FROM media_references').first('reference_id'),uncertain.id);
    assert.deepEqual((await d.db.prepare('SELECT id,manifest,digest FROM photo_approvals ORDER BY id').all()).results,manifests);
    assert.equal((await d.db.prepare('PRAGMA foreign_key_check').all()).results.length,0);
  }finally{await d.mf.dispose();}
});
