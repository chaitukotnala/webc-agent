import assert from 'node:assert/strict';

export function stagingWebDirectory(owner: boolean): string {
  return owner ? 'work/staging/web' : 'work/staging/synthetic-web';
}

export function validateOwnerPublishableKey(key: string | undefined, issuer: string): string {
  assert.ok(key && /^pk_test_[A-Za-z0-9+/]+={0,2}$/.test(key), 'A Clerk development publishable key is required');
  const decoded = Buffer.from(key.slice(8), 'base64').toString('utf8');
  const url = new URL(issuer);
  assert.equal(url.protocol, 'https:');
  assert.ok(!/synthetic|example|placeholder/i.test(url.hostname), 'Owner Clerk issuer must identify a real development instance');
  assert.equal(decoded, url.hostname + '$', 'Clerk publishable key must match the owner-config issuer');
  return key;
}
