import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stagingWebDirectory, validateOwnerPublishableKey } from '../scripts/staging-build-config.ts';

const key = (host: string) => 'pk_test_' + Buffer.from(host + '$').toString('base64');
test('synthetic staging preparation cannot overwrite owner assets', () => {
  assert.notEqual(stagingWebDirectory(false), stagingWebDirectory(true));
  assert.equal(stagingWebDirectory(true), 'work/staging/web');
});
test('owner assets reject missing, synthetic and mismatched Clerk keys', () => {
  const issuer = 'https://test-instance.clerk.accounts.dev';
  assert.equal(validateOwnerPublishableKey(key(new URL(issuer).hostname), issuer), key(new URL(issuer).hostname));
  assert.throws(() => validateOwnerPublishableKey(undefined, issuer));
  assert.throws(() => validateOwnerPublishableKey(key('another-instance.clerk.accounts.dev'), issuer));
  assert.throws(() => validateOwnerPublishableKey(key('webc-staging-synthetic.clerk.accounts.dev'), 'https://webc-staging-synthetic.clerk.accounts.dev'));
});
