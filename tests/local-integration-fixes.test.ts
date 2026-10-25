import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ContentGenerationStore} from '@aiwebc/data';
import {MockContentGenerationAdapter} from '@aiwebc/integrations';
import {fixture,faultDatabase} from './helpers/media-fixtures.ts';
import {scheduleChoices,submissionKey} from '../apps/web/src/publishing-workflow.ts';
import {localStudioEnabled} from '../apps/mcp-server/src/local-studio.ts';

const event={promptHash:'synthetic-review',language:'en',tone:'engaging',variantsCount:3};
test('G1 atomic generation fences membership, role, user and organization revocation',async()=>{
  for(const change of ["UPDATE organization_memberships SET status='removed' WHERE user_id=?",
    "UPDATE organization_memberships SET role='member' WHERE user_id=?","UPDATE users SET status='disabled' WHERE id=?",
    "UPDATE organizations SET status='disabled' WHERE id=?"]) {
    const c=await fixture();try {
      const proxy=new Proxy(c.db,{get(target,key){if(key==='batch')return async(statements:Parameters<typeof c.db.batch>[0])=>{
        await target.prepare(change).bind(change.includes('organizations SET')?c.org:c.admin.subject).run();return target.batch(statements);
      };const v=Reflect.get(target,key,target);return typeof v==='function'?v.bind(target):v;}});
      await assert.rejects(new ContentGenerationStore(proxy,c.admin,c.clock).consumeQuotaAndLog(c.org,event));
      assert.equal(await c.db.prepare('SELECT COUNT(*) n FROM content_generation_usage').first('n'),0);
      assert.equal(await c.db.prepare('SELECT COUNT(*) n FROM content_generation_events').first('n'),0);
    }finally{await c.mf.dispose();}
  }
});
test('G2 concurrent quota rejections produce exactly ten reservation events; rollback is atomic',async()=>{
  const c=await fixture();try {
    const f=faultDatabase(c.db);f.fault.failBatch=1;
    await assert.rejects(new ContentGenerationStore(f.db,c.owner,c.clock).consumeQuotaAndLog(c.org,event));
    assert.equal(await c.db.prepare('SELECT COUNT(*) n FROM content_generation_usage').first('n'),0);
    const s=new ContentGenerationStore(c.db,c.owner,c.clock);
    const all=await Promise.allSettled(Array.from({length:15},()=>s.consumeQuotaAndLog(c.org,event)));
    assert.equal(all.filter(r=>r.status==='fulfilled').length,10);
    assert.equal(await c.db.prepare('SELECT COUNT(*) n FROM content_generation_events').first('n'),10);
    await assert.rejects(new ContentGenerationStore(c.db,c.other,c.clock).consumeQuotaAndLog(c.org,event));
    await c.db.prepare('DELETE FROM content_generation_schema').run();
    await assert.rejects(s.getQuota(c.org),/schema unavailable/);await assert.rejects(s.consumeQuotaAndLog(c.org,event),/schema unavailable/);
  }finally{await c.mf.dispose();}
});
test('G4 all languages respond to length, tone and objective; structured caption excludes repeated hook and CTA',async()=>{
  const a=new MockContentGenerationAdapter();
  for(const language of ['en','te','hi'] as const) {
    const base={topic:'Synthetic workshop',language};
    const s=await a.generate({...base,length:'short'}),m=await a.generate({...base,length:'medium'}),l=await a.generate({...base,length:'long'});
    assert.ok(s.variants[0].caption.length<m.variants[0].caption.length);assert.ok(m.variants[0].caption.length<l.variants[0].caption.length);
    const tones=await Promise.all(['engaging','professional','casual','educational'].map(tone=>a.generate({...base,tone} as never)));
    assert.equal(new Set(tones.map(x=>x.variants[0].hook)).size,4);
    const objectives=await Promise.all(['engagement','awareness','promotion','storytelling'].map(objective=>a.generate({...base,objective} as never)));
    assert.equal(new Set(objectives.map(x=>x.variants[0].callToAction)).size,4);
    assert.equal(m.variants[0].caption.includes(m.variants[0].hook),false);
    assert.equal(m.variants[0].caption.includes(m.variants[0].callToAction),false);
  }
});
test('S5 explicit fold choices, gap rejection and UTC conversion; recovery identity is actor and tenant scoped',()=>{
  assert.deepEqual(scheduleChoices('2026-11-01T01:30','America/New_York'),['2026-11-01T05:30:00.000Z','2026-11-01T06:30:00.000Z']);
  assert.deepEqual(scheduleChoices('2026-03-08T02:30','America/New_York'),[]);
  assert.deepEqual(scheduleChoices('2026-10-25T12:00','Asia/Kolkata'),['2026-10-25T06:30:00.000Z']);
  assert.notEqual(submissionKey('a','x'),submissionKey('a','y'));assert.notEqual(submissionKey('a','x'),submissionKey('b','x'));
});
test('Local Studio synthetic dispatch requires all gates; staging and real OAuth are excluded',()=>{
  const env={APP_ENV:'local',LOCAL_STUDIO_MOCK:'true',CLERK_ISSUER:'https://synthetic-studio.clerk.accounts.dev'};
  assert.equal(localStudioEnabled(env,new URL('http://127.0.0.1:8788')),true);
  for(const other of [{APP_ENV:'staging'},{APP_ENV:'production'},{LOCAL_STUDIO_MOCK:'false'},{INSTAGRAM_OAUTH_ENABLED:'true'},{CLERK_ISSUER:'https://real.example'}])
    assert.equal(localStudioEnabled({...env,...other},new URL('http://127.0.0.1:8788')),false);
  assert.equal(localStudioEnabled(env,new URL('https://example.com')),false);
});
