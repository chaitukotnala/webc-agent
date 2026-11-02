import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
const json = path => JSON.parse(readFileSync(path, 'utf8'));
const root = json('package.json');
assert.equal(root.private, true);
assert.equal(root.license, 'UNLICENSED');
for (const group of ['apps', 'packages']) {
  for (const dir of readdirSync(group, { withFileTypes: true }).filter(x => x.isDirectory())) {
    const path = group + '/' + dir.name + '/package.json';
    try { assert.equal(json(path).private, true, path); }
    catch (e) { if (e.code !== 'ENOENT') throw e; }
  }
}
const config = json('apps/mcp-server/wrangler.json');
assert.equal(config.workers_dev, false);
assert.equal(config.preview_urls, false);
assert.equal(config.dev.ip, '127.0.0.1');
assert.equal(config.vars.APP_ENV, 'local');
for (const key of ['account_id', 'routes', 'route', 'env', 'services',
  'kv_namespaces', 'r2_buckets', 'durable_objects', 'queues', 'worker_loaders']) {
  assert.equal(config[key], undefined, 'Unexpected cloud binding: ' + key);
}
assert.deepEqual(config.d1_databases, [{
  binding: 'DB',
  database_name: 'webc-agent-local',
  database_id: '00000000-0000-0000-0000-000000000001',
  migrations_dir: '../../migrations'
}], 'Only the local placeholder D1 binding is allowed');
assert.equal(readFileSync('AGENTS.md', 'utf8'), readFileSync('.github/copilot-instructions.md', 'utf8'),
  'Keep shared agent instructions identical');
for (const name of ['CURRENT_STATE.md', 'TASK_TRACKER.md', 'DECISIONS.md']) {
  assert.ok(readFileSync('docs/agent-handoff/' + name, 'utf8').trim().length > 0,
    'Shared handoff document must not be empty: ' + name);
}
for (const forbidden of ['deploy', 'publish', 'push']) assert.equal(root.scripts[forbidden], undefined);
console.log('Private packages, local configuration, and instruction parity verified.');
const staging = json('infra/cloudflare/wrangler.staging.json');
assert.equal(staging.name, 'webc-agent-staging');
assert.equal(staging.workers_dev, false);
assert.equal(staging.preview_urls, false);
assert.equal(staging.observability.enabled, false);
assert.equal(staging.assets.run_worker_first, true);
assert.equal(staging.vars.APP_ENV, 'staging');
assert.equal(staging.vars.INSTAGRAM_OAUTH_ENABLED, 'false');
assert.equal(staging.vars.INSTAGRAM_CALLBACKS_ENABLED, 'false');
assert.equal(staging.vars.INSTAGRAM_MEDIA_EGRESS_ENABLED, 'false');
assert.equal(staging.vars.INSTAGRAM_PUBLISHING_ENABLED, 'false');
assert.equal(staging.vars.INSTAGRAM_CALLBACK_ID_MODE, 'observe');
assert.equal(staging.vars.APP_ORIGIN, 'https://webc-staging.example.invalid');
assert.equal(staging.account_id, undefined);
assert.equal(staging.routes, undefined);
assert.equal(staging.route, undefined);
assert.deepEqual(staging.d1_databases, [{ binding: 'DB', database_name: 'webc-agent-staging',
  database_id: '00000000-0000-0000-0000-000000000006', migrations_dir: '../../migrations' }]);
for (const name of ['INSTAGRAM_APP_SECRET', 'INSTAGRAM_CALLBACK_APP_SECRET', 'INSTAGRAM_CREDENTIAL_KEY', 'MEDIA_EGRESS_KEYS', 'CLERK_JWT_KEY', 'ALLOW_TEST_IDENTITY'])
  assert.ok(!Object.hasOwn(staging.vars, name), 'No secrets/test principal in staging template: ' + name);
console.log('Inert staging template and separate placeholder D1 verified.');

assert.equal(staging.vars.TRUSTED_MEDIA_PROCESSING_ENABLED, 'false');
for (const name of ['PROCESSOR_GRANT_KEY','PROCESSOR_CHANNEL_KEY']) assert.equal(staging.vars[name],undefined);

// Negative probes are operator/test-only capabilities, never application code or routes.
function checkNoCanaryImport(path) {
 for (const entry of readdirSync(path, {withFileTypes:true})) {
  if (['node_modules','dist','.wrangler'].includes(entry.name)) continue;
  const file=path+'/'+entry.name;
  if (entry.isDirectory()) checkNoCanaryImport(file);
  else if (/\.[cm]?[jt]sx?$/.test(entry.name)) assert.ok(!readFileSync(file,'utf8').includes('processor-canary'), 'Canary probe imported into application: '+file);
 }
}
checkNoCanaryImport('apps');checkNoCanaryImport('packages');
assert.equal(staging.vars.PROCESSOR_AUTHORITY_ORIGIN,'https://processor-authority.webc-staging.aiwebc.in');
assert.equal(json('infra/processor/gateway-config.example.json').diagnosticsEnabled,false);

const decoder=json('infra/processor/decoder-config.example.json');
assert.equal(decoder.enabled,false);assert.equal(decoder.isolationAccepted,false);assert.deepEqual(decoder.publicKeys.keys,[]);
const gateway=json('infra/processor/gateway-config.example.json');
assert.equal(gateway.enabled,false);assert.equal(gateway.decoder.enabled,false);assert.equal(gateway.decoder.isolationAccepted,false);
assert.equal(json('infra/processor/decoder-egress-policy.example.json').disabled,true);
const decoderTemplate=readFileSync('infra/processor/cloud-run.decoder.example.yaml','utf8');
assert.ok(!/secretName:|allUsers|allAuthenticatedUsers/.test(decoderTemplate));
assert.ok(decoderTemplate.includes('run.googleapis.com/ingress: internal'));
const publicConfig=decoderTemplate.match(/^\s+value: >-\s*\r?\n\s+(\{[^\r\n]+\})\s*$/m);
assert.ok(publicConfig,'Decoder template must provide an explicit public runtime config');
assert.deepEqual(JSON.parse(publicConfig[1]),decoder);
