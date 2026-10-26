import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {CredentialCipher,hashInstagramUserId,INSTAGRAM_PUBLISHING_CIPHER_PURPOSE,computeMediaHash} from '@aiwebc/security';
import {MediaStore,R2MediaStorageAdapter,PhotoPublishingStore,Store} from '@aiwebc/data';
import type {PhotoProvider} from '@aiwebc/integrations';
import {MediaCapabilitySigner} from '../packages/security/src/media-capability.ts';
import {MediaDeliveryService} from '../apps/mcp-server/src/media-delivery.ts';
import {loadMediaDelivery} from '../apps/mcp-server/src/media-delivery-config.ts';
import {verifyDeliveryMedia,type TrustedJpegVerifier} from '../apps/mcp-server/src/trusted-media.ts';
import worker,{createWorker,type Env} from '../apps/mcp-server/src/index.ts';
import {MockPhotoDispatcher} from '../apps/mcp-server/src/photo-dispatcher.ts';
import {fixture,structuralJpeg} from './helpers/media-fixtures.ts';

const origin='http://127.0.0.1:8788';
const secret=()=>crypto.getRandomValues(new Uint8Array(32));
const b64=(bytes:Uint8Array)=>Buffer.from(bytes).toString('base64');
async function setup(through='9999') {
  const c=await fixture(through);
  try {
    c.advance(Date.now()-c.clock());
    const credentialKey=secret(),signingKey=secret(),cipher=await CredentialCipher.create(credentialKey,'delivery-test');
    const signer=await MediaCapabilitySigner.create([{kid:'one',key:signingKey}],'one');
    const connection=crypto.randomUUID(),basic=await cipher.seal(c.org,connection,'synthetic-basic');
    await c.db.prepare(`INSERT INTO instagram_credentials(organization_id,id,actor_id,ciphertext,expires_at,scope,consent,provider_user_hash,connected_at)
      VALUES(?,?,?,?,?,'instagram_business_basic','profile-v1',?,?)`).bind(c.org,connection,c.owner.subject,basic,c.clock()+86400000,await hashInstagramUserId('1111'),c.clock()).run();
    await c.db.prepare(`INSERT INTO instagram_publishing_grants(organization_id,connection_id,actor_id,state,granted_scopes,account_type,
      publishing_account_id,app_scoped_user_id,connection_generation,ciphertext,expires_at,issued_at,verified_at,created_at,updated_at)
      VALUES(?,?,?,'verified',?,'BUSINESS','2222','1111',1,?,?,1,1,1,1)`).bind(c.org,connection,c.owner.subject,
      JSON.stringify(['instagram_business_basic','instagram_business_content_publish']),await cipher.seal(c.org,connection,'synthetic-publish',INSTAGRAM_PUBLISHING_CIPHER_PURPOSE),c.clock()+86400000).run();
    const storage=new R2MediaStorageAdapter(c.bucket),media=new MediaStore(c.db,c.owner,storage,c.clock);
    const intent=await media.createIntent(c.org),bytes=structuralJpeg(),asset=await media.finalizeUpload(c.org,intent.id,'synthetic.jpg',bytes);
    const draft=await c.base.createDraft(c.org,{title:'Delivery fixture',body:'Synthetic caption'});
    const photo=new PhotoPublishingStore(c.db,c.owner,media,cipher,c.clock);
    const input={draftId:draft.id,connectionId:connection,assetId:asset.id,scheduledUtc:null,timeZone:'UTC'};
    const preview=await photo.preview(c.org,input),approval=await photo.approve(c.org,input,preview.digest,'photo-publish-v1');
    const job=await photo.enqueue(c.org,approval.id,'delivery-request-1',preview.digest);
    const fault={enabled:true,onVerify:undefined as undefined|(()=>Promise<void>)};
    // Explicit test double, not a decoder or sRGB evidence. Production composition cannot select it from env.
    const verifier:TrustedJpegVerifier={id:'synthetic-fixture-v1',assurance:'synthetic',async verify(value){
      await fault.onVerify?.();return await computeMediaHash(value)===asset.sha256_hash;
    }};
    const options={db:c.db,storage,cipher,signer,verifier,origin,enabled:()=>fault.enabled,now:c.clock,synthetic:true};
    const service=new MediaDeliveryService(options),lease=crypto.randomUUID();
    const claim=()=>c.db.batch([c.db.prepare(`INSERT INTO photo_executions(organization_id,job_id,state,lease_token,lease_until,next_at,updated_at)
      VALUES(?,?,'claimed',?,?,?,?)`).bind(c.org,job.id,lease,c.clock()+30000,c.clock(),c.clock()),
      c.db.prepare('UPDATE photo_jobs SET lease_token=?,lease_until=?,attempts=1 WHERE organization_id=? AND id=?')
        .bind(lease,c.clock()+30000,c.org,job.id)]);
    const issue=async()=>{await claim();const url=await service.issue(c.owner,c.org,job.id,lease);
      await c.db.prepare("UPDATE photo_executions SET state='creating' WHERE organization_id=? AND job_id=?").bind(c.org,job.id).run();return url;};
    const env:Env={APP_ENV:'test',ALLOW_TEST_IDENTITY:'true',MEDIA_STORAGE_MODE:'r2',MEDIA_BUCKET:c.bucket,DB:c.db,
      INSTAGRAM_MEDIA_EGRESS_ENABLED:'true',MEDIA_EGRESS_ACTIVE_KID:'one',MEDIA_EGRESS_KEYS:JSON.stringify([{kid:'one',key:b64(signingKey)}]),
      INSTAGRAM_CREDENTIAL_KEY:b64(credentialKey),INSTAGRAM_CREDENTIAL_KEY_ID:'delivery-test'};
    return {...c,credentialKey,signingKey,cipher,signer,connection,basic,storage,media,asset,bytes,draft,photo,approval,job,
      verifier,options,service,lease,claim,issue,env,fault};
  } catch(error){await c.mf.dispose();throw error;}
}

test('H031 capability canonical encoding, tampering, bounded expiry, key rotation and emergency retirement',async()=>{
  const one=secret(),two=secret(),s=await MediaCapabilitySigner.create([{kid:'one',key:one}],'one');
  const data={org:crypto.randomUUID(),job:crypto.randomUUID(),asset:crypto.randomUUID(),hash:'a'.repeat(64),generation:1,issued:1000,expires:1900};
  const {token,payload}=await s.mint(data);
  assert.ok(token.length<=512);assert.deepEqual(await s.verify(token,1000),payload);
  for(const time of [999,1900,2000])assert.equal(await s.verify(token,time),null);
  for(const token2 of [token+'=',token.replace('.','/'),'.'.repeat(513),token.slice(0,-3)+'AAA'])assert.equal(await s.verify(token2,1100),null);
  const raw=Buffer.from(token.split('.')[0]!,'base64url').toString();
  for(const [before,after] of [['photo','other'],[data.org,crypto.randomUUID()],[data.job,crypto.randomUUID()],
    [data.asset,crypto.randomUUID()],[data.hash,'b'.repeat(64)],[':1:',':2:'],[':1900:',':1999:']]) {
    const altered=Buffer.from(raw.replace(before!,after!)).toString('base64url')+'.'+token.split('.')[1];
    assert.equal(await s.verify(altered,1100),null);
  }
  const rotated=await MediaCapabilitySigner.create([{kid:'two',key:two},{kid:'one',key:one,verifyUntil:1900}],'two');
  assert.ok(await rotated.verify(token,1800));assert.equal((await rotated.mint(data)).payload.kid,'two');
  assert.equal(await (await MediaCapabilitySigner.create([{kid:'two',key:two}],'two')).verify(token,1100),null);
  await assert.rejects(s.mint({...data,expires:4601}));await assert.rejects(s.mint({...data,generation:0}));
  await assert.rejects(MediaCapabilitySigner.create([{kid:'one',key:one},{kid:'two',key:two}],'one'));
});

test('H031 GET and HEAD use verified private R2 bytes, narrow headers, persistent hash and scoped provenance',async()=>{
  const c=await setup();try {
    const url=await c.issue();
    const get=await c.service.fetch(new Request(url)),head=await c.service.fetch(new Request(url,{method:'HEAD'}));
    assert.equal(get.status,200);assert.equal(head.status,200);assert.deepEqual(new Uint8Array(await get.arrayBuffer()),c.bytes);
    assert.equal(await head.text(),'');assert.equal(head.headers.get('content-length'),String(c.bytes.length));
    assert.equal(head.headers.get('content-type'),'image/jpeg');assert.match(head.headers.get('cache-control')!,/no-store/);
    assert.equal(head.headers.get('access-control-allow-origin'),null);assert.equal(head.headers.get('etag'),null);
    const record=await c.db.prepare('SELECT * FROM media_delivery_capabilities').first();
    assert.equal(record!.assurance,'synthetic');assert.equal(record!.total_requests,2);
    const serialized=JSON.stringify(record);assert.ok(!serialized.includes(url));assert.ok(!serialized.includes(url.split('/').at(-1)!));
    const events=(await c.db.prepare('SELECT event FROM media_delivery_events').all()).results;
    assert.equal(events.length,5);assert.equal((await c.photo.preview(c.org,{draftId:c.draft.id,connectionId:c.connection,assetId:c.asset.id,scheduledUtc:null,timeZone:'UTC'})).publishEligible,false);
    await assert.rejects(c.db.prepare("UPDATE media_delivery_capabilities SET asset_hash=?").bind('f'.repeat(64)).run());
    await assert.rejects(c.db.prepare('DELETE FROM media_delivery_events').run());
  } finally {await c.mf.dispose();}
});

test('H031 Worker ingress bypasses Clerk only for signed GET/HEAD; default validation stays closed even with flags',async()=>{
  const c=await setup();try {
    const url=await c.issue();const testWorker=createWorker(c.verifier);
    assert.equal((await worker.fetch(new Request(url),c.env)).status,503);
    assert.equal((await testWorker.fetch(new Request(url),c.env)).status,200);
    assert.equal((await testWorker.fetch(new Request(url,{method:'HEAD'}),c.env)).status,200);
    assert.notEqual((await testWorker.fetch(new Request(origin+'/api/organizations'),c.env)).status,200);
    for(const request of [new Request(url+'?token=x'),new Request(url,{method:'POST'}),new Request(url,{headers:{Range:'bytes=0-10'}}),
      new Request(url,{headers:{'x-tenant-id':c.org2}}),new Request(origin+'/media/egress/..%2fsecret')])
      assert.notEqual((await testWorker.fetch(request,c.env)).status,200);
    assert.equal(await loadMediaDelivery({...c.env,APP_ENV:'staging'},new URL(url),c.verifier),null);
    for(const change of [{MEDIA_EGRESS_KEYS:'broken'},{MEDIA_EGRESS_ACTIVE_KID:'absent'},{MEDIA_EGRESS_TTL_SECONDS:'3601'},
      {INSTAGRAM_CREDENTIAL_KEY:'bad'},{INSTAGRAM_MEDIA_EGRESS_ENABLED:'false'},{MEDIA_STORAGE_MODE:'memory'}])
      assert.equal(await loadMediaDelivery({...c.env,...change},new URL(url),c.verifier),null);
    assert.equal((await worker.fetch(new Request(url),{...c.env,INSTAGRAM_PUBLISHING_ENABLED:'true'})).status,503);
  } finally {await c.mf.dispose();}
});

test('H031 no trusted decoder means no issuance, no stored attestation and no eligible media',async()=>{
  const c=await setup();try {
    await c.claim();const denied=new MediaDeliveryService({...c.options,verifier:null});
    await assert.rejects(denied.issue(c.owner,c.org,c.job.id,c.lease));
    assert.equal(await verifyDeliveryMedia(c.bytes,c.asset,null),false);
    assert.equal(await c.db.prepare('SELECT * FROM media_delivery_capabilities').first(),null);
    assert.equal(await verifyDeliveryMedia(c.bytes,c.asset,{...c.verifier,verify:async()=>false}),false);
    assert.equal(await verifyDeliveryMedia(new Uint8Array([255,216,255,217]),c.asset,c.verifier),false);
    assert.equal(await verifyDeliveryMedia(c.bytes,{...c.asset,mime_type:'image/png' as 'image/jpeg'},c.verifier),false);
    assert.equal(await verifyDeliveryMedia(new Uint8Array(2_000_001),c.asset,c.verifier),false);
    assert.equal(await verifyDeliveryMedia(c.bytes.slice(),c.asset,{...c.verifier,verify:async b=>{b[0]=0;return true;}}),false);
    assert.equal(await verifyDeliveryMedia(c.bytes.slice(),c.asset,{...c.verifier,verify:async(b,a)=>{
      b[0]=0;a.sha256_hash=await computeMediaHash(b);return true;
    }}),false);
  } finally {await c.mf.dispose();}
});

test('H031 concurrent issuance, wrong actor/tenant/lease, response loss and no URL replacement',async()=>{
  const c=await setup();try {
    await c.claim();
    for(const args of [[c.admin,c.org,c.job.id,c.lease],[c.other,c.org2,c.job.id,c.lease],[c.owner,c.org,c.job.id,'other-lease']] as const)
      await assert.rejects(c.service.issue(args[0],args[1],args[2],args[3]));
    const outcomes=await Promise.allSettled(Array.from({length:3},()=>c.service.issue(c.owner,c.org,c.job.id,c.lease)));
    assert.equal(outcomes.filter(r=>r.status==='fulfilled').length,1);
    await assert.rejects(new MediaDeliveryService(c.options).issue(c.owner,c.org,c.job.id,c.lease));
    assert.equal((await c.db.prepare('SELECT COUNT(*) AS n FROM media_delivery_capabilities').first<{n:number}>())!.n,1);
  } finally {await c.mf.dispose();}
});

for(const mutation of ['cancel','disconnect','generation','grant','scope','account','expiry','owner','pin','draft'] as const) {
  test('H031 live authorization denies '+mutation+' and preserves uncertain job pins/history',async()=>{
    const c=await setup();try {
      const url=await c.issue();
      await c.db.prepare("UPDATE photo_executions SET state='create_unknown' WHERE organization_id=? AND job_id=?").bind(c.org,c.job.id).run();
      assert.equal((await c.service.fetch(new Request(url))).status,200);
      if(mutation==='cancel')await c.db.prepare('UPDATE photo_executions SET cancel_requested=1').run();
      if(mutation==='disconnect')await c.db.prepare('DELETE FROM instagram_credentials WHERE organization_id=? AND id=?').bind(c.org,c.connection).run();
      if(mutation==='generation')await c.db.prepare('UPDATE instagram_credentials SET connection_generation=connection_generation+1').run();
      if(mutation==='grant')await c.db.prepare('UPDATE instagram_publishing_grants SET version=version+1').run();
      if(mutation==='scope')await c.db.prepare('UPDATE instagram_publishing_grants SET granted_scopes=?').bind('["instagram_business_basic"]').run();
      if(mutation==='account')await c.db.prepare("UPDATE instagram_publishing_grants SET publishing_account_id='3333'").run();
      if(mutation==='expiry')await c.db.prepare('UPDATE instagram_publishing_grants SET expires_at=?').bind(c.clock()).run();
      if(mutation==='owner') {await c.base.setMember(c.org,c.admin.subject,'owner');await c.base.setMember(c.org,c.owner.subject,'admin');}
      if(mutation==='pin')await c.db.prepare("DELETE FROM media_references WHERE reference_type='job'").run();
      if(mutation==='draft')await c.db.prepare("UPDATE content_drafts SET body='Changed',version=version+1 WHERE id=?").bind(c.draft.id).run();
      const response=await c.service.fetch(new Request(url));assert.notEqual(response.status,200);assert.equal(await response.text(),'');
      assert.equal((await c.db.prepare('SELECT state FROM photo_executions').first<{state:string}>())!.state,'create_unknown');
      if(mutation!=='pin')assert.equal((await c.db.prepare("SELECT COUNT(*) AS n FROM media_references WHERE reference_type='job'").first<{n:number}>())!.n,1);
    } finally {await c.mf.dispose();}
  });
}

test('H031 expiry, cancellation during verification and kill switch races expose no bytes',async()=>{
  for(const race of ['cancel','clock','kill'] as const) {
    const c=await setup();try {
      const url=await c.issue();c.fault.onVerify=async()=>{
        if(race==='cancel')await c.db.prepare('UPDATE photo_executions SET cancel_requested=1').run();
        if(race==='clock')c.advance(900000);
        if(race==='kill')c.fault.enabled=false;
      };
      const result=await c.service.fetch(new Request(url));assert.notEqual(result.status,200);assert.equal(await result.text(),'');
      assert.equal((await c.db.prepare("SELECT COUNT(*) AS n FROM media_delivery_events WHERE event='verified'").first<{n:number}>())!.n,0);
    } finally {await c.mf.dispose();}
  }
});

test('H031 missing/corrupt R2 objects are never delivered or advertised ready',async()=>{
  for(const corruption of ['missing','checksum'] as const) {
    const c=await setup();try {
      const url=await c.issue();
      if(corruption==='missing')await c.bucket.delete(c.asset.storage_key);
      else await c.bucket.put(c.asset.storage_key,new Uint8Array([1,2,3]));
      assert.notEqual((await c.service.fetch(new Request(url))).status,200);
      assert.equal((await c.db.prepare('SELECT status FROM media_assets WHERE id=?').bind(c.asset.id).first<{status:string}>())!.status,'quarantined');
    } finally {await c.mf.dispose();}
  }
});

test('H031 durable concurrent rate budget survives service restart and bounds repeated GET/HEAD',async()=>{
  const c=await setup();try {
    const url=await c.issue();
    const results=await Promise.all(Array.from({length:15},(_,i)=>c.service.fetch(new Request(url,{method:i%2?'HEAD':'GET'}))));
    assert.equal(results.filter(r=>r.status===200).length,10);assert.equal(results.filter(r=>r.status===429).length,5);
    const restarted=new MediaDeliveryService(c.options);
    assert.equal((await restarted.fetch(new Request(url))).status,429);
    c.advance(60000);assert.equal((await restarted.fetch(new Request(url))).status,200);
    assert.equal((await c.db.prepare('SELECT total_requests FROM media_delivery_capabilities').first<{total_requests:number}>())!.total_requests,11);
    await c.db.prepare('UPDATE media_delivery_capabilities SET total_requests=100').run();
    c.advance(60000);assert.equal((await restarted.fetch(new Request(url))).status,429);
  } finally {await c.mf.dispose();}
});

test('H031 D1 rollback, missing schema, failed audit and interrupted delivery fail closed',async()=>{
  const c=await setup();try {
    await c.claim();
    await c.db.prepare("CREATE TRIGGER fault_issue BEFORE INSERT ON media_delivery_events BEGIN SELECT RAISE(ABORT,'synthetic failure'); END;").run();
    await assert.rejects(c.service.issue(c.owner,c.org,c.job.id,c.lease));
    assert.equal(await c.db.prepare('SELECT * FROM media_delivery_capabilities').first(),null);
    await c.db.prepare('DROP TRIGGER fault_issue').run();
    const url=await c.service.issue(c.owner,c.org,c.job.id,c.lease);
    await c.db.prepare("UPDATE photo_executions SET state='creating'").run();
    await c.db.prepare("CREATE TRIGGER fault_delivery BEFORE INSERT ON media_delivery_events WHEN NEW.event='verified' BEGIN SELECT RAISE(ABORT,'synthetic private error'); END;").run();
    const response=await c.service.fetch(new Request(url));assert.equal(response.status,503);assert.equal(await response.text(),'');
    await c.db.prepare('DROP TRIGGER fault_delivery').run();
    const abort=new AbortController();abort.abort();assert.notEqual((await c.service.fetch(new Request(url,{signal:abort.signal}))).status,200);
    assert.equal((await new MediaDeliveryService(c.options).fetch(new Request(url))).status,200);
    await c.db.prepare('DELETE FROM media_delivery_schema').run();assert.equal((await c.service.fetch(new Request(url))).status,503);
  } finally {await c.mf.dispose();}
});

test('H031 mock dispatcher persists capability before create, serves in-flight fetch and retains unknown outcome',async()=>{
  const c=await setup();try {
    let creates=0,signedUrl='';
    const provider:PhotoProvider={mode:'mock',quota:async()=>({kind:'success',value:{usage:0,total:10,duration:86400}}),
      createPhoto:async(_context,input)=>{creates++;signedUrl=input.imageUrl;
        assert.equal((await c.service.fetch(new Request(signedUrl))).status,200);return {kind:'unknown',reason:'transport'};},
      container:async()=>{throw new Error('No polling unknown container');},publish:async()=>{throw new Error('No publishing');},verifyMedia:async()=>{throw new Error('No verification');}};
    const dispatcher=new MockPhotoDispatcher({mode:'mock',db:c.db,identity:c.owner,photo:c.photo,provider,now:c.clock,mediaDelivery:c.service});
    assert.equal((await dispatcher.step(c.org,c.job.id)).state,'create_unknown');
    assert.equal((await c.service.fetch(new Request(signedUrl))).status,200);
    await dispatcher.step(c.org,c.job.id);assert.equal(creates,1);
    await dispatcher.cancel(c.org,c.job.id);assert.notEqual((await c.service.fetch(new Request(signedUrl))).status,200);
    const evidence=JSON.stringify((await c.db.prepare('SELECT * FROM media_delivery_events').all()).results);
    assert.ok(!evidence.includes(signedUrl));assert.ok(!evidence.includes('synthetic-publish'));
  } finally {await c.mf.dispose();}
});

test('H031 migration 0016 is additive, preserves all historical rows and foreign keys',async()=>{
  const c=await setup('0015');try {
    const legacyApproval=crypto.randomUUID(),legacyJob=crypto.randomUUID();
    await c.db.prepare(`INSERT INTO m3_mock_approvals VALUES(?,?,?,?,?,?,?,?,1)`)
      .bind(c.org,legacyApproval,c.draft.id,c.draft.version,c.owner.subject,'d'.repeat(64),c.clock(),c.clock()+900000).run();
    await c.db.prepare("INSERT INTO m3_mock_jobs VALUES(?,?,?,'legacy-request','simulated',?,?)")
      .bind(c.org,legacyJob,legacyApproval,c.clock(),c.clock()).run();
    await c.db.prepare("INSERT INTO m3_mock_audit VALUES(?,?,?,?,'simulated',?)")
      .bind(c.org,crypto.randomUUID(),c.owner.subject,legacyJob,c.clock()).run();
    const tables=(await c.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'").all<{name:string}>()).results.map(r=>r.name);
    const snapshot=async()=>Promise.all(tables.map(async name=>[name,(await c.db.prepare('SELECT * FROM "'+name+'" ORDER BY rowid').all()).results]));
    const before=await snapshot();
    const sql=(await readFile('migrations/0016_media_delivery.sql','utf8')).replace(/^--.*$/gm,'');
    for(const statement of sql.match(/\s*CREATE TRIGGER[\s\S]*?\nEND;|(?!\s*CREATE TRIGGER)[^;]+;/g)??[])await c.db.prepare(statement).run();
    assert.deepEqual(await snapshot(),before);assert.equal((await c.db.prepare('PRAGMA foreign_key_check').all()).results.length,0);
    assert.ok(tables.includes('instagram_credentials')&&tables.includes('media_object_operations')&&tables.includes('instagram_publishing_grants'));
    assert.equal((await c.db.prepare('SELECT ciphertext FROM instagram_credentials WHERE id=?').bind(c.connection).first<{ciphertext:string}>())!.ciphertext,c.basic);
    assert.ok((await c.db.prepare("PRAGMA index_list('media_delivery_capabilities')").all()).results.length>=3);
    const url=await c.issue();assert.equal((await c.service.fetch(new Request(url))).status,200);
  } finally {await c.mf.dispose();}
});

test('H031 delivery outlives micro-lease only, while approval expiry and refresh semantics stay intact',async()=>{
  const c=await setup();try {
    const url=await c.issue();c.advance(31000);
    await c.db.prepare('UPDATE instagram_credentials SET version=version+1,expires_at=? WHERE id=?').bind(c.clock()+86400000,c.connection).run();
    assert.equal((await c.service.fetch(new Request(url))).status,200);
    // A new, correctly signed but unissued capability is still denied by the durable hash binding.
    const p=await c.signer.verify(url.split('/').at(-1)!,Math.floor(c.clock()/1000));assert.ok(p);
    const forged=await c.signer.mint({...p,asset:crypto.randomUUID()});
    assert.equal((await c.service.fetch(new Request(origin+'/media/egress/'+forged.token))).status,404);
    c.advance(900000);assert.equal((await c.service.fetch(new Request(url))).status,404);
    assert.equal((await c.db.prepare('SELECT expires_at FROM photo_jobs').first<{expires_at:number}>())!.expires_at,c.job.expires_at);
  } finally {await c.mf.dispose();}
});
