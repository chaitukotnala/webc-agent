import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createInstagramBrowserProof, clearInstagramBrowserCookie, readInstagramBrowserProof,
  parseInstagramCallback, newOAuthState, validateInstagramCallback } from '@aiwebc/security';

const redirect = 'https://webc.example.test/oauth/instagram/callback';
const request = (query: string, base = redirect, method = 'GET') => new Request(base + '?' + query,{ method });

test('browser proof is independent, per-attempt, host-only and HTTP-only with bounded lifetime', () => {
  const state = newOAuthState();
  const first = createInstagramBrowserProof(state);
  const second = createInstagramBrowserProof(newOAuthState());
  assert.notEqual(first.nonce,state);
  assert.notEqual(first.nonce,second.nonce);
  assert.notEqual(first.setCookie.split('=')[0],second.setCookie.split('=')[0]);
  assert.match(first.setCookie,/^__Host-webc-instagram-/);
  assert.match(first.setCookie,/; Max-Age=600; Path=\/; Secure; HttpOnly; SameSite=Lax$/);
  assert.doesNotMatch(first.setCookie,/Domain=/i);
  const cookie = first.setCookie.split(';')[0]!;
  assert.equal(readInstagramBrowserProof('unrelated=value; ' + cookie,state),first.nonce);
  assert.match(clearInstagramBrowserCookie(state),/Max-Age=0; Path=\/; Secure; HttpOnly; SameSite=Lax$/);
  for (const header of [null,'',second.setCookie.split(';')[0]!,cookie + '; ' + cookie,
    cookie.replace(first.nonce,'invalid'), 'x'.repeat(8193)])
    assert.throws(()=>readInstagramBrowserProof(header,state),/^Error: Invalid Instagram callback$/);
  assert.throws(()=>createInstagramBrowserProof('bad; state'));
});

test('callback parser accepts only exact HTTPS success or sanitized denial', () => {
  const state = newOAuthState();
  assert.deepEqual(parseInstagramCallback(request('state=' + state + '&code=synthetic-code'),redirect),
    {state,code:'synthetic-code'});
  assert.deepEqual(parseInstagramCallback(request('state=' + state + '&code=synthetic-code#_'),redirect),
    {state,code:'synthetic-code'});
  const denied = parseInstagramCallback(request('state=' + state +
    '&error=access_denied&error_reason=user_denied&error_description=untrusted-description'),redirect);
  assert.deepEqual(denied,{state,denied:true});
  assert.doesNotMatch(JSON.stringify(denied),/untrusted|description|reason/);
});

test('callback parsing rejects tampering, duplicate fields, mixed outcomes and arbitrary redirects', () => {
  const state = newOAuthState();
  const valid = 'state=' + state + '&code=synthetic-code';
  for (const query of [
    'code=synthetic-code','state=' + state,valid + '&state=' + state,valid + '&code=other',
    valid + '&error=access_denied',valid + '&error_description=unexpected',
    valid + '&organizationId=foreign',valid + '&redirect_uri=https://untrusted.test',
    valid + '&iss=https://untrusted.test','state=' + state + '&error=server_error',
    'state=' + state + '&error=access_denied&error=access_denied',
    'state=' + state + '&code=%00synthetic','state=' + state + '&code=' + 'x'.repeat(4097),
    'state=' + state + '&code=','state=' + state + '&code=%20code',valid + '#unexpected',
    valid + '&error_description=' + 'x'.repeat(8192)
  ]) {
    assert.throws(()=>parseInstagramCallback(request(query),redirect),/^Error: Invalid Instagram callback$/);
  }
  for (const base of ['http://webc.example.test/oauth/instagram/callback',
    'https://untrusted.test/oauth/instagram/callback',redirect + '/wrong',
    'https://user:password@webc.example.test/oauth/instagram/callback']) {
    // Request itself rejects embedded credentials; neither layer accepts them.
    assert.throws(()=>parseInstagramCallback(request(valid,base),redirect));
  }
  assert.throws(()=>parseInstagramCallback(request(valid,redirect,'POST'),redirect));
  assert.throws(()=>parseInstagramCallback(request(valid),'http://webc.example.test/oauth/instagram/callback'));
  assert.throws(()=>parseInstagramCallback(request(valid),redirect + '?returnTo=untrusted'));
  assert.throws(()=>parseInstagramCallback(new Request(redirect + '?' + valid,{headers:{host:'untrusted.test'}}),redirect));
  for (const input of [null,{state,code:'synthetic',denied:true},{state,code:'synthetic',tenant:'foreign'},
    {state,denied:false},{state,code:'synthetic',denied:undefined}])
    assert.throws(()=>validateInstagramCallback(input));
});
