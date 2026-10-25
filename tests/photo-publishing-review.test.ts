import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdir,mkdtemp} from 'node:fs/promises';
import {resolve} from 'node:path';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
import type {D1Database} from '@cloudflare/workers-types';
import {PhotoPublishingStore,photoDigest,InstagramStore,InstagramProviderStore,MediaStore,Store} from '@aiwebc/data';
import {CredentialCipher,hashInstagramUserId,INSTAGRAM_PUBLISHING_CIPHER_PURPOSE} from '@aiwebc/security';
import {fixture,structuralJpeg,faultDatabase,migrate,FaultStorage} from './helpers/media-fixtures.ts';
import {createSign,generateKeyPairSync} from 'node:crypto';
import worker from '../apps/mcp-server/src/index.ts';

// Independent adversarial cases. All identities, credentials and objects are synthetic.
async function setup(through='9999',context?:Awaited<ReturnType<typeof fixture>>) {
  const c=context??await fixture(through);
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

test('B2 review R1: retry after lost approval response must not strand an undiscoverable pin',async()=>{
  const c=await setup();try {
    const p=await c.photo.preview(c.org,c.input),fault=faultDatabase(c.db);
    fault.fault.failBatch=1;fault.fault.commitThenThrow=true;
    const interrupted=new PhotoPublishingStore(fault.db,c.owner,c.store,c.cipher,c.clock);
    await assert.rejects(interrupted.approve(c.org,c.input,p.digest,'photo-publish-v1'));
    // The caller knows the preview and receives no approval ID from the failed request.
    const recovered=await c.photo.approve(c.org,c.input,p.digest,'photo-publish-v1');
    await c.photo.releaseApproval(c.org,recovered.id);
    c.advance(900_001);await c.store.cleanup(c.org);
    assert.equal(await c.db.prepare("SELECT COUNT(*) AS n FROM media_references WHERE reference_type='approval'").first('n'),0,
      'A response-lost approval remains pinned after retry, cancellation and expiration');
    await c.store.deleteAsset(c.org,c.asset.id);
  }finally{await c.mf.dispose();}
});

test('B2 review R2: disconnect cancels undispatched jobs while preserving history',async()=>{
  const c=await setup();try {
    const a=await c.approve(),job=await c.photo.enqueue(c.org,a.id,'disconnect-review',a.digest);
    await new InstagramStore(c.db,c.owner).disconnect(c.org,c.id);
    const row=await c.db.prepare('SELECT state FROM photo_jobs WHERE id=?').bind(job.id).first<{state:string}>();
    assert.ok(row,'History must survive disconnect');
    assert.equal(row.state,'canceled','Unleased undispatched job must not remain queued after disconnect');
    assert.equal(await c.db.prepare('SELECT state FROM photo_budget_reservations').first('state'),'released');
    assert.equal(await c.db.prepare("SELECT COUNT(*) AS n FROM media_references WHERE reference_type='job'").first('n'),0);
    assert.equal((await c.db.prepare('PRAGMA foreign_key_check').all()).results.length,0);
  }finally{await c.mf.dispose();}
});

test('B2 review R3: cancellation remains addressable beyond the latest 100 jobs',async()=>{
  const c=await setup();try {
    const a=await c.approve(),old=await c.photo.enqueue(c.org,a.id,'old-review-job',a.digest);
    // Build reachable history through the public store; advance days to respect quota.
    for(let i=0;i<100;i++) {
      c.advance(86_400_001);
      await c.db.prepare('UPDATE instagram_credentials SET expires_at=?').bind(c.clock()+86_400_000).run();
      await c.db.prepare('UPDATE instagram_publishing_grants SET expires_at=?').bind(c.clock()+86_400_000).run();
      const approval=await c.approve(),job=await c.photo.enqueue(c.org,approval.id,'history-review-'+i,approval.digest);
      await c.photo.cancel(c.org,job.id);
    }
    assert.equal((await c.photo.jobs(c.org)).length,100);
    assert.equal((await c.photo.cancel(c.org,old.id)).state,'canceled');
    assert.equal((await c.photo.cancel(c.org,old.id)).state,'canceled');
  }finally{await c.mf.dispose();}
});

test('B2 review: approval audit failure rolls back the approval and its pin',async()=>{
  const c=await setup();try {
    await c.db.prepare("CREATE TRIGGER review_approval_fault BEFORE INSERT ON photo_audit_events WHEN NEW.action='approved' BEGIN SELECT RAISE(ABORT,'synthetic'); END").run();
    await assert.rejects(c.approve());
    assert.equal(await c.db.prepare('SELECT COUNT(*) AS n FROM photo_approvals').first('n'),0);
    assert.equal(await c.db.prepare('SELECT COUNT(*) AS n FROM media_references').first('n'),0);
    await c.store.deleteAsset(c.org,c.asset.id);
  }finally{await c.mf.dispose();}
});

test('B2 review: revocation during verified object read cannot approve or pin',async()=>{
  const c=await setup();try {
    const p=await c.photo.preview(c.org,c.input);
    await c.base.setMember(c.org,c.admin.subject,'owner');
    c.storage.onRead=async()=>{c.storage.onRead=undefined;await c.base.removeMember(c.org,c.owner.subject);};
    await assert.rejects(c.photo.approve(c.org,c.input,p.digest,'photo-publish-v1'));
    assert.equal(await c.db.prepare('SELECT COUNT(*) AS n FROM photo_approvals').first('n'),0);
    assert.equal(await c.db.prepare('SELECT COUNT(*) AS n FROM media_references').first('n'),0);
  }finally{await c.mf.dispose();}
});

test('B2 review: grant revocation at the write boundary cannot enqueue or transfer a pin',async()=>{
  const c=await setup();try {
    const a=await c.approve();
    const db=new Proxy(c.db,{get(target,prop){
      if(prop==='batch')return async(statements:Parameters<typeof c.db.batch>[0])=>{
        await c.db.prepare("UPDATE instagram_publishing_grants SET state='revoked',version=version+1").run();
        return target.batch(statements);
      };
      const value=Reflect.get(target,prop,target);return typeof value==='function'?value.bind(target):value;
    }});
    await assert.rejects(new PhotoPublishingStore(db,c.owner,c.store,c.cipher,c.clock).enqueue(c.org,a.id,'revocation-review',a.digest));
    assert.equal(await c.db.prepare('SELECT COUNT(*) AS n FROM photo_jobs').first('n'),0);
    assert.equal(await c.db.prepare('SELECT COUNT(*) AS n FROM photo_budget_reservations').first('n'),0);
    assert.equal(await c.db.prepare('SELECT reference_type FROM media_references').first('reference_type'),'approval');
  }finally{await c.mf.dispose();}
});

test('B2 review: every approved semantic field contributes to the digest and cannot be edited in D1',async()=>{
  const c=await setup();try {
    const p=await c.photo.preview(c.org,c.input),a=await c.approve();
    for(const [key,value] of Object.entries(p.manifest)) {
      const changed=typeof value==='number'?value+1:typeof value==='string'?value+'x':'2026-10-26T00:00:00.000Z';
      assert.notEqual(await photoDigest({...p.manifest,[key]:changed}),p.digest,key);
    }
    for(const column of ['manifest','digest','draft_version','source_body','connection_id','connection_generation','publishing_account_id','grant_version','asset_id','asset_hash','due_at','expires_at','actor_id']) {
      await assert.rejects(c.db.prepare('UPDATE photo_approvals SET '+column+'=? WHERE id=?').bind('tampered',a.id).run(),column);
    }
    await assert.rejects(c.photo.approve(c.org,{...c.input,timeZone:'Asia/Kolkata'},p.digest,'photo-publish-v1'));
    await assert.rejects(c.photo.approve(c.org,{...c.input,scheduledUtc:new Date(c.clock()+3600_000).toISOString()},p.digest,'photo-publish-v1'));
    await c.db.prepare("UPDATE instagram_publishing_grants SET publishing_account_id='3333'").run();
    await assert.rejects(c.photo.enqueue(c.org,a.id,'account-swap-review',a.digest));
  }finally{await c.mf.dispose();}
});

test('B2 review: expired lease alone never releases media for an unresolved outcome',async()=>{
  const c=await setup();try {
    const a=await c.approve(),job=await c.photo.enqueue(c.org,a.id,'lease-review-job',a.digest);
    await c.db.prepare('UPDATE photo_jobs SET lease_token=?,lease_until=? WHERE id=?').bind('synthetic-lease',c.clock()-1,job.id).run();
    assert.equal((await c.photo.cancel(c.org,job.id)).state,'queued');
    assert.equal(await c.db.prepare('SELECT state FROM photo_budget_reservations').first('state'),'held');
    assert.equal(await c.db.prepare('SELECT reference_type FROM media_references').first('reference_type'),'job');
    await assert.rejects(c.store.deleteAsset(c.org,c.asset.id));
  }finally{await c.mf.dispose();}
});

test('B2 review: full Worker rejects missing JWT, hostile Origin, tenant injection and forged host',async()=>{
  const c=await setup();try {
    const keys=generateKeyPairSync('rsa',{modulusLength:2048,publicKeyEncoding:{type:'spki',format:'pem'},privateKeyEncoding:{type:'pkcs8',format:'pem'}});
    const origin='http://127.0.0.1:8788',issuer='https://webc-test.clerk.accounts.dev';
    const key=Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64');
    const env={APP_ENV:'local',DB:c.db,CLERK_JWT_KEY:keys.publicKey,CLERK_ISSUER:issuer,CLERK_AUDIENCE:origin,
      INSTAGRAM_OAUTH_ENABLED:'true',INSTAGRAM_APP_ID:'123456',INSTAGRAM_APP_SECRET:'synthetic-review-only-secret',
      INSTAGRAM_REDIRECT_URI:'https://synthetic.test/oauth/instagram/callback',INSTAGRAM_CREDENTIAL_KEY:key,INSTAGRAM_CREDENTIAL_KEY_ID:'synthetic-b2'};
    const token=(subject:string)=>{
      const head=Buffer.from(JSON.stringify({alg:'RS256',typ:'JWT'})).toString('base64url');
      const body=Buffer.from(JSON.stringify({iss:issuer,aud:origin,sub:subject,azp:'http://127.0.0.1:5173',iat:Math.floor(Date.now()/1000)-1,nbf:Math.floor(Date.now()/1000)-1,exp:Math.floor(Date.now()/1000)+300,sts:'active',jti:'synthetic-review'})).toString('base64url');
      return head+'.'+body+'.'+createSign('RSA-SHA256').update(head+'.'+body).sign(keys.privateKey,'base64url');
    };
    const url=origin+'/api/organizations/'+c.org+'/instagram/publishing/jobs';
    const call=(headers:HeadersInit)=>worker.fetch(new Request(url,{headers}),env);
    const ownerHeaders={authorization:'Bearer '+token(c.owner.subject)};
    assert.equal((await call({})).status,401);
    assert.equal((await call({...ownerHeaders,origin:'https://attacker.invalid'})).status,403);
    assert.equal((await call({...ownerHeaders,'x-tenant-id':c.org})).status,403);
    assert.equal((await call({...ownerHeaders,host:'attacker.invalid'})).status,403);
    assert.equal((await call({authorization:'Bearer '+token(c.other.subject)})).status,404);
    assert.equal((await call(ownerHeaders)).status,200);
    assert.equal((await worker.fetch(new Request(url,{headers:ownerHeaders}),{...env,APP_ENV:'test',ALLOW_TEST_IDENTITY:'true'})).status,403);
  }finally{await c.mf.dispose();}
});

test('B2 review: disk-persisted jobs, pins, reservations and encrypted grants survive a runtime restart',async()=>{
  await mkdir('work/h028-b2-review',{recursive:true});
  const root=await mkdtemp(resolve('work/h028-b2-review/restart-'));
  const options=convertV4MiniflareOptions({modules:true,script:'export default {}',resourcePersistencePath:root,
    d1Databases:{DB:'review-persistent-'+crypto.randomUUID()},r2Buckets:{MEDIA_BUCKET:'review-local-'+crypto.randomUUID()}});
  let mf=new Miniflare(options);
  try {
    const db=await mf.getD1Database('DB') as unknown as D1Database;await migrate(db);
    const owner={subject:'user_review_restart',tokenId:'synthetic-restart'},base=new Store(db,owner);
    await base.registerSelf();const org=(await base.createOrganization('Review restart')).id;
    const storage=new FaultStorage(),clock=()=>1_000_000,store=new MediaStore(db,owner,storage,clock);
    const c=await setup('9999',{mf,db,bucket:await mf.getR2Bucket('MEDIA_BUCKET') as never,owner,admin:owner,other:owner,org,org2:org,base,storage,store,clock,advance:()=>{},restart:()=>store});
    const a=await c.approve(),job=await c.photo.enqueue(org,a.id,'restart-review-job',a.digest);
    const tables=['photo_approvals','photo_jobs','photo_budget_reservations','photo_audit_events','media_references','instagram_credentials','instagram_publishing_grants'];
    const snapshot=async(database:D1Database)=>Promise.all(tables.map(async table=>[table,(await database.prepare('SELECT * FROM '+table+' ORDER BY rowid').all()).results]));
    const before=await snapshot(db);await mf.dispose();mf=new Miniflare(options);
    const reopened=await mf.getD1Database('DB') as unknown as D1Database;
    assert.deepEqual(await snapshot(reopened),before);
    const fresh=new PhotoPublishingStore(reopened,owner,new MediaStore(reopened,owner,storage,clock),c.cipher,clock);
    assert.equal((await fresh.enqueue(org,a.id,'restart-review-job',a.digest)).id,job.id);
    assert.equal((await fresh.cancel(org,job.id)).state,'canceled');
    assert.equal((await reopened.prepare('PRAGMA foreign_key_check').all()).results.length,0);
  }finally{await mf.dispose();}
});

test('B2 review: populated 0001-0012 migration preserves historical records and installs required constraints',async()=>{
  const c=await setup('0011');try {
    await c.db.prepare("INSERT INTO m3_mock_approvals(organization_id,id,draft_id,draft_version,actor_id,digest,due_at,expires_at) VALUES(?,'history-approval',?,1,?,'synthetic',1,2)").bind(c.org,c.draft.id,c.owner.subject).run();
    await c.db.prepare("INSERT INTO m3_mock_jobs(organization_id,id,approval_id,idempotency_key,state,created_at) VALUES(?,'history-job','history-approval','history-key','simulated',1)").bind(c.org).run();
    await c.db.prepare("INSERT INTO m3_mock_audit VALUES(?,'history-audit',?,'history-job','simulated',1)").bind(c.org,c.owner.subject).run();
    await c.db.prepare("INSERT INTO instagram_audit_events(organization_id,id,actor_id,action,resource_id) VALUES(?,'history-instagram',?,'credential.saved',?)").bind(c.org,c.owner.subject,c.id).run();
    const names=(await c.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' ORDER BY name").all<{name:string}>()).results.map(x=>x.name);
    const snapshot=async()=>Promise.all(names.map(async name=>[name,(await c.db.prepare('SELECT * FROM '+name+' ORDER BY rowid').all()).results]));
    const before=await snapshot();
    for(const table of ['organizations','users','instagram_credentials','instagram_audit_events','m3_mock_jobs','m3_mock_audit','media_assets','media_object_operations','media_operation_events','instagram_publishing_grants'])
      assert.ok(Number(await c.db.prepare('SELECT COUNT(*) AS n FROM '+table).first('n'))>0,table+' must be represented');
    const source=await readFile('migrations/0012_photo_approval_jobs.sql','utf8');
    for(const sql of source.match(/\s*CREATE TRIGGER[\s\S]*?\nEND;|(?!\s*CREATE TRIGGER)[^;]+;/g)??[])await c.db.prepare(sql).run();
    assert.deepEqual(await snapshot(),before);
    assert.equal((await c.db.prepare('PRAGMA foreign_key_check').all()).results.length,0);
    assert.deepEqual((await c.store.readAssetBytes(c.org,c.asset.id)).bytes,structuralJpeg());
    for(const name of ['photo_jobs_due','photo_approvals_expiry','photo_budget_account'])assert.ok(await c.db.prepare("SELECT 1 FROM sqlite_master WHERE type='index' AND name=?").bind(name).first(),name);
    const a=await c.approve(),job=await c.photo.enqueue(c.org,a.id,'migration-review-job',a.digest);
    await assert.rejects(c.db.prepare('UPDATE photo_jobs SET organization_id=? WHERE id=?').bind(c.org2,job.id).run());
    const other=await c.approve(),second=await c.photo.enqueue(c.org,other.id,'migration-second-job',other.digest);
    await assert.rejects(c.db.prepare('UPDATE photo_jobs SET idempotency_key=? WHERE id=?').bind('migration-review-job',second.id).run());
    await assert.rejects(c.db.prepare('UPDATE photo_jobs SET approval_id=? WHERE id=?').bind(a.id,second.id).run());
    assert.equal((await c.db.prepare('PRAGMA foreign_key_check').all()).results.length,0);
    console.log('REVIEW migration preservation: '+names.length+' historical table snapshots unchanged; required historical categories populated; FK/index/unique checks passed');
  }finally{await c.mf.dispose();}
});

test('B2 review R2 callback: provider revocation cancels undispatched jobs without removing history',async()=>{
  const c=await setup();try {
    const a=await c.approve(),job=await c.photo.enqueue(c.org,a.id,'callback-review-job',a.digest);
    await c.db.prepare('UPDATE instagram_credentials SET connected_at=?').bind(c.clock()).run();
    await new InstagramProviderStore(c.db).deauthorize(await hashInstagramUserId('1111'),c.clock(),'f'.repeat(64),c.clock());
    assert.equal(await c.db.prepare('SELECT COUNT(*) AS n FROM instagram_credentials').first('n'),0);
    assert.equal(await c.db.prepare('SELECT COUNT(*) AS n FROM instagram_publishing_grants').first('n'),0);
    assert.equal(await c.db.prepare('SELECT state FROM photo_jobs WHERE id=?').bind(job.id).first('state'),'canceled');
  }finally{await c.mf.dispose();}
});
