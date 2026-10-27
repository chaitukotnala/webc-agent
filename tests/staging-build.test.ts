import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stagingWebDirectory, validateOwnerPublishableKey, validateStagingMediaUploads } from '../scripts/staging-build-config.ts';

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
test('private staging uploads are owner-only and require private R2 with egress, publishing and Cron disabled', () => {
  const owner = { vars: { MEDIA_STORAGE_MODE: 'r2', MEDIA_UPLOADS_ENABLED: 'true',
    INSTAGRAM_MEDIA_EGRESS_ENABLED: 'false', INSTAGRAM_PUBLISHING_ENABLED: 'false' },
    r2_buckets: [{ binding: 'MEDIA_BUCKET', bucket_name: 'webc-agent-staging-media' }], triggers: { crons: [] } };
  assert.equal(validateStagingMediaUploads(owner, true), true);
  assert.equal(validateStagingMediaUploads({ vars: {} }, false), false);
  assert.equal(validateStagingMediaUploads({ vars: { MEDIA_UPLOADS_ENABLED: 'false' } }, true), false);
  assert.throws(() => validateStagingMediaUploads(owner, false), /owner configuration/);
  assert.throws(() => validateStagingMediaUploads({ ...owner, vars: { ...owner.vars, MEDIA_UPLOADS_ENABLED: 'TRUE' } }, true));
  assert.throws(() => validateStagingMediaUploads({ ...owner, vars: { ...owner.vars, MEDIA_STORAGE_MODE: 'memory' } }, true));
  assert.throws(() => validateStagingMediaUploads({ ...owner, r2_buckets: [{ binding: 'MEDIA_BUCKET', bucket_name: 'aiwebc-production' }] }, true));
  assert.throws(() => validateStagingMediaUploads({ ...owner, vars: { ...owner.vars, INSTAGRAM_MEDIA_EGRESS_ENABLED: 'true' } }, true));
  const { INSTAGRAM_PUBLISHING_ENABLED: _omitted, ...withoutPublishing } = owner.vars;
  assert.throws(() => validateStagingMediaUploads({ ...owner, vars: withoutPublishing }, true));
  assert.throws(() => validateStagingMediaUploads({ ...owner, triggers: { crons: ['*/5 * * * *'] } }, true));
});
