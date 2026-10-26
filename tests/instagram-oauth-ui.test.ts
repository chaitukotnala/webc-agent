import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parsePendingInstagramOAuth,instagramAuthorizationState,instagramCompletionPath,verifiedPublishingCapability,type PendingInstagramOAuth,type PublishingCapability} from '../apps/web/src/instagram-oauth.ts';
const pending:PendingInstagramOAuth={version:1,purpose:'publishing',actor:'owner',organization:'org',connectionId:'connection',state:'A'.repeat(43),createdAt:1000};
const url=(scope='instagram_business_basic,instagram_business_content_publish')=>'https://www.instagram.com/oauth/authorize?'+new URLSearchParams({state:pending.state,response_type:'code',scope,redirect_uri:'https://studio.example.invalid/oauth/instagram/callback'});
test('D2 pending routing binds actor, purpose, workspace, connection and bounded expiration',()=>{
  assert.deepEqual(parsePendingInstagramOAuth(JSON.stringify(pending),'owner',2000),pending);
  for(const p of [{...pending,actor:'other'},{...pending,createdAt:2001},{...pending,createdAt:1},{...pending,connectionId:null},
    {...pending,purpose:'other'},{...pending,state:'short'},{...pending,organization:''}])
    assert.equal(parsePendingInstagramOAuth(JSON.stringify(p),'owner',p.createdAt===1?600001:2000),null);
  for(const raw of [null,'null','broken','x'.repeat(1501)])assert.equal(parsePendingInstagramOAuth(raw,'owner',2000),null);
  assert.equal(instagramCompletionPath(pending),'/api/organizations/org/instagram/publishing/callback');
  assert.equal(instagramCompletionPath({...pending,purpose:'basic',connectionId:null}),'/api/organizations/org/instagram/callback');
});
test('D2 authorization navigation accepts only official HTTPS origin, expected redirect and exact scopes',()=>{
  assert.equal(instagramAuthorizationState(url(),'publishing','https://studio.example.invalid'),pending.state);
  assert.equal(instagramAuthorizationState(url('instagram_business_basic'),'basic','https://studio.example.invalid'),pending.state);
  for(const value of [url().replace('www.instagram.com','evil.example'),url().replace('https://www','http://www'),url()+'&state=extra',
    url().replace('response_type=code','response_type=token'),url('instagram_business_basic'),url()+'#fragment'])
    assert.throws(()=>instagramAuthorizationState(value,'publishing','https://studio.example.invalid'));
  assert.throws(()=>instagramAuthorizationState(url(),'publishing','https://other.example.invalid'));
});
test('D2 verified display requires positive capability evidence; dashboard/basic/expiry cannot imply permission',()=>{
  const cap:PublishingCapability={connectionId:'connection',canPublish:true,state:'verified',accountType:'CREATOR',publishingAccountId:'2222',expiresAt:3000,expired:false,reasons:[]};
  assert.equal(verifiedPublishingCapability(cap,'connection',2000),true);
  for(const other of [null,{...cap,canPublish:false},{...cap,state:'pending'},{...cap,state:'revoked'},{...cap,connectionId:'other'},
    {...cap,expiresAt:2000},{...cap,accountType:'PERSONAL'},{...cap,publishingAccountId:null},{...cap,reasons:['missing scope']}])
    assert.equal(verifiedPublishingCapability(other,'connection',2000),false);
});
