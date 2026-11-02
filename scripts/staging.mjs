// Build only. No upload, DNS, secrets, provider traffic or remote D1 operation exists in this script.
import assert from 'node:assert/strict';
import { readFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { build } from 'vite';
import { stagingWebDirectory, validateOwnerPublishableKey, validateStagingMediaUploads } from './staging-build-config.ts';

const args = process.argv.slice(2);
assert.ok(args.length === 0 || (args.length === 2 && args[0] === '--owner-config'), 'Only --owner-config <path> is supported');
const configPath = args[1] ?? 'infra/cloudflare/wrangler.staging.json';
if (args.length) assert.equal(resolve(configPath), resolve('infra/cloudflare/wrangler.staging.owner.json'));
const config = JSON.parse((await readFile(configPath, 'utf8')).replace(/^\uFEFF/, ''));
// Reject secret fields before Wrangler can print binding values, including in the ignored owner copy.
const publicVars = new Set(['APP_ENV', 'APP_ORIGIN', 'CLERK_AUDIENCE', 'CLERK_ISSUER',
  'STAGING_ALLOWED_USER_IDS', 'INSTAGRAM_OAUTH_ENABLED', 'INSTAGRAM_CALLBACKS_ENABLED',
  'INSTAGRAM_CALLBACK_ID_MODE', 'INSTAGRAM_REDIRECT_URI', 'INSTAGRAM_CREDENTIAL_KEY_ID', 'INSTAGRAM_APP_ID',
  'MEDIA_STORAGE_MODE', 'MEDIA_UPLOADS_ENABLED', 'INSTAGRAM_MEDIA_EGRESS_ENABLED', 'INSTAGRAM_PUBLISHING_ENABLED',
  'MEDIA_EGRESS_TTL_SECONDS', 'MEDIA_EGRESS_ACTIVE_KID', 'TRUSTED_MEDIA_PROCESSING_ENABLED',
  'PROCESSOR_AUTHORITY_ORIGIN','PROCESSOR_PROVIDER_AUDIENCE','PROCESSOR_SERVICE_ACCOUNT',
  'PROCESSOR_SERVICE_ACCOUNT_SUBJECT','PROCESSOR_SERVICE_ORIGIN','PROCESSOR_ISSUER_URI',
  'PROCESSOR_ISSUER_SUBJECT','PROCESSOR_GRANT_KEY_ID','PROCESSOR_GRANT_KEY_NOT_AFTER','PROCESSOR_VERSION']);
assert.ok(config.vars.TRUSTED_MEDIA_PROCESSING_ENABLED===undefined||config.vars.TRUSTED_MEDIA_PROCESSING_ENABLED==='false',
  'Staging preparation requires trusted processing disabled');
assert.ok(Object.keys(config.vars ?? {}).every(name => publicVars.has(name)),
  'Only the documented public staging variables are permitted; use the approved secret store for secrets');
assert.equal(config.name, 'webc-agent-staging');
assert.equal(config.vars.APP_ENV, 'staging');
assert.equal(config.workers_dev, false);
assert.equal(config.preview_urls, false);
assert.equal(config.assets.run_worker_first, true);
assert.equal(config.observability.enabled, false);
assert.equal(config.d1_databases.length, 1);
assert.equal(config.d1_databases[0].database_name, 'webc-agent-staging');
if (args.length === 0) {
  assert.equal(
    config.vars.INSTAGRAM_OAUTH_ENABLED,
    'false',
    'Synthetic staging must keep OAuth disabled'
  );
} else {
  assert.equal(
    config.vars.INSTAGRAM_OAUTH_ENABLED,
    'true',
    'Owner staging must preserve approved Instagram OAuth'
  );
}
assert.equal(config.vars.INSTAGRAM_CALLBACKS_ENABLED, 'false');
assert.notEqual(config.vars.INSTAGRAM_MEDIA_EGRESS_ENABLED, 'true', 'Media delivery requires separate review and activation');
assert.notEqual(config.vars.INSTAGRAM_PUBLISHING_ENABLED, 'true', 'Real publishing remains unavailable');
if (config.vars.MEDIA_EGRESS_TTL_SECONDS !== undefined) {
  assert.match(config.vars.MEDIA_EGRESS_TTL_SECONDS, /^\d{3,4}$/);
  assert.ok(Number(config.vars.MEDIA_EGRESS_TTL_SECONDS) >= 300 && Number(config.vars.MEDIA_EGRESS_TTL_SECONDS) <= 3600);
}
assert.equal(config.vars.INSTAGRAM_CALLBACK_ID_MODE, 'observe');
validateStagingMediaUploads(config, Boolean(args.length));
if (config.vars.MEDIA_STORAGE_MODE !== undefined)
  assert.ok(['disabled','memory','r2'].includes(config.vars.MEDIA_STORAGE_MODE));
if (config.r2_buckets !== undefined) assert.deepEqual(config.r2_buckets,
  [{ binding: 'MEDIA_BUCKET', bucket_name: 'webc-agent-staging-media' }], 'Only the documented private staging media binding is permitted');
const origin = new URL(config.vars.APP_ORIGIN).origin;
assert.equal(origin, config.vars.APP_ORIGIN);
assert.ok(origin.startsWith('https://'));
assert.equal(config.vars.CLERK_AUDIENCE, origin);
assert.equal(config.vars.INSTAGRAM_REDIRECT_URI, origin + '/oauth/instagram/callback');
// Use an isolated env directory and explicit public compile-time values. No apps/web/.env is loaded.
const envDir = resolve('work/staging/empty-env');
await mkdir(envDir, { recursive: true });
const publishableKey = args.length ? validateOwnerPublishableKey(process.env.STAGING_CLERK_PUBLISHABLE_KEY, config.vars.CLERK_ISSUER) :
  'pk_test_' + Buffer.from('webc-staging-synthetic.clerk.accounts.dev$').toString('base64');
assert.ok(publishableKey?.startsWith('pk_test_'), 'A Clerk development publishable key is required');
await build({ configFile: false, root: resolve('apps/web'), envDir,
  define: {
    'import.meta.env.VITE_API_URL': JSON.stringify(origin),
    'import.meta.env.VITE_CLERK_PUBLISHABLE_KEY': JSON.stringify(publishableKey)
  }, build: { outDir: resolve(stagingWebDirectory(Boolean(args.length))), emptyOutDir: true, sourcemap: false } });
const env = Object.fromEntries(['PATH', 'SystemRoot', 'TEMP', 'TMP', 'USERPROFILE', 'LOCALAPPDATA', 'APPDATA', 'ComSpec']
  .filter(name => process.env[name]).map(name => [name, process.env[name]]));
const result = spawnSync(process.execPath, ['node_modules/wrangler/bin/wrangler.js', 'deploy', '--dry-run',
  '--config', configPath, '--assets', stagingWebDirectory(Boolean(args.length)), '--outdir', 'work/staging/worker'], { stdio: 'inherit',
  env: { ...env, CI: 'true', WRANGLER_SEND_METRICS: 'false',
    WRANGLER_LOG_PATH: resolve('.wrangler/logs'), XDG_CONFIG_HOME: resolve('.wrangler/config') } });
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
