import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { createSign, generateKeyPairSync } from 'node:crypto';
import { convertV4MiniflareOptions, Miniflare } from 'miniflare';
import { Store, InstagramStore, InstagramProviderStore } from '@aiwebc/data';
import {
  CredentialCipher,
  createInstagramBrowserProof,
  newOAuthState,
  sealInstagramCallbackResult,
  INSTAGRAM_BASIC_CIPHER_PURPOSE,
  INSTAGRAM_PUBLISHING_CIPHER_PURPOSE,
  hashInstagramUserId
} from '@aiwebc/security';
import worker from '../apps/mcp-server/src/index.ts';

const appOrigin = 'https://webc.example.test';
const redirect = appOrigin + '/oauth/instagram/callback';
const appSecret = 'synthetic-app-secret-0001';
const providerToken = 'synthetic-provider-credential-xyz';
const publishingToken = 'synthetic-publishing-token-xyz';
const publishingLongLivedToken = 'synthetic-publishing-long-lived-xyz';
const key = () => Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64');
const enabledEnv = (extra: Record<string, string> = {}) => ({
  INSTAGRAM_OAUTH_ENABLED: 'true',
  INSTAGRAM_APP_ID: '123456',
  INSTAGRAM_APP_SECRET: appSecret,
  INSTAGRAM_REDIRECT_URI: redirect,
  INSTAGRAM_CREDENTIAL_KEY: key(),
  INSTAGRAM_CREDENTIAL_KEY_ID: 'test-v1',
  INSTAGRAM_CALLBACKS_ENABLED: 'true',
  INSTAGRAM_CALLBACK_APP_SECRET: appSecret,
  INSTAGRAM_CALLBACK_ID_MODE: 'verify',
  ...extra
});

function encode(value: unknown): string { return Buffer.from(JSON.stringify(value)).toString('base64url'); }
function signed(subject: string, privateKey: string, azp = appOrigin): string {
  const now = Math.floor(Date.now() / 1000);
  const input = encode({ alg: 'RS256', typ: 'JWT' }) + '.' + encode({
    iss: 'https://webc-test.clerk.accounts.dev',
    aud: appOrigin,
    azp,
    sub: subject,
    jti: 'jti_' + subject,
    iat: now,
    nbf: now - 1,
    exp: now + 60,
    sts: 'active'
  });
  const signer = createSign('RSA-SHA256');
  signer.update(input);
  signer.end();
  return input + '.' + signer.sign(privateKey, 'base64url');
}

test('AES-GCM purpose domain separation: basic cannot decrypt publishing and vice versa', async () => {
  const rawKey = crypto.getRandomValues(new Uint8Array(32));
  const cipher = await CredentialCipher.create(rawKey, 'key1');
  const org = 'org-1';
  const conn = 'conn-1';
  const secret = 'super-secret-token-1234';

  const basicSealed = await cipher.seal(org, conn, secret, INSTAGRAM_BASIC_CIPHER_PURPOSE);
  const pubSealed = await cipher.seal(org, conn, secret, INSTAGRAM_PUBLISHING_CIPHER_PURPOSE);

  // Default open uses basic purpose
  assert.equal(await cipher.open(org, conn, basicSealed), secret);
  assert.equal(await cipher.open(org, conn, basicSealed, INSTAGRAM_BASIC_CIPHER_PURPOSE), secret);

  // Basic cannot open publishing ciphertext
  await assert.rejects(cipher.open(org, conn, pubSealed), /Credential unavailable/);
  await assert.rejects(cipher.open(org, conn, pubSealed, INSTAGRAM_BASIC_CIPHER_PURPOSE), /Credential unavailable/);

  // Publishing can open publishing ciphertext
  assert.equal(await cipher.open(org, conn, pubSealed, INSTAGRAM_PUBLISHING_CIPHER_PURPOSE), secret);

  // Publishing cannot open basic ciphertext
  await assert.rejects(cipher.open(org, conn, basicSealed, INSTAGRAM_PUBLISHING_CIPHER_PURPOSE), /Credential unavailable/);
});

test('Migration 0010 applies cleanly over 0001-0009 and foreign_key_check passes', async () => {
  const mf = new Miniflare(convertV4MiniflareOptions({
    script: 'export default {}',
    modules: true,
    d1Databases: { DB: 'schema-test-' + crypto.randomUUID() }
  }));
  try {
    const db = await mf.getD1Database('DB');
    const files = (await readdir('migrations')).filter(f => f.endsWith('.sql')).sort();
    assert.ok(files.includes('0010_instagram_publishing_grant.sql'));

    for (const file of files) {
      const sql = await readFile('migrations/' + file, 'utf8');
      for (const statement of sql.match(/\s*CREATE TRIGGER[\s\S]*?\nEND;|(?!\s*CREATE TRIGGER)[^;]+;/g) ?? []) {
        await db.prepare(statement).run();
      }
    }

    const fk = await db.prepare('PRAGMA foreign_key_check').all();
    assert.equal(fk.results.length, 0, 'No foreign key violations allowed');

    // Verify tables exist
    const tables = await db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all<{ name: string }>();
    const names = new Set(tables.results.map(r => r.name));
    assert.ok(names.has('instagram_publishing_grants'));
    assert.ok(names.has('instagram_publishing_oauth_transactions'));
    assert.ok(names.has('instagram_audit_events'));
  } finally {
    await mf.dispose();
  }
});

test('H028-B1: Instagram publishing authorization and verified grant lifecycle', async () => {
  const mf = new Miniflare(convertV4MiniflareOptions({
    script: 'export default {}',
    modules: true,
    d1Databases: { DB: 'pub-test-' + crypto.randomUUID() }
  }));

  let exchangePermissions: string | string[] | null = ['instagram_business_basic', 'instagram_business_content_publish'];
  let exchangeUserId = '12345';
  let profileAccountType = 'BUSINESS';
  let profileUserId = '12345';

  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));

    // Code exchange endpoint
    if (url.href === 'https://api.instagram.com/oauth/access_token') {
      assert.equal(init?.method, 'POST');
      assert.ok(init?.body instanceof FormData);

      const grantData: Record<string, unknown> = {
        access_token: providerToken,
        user_id: exchangeUserId
      };
      if (exchangePermissions !== null) {
        grantData.permissions = Array.isArray(exchangePermissions)
          ? exchangePermissions.join(',')
          : exchangePermissions;
      }
      return Response.json({ data: [grantData] });
    }

    // Long-lived token exchange
    if (url.origin + url.pathname === 'https://graph.instagram.com/access_token' &&
      url.searchParams.get('grant_type') === 'ig_exchange_token') {
      return Response.json({ access_token: publishingLongLivedToken, token_type: 'bearer', expires_in: 5183944 });
    }

    // Refresh token exchange
    if (url.origin + url.pathname === 'https://graph.instagram.com/refresh_access_token' &&
      url.searchParams.get('grant_type') === 'ig_refresh_token') {
      return Response.json({ access_token: 'synthetic-refreshed-tok', token_type: 'bearer', expires_in: 5183944 });
    }

    // Basic profile endpoint
    if (url.origin + url.pathname === 'https://graph.instagram.com/v25.0/me' &&
      url.searchParams.get('fields') === 'user_id,username') {
      return Response.json({ user_id: '12345', username: 'test.studio' });
    }

    // Publishing profile endpoint with account_type
    if (url.origin + url.pathname === 'https://graph.instagram.com/v25.0/me' &&
      url.searchParams.get('fields') === 'id,user_id,username,account_type') {
      return Response.json({ id: exchangeUserId, user_id: profileUserId, username: 'test.studio', account_type: profileAccountType });
    }

    throw new Error('Unexpected egress to ' + url.href);
  }) as typeof fetch;

  try {
    const db = await mf.getD1Database('DB');
    for (const file of (await readdir('migrations')).filter(f => f.endsWith('.sql')).sort()) {
      const sql = await readFile('migrations/' + file, 'utf8');
      for (const statement of sql.match(/\s*CREATE TRIGGER[\s\S]*?\nEND;|(?!\s*CREATE TRIGGER)[^;]+;/g) ?? []) {
        await db.prepare(statement).run();
      }
    }

    const id = (subject: string) => ({ subject, tokenId: 'jti_' + subject });
    for (const subject of ['user_owner', 'user_admin', 'user_member', 'user_other']) {
      await new Store(db, id(subject)).registerSelf();
    }
    const ownerStore = new Store(db, id('user_owner'));
    const org = (await ownerStore.createOrganization('Publishing Studio')).id;
    await ownerStore.setMember(org, 'user_admin', 'admin');
    await ownerStore.setMember(org, 'user_member', 'member');

    const otherOrg = (await new Store(db, id('user_other')).createOrganization('Other Studio')).id;

    const keys = generateKeyPairSync('rsa', {
      modulusLength: 2048,
      publicKeyEncoding: { type: 'spki', format: 'pem' },
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' }
    });
    const base = {
      APP_ENV: 'local',
      CLERK_JWT_KEY: keys.publicKey,
      CLERK_ISSUER: 'https://webc-test.clerk.accounts.dev',
      CLERK_AUDIENCE: appOrigin,
      DB: db
    };
    const env = { ...base, ...enabledEnv() };
    const token = (subject: string) => signed(subject, keys.privateKey);

    const call = async (path: string, init: {
      subject?: string;
      method?: string;
      body?: unknown;
      cookie?: string;
    } = {}) => {
      const headers = new Headers();
      if (init.subject) headers.set('authorization', 'Bearer ' + token(init.subject));
      const hasBody = init.body !== undefined || (init.method && init.method !== 'GET');
      if (hasBody) headers.set('content-type', 'application/json');
      if (init.cookie) headers.set('cookie', init.cookie);
      return await worker.fetch(new Request(appOrigin + path, {
        method: init.method ?? 'GET',
        headers,
        ...(hasBody ? { body: JSON.stringify(init.body ?? {}) } : {})
      }), env);
    };

    // 1. Establish initial M2 basic Instagram connection
    const startBasic = await call(`/api/organizations/${org}/instagram/start`, {
      subject: 'user_owner',
      method: 'POST',
      body: { consent: 'profile-v1' }
    });
    assert.equal(startBasic.status, 201);
    const startBasicJson = await startBasic.json() as { authorizationUrl: string };
    const basicState = new URL(startBasicJson.authorizationUrl).searchParams.get('state')!;
    const basicProofCookie = startBasic.headers.getSetCookie().find(c => c.startsWith('__Host-webc-instagram-' + basicState + '='))!.split(';')[0]!;

    // Provider redirect callback
    const basicRedirect = await call(`/oauth/instagram/callback?code=basic_code&state=${basicState}`, {
      cookie: basicProofCookie
    });
    assert.equal(basicRedirect.status, 303);
    const basicResultCookie = basicRedirect.headers.getSetCookie().find(c => c.startsWith('__Host-webc-igcb-'))!.split(';')[0]!;

    // Complete basic connection
    const completeBasic = await call(`/api/organizations/${org}/instagram/callback`, {
      subject: 'user_owner',
      method: 'POST',
      body: { state: basicState },
      cookie: basicProofCookie + '; ' + basicResultCookie
    });
    assert.equal(completeBasic.status, 201);
    const connectionId = ((await completeBasic.json() as any).connection).id;
    assert.ok(connectionId);

    // 2. Capability check before upgrade: should be unlinked
    const initialCapRes = await call(`/api/organizations/${org}/instagram/connections/${connectionId}/capability`, {
      subject: 'user_owner'
    });
    assert.equal(initialCapRes.status, 200);
    const initialCap = (await initialCapRes.json() as any).capability;
    assert.equal(initialCap.canPublish, false);
    assert.equal(initialCap.state, 'unlinked');
    assert.equal(initialCap.accountType, null);
    assert.equal(initialCap.publishingAccountId, null);
    assert.equal(initialCap.reasons.length, 1);
    assert.equal(initialCap.reasons[0], 'Publishing permission not granted');

    // Also check via query param route
    const initialCapParamRes = await call(`/api/organizations/${org}/instagram/publishing/capability?connectionId=${connectionId}`, {
      subject: 'user_admin'
    });
    assert.equal(initialCapParamRes.status, 200);
    assert.equal((await initialCapParamRes.json() as any).capability.canPublish, false);

    // Cross-tenant access denied
    const foreignCapRes = await call(`/api/organizations/${otherOrg}/instagram/connections/${connectionId}/capability`, {
      subject: 'user_other'
    });
    assert.equal(foreignCapRes.status, 404);

    // 3. Initiate publishing upgrade
    // Only owner can upgrade; admin/member rejected
    const memberUpgrade = await call(`/api/organizations/${org}/instagram/connections/${connectionId}/upgrade`, {
      subject: 'user_member',
      method: 'POST',
      body: { consent: 'publishing-v1' }
    });
    assert.equal(memberUpgrade.status, 404); // Not authorized / unavailable

    // Invalid consent rejected
    const badConsent = await call(`/api/organizations/${org}/instagram/connections/${connectionId}/upgrade`, {
      subject: 'user_owner',
      method: 'POST',
      body: { consent: 'profile-v1' }
    });
    assert.equal(badConsent.status, 400);

    // Valid owner initiation
    const startUpgrade = await call(`/api/organizations/${org}/instagram/connections/${connectionId}/upgrade`, {
      subject: 'user_owner',
      method: 'POST',
      body: { consent: 'publishing-v1' }
    });
    assert.equal(startUpgrade.status, 201);
    const upgradeJson = await startUpgrade.json() as { authorizationUrl: string };
    const upgradeUrl = new URL(upgradeJson.authorizationUrl);
    assert.equal(upgradeUrl.searchParams.get('scope'), 'instagram_business_basic,instagram_business_content_publish');
    const pubState = upgradeUrl.searchParams.get('state')!;
    const pubProofCookie = startUpgrade.headers.getSetCookie().find(c => c.startsWith('__Host-webc-instagram-' + pubState + '='))!.split(';')[0]!;

    // 4. Test: Missing required publishing permission
    exchangePermissions = ['instagram_business_basic']; // missing content_publish!
    const pubRedirectMissing = await call(`/oauth/instagram/callback?code=pub_code_missing&state=${pubState}`, {
      cookie: pubProofCookie
    });
    assert.equal(pubRedirectMissing.status, 303);
    const pubResultCookieMissing = pubRedirectMissing.headers.getSetCookie().find(c => c.startsWith('__Host-webc-igcb-'))!.split(';')[0]!;

    const completeMissing = await call(`/api/organizations/${org}/instagram/publishing/callback`, {
      subject: 'user_owner',
      method: 'POST',
      body: { state: pubState },
      cookie: pubProofCookie + '; ' + pubResultCookieMissing
    });
    assert.equal(completeMissing.status, 403);
    const missingJson = await completeMissing.json() as { error: string };
    assert.match(missingJson.error, /Required Instagram publishing permissions were not granted/);

    // Check capability: records missing_permission
    const capMissing = (await (await call(`/api/organizations/${org}/instagram/connections/${connectionId}/capability`, {
      subject: 'user_owner'
    })).json() as any).capability;
    assert.equal(capMissing.canPublish, false);
    assert.equal(capMissing.state, 'missing_permission');

    // Basic connection is still active and intact!
    const basicStillActive = await call(`/api/organizations/${org}/instagram/connections/${connectionId}/status`, {
      subject: 'user_owner'
    });
    assert.equal(basicStillActive.status, 200);

    // 5. Test: Account mismatch rejection
    // Restart upgrade
    const startUpgrade2 = await call(`/api/organizations/${org}/instagram/connections/${connectionId}/upgrade`, {
      subject: 'user_owner',
      method: 'POST',
      body: { consent: 'publishing-v1' }
    });
    assert.equal(startUpgrade2.status, 201);
    const pubState2 = new URL((await startUpgrade2.json() as any).authorizationUrl).searchParams.get('state')!;
    const pubProofCookie2 = startUpgrade2.headers.getSetCookie().find(c => c.startsWith('__Host-webc-instagram-' + pubState2 + '='))!.split(';')[0]!;

    exchangePermissions = ['instagram_business_basic', 'instagram_business_content_publish'];
    exchangeUserId = '99999'; // Different user than connected 12345!

    const pubRedirectMismatch = await call(`/oauth/instagram/callback?code=pub_code_mismatch&state=${pubState2}`, {
      cookie: pubProofCookie2
    });
    const pubResultCookieMismatch = pubRedirectMismatch.headers.getSetCookie().find(c => c.startsWith('__Host-webc-igcb-'))!.split(';')[0]!;

    const completeMismatch = await call(`/api/organizations/${org}/instagram/publishing/callback`, {
      subject: 'user_owner',
      method: 'POST',
      body: { state: pubState2 },
      cookie: pubProofCookie2 + '; ' + pubResultCookieMismatch
    });
    assert.equal(completeMismatch.status, 409);
    assert.match((await completeMismatch.json() as any).error, /Instagram account does not match connected account/);

    // 6. Test: Ineligible account type (PERSONAL)
    exchangeUserId = '12345';
    profileUserId = '12345';
    profileAccountType = 'PERSONAL';

    const startUpgrade3 = await call(`/api/organizations/${org}/instagram/connections/${connectionId}/upgrade`, {
      subject: 'user_owner',
      method: 'POST',
      body: { consent: 'publishing-v1' }
    });
    const pubState3 = new URL((await startUpgrade3.json() as any).authorizationUrl).searchParams.get('state')!;
    const pubProofCookie3 = startUpgrade3.headers.getSetCookie().find(c => c.startsWith('__Host-webc-instagram-' + pubState3 + '='))!.split(';')[0]!;

    const pubRedirectPersonal = await call(`/oauth/instagram/callback?code=pub_code_personal&state=${pubState3}`, {
      cookie: pubProofCookie3
    });
    const pubResultCookiePersonal = pubRedirectPersonal.headers.getSetCookie().find(c => c.startsWith('__Host-webc-igcb-'))!.split(';')[0]!;

    const completePersonal = await call(`/api/organizations/${org}/instagram/publishing/callback`, {
      subject: 'user_owner',
      method: 'POST',
      body: { state: pubState3 },
      cookie: pubProofCookie3 + '; ' + pubResultCookiePersonal
    });
    assert.equal(completePersonal.status, 400);
    assert.match((await completePersonal.json() as any).error, /Business or Creator account/);

    // 7. Test: Successful Publishing Upgrade
    profileAccountType = 'BUSINESS';
    const startUpgrade4 = await call(`/api/organizations/${org}/instagram/connections/${connectionId}/upgrade`, {
      subject: 'user_owner',
      method: 'POST',
      body: { consent: 'publishing-v1' }
    });
    const pubState4 = new URL((await startUpgrade4.json() as any).authorizationUrl).searchParams.get('state')!;
    const pubProofCookie4 = startUpgrade4.headers.getSetCookie().find(c => c.startsWith('__Host-webc-instagram-' + pubState4 + '='))!.split(';')[0]!;

    const pubRedirectSuccess = await call(`/oauth/instagram/callback?code=pub_code_success&state=${pubState4}`, {
      cookie: pubProofCookie4
    });
    const pubResultCookieSuccess = pubRedirectSuccess.headers.getSetCookie().find(c => c.startsWith('__Host-webc-igcb-'))!.split(';')[0]!;

    const completeSuccess = await call(`/api/organizations/${org}/instagram/publishing/callback`, {
      subject: 'user_owner',
      method: 'POST',
      body: { state: pubState4 },
      cookie: pubProofCookie4 + '; ' + pubResultCookieSuccess
    });
    assert.equal(completeSuccess.status, 201);
    const successJson = await completeSuccess.json() as any;
    assert.equal(successJson.grant.connectionId, connectionId);
    assert.equal(successJson.grant.status, 'verified');
    assert.equal(successJson.grant.accountType, 'BUSINESS');

    // 8. Test: Capability API now returns canPublish: true
    const capVerifiedRes = await call(`/api/organizations/${org}/instagram/connections/${connectionId}/capability`, {
      subject: 'user_owner'
    });
    assert.equal(capVerifiedRes.status, 200);
    const capVerified = (await capVerifiedRes.json() as any).capability;
    assert.equal(capVerified.canPublish, true);
    assert.equal(capVerified.state, 'verified');
    assert.equal(capVerified.accountType, 'BUSINESS');
    assert.equal(capVerified.publishingAccountId, '12345');
    assert.equal(capVerified.expired, false);
    assert.equal(capVerified.reasons.length, 0);
    // Crucial: assert ZERO tokens or secrets in response
    assert.equal((capVerified as any).accessToken, undefined);
    assert.equal((capVerified as any).ciphertext, undefined);

    // 9. Test: Disconnect invalidates and purges both basic connection and publishing grant
    const disconnectRes = await call(`/api/organizations/${org}/instagram/connections/${connectionId}`, {
      subject: 'user_owner',
      method: 'DELETE'
    });
    assert.equal(disconnectRes.status, 200);

    // DB verification: zero remaining records in credentials or publishing grants
    const credRow = await db.prepare('SELECT * FROM instagram_credentials WHERE id=?').bind(connectionId).first();
    assert.equal(credRow, null);
    const grantRow = await db.prepare('SELECT * FROM instagram_publishing_grants WHERE connection_id=?').bind(connectionId).first();
    assert.equal(grantRow, null);

    // Capability now returns 404 since connection no longer exists
    const capAfterDisconnect = await call(`/api/organizations/${org}/instagram/connections/${connectionId}/capability`, {
      subject: 'user_owner'
    });
    assert.equal(capAfterDisconnect.status, 404);
  } finally {
    globalThis.fetch = originalFetch;
    await mf.dispose();
  }
});

test('H028-B1: Generation mismatch, user cancellation, replay defense and provider deauthorization', async () => {
  const mf = new Miniflare(convertV4MiniflareOptions({
    script: 'export default {}',
    modules: true,
    d1Databases: { DB: 'pub-test-2-' + crypto.randomUUID() }
  }));

  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));

    if (url.href === 'https://api.instagram.com/oauth/access_token') {
      return Response.json({
        data: [{
          access_token: providerToken,
          user_id: '12345',
          permissions: 'instagram_business_basic,instagram_business_content_publish'
        }]
      });
    }
    if (url.origin + url.pathname === 'https://graph.instagram.com/access_token') {
      return Response.json({ access_token: publishingLongLivedToken, token_type: 'bearer', expires_in: 5183944 });
    }
    if (url.origin + url.pathname === 'https://graph.instagram.com/v25.0/me' &&
      url.searchParams.get('fields') === 'user_id,username') {
      return Response.json({ user_id: '12345', username: 'test.studio' });
    }
    if (url.origin + url.pathname === 'https://graph.instagram.com/v25.0/me' &&
      url.searchParams.get('fields') === 'id,user_id,username,account_type') {
      return Response.json({ id: '12345', user_id: '12345', username: 'test.studio', account_type: 'BUSINESS' });
    }
    throw new Error('Unexpected egress to ' + url.href);
  }) as typeof fetch;

  try {
    const db = await mf.getD1Database('DB');
    for (const file of (await readdir('migrations')).filter(f => f.endsWith('.sql')).sort()) {
      const sql = await readFile('migrations/' + file, 'utf8');
      for (const statement of sql.match(/\s*CREATE TRIGGER[\s\S]*?\nEND;|(?!\s*CREATE TRIGGER)[^;]+;/g) ?? []) {
        await db.prepare(statement).run();
      }
    }

    const id = (subject: string) => ({ subject, tokenId: 'jti_' + subject });
    await new Store(db, id('user_owner')).registerSelf();
    const ownerStore = new Store(db, id('user_owner'));
    const org = (await ownerStore.createOrganization('Publishing Studio 2')).id;

    const keys = generateKeyPairSync('rsa', {
      modulusLength: 2048,
      publicKeyEncoding: { type: 'spki', format: 'pem' },
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' }
    });
    const env = {
      APP_ENV: 'local',
      CLERK_JWT_KEY: keys.publicKey,
      CLERK_ISSUER: 'https://webc-test.clerk.accounts.dev',
      CLERK_AUDIENCE: appOrigin,
      DB: db,
      ...enabledEnv()
    };
    const token = (subject: string) => signed(subject, keys.privateKey);

    const call = async (path: string, init: {
      subject?: string;
      method?: string;
      body?: unknown;
      cookie?: string;
    } = {}) => {
      const headers = new Headers();
      if (init.subject) headers.set('authorization', 'Bearer ' + token(init.subject));
      const hasBody = init.body !== undefined || (init.method && init.method !== 'GET');
      if (hasBody) headers.set('content-type', 'application/json');
      if (init.cookie) headers.set('cookie', init.cookie);
      return await worker.fetch(new Request(appOrigin + path, {
        method: init.method ?? 'GET',
        headers,
        ...(hasBody ? { body: JSON.stringify(init.body ?? {}) } : {})
      }), env);
    };

    // Connect basic connection
    const startBasic2 = await call(`/api/organizations/${org}/instagram/start`, {
      subject: 'user_owner',
      method: 'POST',
      body: { consent: 'profile-v1' }
    });
    const basicState2 = new URL((await startBasic2.json() as any).authorizationUrl).searchParams.get('state')!;
    const basicProofCookie2 = startBasic2.headers.getSetCookie().find(c => c.startsWith('__Host-webc-instagram-' + basicState2 + '='))!.split(';')[0]!;
    const basicRedirect2 = await call(`/oauth/instagram/callback?code=basic_code2&state=${basicState2}`, {
      cookie: basicProofCookie2
    });
    const basicResultCookie2 = basicRedirect2.headers.getSetCookie().find(c => c.startsWith('__Host-webc-igcb-'))!.split(';')[0]!;
    const completeBasic2 = await call(`/api/organizations/${org}/instagram/callback`, {
      subject: 'user_owner',
      method: 'POST',
      body: { state: basicState2 },
      cookie: basicProofCookie2 + '; ' + basicResultCookie2
    });
    const connectionId2 = ((await completeBasic2.json() as any).connection).id;

    // 10. Stale connection generation rejection
    const startUpgradeStale = await call(`/api/organizations/${org}/instagram/connections/${connectionId2}/upgrade`, {
      subject: 'user_owner',
      method: 'POST',
      body: { consent: 'publishing-v1' }
    });
    const pubStateStale = new URL((await startUpgradeStale.json() as any).authorizationUrl).searchParams.get('state')!;
    const pubProofCookieStale = startUpgradeStale.headers.getSetCookie().find(c => c.startsWith('__Host-webc-instagram-' + pubStateStale + '='))!.split(';')[0]!;

    // A real generation change rejects old consent; token refresh is covered separately and must succeed.
    await db.prepare('UPDATE instagram_credentials SET connection_generation=connection_generation+1 WHERE id=?').bind(connectionId2).run();

    const pubRedirectStale = await call(`/oauth/instagram/callback?code=pub_code_stale&state=${pubStateStale}`, {
      cookie: pubProofCookieStale
    });
    const pubResultCookieStale = pubRedirectStale.headers.getSetCookie().find(c => c.startsWith('__Host-webc-igcb-'))!.split(';')[0]!;

    const completeStale = await call(`/api/organizations/${org}/instagram/publishing/callback`, {
      subject: 'user_owner',
      method: 'POST',
      body: { state: pubStateStale },
      cookie: pubProofCookieStale + '; ' + pubResultCookieStale
    });
    assert.equal(completeStale.status, 409);

    // 11. User denial (denied: true) fails closed with 400
    const startUpgradeDenied = await call(`/api/organizations/${org}/instagram/connections/${connectionId2}/upgrade`, {
      subject: 'user_owner',
      method: 'POST',
      body: { consent: 'publishing-v1' }
    });
    const pubStateDenied = new URL((await startUpgradeDenied.json() as any).authorizationUrl).searchParams.get('state')!;
    const pubProofCookieDenied = startUpgradeDenied.headers.getSetCookie().find(c => c.startsWith('__Host-webc-instagram-' + pubStateDenied + '='))!.split(';')[0]!;

    const pubRedirectDenied = await call(`/oauth/instagram/callback?error=access_denied&state=${pubStateDenied}`, {
      cookie: pubProofCookieDenied
    });
    const pubResultCookieDenied = pubRedirectDenied.headers.getSetCookie().find(c => c.startsWith('__Host-webc-igcb-'))!.split(';')[0]!;

    const completeDenied = await call(`/api/organizations/${org}/instagram/publishing/callback`, {
      subject: 'user_owner',
      method: 'POST',
      body: { state: pubStateDenied },
      cookie: pubProofCookieDenied + '; ' + pubResultCookieDenied
    });
    assert.equal(completeDenied.status, 400);

    // 12. State replay fails closed with 400
    const completeReplay = await call(`/api/organizations/${org}/instagram/publishing/callback`, {
      subject: 'user_owner',
      method: 'POST',
      body: { state: pubStateDenied },
      cookie: pubProofCookieDenied + '; ' + pubResultCookieDenied
    });
    assert.equal(completeReplay.status, 400);

    // 13. Wrong browser proof fails closed with 400
    const otherProofCookie = createInstagramBrowserProof(pubStateDenied).setCookie.split(';')[0]!;
    const completeWrongCookie = await call(`/api/organizations/${org}/instagram/publishing/callback`, {
      subject: 'user_owner',
      method: 'POST',
      body: { state: pubStateDenied },
      cookie: otherProofCookie + '; ' + pubResultCookieDenied
    });
    assert.equal(completeWrongCookie.status, 400);

    // 14. Provider deauthorize purges publishing grant
    const startUpgradeClean = await call(`/api/organizations/${org}/instagram/connections/${connectionId2}/upgrade`, {
      subject: 'user_owner',
      method: 'POST',
      body: { consent: 'publishing-v1' }
    });
    const pubStateClean = new URL((await startUpgradeClean.json() as any).authorizationUrl).searchParams.get('state')!;
    const pubProofCookieClean = startUpgradeClean.headers.getSetCookie().find(c => c.startsWith('__Host-webc-instagram-' + pubStateClean + '='))!.split(';')[0]!;

    const pubRedirectClean = await call(`/oauth/instagram/callback?code=pub_clean&state=${pubStateClean}`, {
      cookie: pubProofCookieClean
    });
    const pubResultCookieClean = pubRedirectClean.headers.getSetCookie().find(c => c.startsWith('__Host-webc-igcb-'))!.split(';')[0]!;

    const completeClean = await call(`/api/organizations/${org}/instagram/publishing/callback`, {
      subject: 'user_owner',
      method: 'POST',
      body: { state: pubStateClean },
      cookie: pubProofCookieClean + '; ' + pubResultCookieClean
    });
    assert.equal(completeClean.status, 201);

    // Verify grant exists
    const beforeDeauth = await db.prepare('SELECT * FROM instagram_publishing_grants WHERE connection_id=?').bind(connectionId2).first();
    assert.ok(beforeDeauth);

    // Run provider deauthorize
    const providerStore = new InstagramProviderStore(db);
    const userHash = await hashInstagramUserId('12345');
    const deauthReqHash = 'd'.repeat(64);
    await providerStore.deauthorize(userHash, Date.now(), deauthReqHash, Date.now());

    // Verify both credential and publishing grant are deleted
    const credAfterDeauth = await db.prepare('SELECT * FROM instagram_credentials WHERE id=?').bind(connectionId2).first();
    assert.equal(credAfterDeauth, null);
    const grantAfterDeauth = await db.prepare('SELECT * FROM instagram_publishing_grants WHERE connection_id=?').bind(connectionId2).first();
    assert.equal(grantAfterDeauth, null);

  } finally {
    globalThis.fetch = originalFetch;
    await mf.dispose();
  }
});
