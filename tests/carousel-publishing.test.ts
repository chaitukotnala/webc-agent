import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {metaFixture} from './helpers/meta-photo-fixtures.ts';
import {structuralJpeg,faultDatabase} from './helpers/media-fixtures.ts';
import {localPublishingProvider} from '../apps/mcp-server/src/local-studio.ts';
import {PhotoPublishingStore} from '@aiwebc/data';
import {MockPhotoDispatcher} from '../apps/mcp-server/src/photo-dispatcher.ts';
import {runMockPublishingSchedule} from '../apps/mcp-server/src/publishing-scheduler.ts';
import type {PhotoProvider} from '@aiwebc/integrations';

async function setup(count=2){
  const c=await metaFixture();try{
    await c.photo.cancel(c.org,c.job.id);const ids=[c.asset.id];
    for(let n=1;n<count;n++){const i=await c.media.createIntent(c.org),a=await c.media.finalizeUpload(c.org,i.id,'child-'+n+'.jpg',structuralJpeg(n));ids.push(a.id);}
    const input={draftId:c.draft.id,connectionId:c.connection,assetId:ids[0]!,assetIds:ids,scheduledUtc:null,timeZone:'UTC'};
    const preview=await c.photo.preview(c.org,input);
    const approve=()=>c.photo.approve(c.org,input,preview.digest,'carousel-publish-v1');
    return {...c,ids,input,preview,approve};
  }catch(e){await c.mf.dispose();throw e;}
}
type Fixture=Awaited<ReturnType<typeof setup>>;
async function enqueue(c:Fixture){const a=await c.approve();return c.photo.enqueue(c.org,a.id,'carousel-request',c.preview.digest);}
const pins=async(c:Fixture,job:string)=>Number(await c.db.prepare("SELECT COUNT(*) AS n FROM media_references WHERE organization_id=? AND reference_type='job' AND reference_id=?").bind(c.org,job).first('n'));
async function due(c:Fixture,job:string){const time=await c.db.prepare('SELECT next_at FROM photo_executions WHERE job_id=?').bind(job).first<number>('next_at');if(time&&time>c.clock())c.advance(time-c.clock());}

test('D5 ordered manifest, explicit consent, atomic pins, recovery and changed-order rejection',async()=>{
  const c=await setup();try{
    assert.equal(c.preview.manifest.kind,'CAROUSEL');assert.equal(c.preview.publishEligible,false);
    assert.deepEqual(c.preview.manifest.items?.map(i=>i.assetId),c.ids);
    assert.equal((await c.photo.preview(c.org,c.input)).digest,c.preview.digest);
    const reordered={...c.input,assetId:c.ids[1]!,assetIds:[...c.ids].reverse()};
    assert.notEqual((await c.photo.preview(c.org,reordered)).digest,c.preview.digest);
    await assert.rejects(c.photo.approve(c.org,reordered,c.preview.digest,'carousel-publish-v1'));
    await assert.rejects(c.photo.approve(c.org,c.input,c.preview.digest,'photo-publish-v1'));
    const [a,b]=await Promise.all([c.approve(),c.approve()]);assert.equal(a.id,b.id);
    const j=await enqueue(c);assert.equal(await pins(c,j.id),2);
    for(const id of c.ids)await assert.rejects(c.media.deleteAsset(c.org,id));
    await c.photo.cancel(c.org,j.id);assert.equal(await pins(c,j.id),0);
  }finally{await c.mf.dispose();}
});

test('D5 ten-image carousel completes once through D4 with restart and overlap',async()=>{
  const c=await setup(10);try{
    const j=await enqueue(c);let children=0,parents=0,publishes=0;
    const provider=()=>{const base=localPublishingProvider();return {...base,carousel:{...base.carousel!,
      createChild:async(...args:Parameters<NonNullable<PhotoProvider['carousel']>['createChild']>)=>{children++;return base.carousel!.createChild(...args);},
      createParent:async(...args:Parameters<NonNullable<PhotoProvider['carousel']>['createParent']>)=>{parents++;assert.equal(args[1].children.length,10);return base.carousel!.createParent(...args);}},
      publish:async(...args:Parameters<PhotoProvider['publish']>)=>{publishes++;return base.publish(...args);}};};
    const run=()=>runMockPublishingSchedule({db:c.db,storage:c.storage,cipher:c.cipher,provider,now:c.clock});
    await Promise.all([run(),run()]);
    for(let i=0;i<26;i++){await due(c,j.id);await run();if(await c.db.prepare('SELECT state FROM photo_executions WHERE job_id=?').bind(j.id).first('state')==='published')break;}
    assert.equal(children,10);assert.equal(parents,1);assert.equal(publishes,1);
    assert.equal(await c.db.prepare('SELECT state FROM photo_executions WHERE job_id=?').bind(j.id).first('state'),'published');
    assert.equal(await pins(c,j.id),0);
  }finally{await c.mf.dispose();}
});

for(const fault of ['child_unknown','child_failure','parent_unknown','publish_unknown','cancel','revoke'] as const)
test('D5 '+fault+' preserves truthful lifecycle after restart',async()=>{
  const c=await setup();try{
    const j=await enqueue(c),base=localPublishingProvider();let children=0,parents=0,publishes=0;
    const provider:PhotoProvider={...base,carousel:{...base.carousel!,async createChild(ctx,input){children++;
      if(fault==='child_unknown'&&children===1)return {kind:'unknown',reason:'transport'};
      if(fault==='child_failure'&&children===2)return {kind:'rejected',reason:'invalid_request',retryAfter:60000};
      return base.carousel!.createChild(ctx,input);},async createParent(ctx,input){parents++;
      return fault==='parent_unknown'?{kind:'unknown',reason:'transport'}:base.carousel!.createParent(ctx,input);}},
      async publish(ctx,id){publishes++;return fault==='publish_unknown'?{kind:'unknown',reason:'transport'}:base.publish(ctx,id);}};
    const make=()=>new MockPhotoDispatcher({mode:'mock',db:c.db,identity:c.owner,photo:c.photo,provider,now:c.clock});
    await make().step(c.org,j.id);
    if(fault==='cancel')await make().cancel(c.org,j.id);
    if(fault==='revoke')await c.db.prepare("UPDATE instagram_publishing_grants SET state='revoked'").run();
    for(let n=0;n<10;n++){await due(c,j.id);const status=await make().step(c.org,j.id);
      if(['failed','blocked','canceled','published'].includes(status.state))break;
      if(['create_unknown','publish_unknown'].includes(status.state)){await make().step(c.org,j.id);break;}}
    if(fault.endsWith('unknown'))assert.equal(await pins(c,j.id),2);else assert.equal(await pins(c,j.id),0);
    assert.ok(children<=2&&parents<=1&&publishes<=1);
    if(fault==='child_unknown')assert.equal(children,1);
    if(fault==='cancel'||fault==='revoke')assert.equal(parents,0);
  }finally{await c.mf.dispose();}
});

test('D5 invalid children, missing pin, mismatched asset and failed transaction fail closed',async()=>{
  const c=await setup();try{
    for(const ids of [[c.ids[0]!],Array(11).fill(c.ids[0]!),[c.ids[0]!,c.ids[0]!],[c.ids[0]!,crypto.randomUUID()]])
      await assert.rejects(c.photo.preview(c.org,{...c.input,assetIds:ids}));
    const f=faultDatabase(c.db);f.fault.failBatch=1;
    const broken=new PhotoPublishingStore(f.db,c.owner,c.media,c.cipher,c.clock);
    await assert.rejects(broken.approve(c.org,c.input,c.preview.digest,'carousel-publish-v1'),/synthetic D1 failure/);
    assert.equal(await c.db.prepare('SELECT COUNT(*) AS n FROM carousel_approval_assets').first('n'),0);
    const j=await enqueue(c);await c.db.prepare("DELETE FROM media_references WHERE reference_type='job' AND reference_id=? AND asset_id=?").bind(j.id,c.ids[1]).run();
    await assert.rejects(c.photo.dispatchProof(c.org,j.id));
    // Existing immutable approval remains the only source; no partial additional approval or pin is inserted.
    const before=await c.db.prepare('SELECT COUNT(*) AS n FROM carousel_approval_assets').first('n');
    assert.equal(before,2);
  }finally{await c.mf.dispose();}
});

test('D4/D5 migrations 0018-0019 preserve populated 0017 histories and enforce constraints',async()=>{
  const c=await metaFixture('0017');try{
    await c.claim();
    const legacyApproval=crypto.randomUUID(),legacyJob=crypto.randomUUID();
    await c.db.prepare('INSERT INTO m3_mock_approvals VALUES(?,?,?,?,?,?,?,?,1)').bind(c.org,legacyApproval,c.draft.id,c.draft.version,c.owner.subject,'d'.repeat(64),c.clock(),c.clock()+900000).run();
    await c.db.prepare("INSERT INTO m3_mock_jobs VALUES(?,?,?,'legacy-request','simulated',?,?)").bind(c.org,legacyJob,legacyApproval,c.clock(),c.clock()).run();
    await c.db.prepare("INSERT INTO m3_mock_audit VALUES(?,?,?,?,'simulated',?)").bind(c.org,crypto.randomUUID(),c.owner.subject,legacyJob,c.clock()).run();
    await c.db.prepare("INSERT INTO photo_dispatch_events VALUES(?,?,?,?,?,'claim','claim',?,'claimed',?)")
      .bind(c.org,crypto.randomUUID(),c.job.id,c.owner.subject,c.lease,'d'.repeat(64),c.clock()).run();
    const tables=(await c.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'").all<{name:string}>()).results;
    const snapshot=()=>Promise.all(tables.map(async({name})=>[name,(await c.db.prepare('SELECT * FROM "'+name+'" ORDER BY rowid').all()).results]));
    const before=await snapshot();
    for(const file of ['0018_scheduled_execution.sql','0019_carousel_workflow.sql']){
      const sql=(await readFile('migrations/'+file,'utf8')).replace(/^--.*$/gm,'');
      await c.db.batch((sql.match(/\s*CREATE TRIGGER[\s\S]*?\nEND;|(?!\s*CREATE TRIGGER)[^;]+;/g)??[]).map(s=>c.db.prepare(s)));
    }
    assert.deepEqual(await snapshot(),before);assert.deepEqual((await c.db.prepare('PRAGMA foreign_key_check').all()).results,[]);
    await assert.rejects(c.db.prepare('UPDATE photo_executions SET reads=65').run());
    await c.db.prepare("UPDATE photo_executions SET state='canceled'").run();
    await assert.rejects(c.db.prepare("UPDATE photo_executions SET state='claimed'").run());
  }finally{await c.mf.dispose();}
});

test('D5 interruption after child result before progress commit retains pins and never recreates child',async()=>{
  const c=await setup();try{
    const j=await enqueue(c),f=faultDatabase(c.db),base=localPublishingProvider();let creates=0;
    const provider={...base,carousel:{...base.carousel!,async createChild(...args:Parameters<NonNullable<PhotoProvider['carousel']>['createChild']>){creates++;return base.carousel!.createChild(...args);}}};
    const make=()=>new MockPhotoDispatcher({mode:'mock',db:f.db,identity:c.owner,photo:c.photo,provider,now:c.clock});
    f.fault.failBatch=6;await assert.rejects(make().step(c.org,j.id),/synthetic D1 failure/);
    f.fault.failBatch=0;c.advance(31000);assert.equal((await make().step(c.org,j.id)).state,'create_unknown');
    await make().step(c.org,j.id);assert.equal(creates,1);assert.equal(await pins(c,j.id),2);
  }finally{await c.mf.dispose();}
});
