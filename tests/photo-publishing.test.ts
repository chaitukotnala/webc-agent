import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PhotoPublishingStore,photoSchedule,photoDigest,InstagramStore,MediaStore} from '@aiwebc/data';
import {CredentialCipher,hashInstagramUserId,INSTAGRAM_PUBLISHING_CIPHER_PURPOSE} from '@aiwebc/security';
import {fixture,structuralJpeg,faultDatabase} from './helpers/media-fixtures.ts';
import {handleApiRequest} from '../apps/mcp-server/src/api.ts';
async function setup(through='9999') {
  const c=await fixture(through);
  try {
    const cipher=await CredentialCipher.create(crypto.getRandomValues(new Uint8Array(32)),'synthetic-b2');
    const id=crypto.randomUUID(),basic=await cipher.seal(c.org,id,'synthetic-basic');
    await c.db.prepare(`INSERT INTO instagram_credentials(organization_id,id,actor_id,ciphertext,expires_at,scope,consent,provider_user_hash)
      VALUES(?,?,?, ?,?,'instagram_business_basic','profile-v1',?)`).bind(c.org,id,c.owner.subject,basic,c.clock()+9*86_400_000,await hashInstagramUserId('1111')).run();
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
test('B2 canonical manifests are deterministic, changed drafts invalidate consent and mock IDs cannot approve',async()=>{
  const c=await setup();try {
    const a=await c.photo.preview(c.org,c.input),b=await c.photo.preview(c.org,c.input);
    assert.equal(a.digest,b.digest);assert.equal(a.publishEligible,false);assert.equal(a.dispatchEnabled,false);
    await assert.rejects(c.photo.approve(c.org,c.input,a.digest,'profile-v1'));
    await c.base.updateDraft(c.org,c.draft.id,{title:'Synthetic',body:'Edited'},1);
    await assert.rejects(c.photo.approve(c.org,c.input,a.digest,'photo-publish-v1'));
    await assert.rejects(c.photo.preview(c.org,{...c.input,assetId:'synthetic-photo-v1'}));
    assert.notEqual(await photoDigest({...a.manifest,caption:'Other'}),a.digest);
    assert.notEqual(await photoDigest({...a.manifest,timeZone:'Asia/Kolkata'}),a.digest);
  }finally{await c.mf.dispose();}
});
test('B2 concurrent enqueue creates one durable job, consumes once, pins media, cancels idempotently and retains budget history',async()=>{
  const c=await setup();try {
    const a=await c.approve();await assert.rejects(c.store.deleteAsset(c.org,c.asset.id));
    const results=await Promise.all(Array.from({length:5},()=>c.photo.enqueue(c.org,a.id,'same-request-key',a.digest)));
    assert.equal(new Set(results.map(j=>j.id)).size,1);
    assert.equal(await c.db.prepare('SELECT COUNT(*) AS n FROM photo_jobs').first('n'),1);
    assert.equal(await c.db.prepare("SELECT COUNT(*) AS n FROM media_references WHERE reference_type='job'").first('n'),1);
    await assert.rejects(c.photo.enqueue(c.org,a.id,'another-request-key',a.digest));
    await assert.rejects(c.photo.enqueue(c.org,a.id,'same-request-key','0'.repeat(64)));
    await assert.rejects(c.store.deleteAsset(c.org,c.asset.id));
    await c.photo.cancel(c.org,results[0]!.id);await c.photo.cancel(c.org,results[0]!.id);
    assert.equal((await c.photo.enqueue(c.org,a.id,'same-request-key',a.digest)).state,'canceled');
    assert.equal(await c.db.prepare('SELECT state FROM photo_budget_reservations').first('state'),'released');
    await c.store.deleteAsset(c.org,c.asset.id);
  }finally{await c.mf.dispose();}
});
test('B2 expiry, changed grant and owner revocation reject enqueue',async()=>{
  for(const mode of ['expiry','grant','owner']) {
    const c=await setup();try {
      const a=await c.approve();
      if(mode==='expiry')c.advance(900_001);
      if(mode==='grant')await c.db.prepare('UPDATE instagram_publishing_grants SET version=version+1').run();
      if(mode==='owner'){await c.base.setMember(c.org,c.admin.subject,'owner');await c.base.removeMember(c.org,c.owner.subject);}
      await assert.rejects(c.photo.enqueue(c.org,a.id,'synthetic-job-key',a.digest));
      assert.equal(await c.db.prepare('SELECT COUNT(*) AS n FROM photo_jobs').first('n'),0);
    }finally{await c.mf.dispose();}
  }
});
test('B2 cross-tenant and admin approval are denied; expired approval can release its own pin',async()=>{
  const c=await setup();try {
    const foreign=new PhotoPublishingStore(c.db,c.other,new MediaStore(c.db,c.other,c.storage,c.clock),c.cipher,c.clock);
    await assert.rejects(foreign.preview(c.org,c.input));await assert.rejects(c.photo.preview(c.org2,c.input));
    const admin=new PhotoPublishingStore(c.db,c.admin,new MediaStore(c.db,c.admin,c.storage,c.clock),c.cipher,c.clock);
    await assert.rejects(admin.preview(c.org,c.input));
    const a=await c.approve();c.advance(900_001);await c.photo.releaseApproval(c.org,a.id);await c.store.deleteAsset(c.org,c.asset.id);
  }finally{await c.mf.dispose();}
});
test('B2 missing/corrupt objects cannot be approved and deletion racing approval cannot leave an active unpinned approval',async()=>{
  for(const mode of ['missing','corrupt','race']) {
    const c=await setup();try {
      const p=await c.photo.preview(c.org,c.input);
      if(mode==='missing'){await c.storage.remove(c.asset.storage_key);await assert.rejects(c.photo.approve(c.org,c.input,p.digest,'photo-publish-v1'));}
      else if(mode==='corrupt'){await c.storage.write(c.asset.storage_key,new Uint8Array([1,2,3]));await assert.rejects(c.photo.approve(c.org,c.input,p.digest,'photo-publish-v1'));}
      else {
        await Promise.allSettled([c.photo.approve(c.org,c.input,p.digest,'photo-publish-v1'),c.store.deleteAsset(c.org,c.asset.id)]);
        const active=await c.db.prepare("SELECT COUNT(*) AS n FROM photo_approvals WHERE state='active'").first('n');
        if(active===1){assert.equal(await c.db.prepare('SELECT status FROM media_assets').first('status'),'ready');await assert.rejects(c.store.deleteAsset(c.org,c.asset.id));}
        else assert.equal(await c.db.prepare('SELECT status FROM media_assets').first('status'),'deleted');
      }
    }finally{await c.mf.dispose();}
  }
});
test('B2 D1 audit failure rolls back job, approval consumption, media pin transfer and budget reservation',async()=>{
  const c=await setup();try {
    const a=await c.approve();
    await c.db.prepare(`CREATE TRIGGER b2_fault BEFORE INSERT ON photo_audit_events WHEN NEW.action='enqueued' BEGIN SELECT RAISE(ABORT,'synthetic'); END`).run();
    await assert.rejects(c.photo.enqueue(c.org,a.id,'fault-request-key',a.digest));
    assert.equal(await c.db.prepare('SELECT COUNT(*) AS n FROM photo_jobs').first('n'),0);
    assert.equal(await c.db.prepare('SELECT COUNT(*) AS n FROM photo_budget_reservations').first('n'),0);
    assert.equal(await c.db.prepare('SELECT state FROM photo_approvals').first('state'),'active');
    assert.equal(await c.db.prepare('SELECT reference_type FROM media_references').first('reference_type'),'approval');
  }finally{await c.mf.dispose();}
});
test('B2 schedules require explicit UTC disambiguation, reject DST gaps and enforce horizon',()=>{
  const now=Date.parse('2026-03-07T00:00:00Z');
  assert.throws(()=>photoSchedule('2026-03-08T07:30:00.000Z','America/New_York','2026-03-08T02:30',now));
  const autumn=Date.parse('2026-10-31T00:00:00Z');
  assert.notEqual(photoSchedule('2026-11-01T05:30:00.000Z','America/New_York','2026-11-01T01:30',autumn).dueAt,
    photoSchedule('2026-11-01T06:30:00.000Z','America/New_York','2026-11-01T01:30',autumn).dueAt);
  assert.throws(()=>photoSchedule(null,'America/New_York','2026-11-01T01:30',autumn));
  assert.throws(()=>photoSchedule('2026-11-15T05:30:00.000Z','UTC',undefined,autumn));
  assert.throws(()=>photoSchedule(null,'Invalid/Zone',undefined,now));
});
test('B2 disconnect preserves approval/job history and credentials remain untouched by job preparation',async()=>{
  const c=await setup();try {
    const a=await c.approve();await c.photo.enqueue(c.org,a.id,'preserve-request-key',a.digest);
    assert.equal(await c.db.prepare('SELECT ciphertext FROM instagram_credentials').first('ciphertext'),c.basic);
    await new InstagramStore(c.db,c.owner).disconnect(c.org,c.id);
    assert.equal(await c.db.prepare('SELECT COUNT(*) AS n FROM photo_jobs').first('n'),1);
    assert.equal(await c.db.prepare('SELECT live_connection_id FROM photo_approvals').first('live_connection_id'),null);
    assert.equal((await c.db.prepare('PRAGMA foreign_key_check').all()).results.length,0);
  }finally{await c.mf.dispose();}
});
test('B2 migration 0012 preserves every populated application table from 0011',async()=>{
  const c=await setup('0011');try {
    await c.db.prepare(`INSERT INTO m3_mock_approvals(organization_id,id,draft_id,draft_version,actor_id,digest,due_at,expires_at)
      VALUES(?,'old-mock',?,1,?,'synthetic',1000000,2000000)`).bind(c.org,c.draft.id,c.owner.subject).run();
    await c.db.prepare(`INSERT INTO m3_mock_jobs(organization_id,id,approval_id,idempotency_key,state,created_at)
      VALUES(?,'old-job','old-mock','old-key','scheduled',1)`).bind(c.org).run();
    await c.db.prepare(`INSERT INTO instagram_audit_events(organization_id,id,actor_id,action,resource_id)
      VALUES(?,'old-audit',?,'credential.saved',?)`).bind(c.org,c.owner.subject,c.id).run();
    const names=(await c.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'").all<{name:string}>()).results.map(x=>x.name);
    const snapshot=async()=>Promise.all(names.map(async name=>[name,(await c.db.prepare('SELECT * FROM '+name+' ORDER BY rowid').all()).results]));
    const before=await snapshot(),source=await readFile('migrations/0012_photo_approval_jobs.sql','utf8');
    for(const sql of source.match(/\s*CREATE TRIGGER[\s\S]*?\nEND;|(?!\s*CREATE TRIGGER)[^;]+;/g)??[])await c.db.prepare(sql).run();
    assert.deepEqual(await snapshot(),before);assert.equal((await c.db.prepare('PRAGMA foreign_key_check').all()).results.length,0);
    assert.deepEqual((await c.store.readAssetBytes(c.org,c.asset.id)).bytes,structuralJpeg());
  }finally{await c.mf.dispose();}
});

test('B2 local API completes preview, approval and job without provider access',async()=>{
  const c=await setup();try {
    let calls=0;const forbidden=()=>{calls++;throw new Error('No provider access allowed');};
    const options={mediaStorage:c.storage,now:c.clock,instagram:{status:'ready' as const,runtime:{cipher:c.cipher,origin:'https://synthetic.test',
      redirectUri:'https://synthetic.test/oauth/instagram/callback',callbackPath:'/oauth/instagram/callback',
      adapter:{authorizeUrl:forbidden,exchange:forbidden,longLived:forbidden,refresh:forbidden,profile:forbidden}}}};
    const call=(action:string,body:unknown)=>handleApiRequest(new Request('http://127.0.0.1:8788/api/organizations/'+c.org+'/instagram/publishing/'+action,
      {method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}),{DB:c.db,APP_ENV:'local'},c.owner,options);
    const preview=await call('previews',c.input);assert.equal(preview.status,200);const p=await preview.json() as {digest:string};
    const approval=await call('approvals',{...c.input,digest:p.digest,consent:'photo-publish-v1'});assert.equal(approval.status,201);
    const a=await approval.json() as {id:string};
    const job=await call('jobs',{approvalId:a.id,digest:p.digest,idempotencyKey:'local-route-key'});assert.equal(job.status,201);
    const text=await job.text();assert.ok(!text.includes('ciphertext'));assert.ok(!text.includes('synthetic-publish'));assert.equal(calls,0);
  }finally{await c.mf.dispose();}
});

test('B2 concurrent quota reservations remain bounded and scheduled jobs bind the exact UTC instant',async()=>{
  const c=await setup();try {
    const input={...c.input,scheduledUtc:new Date(c.clock()+3600_000).toISOString()};
    // Distinct requests: identical active consent now recovers the same approval.
    const approvals=[];for(let i=0;i<11;i++) {
      const draft=await c.base.createDraft(c.org,{title:'Quota '+i,body:'Caption'});
      const selection={...input,draftId:draft.id},p=await c.photo.preview(c.org,selection);
      approvals.push(await c.photo.approve(c.org,selection,p.digest,'photo-publish-v1'));
    }
    const results=await Promise.allSettled(approvals.map((a,i)=>c.photo.enqueue(c.org,a.id,'quota-request-'+i,a.digest)));
    assert.equal(results.filter(x=>x.status==='fulfilled').length,10);
    assert.equal(await c.db.prepare('SELECT COUNT(*) AS n FROM photo_budget_reservations').first('n'),10);
    const job=(await c.photo.jobs(c.org))[0]!;assert.equal(job.state,'scheduled');assert.equal(job.due_at,c.clock()+3600_000);
    assert.equal(job.expires_at,job.due_at+900_000);
  }finally{await c.mf.dispose();}
});

test('B2 lost database response retries the same durable job without consuming twice',async()=>{
  const c=await setup();try {
    const a=await c.approve();const fault=faultDatabase(c.db);fault.fault.failBatch=1;fault.fault.commitThenThrow=true;
    const photo=new PhotoPublishingStore(fault.db,c.owner,c.store,c.cipher,c.clock);
    await assert.rejects(photo.enqueue(c.org,a.id,'lost-response-key',a.digest));
    const retried=await c.photo.enqueue(c.org,a.id,'lost-response-key',a.digest);
    assert.equal(retried.approval_id,a.id);assert.equal(await c.db.prepare('SELECT COUNT(*) AS n FROM photo_jobs').first('n'),1);
  }finally{await c.mf.dispose();}
});
test('B2 routes fail closed in staging and without credential configuration',async()=>{
  const c=await setup();try {
    for(const env of ['staging','local']) {
      const r=await handleApiRequest(new Request('http://127.0.0.1:8788/api/organizations/'+c.org+'/instagram/publishing/jobs'),{DB:c.db,APP_ENV:env},c.owner);
      assert.equal(r.status,env==='staging'?403:503);
    }
  }finally{await c.mf.dispose();}
});
