import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
if (process.argv.length !== 2) throw new Error('This command accepts no arguments and only touches isolated local D1');
const env = Object.fromEntries(['PATH', 'SystemRoot', 'TEMP', 'TMP', 'USERPROFILE', 'LOCALAPPDATA', 'APPDATA', 'ComSpec']
  .filter(name => process.env[name]).map(name => [name, process.env[name]]));
for (const action of ['apply', 'list']) {
  const result = spawnSync(process.execPath, ['node_modules/wrangler/bin/wrangler.js', 'd1', 'migrations', action,
    'webc-agent-staging', '--local', '--persist-to', 'work/staging/d1', '--config', 'infra/cloudflare/wrangler.staging.json'],
  { stdio: 'inherit', env: { ...env, CI: 'true', WRANGLER_SEND_METRICS: 'false',
    WRANGLER_LOG_PATH: resolve('.wrangler/logs'), XDG_CONFIG_HOME: resolve('.wrangler/config') } });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}
