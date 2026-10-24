import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {InstagramStore} from '@aiwebc/data';
import {CredentialCipher, hashInstagramUserId} from '@aiwebc/security';
import {MetaInstagramAdapter} from '@aiwebc/integrations';
import {InstagramService} from '../apps/mcp-server/src/instagram-service.ts';
import {fixture, structuralJpeg} from './helpers/media-fixtures.ts';

const scopes=['instagram_business_basic','instagram_business_content_publish'];
const redirect='https://remediation.example.test/oauth/instagram/callback';
async function setup(through='9999') {
  const ctx=await fixture(through);
  try {
    const cipher=await CredentialCipher.create(crypto.getRandomValues(new Uint8Array(32)),'synthetic-remediation');
    const id=crypto.randomUUID();
    const basic=await cipher.seal(ctx.org,id,'synthetic-basic');
    await ctx.db.prepare(`INSERT INTO instagram_credentials(organization_id,id,actor_id,ciphertext,expires_at,scope,consent,
      token_kind,issued_at,provider_user_hash,connected_at) VALUES(?,?,?, ?,?,'instagram_business_basic','profile-v1','long',?,?,?)`)
      .bind(ctx.org,id,ctx.owner.subject,basic,ctx.clock()+30*86_400_000,ctx.clock()-86_400_001,await hashInstagramUserId('1111'),ctx.clock()).run();
    const controls={permissions:scopes as unknown, appId:'1111' as string|undefined, professional:'2222' as string|undefined,
      accountType:'Business', longHook:undefined as undefined|(()=>Promise<void>), refreshHook:undefined as undefined|(()=>Promise<void>)};
    const adapter=new MetaInstagramAdapter({appId:'12345',appSecret:'synthetic',redirectUri:redirect},async(input,init)=>{
      const url=new URL(String(input));
      if(url.origin==='https://api.instagram.com' && url.pathname==='/oauth/access_token')
        return Response.json({data:[{access_token:'synthetic-short',user_id:'1111',permissions:controls.permissions}]});
      if(url.origin!=='https://graph.instagram.com') throw new Error('Unexpected synthetic endpoint');
      if(url.pathname==='/v25.0/me') {
        assert.equal(url.searchParams.get('fields'),'id,user_id,username,account_type');
        assert.ok(new Headers(init?.headers).has('authorization'));
        return Response.json({id:controls.appId,user_id:controls.professional,username:'synthetic.account',account_type:controls.accountType});
      }
      if(url.pathname==='/access_token') {await controls.longHook?.(); return Response.json({access_token:'synthetic-long',token_type:'bearer',expires_in:5_000_000});}
      if(url.pathname==='/refresh_access_token') {await controls.refreshHook?.(); return Response.json({access_token:'synthetic-refreshed',token_type:'bearer',expires_in:5_000_000});}
      throw new Error('Unexpected synthetic endpoint');
    });
    const store=new InstagramStore(ctx.db,ctx.owner);
    const service=new InstagramService(store,cipher,adapter,redirect,ctx.clock);
    const begin=async()=>{
      const result=await service.beginPublishingUpgrade(ctx.org,id,'publishing-v1');
      return {state:new URL(result.authorizationUrl).searchParams.get('state')!,cookie:result.headers.getSetCookie()[0]!.split(';')[0]!};
    };
    const finish=(a:{state:string;cookie:string})=>service.completePublishingUpgrade(ctx.org,{state:a.state,code:'synthetic-code'},a.cookie);
    return {...ctx,id,basic,cipher,controls,adapter,ig:store,service,begin,finish};
  } catch(error) {await ctx.mf.dispose();throw error;}
}
function latch() {
  let release!:()=>void; let entered!:()=>void;
  const hold=new Promise<void>(resolve=>{release=resolve;});
  const ready=new Promise<void>(resolve=>{entered=resolve;});
  return {release,ready,hook:async()=>{entered();await hold;}};
}

test('H028 fix: out-of-order successful upgrades cannot replace the winning grant; replay stays rejected',async()=>{
  const c=await setup();const wait=latch();
  try {
    const old=await c.begin(), newer=await c.begin();
    c.controls.longHook=wait.hook;
    const rejected=assert.rejects(c.finish(old));
    await wait.ready;c.controls.longHook=undefined;
    await c.finish(newer);
    const before=await c.db.prepare('SELECT * FROM instagram_publishing_grants').first();
    wait.release();await rejected;
    assert.deepEqual(await c.db.prepare('SELECT * FROM instagram_publishing_grants').first(),before);
    await assert.rejects(c.finish(old));
    assert.equal((await c.service.publishingCapability(c.org,c.id)).canPublish,true);
  } finally {wait.release();await c.mf.dispose();}
});

test('H028 fix: failed competing attempt before success cannot prevent successful consent',async()=>{
  const c=await setup();
  try {
    const old=await c.begin(), newer=await c.begin();
    c.controls.permissions=['instagram_business_basic'];await assert.rejects(c.finish(old));
    c.controls.permissions=scopes;await c.finish(newer);
    assert.equal((await c.service.publishingCapability(c.org,c.id)).canPublish,true);
    assert.equal(await c.db.prepare("SELECT COUNT(*) AS n FROM instagram_audit_events WHERE action='publishing.upgrade_rejected'").first('n'),1);
  } finally {await c.mf.dispose();}
});

test('H028 fix: basic refresh finishing after publishing upgrade preserves generation and usability',async()=>{
  const c=await setup();const wait=latch();
  try {
    const a=await c.begin();c.controls.refreshHook=wait.hook;
    const refreshing=c.service.refresh(c.org,c.id);
    await wait.ready;await c.finish(a);wait.release();await refreshing;
    assert.equal(await c.db.prepare('SELECT connection_generation FROM instagram_credentials').first('connection_generation'),1);
    assert.equal(await c.db.prepare('SELECT version FROM instagram_credentials').first('version'),2);
    assert.equal((await c.service.publishingCapability(c.org,c.id)).canPublish,true);
  } finally {wait.release();await c.mf.dispose();}
});

test('H028 fix: account replacement increments generation, invalidates grants and fences refresh and upgrade',async()=>{
  const c=await setup();const wait=latch();
  try {
    await c.finish(await c.begin());const a=await c.begin();
    c.controls.refreshHook=wait.hook;
    const refreshRejected=assert.rejects(c.service.refresh(c.org,c.id));await wait.ready;
    await c.db.prepare('UPDATE instagram_credentials SET provider_user_hash=? WHERE id=?').bind(await hashInstagramUserId('9999'),c.id).run();
    wait.release();await refreshRejected;await assert.rejects(c.finish(a));
    assert.equal(await c.db.prepare('SELECT connection_generation FROM instagram_credentials').first('connection_generation'),2);
    assert.equal((await c.service.publishingCapability(c.org,c.id)).canPublish,false);
    assert.equal(await c.db.prepare('SELECT ciphertext FROM instagram_credentials').first('ciphertext'),c.basic);
  } finally {wait.release();await c.mf.dispose();}
});

test('H028 fix: missing and mismatched app-scoped profile identity and long-token identity swaps fail closed',async()=>{
  for(const mode of ['missing','mismatch','long-swap']) {
    const c=await setup();
    try {
      if(mode==='missing') c.controls.appId=undefined;
      if(mode==='mismatch') c.controls.appId='9999';
      if(mode==='long-swap') c.controls.longHook=async()=>{c.controls.professional='9999';};
      await assert.rejects(c.finish(await c.begin()));
      assert.equal(await c.db.prepare('SELECT COUNT(*) AS n FROM instagram_publishing_grants').first('n'),0);
      assert.equal(await c.db.prepare('SELECT ciphertext FROM instagram_credentials').first('ciphertext'),c.basic);
    } finally {await c.mf.dispose();}
  }
});

test('H028 fix: permission shapes and documented Creator enum are strict',async()=>{
  const c=await setup();
  try {
    for(const value of [[...scopes,null],[...scopes,3],[...scopes,''],[...scopes,scopes[0]],scopes.join(',')+',',{},null]) {
      c.controls.permissions=value;await assert.rejects(c.adapter.exchangePublish('synthetic'));
    }
    c.controls.permissions=scopes.join(',');assert.deepEqual((await c.adapter.exchangePublish('synthetic')).scopes,scopes);
    c.controls.accountType='Media_Creator';assert.equal((await c.adapter.profilePublish('synthetic')).accountType,'CREATOR');
    c.controls.accountType='CREATOR';await assert.rejects(c.adapter.profilePublish('synthetic'));
  } finally {await c.mf.dispose();}
});

test('H028 fix: capability rechecks membership after asynchronous credential verification',async()=>{
  const c=await setup();
  try {
    await c.finish(await c.begin());await c.base.setMember(c.org,c.admin.subject,'owner');
    const capability=await c.ig.publishingCapability(c.org,c.id,c.clock(),async()=>{
      await c.base.removeMember(c.org,c.owner.subject);return true;
    });
    assert.equal(capability.canPublish,false);
  } finally {await c.mf.dispose();}
});

test('H028 fix: rejection audit database rollback preserves competing verified grant and basic ciphertext',async()=>{
  const c=await setup();
  try {
    await c.finish(await c.begin());const before=await c.db.prepare('SELECT * FROM instagram_publishing_grants').first();
    await c.db.prepare(`CREATE TRIGGER reject_failure_audit BEFORE INSERT ON instagram_audit_events
      WHEN NEW.action='publishing.upgrade_rejected' BEGIN SELECT RAISE(ABORT,'synthetic_failure'); END`).run();
    c.controls.permissions=[];await assert.rejects(c.finish(await c.begin()));
    assert.deepEqual(await c.db.prepare('SELECT * FROM instagram_publishing_grants').first(),before);
    assert.equal(await c.db.prepare('SELECT ciphertext FROM instagram_credentials').first('ciphertext'),c.basic);
  } finally {await c.mf.dispose();}
});

test('H028 fix: migration 0011 preserves historical rows and ciphertext while quarantining old authorization proof',async()=>{
  const c=await setup('0010');
  try {
    const draft=await c.base.createDraft(c.org,{title:'Synthetic old draft',body:'Preserve'});
    const intent=await c.store.createIntent(c.org);const asset=await c.store.finalizeUpload(c.org,intent.id,'synthetic.jpg',structuralJpeg());
    await c.store.addReference(c.org,asset.id,'draft',draft.id);
    await c.db.prepare(`INSERT INTO instagram_publishing_grants(organization_id,connection_id,actor_id,state,granted_scopes,account_type,
      publishing_account_id,app_scoped_user_id,connection_generation,ciphertext,expires_at,issued_at,verified_at,created_at,updated_at)
      VALUES(?,?,?,'verified',?,'BUSINESS','2222','1111',7,?,2000000,1,1,1,1)`)
      .bind(c.org,c.id,c.owner.subject,JSON.stringify(scopes),'synthetic-existing-envelope').run();
    await c.db.prepare(`INSERT INTO instagram_publishing_oauth_transactions(organization_id,state_hash,actor_id,connection_id,connection_generation,
      redirect_uri,requested_scopes,consent,purpose,browser_nonce_hash,expires_at,created_at)
      VALUES(?,'synthetic-state',?,?,7,?,?,'publishing-v1','instagram_publish_upgrade','synthetic-hash',2000000,1)`)
      .bind(c.org,c.owner.subject,c.id,redirect,scopes.join(',')).run();
    const tables=(await c.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'").all<{name:string}>()).results.map(x=>x.name);
    const snapshot=async()=>Promise.all(tables.map(async name=>[name,(await c.db.prepare('SELECT * FROM '+name+' ORDER BY rowid').all()).results] as const));
    const before=await snapshot();
    const source=await readFile('migrations/0011_instagram_publishing_authorization_fences.sql','utf8');
    for(const sql of source.match(/\s*CREATE TRIGGER[\s\S]*?\nEND;|(?!\s*CREATE TRIGGER)[^;]+;/g)??[]) await c.db.prepare(sql).run();
    const after=await snapshot();
    for(const [name,rows] of after) {
      const expected=before.find(([table])=>table===name)![1];
      const normalized=rows.map(row=>{
        const copy={...row};
        if(name==='instagram_credentials') {assert.equal(copy.connection_generation,1);delete copy.connection_generation;}
        if(name==='instagram_publishing_oauth_transactions') {assert.equal(copy.expected_grant_version,-1);delete copy.expected_grant_version;delete copy.outcome;}
        if(name==='instagram_publishing_grants') {assert.equal(copy.state,'identity_unverified');copy.state='verified';}
        return copy;
      });
      assert.deepEqual(normalized,expected,name+' preservation');
    }
    assert.equal((await c.db.prepare('PRAGMA foreign_key_check').all()).results.length,0);
    assert.deepEqual((await c.store.readAssetBytes(c.org,asset.id)).bytes,structuralJpeg());
    assert.equal((await c.service.publishingCapability(c.org,c.id)).canPublish,false);
  } finally {await c.mf.dispose();}
});

test('H028 fix: each missing capability prerequisite independently prevents usability',async()=>{
  const c=await setup();
  try {
    await c.finish(await c.begin());
    const before=await c.db.prepare('SELECT * FROM instagram_publishing_grants').first<Record<string,unknown>>();
    const cases:Record<string,unknown>[]=[{granted_scopes:JSON.stringify(['instagram_business_basic'])},{expires_at:c.clock()},
      {ciphertext:'synthetic-corrupt-envelope'},{publishing_account_id:null},{app_scoped_user_id:'9999'},
      {verified_at:null},{issued_at:null},{provider_version:'unknown'},{state:'revoked'},{connection_generation:2}];
    for(const changes of cases) {
      const keys=Object.keys(changes);
      await c.db.prepare('UPDATE instagram_publishing_grants SET '+keys.map(k=>k+'=?').join(',')).bind(...Object.values(changes)).run();
      assert.equal((await c.service.publishingCapability(c.org,c.id)).canPublish,false,keys.join(','));
      await c.db.prepare('UPDATE instagram_publishing_grants SET '+keys.map(k=>k+'=?').join(',')).bind(...keys.map(k=>before![k])).run();
    }
    assert.equal((await c.service.publishingCapability(c.org,c.id)).canPublish,true);
  } finally {await c.mf.dispose();}
});

test('H028 fix: OAuth expiry during the final provider await prevents credential commit',async()=>{
  const c=await setup();
  try {
    c.controls.longHook=async()=>{c.advance(601_000);};
    await assert.rejects(c.finish(await c.begin()));
    assert.equal(await c.db.prepare('SELECT COUNT(*) AS n FROM instagram_publishing_grants').first('n'),0);
  } finally {await c.mf.dispose();}
});
