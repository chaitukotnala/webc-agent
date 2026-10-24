import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { InstagramStore, Store } from '@aiwebc/data';
import { CredentialCipher, hashInstagramUserId, createInstagramBrowserProof, hashOAuthState,
  sealInstagramCallbackResult, readInstagramCallbackResult, INSTAGRAM_PUBLISHING_CIPHER_PURPOSE } from '@aiwebc/security';
import { MetaInstagramAdapter } from '@aiwebc/integrations';
import { InstagramService } from '../apps/mcp-server/src/instagram-service.ts';
import { handleApiRequest } from '../apps/mcp-server/src/api.ts';
import { fixture, structuralJpeg, faultDatabase } from './helpers/media-fixtures.ts';

// Independent acceptance regressions. No network transport or real credentials are used.
const origin = 'https://review.example.test';
const redirect = origin+'/oauth/instagram/callback';
const requiredScopes = ['instagram_business_basic','instagram_business_content_publish'];
type Hook = (()=>Promise<void>) | undefined;
async function setup(through='9999') {
  const ctx=await fixture(through);
  try {
    const cipher=await CredentialCipher.create(crypto.getRandomValues(new Uint8Array(32)),'review-v1');
    const connectionId=crypto.randomUUID();
    const ciphertext=await cipher.seal(ctx.org,connectionId,'synthetic-basic-token');
    await ctx.db.prepare(`INSERT INTO instagram_credentials(organization_id,id,actor_id,ciphertext,expires_at,scope,consent,
      token_kind,issued_at,version,provider_user_hash,connected_at)
      VALUES (?,?,?, ?,?,'instagram_business_basic','profile-v1','long',?,1,?,?)`)
      .bind(ctx.org,connectionId,ctx.owner.subject,ciphertext,ctx.clock()+30*86_400_000,ctx.clock()-86_400_001,
        await hashInstagramUserId('1111'),ctx.clock()).run();
    const controls = {permissions:requiredScopes as unknown, accountType:'BUSINESS', exchangeId:'1111',
      professionalId:'2222', includeUserId:true, exchangeHook:undefined as Hook, profileHook:undefined as Hook,
      longHook:undefined as Hook, refreshHook:undefined as Hook};
    const calls:string[]=[];
    const transport:typeof fetch=async(input,init)=>{
      const url=new URL(String(input));
      calls.push(url.origin+url.pathname); // no query, code, token or Authorization header in evidence
      if (url.href==='https://api.instagram.com/oauth/access_token') {
        await controls.exchangeHook?.();
        assert.ok(init?.body instanceof FormData);
        assert.equal(init.body.get('redirect_uri'),redirect);
        return Response.json({data:[{access_token:'synthetic-publish-short',user_id:controls.exchangeId,permissions:controls.permissions}]});
      }
      if (url.origin==='https://graph.instagram.com' && url.pathname==='/v25.0/me') {
        await controls.profileHook?.();
        return Response.json({id:'1111',...(controls.includeUserId ? {user_id:controls.professionalId}:{}),
          username:'review.studio',account_type:controls.accountType});
      }
      if (url.origin==='https://graph.instagram.com' && url.pathname==='/access_token') {
        await controls.longHook?.();
        return Response.json({access_token:'synthetic-publish-long',token_type:'bearer',expires_in:5_183_944});
      }
      if (url.origin==='https://graph.instagram.com' && url.pathname==='/refresh_access_token') {
        await controls.refreshHook?.();
        return Response.json({access_token:'synthetic-basic-refreshed',token_type:'bearer',expires_in:5_183_944});
      }
      throw new Error('Unexpected provider operation in review fixture');
    };
    const adapter=new MetaInstagramAdapter({appId:'123456',appSecret:'synthetic-review-secret',redirectUri:redirect},transport);
    const ig=new InstagramStore(ctx.db,ctx.owner);
    const service=new InstagramService(ig,cipher,adapter,redirect,ctx.clock);
    const begin=async()=>{
      const result=await service.beginPublishingUpgrade(ctx.org,connectionId,'publishing-v1');
      const state=new URL(result.authorizationUrl).searchParams.get('state')!;
      const cookie=result.headers.getSetCookie()[0]!.split(';')[0]!;
      return {state,cookie,headers:result.headers};
    };
    const finish=(attempt:{state:string;cookie:string})=>service.completePublishingUpgrade(ctx.org,
      {state:attempt.state,code:'synthetic-review-code'},attempt.cookie);
    return {...ctx,cipher,connectionId,controls,calls,adapter,ig,service,begin,finish};
  } catch(error) { await ctx.mf.dispose(); throw error; }
}

test('H028 review: refreshing a basic credential must preserve an already verified publishing connection',async()=>{
  const ctx=await setup();
  try {
    await ctx.finish(await ctx.begin());
    assert.equal((await ctx.service.publishingCapability(ctx.org,ctx.connectionId)).canPublish,true);
    await ctx.service.refresh(ctx.org,ctx.connectionId); // actual local service refresh, not a SQL version simulation
    assert.equal(await ctx.db.prepare('SELECT version FROM instagram_credentials WHERE id=?').bind(ctx.connectionId).first('version'),2);
    assert.equal((await ctx.service.publishingCapability(ctx.org,ctx.connectionId)).canPublish,true,
      'Credential encryption/token version is not connection generation');
  } finally { await ctx.mf.dispose(); }
});

test('H028 review: a basic refresh during upgrade must not invalidate stable account consent',async()=>{
  const ctx=await setup();
  try {
    const attempt=await ctx.begin();
    await ctx.service.refresh(ctx.org,ctx.connectionId);
    assert.equal((await ctx.finish(attempt)).status,'verified');
  } finally { await ctx.mf.dispose(); }
});

test('H028 review: professional user_id must never fall back to app-scoped id',async()=>{
  const ctx=await setup();
  try {
    ctx.controls.includeUserId=false;
    await assert.rejects(ctx.adapter.profilePublish('synthetic-token'),
      'Missing professional user_id cannot be replaced by a distinct id namespace');
  } finally { await ctx.mf.dispose(); }
});

test('H028 review: an existing professional identity cannot be silently replaced by a later upgrade',async()=>{
  const ctx=await setup();
  try {
    await ctx.finish(await ctx.begin());
    assert.equal((await ctx.service.publishingCapability(ctx.org,ctx.connectionId)).publishingAccountId,'2222');
    ctx.controls.professionalId='9999'; // exchange/app-scoped ID remains the connected account's ID
    await assert.rejects(ctx.finish(await ctx.begin()),'Professional identity mismatch requires rejection, not replacement');
    assert.equal((await ctx.service.publishingCapability(ctx.org,ctx.connectionId)).publishingAccountId,'2222');
  } finally { await ctx.mf.dispose(); }
});

test('H028 review: documented Media_Creator account type must be supported',async()=>{
  const ctx=await setup();
  try {
    ctx.controls.accountType='Media_Creator';
    const profile=await ctx.adapter.profilePublish('synthetic-token');
    assert.ok(profile.accountType);
  } finally { await ctx.mf.dispose(); }
});

test('H028 review: malformed permission lists must not become positive grants by filtering invalid elements',async()=>{
  const ctx=await setup();
  try {
    ctx.controls.permissions=[...requiredScopes,{permission:'unknown',status:'declined'}];
    await assert.rejects(ctx.adapter.exchangePublish('synthetic-code'));
  } finally { await ctx.mf.dispose(); }
});

test('H028 review: overlapping failed upgrade must not erase a newer verified publishing credential',async()=>{
  const ctx=await setup();
  let release:(()=>void)|undefined;
  try {
    const old=await ctx.begin();
    const newer=await ctx.begin();
    let entered:(()=>void)|undefined;
    const enteredPromise=new Promise<void>(resolve=>{entered=resolve;});
    const hold=new Promise<void>(resolve=>{release=resolve;});
    ctx.controls.exchangeHook=async()=>{entered!(); await hold;};
    const oldFinish=ctx.finish(old);
    const oldRejected=assert.rejects(oldFinish);
    await enteredPromise;
    ctx.controls.exchangeHook=undefined;
    await ctx.finish(newer);
    const before=await ctx.db.prepare('SELECT ciphertext,version FROM instagram_publishing_grants WHERE connection_id=?').bind(ctx.connectionId).first();
    ctx.controls.permissions=['instagram_business_basic']; release!(); await oldRejected;
    const after=await ctx.db.prepare('SELECT ciphertext,version FROM instagram_publishing_grants WHERE connection_id=?').bind(ctx.connectionId).first();
    assert.equal(after?.ciphertext===before?.ciphertext,true,'A stale failed attempt must not clear the newer grant');
    assert.equal((await ctx.service.publishingCapability(ctx.org,ctx.connectionId)).canPublish,true);
  } finally { release?.(); await ctx.mf.dispose(); }
});

test('H028 review: capability must require both saved scopes, usable credential and complete verified identity evidence',async()=>{
  const ctx=await setup();
  try {
    await ctx.finish(await ctx.begin());
    await ctx.db.prepare(`UPDATE instagram_publishing_grants SET granted_scopes='[]',ciphertext=NULL,
      publishing_account_id=NULL,expires_at=NULL,verified_at=NULL WHERE connection_id=?`).bind(ctx.connectionId).run();
    assert.equal((await ctx.service.publishingCapability(ctx.org,ctx.connectionId)).canPublish,false,
      'state=verified alone is insufficient positive grant evidence');
  } finally { await ctx.mf.dispose(); }
});

test('H028 review: rotated encryption key must not advertise an unreadable publishing credential as usable',async()=>{
  const ctx=await setup();
  try {
    await ctx.finish(await ctx.begin());
    const rotated=await CredentialCipher.create(crypto.getRandomValues(new Uint8Array(32)),'review-v2');
    const row=await ctx.db.prepare('SELECT ciphertext FROM instagram_publishing_grants WHERE connection_id=?')
      .bind(ctx.connectionId).first<{ciphertext:string}>();
    await assert.rejects(rotated.open(ctx.org,ctx.connectionId,row!.ciphertext,INSTAGRAM_PUBLISHING_CIPHER_PURPOSE));
    const service=new InstagramService(ctx.ig,rotated,ctx.adapter,redirect,ctx.clock);
    assert.equal((await service.publishingCapability(ctx.org,ctx.connectionId)).canPublish,false);
  } finally { await ctx.mf.dispose(); }
});

test('H028 review: wrong browser, cross-tenant actor, wrong redirect and purpose do not consume valid state or call Meta',async()=>{
  const ctx=await setup();
  try {
    const attempt=await ctx.begin(); const before=ctx.calls.length;
    await assert.rejects(ctx.service.completePublishingUpgrade(ctx.org,{state:attempt.state,code:'synthetic'},
      createInstagramBrowserProof(attempt.state).setCookie.split(';')[0]!));
    const stranger=new InstagramService(new InstagramStore(ctx.db,ctx.other),ctx.cipher,ctx.adapter,redirect,ctx.clock);
    await assert.rejects(stranger.completePublishingUpgrade(ctx.org2,{state:attempt.state,code:'synthetic'},attempt.cookie));
    const differentRedirect=new InstagramService(ctx.ig,ctx.cipher,ctx.adapter,origin+'/other-callback',ctx.clock);
    await assert.rejects(differentRedirect.completePublishingUpgrade(ctx.org,{state:attempt.state,code:'synthetic'},attempt.cookie));
    await assert.rejects(ctx.service.complete(ctx.org,{state:attempt.state,code:'synthetic'},attempt.cookie));
    assert.equal(ctx.calls.length,before);
    assert.equal(await ctx.db.prepare('SELECT consumed FROM instagram_publishing_oauth_transactions WHERE state_hash=?')
      .bind(await hashOAuthState(attempt.state)).first('consumed'),0);
    assert.equal((await ctx.finish(attempt)).status,'verified');
    await assert.rejects(ctx.finish(attempt));
  } finally { await ctx.mf.dispose(); }
});

test('H028 review: missing basic or publishing scope, malformed evidence and account swap fail closed',async()=>{
  for (const permissions of [null,[],['instagram_business_basic'],['instagram_business_content_publish'],{configured:true}]) {
    const ctx=await setup();
    try {
      ctx.controls.permissions=permissions;
      const basic=await ctx.db.prepare('SELECT ciphertext FROM instagram_credentials WHERE id=?').bind(ctx.connectionId).first('ciphertext');
      await assert.rejects(ctx.finish(await ctx.begin()));
      assert.equal((await ctx.service.publishingCapability(ctx.org,ctx.connectionId)).canPublish,false);
      assert.equal(await ctx.db.prepare('SELECT ciphertext FROM instagram_credentials WHERE id=?').bind(ctx.connectionId).first('ciphertext'),basic);
    } finally { await ctx.mf.dispose(); }
  }
  const ctx=await setup();
  try {
    ctx.controls.exchangeId='9999';
    await assert.rejects(ctx.finish(await ctx.begin()));
    assert.equal((await ctx.service.publishingCapability(ctx.org,ctx.connectionId)).canPublish,false);
    assert.equal(ctx.calls.length,1);
  } finally { await ctx.mf.dispose(); }
});

test('H028 review: state expiration, duplicate completion and cookie tampering fail closed',async()=>{
  const ctx=await setup();
  try {
    const attempt=await ctx.begin();
    assert.match(attempt.headers.get('set-cookie')!,/Secure; HttpOnly; SameSite=Lax/);
    const nonce=attempt.cookie.split('=')[1]!;
    const result=await sealInstagramCallbackResult(ctx.cipher,{state:attempt.state,code:'synthetic-code'},nonce,ctx.clock());
    assert.match(result,/Secure; HttpOnly; SameSite=Strict/);
    const cookies=attempt.cookie+'; '+result.split(';')[0];
    assert.equal((await readInstagramCallbackResult(ctx.cipher,cookies,attempt.state,ctx.clock())).state,attempt.state);
    await assert.rejects(readInstagramCallbackResult(ctx.cipher,cookies+'; '+result.split(';')[0],attempt.state,ctx.clock()));
    ctx.advance(121_000); await assert.rejects(readInstagramCallbackResult(ctx.cipher,cookies,attempt.state,ctx.clock()));
    ctx.advance(480_000); await assert.rejects(ctx.finish(attempt)); assert.equal(ctx.calls.length,0);
    const next=await ctx.begin();
    const results=await Promise.allSettled([ctx.finish(next),ctx.finish(next)]);
    assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
    assert.equal(ctx.calls.filter(path=>path.endsWith('/oauth/access_token')).length,1);
  } finally { await ctx.mf.dispose(); }
});

test('H028 review: disconnect or membership revocation during completion prevents credential resurrection',async()=>{
  for (const action of ['disconnect','revoke']) {
    const ctx=await setup();
    try {
      await ctx.base.setMember(ctx.org,ctx.admin.subject,'owner');
      ctx.controls.longHook=async()=>{
        if (action==='disconnect') await ctx.service.disconnect(ctx.org,ctx.connectionId);
        else await ctx.base.removeMember(ctx.org,ctx.owner.subject);
      };
      await assert.rejects(ctx.finish(await ctx.begin()));
      assert.equal(await ctx.db.prepare('SELECT COUNT(*) AS n FROM instagram_publishing_grants').first('n'),0);
      assert.equal(await ctx.db.prepare('SELECT COUNT(*) AS n FROM instagram_credentials').first('n'),action==='disconnect'?0:1);
    } finally { await ctx.mf.dispose(); }
  }
});

test('H028 review: D1 consume and grant-audit failures never store an uncommitted credential',async()=>{
  const ctx=await setup();
  try {
    const attempt=await ctx.begin();
    const fault=faultDatabase(ctx.db); fault.fault.failBatch=1;
    const service=new InstagramService(new InstagramStore(fault.db,ctx.owner),ctx.cipher,ctx.adapter,redirect,ctx.clock);
    await assert.rejects(service.completePublishingUpgrade(ctx.org,{state:attempt.state,code:'synthetic'},attempt.cookie));
    assert.equal(ctx.calls.length,0);
    await ctx.db.prepare(`CREATE TRIGGER review_reject_verified_audit BEFORE INSERT ON instagram_audit_events
      WHEN NEW.action='publishing.grant_verified' BEGIN SELECT RAISE(ABORT,'synthetic_audit_failure'); END`).run();
    await assert.rejects(ctx.finish(attempt));
    assert.equal(await ctx.db.prepare('SELECT COUNT(*) AS n FROM instagram_publishing_grants').first('n'),0);
    assert.equal(await ctx.db.prepare('SELECT COUNT(*) AS n FROM instagram_credentials').first('n'),1);
    await assert.rejects(ctx.finish(attempt));
  } finally { await ctx.mf.dispose(); }
});

test('H028 review: migration 0010 preserves representative 0001-0009 credentials, audits, jobs and durable media byte-for-byte',async()=>{
  const ctx=await setup('0009');
  try {
    const draft=await ctx.base.createDraft(ctx.org,{title:'Preserved',body:'Representative existing content'});
    const intent=await ctx.store.createIntent(ctx.org);
    const asset=await ctx.store.finalizeUpload(ctx.org,intent.id,'preserved.jpg',structuralJpeg());
    await ctx.store.addReference(ctx.org,asset.id,'draft',draft.id);
    await ctx.db.prepare(`INSERT INTO instagram_audit_events(organization_id,id,actor_id,action,resource_id)
      VALUES (?,'review-old-audit',?,'credential.saved',?)`).bind(ctx.org,ctx.owner.subject,ctx.connectionId).run();
    await ctx.db.prepare(`INSERT INTO m3_mock_approvals(organization_id,id,draft_id,draft_version,actor_id,digest,due_at,expires_at,consumed)
      VALUES (?,'review-approval',?,1,?,'synthetic-digest',1000000,2000000,0)`).bind(ctx.org,draft.id,ctx.owner.subject).run();
    await ctx.db.prepare(`INSERT INTO m3_mock_jobs(organization_id,id,approval_id,idempotency_key,state,created_at)
      VALUES (?,'review-job','review-approval','synthetic-idempotency','scheduled',1000000)`).bind(ctx.org).run();
    const tables=['users','organizations','organization_memberships','content_drafts','audit_events','instagram_credentials',
      'instagram_audit_events','m3_mock_approvals','m3_mock_jobs','media_assets','media_upload_intents','media_references',
      'media_audit_events','media_object_operations','media_operation_events','media_quota_reservations'];
    const snapshot=async()=>Promise.all(tables.map(async table=>[table,(await ctx.db.prepare('SELECT * FROM '+table+' ORDER BY rowid').all()).results]));
    const before=await snapshot();
    for (const statement of (await readFile('migrations/0010_instagram_publishing_grant.sql','utf8')).split(';').filter(s=>s.trim()))
      await ctx.db.prepare(statement).run();
    assert.deepEqual(await snapshot(),before);
    assert.equal((await ctx.db.prepare('PRAGMA foreign_key_check').all()).results.length,0);
    assert.deepEqual((await ctx.store.readAssetBytes(ctx.org,asset.id)).bytes,structuralJpeg());
    assert.equal((await ctx.service.publishingCapability(ctx.org,ctx.connectionId)).canPublish,false);
  } finally { await ctx.mf.dispose(); }
});

test('H028 review: capability/API DTOs and provider failures do not expose synthetic secrets or provider payloads',async()=>{
  const ctx=await setup();
  try {
    const logs:string[]=[]; const previous=console.error;
    try {
      console.error=(...args:unknown[])=>{logs.push(args.map(String).join(' '));};
      await ctx.finish(await ctx.begin());
      const runtime={origin,redirectUri:redirect,callbackPath:'/oauth/instagram/callback',cipher:ctx.cipher,adapter:ctx.adapter};
      const response=await handleApiRequest(new Request(origin+`/api/organizations/${ctx.org}/instagram/connections/${ctx.connectionId}/capability`),
        {DB:ctx.db,APP_ENV:'local'},ctx.owner,{instagram:{status:'ready',runtime},now:ctx.clock});
      assert.equal(response.status,200);
      const text=await response.text();
      for (const forbidden of ['synthetic-publish','synthetic-basic','ciphertext','accessToken','storage_key']) assert.ok(!text.includes(forbidden));
      ctx.advance(61_000); ctx.controls.permissions=null;
      await assert.rejects(ctx.finish(await ctx.begin()));
      assert.ok(!logs.join(' ').includes('synthetic-publish'));
      const malicious=new MetaInstagramAdapter({appId:'123456',appSecret:'synthetic-review-secret',redirectUri:redirect},
        async()=>Response.json({error:{message:'synthetic-secret-marker'}},{status:400}));
      await assert.rejects(malicious.exchangePublish('synthetic-code'),error=>{
        assert.ok(!String(error).includes('synthetic-secret-marker')); return true;
      });
      assert.ok(!logs.join(' ').includes('synthetic-secret-marker'));
    } finally {console.error=previous;}
  } finally { await ctx.mf.dispose(); }
});
