import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
const mode = process.argv[2];
if (!['dev', 'build'].includes(mode)) throw new Error('Only local dev and build are supported');
const args = mode === 'dev'
  ? ['dev', '--local', '--ip', '127.0.0.1', '--port', '8788']
  : ['deploy', '--dry-run', '--outdir', '../../dist/worker'];
const result = spawnSync(process.execPath, [
  'node_modules/wrangler/bin/wrangler.js', ...args,
  '--config', 'apps/mcp-server/wrangler.json'
], { stdio: 'inherit', env: { ...process.env, WRANGLER_SEND_METRICS: 'false',
  WRANGLER_LOG_PATH: resolve('.wrangler/logs'),
  XDG_CONFIG_HOME: resolve('.wrangler/config'), CI: 'true' } });
if (result.error) throw result.error;
process.exit(result.status ?? 1);
