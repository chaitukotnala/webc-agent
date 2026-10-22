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
