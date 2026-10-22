import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSign, generateKeyPairSync } from 'node:crypto';
import { authenticate, HttpError } from '@aiwebc/identity';

const issuer = 'https://webc-test.clerk.accounts.dev';
const audience = 'http://127.0.0.1:8788';
const authorizedParty = 'http://127.0.0.1:5173';
const keys = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' }
});
const config = { CLERK_JWT_KEY: keys.publicKey, CLERK_ISSUER: issuer, CLERK_AUDIENCE: audience };

function encode(value: unknown): string {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

function token(overrides: Record<string, unknown> = {}, privateKey = keys.privateKey): string {
  const now = Math.floor(Date.now() / 1000);
  const input = `${encode({ alg: 'RS256', typ: 'JWT' })}.${encode({
    iss: issuer,
    aud: audience,
    azp: authorizedParty,
    sub: 'user_test_subject',
    jti: 'jti_test_token_id',
    iat: now,
    nbf: now - 1,
    exp: now + 60,
    sts: 'active',
    ...overrides
  })}`;
  const signer = createSign('RSA-SHA256');
  signer.update(input);
  signer.end();
  return `${input}.${signer.sign(privateKey, 'base64url')}`;
}

async function rejected(request: Request, overrides = config): Promise<void> {
  await assert.rejects(authenticate(request, overrides), error =>
    error instanceof HttpError && error.status === 401);
}

test('Clerk authentication rejects absent and malformed bearer credentials', async () => {
  await rejected(new Request('http://127.0.0.1:8788/api/organizations'));
  await rejected(new Request('http://127.0.0.1:8788/api/organizations', {
    headers: { authorization: 'Bearer malformed' }
  }));
});

test('Clerk authentication validates signature, issuer, audience, expiry, and session claims', async () => {
  const requestFor = (value: string) => new Request('http://127.0.0.1:8788/api/organizations', {
    headers: { authorization: `Bearer ${value}` }
  });
  const valid = await authenticate(requestFor(token()), config);
  assert.deepEqual(valid, { subject: 'user_test_subject', tokenId: 'jti_test_token_id' });
  // Clerk issues `iat` up to a second ahead of local clocks.
  await authenticate(requestFor(token({ iat: Math.floor(Date.now() / 1000) + 2 })), config);

  const otherKey = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' }
  });
  await rejected(requestFor(token({}, otherKey.privateKey)));
  await rejected(requestFor(token({ iss: 'https://attacker.example' })));
  await rejected(requestFor(token({ aud: 'https://wrong-resource.example' })));
  await rejected(requestFor(token({ exp: Math.floor(Date.now() / 1000) - 30 })));
  await rejected(requestFor(token({ nbf: Math.floor(Date.now() / 1000) + 30 })));
  await rejected(requestFor(token({ jti: undefined })));
  await rejected(requestFor(token({ sts: 'ended' })));
  await rejected(requestFor(token({ azp: 'https://attacker.example' })));
  await rejected(requestFor(token({ sub: 'not-a-clerk-user' })));
});

test('Clerk authentication fails closed when verifier configuration is incomplete', async () => {
  const request = new Request('http://127.0.0.1:8788/api/organizations', {
    headers: { authorization: `Bearer ${token()}` }
  });
  await assert.rejects(authenticate(request, {}), error =>
    error instanceof HttpError && error.status === 503);
});

test('extra authorized parties come only from HTTPS server config and are otherwise rejected', async () => {
  const requestFor = (value: string) => new Request('http://127.0.0.1:8788/api/organizations', {
    headers: { authorization: 'Bearer ' + value }
  });
  const https = token({ azp: 'https://webc.example.test' });
  await rejected(requestFor(https));
  assert.equal((await authenticate(requestFor(https), config, ['https://webc.example.test'])).subject, 'user_test_subject');
  await assert.rejects(authenticate(requestFor(https), config, ['https://other.example.test']), error =>
    error instanceof HttpError && error.status === 401);
  for (const party of ['http://webc.example.test', 'https://webc.example.test/', 'https://webc.example.test:8443', '*'])
    await assert.rejects(authenticate(requestFor(token()), config, [party]), error =>
      error instanceof HttpError && error.status === 503);
});
