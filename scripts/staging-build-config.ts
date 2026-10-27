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

const STAGING_MEDIA_BUCKETS = [{ binding: 'MEDIA_BUCKET', bucket_name: 'webc-agent-staging-media' }];

/**
 * Controlled private staging uploads: owner configuration only, private R2 binding, no public media
 * delivery, no real publishing and no Cron. Returns whether uploads are enabled.
 */
export function validateStagingMediaUploads(config: {
  vars?: Record<string, string>; r2_buckets?: unknown; triggers?: { crons?: unknown };
}, owner: boolean): boolean {
  const vars = config.vars ?? {};
  const flag = vars.MEDIA_UPLOADS_ENABLED;
  assert.ok(flag === undefined || flag === 'true' || flag === 'false', 'MEDIA_UPLOADS_ENABLED must be "true" or "false"');
  if (flag !== 'true') return false;
  assert.ok(owner, 'Private staging uploads require the ignored owner configuration');
  assert.equal(vars.MEDIA_STORAGE_MODE, 'r2', 'Private staging uploads require MEDIA_STORAGE_MODE=r2');
  assert.deepEqual(config.r2_buckets, STAGING_MEDIA_BUCKETS, 'Private staging uploads require only the private staging media bucket');
  assert.equal(vars.INSTAGRAM_MEDIA_EGRESS_ENABLED, 'false', 'Private uploads require media egress explicitly disabled');
  assert.equal(vars.INSTAGRAM_PUBLISHING_ENABLED, 'false', 'Private uploads require real publishing explicitly disabled');
  assert.deepEqual(config.triggers?.crons ?? [], [], 'Private uploads require Cron Triggers disabled');
  return true;
}
