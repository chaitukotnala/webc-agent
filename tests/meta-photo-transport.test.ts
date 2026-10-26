import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {MetaInstagramPhotoAdapter} from '@aiwebc/integrations';
import {MockPhotoDispatcher} from '../apps/mcp-server/src/photo-dispatcher.ts';
import {createSimulatedMetaPhotoDispatcher,realPhotoReadiness,META_PHOTO_ENDPOINT} from '../apps/mcp-server/src/meta-photo-dispatch.ts';
import {metaFixture} from './helpers/meta-photo-fixtures.ts';
import {faultDatabase} from './helpers/media-fixtures.ts';

type Fixture=Awaited<ReturnType<typeof metaFixture>>;
const originalFetch=globalThis.fetch;
let realMetaAttempts=0;
before(()=>{globalThis.fetch=async(input,init)=>{
  const url=new URL(input instanceof Request?input.url:String(input));
  if(['instagram.com','facebook.com'].some(host=>url.hostname===host||url.hostname.endsWith('.'+host))){
    realMetaAttempts++;throw new Error('Real Meta network prohibited');
  }
  return originalFetch(input,init);
};});
after(()=>{globalThis.fetch=originalFetch;assert.equal(realMetaAttempts,0);});
function wire(c:Fixture) {
  const calls:{path:string;body:URLSearchParams}[]=[];
  const fault={createLost:false,publishLost:false,quota:false,processing:false,createError:false,
    hook:undefined as undefined|((path:string)=>Promise<void>)};
  let capability='';
  const transport:typeof fetch=async(input,init)=>{
    const url=new URL(String(input)),path=url.pathname.slice('/v25.0/'.length),body=new URLSearchParams(String(init?.body??''));
    assert.equal(url.origin,'https://graph.instagram.com');assert.equal(init?.redirect,'manual');
    assert.equal(new Headers(init?.headers).get('authorization'),'Bearer synthetic-publish');
    assert.ok(!url.href.includes('synthetic-publish'));calls.push({path,body});await fault.hook?.(path);
    if(path==='2222/content_publishing_limit')return Response.json({data:[{quota_usage:fault.quota?50:0,config:{quota_total:50,quota_duration:86400}}]});
    if(path==='2222/media'){
      capability=body.get('image_url')!;assert.match(capability,/^http:\/\/127\.0\.0\.1:8788\/media\/egress\//);
      assert.equal(body.get('caption'),'Synthetic caption');assert.equal([...body.keys()].join(','),'image_url,caption');
      assert.equal((await c.service.fetch(new Request(capability))).status,200);
      if(fault.createLost)throw new Error('secret provider diagnostic');
      if(fault.createError)return Response.json({error:{code:100,message:'secret provider diagnostic'}},{status:400});
      return new Response('{"id":17841400000000001}');
    }
    if(path==='17841400000000001')return Response.json({status_code:fault.publishLost?'PUBLISHED':fault.processing?'IN_PROGRESS':'FINISHED'});
    if(path==='2222/media_publish'){
      assert.equal(body.get('creation_id'),'17841400000000001');
      if(fault.publishLost)throw new Error('secret provider diagnostic');
      return Response.json({id:'17841400000000002'});
    }
    if(path==='17841400000000002')return Response.json({id:path,owner:{id:'2222'},media_type:'IMAGE'});
    throw new Error('Unexpected test operation');
  };
  const make=()=>createSimulatedMetaPhotoDispatcher({db:c.db,identity:c.owner,photo:c.photo,mediaDelivery:c.service,
    organizationId:c.org,jobId:c.job.id,now:c.clock},{kind:'simulated',fetch:transport});
  return {calls,fault,make,capability:()=>capability};
}
const count=(w:ReturnType<typeof wire>,op:string)=>w.calls.filter(x=>x.path.endsWith('/'+op)).length;
const pin=async(c:Fixture)=>!!await c.db.prepare("SELECT 1 FROM media_references WHERE reference_type='job' AND reference_id=?").bind(c.job.id).first();

test('D3 Meta wire through durable dispatcher: concurrent claim, restart, publish verification and sanitized evidence',async()=>{
  const c=await metaFixture();try{
    const w=wire(c),d=w.make();
    await Promise.all([d.step(c.org,c.job.id),w.make().step(c.org,c.job.id)]);
    assert.equal(count(w,'media'),1);assert.equal((await d.status(c.org,c.job.id)).mode,'meta');
    c.advance(60000);assert.equal((await w.make().step(c.org,c.job.id)).reason,'ready_to_publish');
    assert.equal((await w.make().step(c.org,c.job.id)).state,'published_reference_pending');
    assert.equal((await w.make().step(c.org,c.job.id)).state,'published');
    await w.make().step(c.org,c.job.id);assert.equal(count(w,'media_publish'),1);assert.equal(await pin(c),false);
    const evidence=JSON.stringify(await d.history(c.org,c.job.id));
    for(const secret of ['synthetic-publish','synthetic-basic',w.capability(),'secret provider diagnostic'])assert.ok(!evidence.includes(secret));
  }finally{await c.mf.dispose();}
});

for(const outcome of ['create','publish'] as const)test('D3 lost '+outcome+' response survives restart without replay or pin release',async()=>{
  const c=await metaFixture();try{
    const w=wire(c);w.fault.createLost=outcome==='create';
    await w.make().step(c.org,c.job.id);
    if(outcome==='publish'){
      c.advance(60000);await w.make().step(c.org,c.job.id);w.fault.publishLost=true;await w.make().step(c.org,c.job.id);
    }
    for(let i=0;i<3;i++){c.advance(60000);await w.make().step(c.org,c.job.id);}
    assert.equal(count(w,'media'),1);assert.equal(count(w,'media_publish'),outcome==='publish'?1:0);assert.equal(await pin(c),true);
    assert.ok(['create_unknown','published_reference_pending'].includes((await w.make().status(c.org,c.job.id)).state));
    await w.make().cancel(c.org,c.job.id);await w.make().step(c.org,c.job.id);assert.equal(await pin(c),true);
  }finally{await c.mf.dispose();}
});

for(const defect of ['scope','expiry','generation','identity','owner','missing-media','ineligible-media'] as const)
test('D3 denies '+defect+' before container creation',async()=>{
  const c=await metaFixture();try{
    const w=wire(c);
    if(defect==='scope')await c.db.prepare("UPDATE instagram_publishing_grants SET granted_scopes='[\"instagram_business_basic\"]'").run();
    if(defect==='expiry')await c.db.prepare('UPDATE instagram_publishing_grants SET expires_at=1').run();
    if(defect==='generation')await c.db.prepare('UPDATE instagram_credentials SET connection_generation=connection_generation+1').run();
    if(defect==='identity')await c.db.prepare("UPDATE instagram_publishing_grants SET publishing_account_id='3333'").run();
    if(defect==='owner'){
      await c.db.prepare("UPDATE organization_memberships SET role='owner' WHERE organization_id=? AND user_id<>?").bind(c.org,c.owner.subject).run();
      await c.db.prepare("UPDATE organization_memberships SET status='removed' WHERE user_id=?").bind(c.owner.subject).run();
    }
    if(defect==='missing-media')await c.bucket.delete(c.asset.storage_key);
    if(defect==='ineligible-media')c.fault.enabled=false;
    try{await w.make().step(c.org,c.job.id);}catch{/* Authorization failure is expected. */}
    assert.equal(count(w,'media'),0);assert.equal(count(w,'media_publish'),0);
  }finally{await c.mf.dispose();}
});

test('D3 quota, processing delay and definite creation rejection are bounded',async()=>{
  const c=await metaFixture();try{
    const w=wire(c);w.fault.quota=true;
    assert.equal((await w.make().step(c.org,c.job.id)).reason,'provider_quota');
    await w.make().step(c.org,c.job.id);assert.equal(w.calls.length,1);
    c.advance(60000);w.fault.quota=false;w.fault.createError=true;
    assert.equal((await w.make().step(c.org,c.job.id)).state,'failed');assert.equal(await pin(c),false);
  }finally{await c.mf.dispose();}
});

test('D3 pending processing observes backoff and a bounded durable read budget',async()=>{
  const c=await metaFixture();try{
    const w=wire(c);await w.make().step(c.org,c.job.id);w.fault.processing=true;c.advance(60000);
    assert.equal((await w.make().step(c.org,c.job.id)).reason,'IN_PROGRESS');
    const before=w.calls.length;await w.make().step(c.org,c.job.id);assert.equal(w.calls.length,before);
    await c.db.prepare('UPDATE photo_executions SET reads=20').run();c.advance(60000);
    assert.equal((await w.make().step(c.org,c.job.id)).reason,'read_budget');assert.equal(count(w,'media_publish'),0);
  }finally{await c.mf.dispose();}
});

test('D3 D1 claim/intent/result failures preserve recovery and never repeat uncertain creation',async()=>{
  for(const failure of [1,4,5]){
    const c=await metaFixture();try{
      const f=faultDatabase(c.db);f.fault.failBatch=failure;
      const w=wire({...c,db:f.db});await assert.rejects(w.make().step(c.org,c.job.id),/synthetic D1 failure/);
      assert.equal(count(w,'media'),failure===5?1:0);
      f.fault.failBatch=0;c.advance(31000);await w.make().step(c.org,c.job.id);
      if(failure===5){assert.equal((await w.make().status(c.org,c.job.id)).state,'create_unknown');assert.equal(await pin(c),true);}
      assert.ok(count(w,'media')<=1);
    }finally{await c.mf.dispose();}
  }
});

test('D3 expired lease during capability authorization denies the outgoing mutation',async()=>{
  const c=await metaFixture();try{
    const original=c.service.authorizesPhotoUrl.bind(c.service);
    c.service.authorizesPhotoUrl=async(...args)=>{const result=await original(...args);c.advance(31000);return result;};
    const w=wire(c);await w.make().step(c.org,c.job.id);assert.equal(count(w,'media'),0);
  }finally{await c.mf.dispose();}
});

test('D3 deadline bounds hung transport and prevents late authorization from starting egress',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  let late:((v:boolean)=>void)|undefined,outbound=0;
  const a=new MetaInstagramPhotoAdapter({kind:'meta',authorize:()=>new Promise(resolve=>{late=resolve;}),
    fetch:async()=>{outbound++;throw new Error();}});
  const p=a.publish({accountId:'2222',accessToken:'synthetic-publish'},'1');
  t.mock.timers.tick(10001);assert.equal((await p).kind,'unknown');late!(true);
  await Promise.resolve();await Promise.resolve();assert.equal(outbound,0);
  const b=new MetaInstagramPhotoAdapter({kind:'mock',fetch:async()=>new Promise(()=>{})});
  const pending=b.quota({accountId:'2222',accessToken:'synthetic-publish'});
  t.mock.timers.tick(10001);assert.equal((await pending).kind,'unknown');
});

test('D3 cancellation and grant revocation between quota and mutation stop egress',async()=>{
  for(const reason of ['cancel','grant']){
    const c=await metaFixture();try{
      const w=wire(c);w.fault.hook=async path=>{if(path.endsWith('/content_publishing_limit')){
        if(reason==='cancel')await w.make().cancel(c.org,c.job.id);
        else await c.db.prepare("UPDATE instagram_publishing_grants SET state='revoked'").run();
      }};
      await w.make().step(c.org,c.job.id);assert.equal(count(w,'media'),0);assert.equal(count(w,'media_publish'),0);
    }finally{await c.mf.dispose();}
  }
});

test('D3 capability substitution and mode confusion fail closed',async()=>{
  const c=await metaFixture();try{
    const w=wire(c);await w.make().step(c.org,c.job.id);
    for(const url of ['https://attacker.invalid/photo',w.capability()+'?x=1',w.capability().replace('127.0.0.1','localhost')])
      assert.equal(await c.service.authorizesPhotoUrl(c.owner,c.org,c.job.id,url,'x'),false);
    assert.equal(await c.service.authorizesPhotoUrl(c.owner,c.org,crypto.randomUUID(),w.capability(),'x'),false);
    const mock=new MockPhotoDispatcher({mode:'mock',db:c.db,identity:c.owner,photo:c.photo,now:c.clock,
      provider:new MetaInstagramPhotoAdapter({kind:'mock',fetch:async()=>{throw new Error('No fallback');}})});
    c.advance(60000);await assert.rejects(mock.step(c.org,c.job.id),/mode mismatch/);
  }finally{await c.mf.dispose();}
});

test('D3 protocol classification, Retry-After, hostile response bounds and numeric precision',async()=>{
  const c={accountId:'2222',accessToken:'synthetic-publish'},url='https://example.invalid/media/egress/test';
  const adapter=(f:typeof fetch)=>new MetaInstagramPhotoAdapter({kind:'meta',fetch:f,authorize:async()=>true});
  for(const status of [400,401,403,404,429,500,503]){
    const a=adapter(async()=>Response.json({error:{code:status===401||status===403?190:100,message:'SECRET'}},{status,headers:{'Retry-After':'120'}}));
    const r=await a.createPhoto(c,{imageUrl:url,caption:'test'});assert.equal(r.kind,status<500?'rejected':'unknown');
    if(r.kind==='rejected')assert.equal(r.retryAfter,120000);assert.ok(!JSON.stringify(r).includes('SECRET'));
  }
  const date=await adapter(async()=>Response.json({error:{code:4}},{status:429,headers:{'Retry-After':new Date(Date.now()+120000).toUTCString()}})).quota(c);
  assert.ok(date.kind==='rejected'&&date.retryAfter>110000&&date.retryAfter<=120000);
  for(const response of [new Response('bad'),new Response('[]'),new Response('x'.repeat(65537)),
    new Response('{}',{status:302,headers:{Location:'https://attacker.invalid'}}),new Response('{}',{headers:{'Content-Length':'70000'}}),
    new Response('{"id":1e20}'),new Response('{"id":1.2}'),Response.json({id:'1',error:{code:100}})]){
    assert.equal((await adapter(async()=>response).createPhoto(c,{imageUrl:url,caption:'x'})).kind,'unknown');
  }
  const precise=await adapter(async()=>new Response('{"id":17841400000000001}')).createPhoto(c,{imageUrl:url,caption:'x'});
  assert.deepEqual(precise,{kind:'success',value:{containerId:'17841400000000001'}});
  let outbound=0;
  const denied=new MetaInstagramPhotoAdapter({kind:'meta',fetch:async()=>{outbound++;throw new Error();},authorize:async()=>false});
  assert.equal((await denied.publish(c,'1')).kind,'rejected');assert.equal(outbound,0);
  assert.equal((await adapter(async()=>Response.json({id:'1',media_type:'IMAGE',owner:{id:'3333'}})).verifyMedia(c,'1')).kind,'unknown');
});

test('D3 local, default staging, preview, production and incomplete gates never use global fetch',async()=>{
  const old=globalThis.fetch;let outbound=0;globalThis.fetch=async()=>{outbound++;throw new Error('Real network prohibited');};
  try{
    for(const APP_ENV of ['local','test','staging','preview','production',undefined]){
      const env={...(APP_ENV?{APP_ENV}:{}),INSTAGRAM_PUBLISHING_ENABLED:'true',INSTAGRAM_PHOTO_API_BASE:META_PHOTO_ENDPOINT};
      assert.equal((await realPhotoReadiness(env,new URL('https://staging.example.invalid'))).enabled,false);
    }
    assert.equal((await realPhotoReadiness({},new URL('http://localhost:8788'))).enabled,false);
    assert.equal((await realPhotoReadiness({APP_ENV:'staging',INSTAGRAM_PUBLISHING_ENABLED:'true',APP_ORIGIN:'https://staging.example.invalid',
      CLERK_AUDIENCE:'https://staging.example.invalid',STAGING_ALLOWED_USER_IDS:'user_synthetic',INSTAGRAM_PHOTO_API_BASE:META_PHOTO_ENDPOINT,
      INSTAGRAM_CREDENTIAL_KEY:'synthetic',INSTAGRAM_CREDENTIAL_KEY_ID:'synthetic',MEDIA_EGRESS_KEYS:'[]',MEDIA_EGRESS_ACTIVE_KID:'test'},
      new URL('https://staging.example.invalid'))).reason,'trusted_media');
    assert.equal(outbound,0);
  }finally{globalThis.fetch=old;}
});

test('D3 migration 0017 preserves populated historical data, execution rows, constraints and terminal cleanup',async()=>{
  const c=await metaFixture('0016');try{
    await c.claim();
    const legacyApproval=crypto.randomUUID(),legacyJob=crypto.randomUUID();
    await c.db.prepare('INSERT INTO m3_mock_approvals VALUES(?,?,?,?,?,?,?,?,1)').bind(c.org,legacyApproval,c.draft.id,c.draft.version,c.owner.subject,'d'.repeat(64),c.clock(),c.clock()+900000).run();
    await c.db.prepare("INSERT INTO m3_mock_jobs VALUES(?,?,?,'legacy-request','simulated',?,?)").bind(c.org,legacyJob,legacyApproval,c.clock(),c.clock()).run();
    await c.db.prepare("INSERT INTO m3_mock_audit VALUES(?,?,?,?,'simulated',?)").bind(c.org,crypto.randomUUID(),c.owner.subject,legacyJob,c.clock()).run();
    await c.db.prepare("INSERT INTO photo_dispatch_events VALUES(?,?,?,?,?,'claim','claim',?,'claimed',?)")
      .bind(c.org,crypto.randomUUID(),c.job.id,c.owner.subject,c.lease,'d'.repeat(64),c.clock()).run();
    const tables=(await c.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'").all<{name:string}>()).results;
    const snapshot=()=>Promise.all(tables.map(async({name})=>[name,(await c.db.prepare('SELECT * FROM "'+name+'" ORDER BY rowid').all()).results]));
    const before=await snapshot(),sql=(await readFile('migrations/0017_meta_photo_transport.sql','utf8')).replace(/^--.*$/gm,'');
    await c.db.batch((sql.match(/\s*CREATE TRIGGER[\s\S]*?\nEND;|(?!\s*CREATE TRIGGER)[^;]+;/g)??[]).map(q=>c.db.prepare(q)));
    assert.deepEqual(await snapshot(),before);assert.equal((await c.db.prepare('PRAGMA foreign_key_check').all()).results.length,0);
    await assert.rejects(c.db.prepare("UPDATE photo_executions SET mode='other'").run());
    await c.db.prepare("UPDATE photo_executions SET mode='meta'").run();
    await c.db.prepare("UPDATE photo_executions SET state='canceled'").run();assert.equal(await pin(c),false);
    await assert.rejects(c.db.prepare("UPDATE photo_executions SET state='claimed'").run());
    await assert.rejects(c.db.prepare('DELETE FROM photo_dispatch_events').run());
    assert.ok((await c.db.prepare("PRAGMA index_list('photo_executions')").all()).results.some(x=>x.name==='photo_execution_due'));
  }finally{await c.mf.dispose();}
});
