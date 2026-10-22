# Cloudflare isolation
The only runnable configuration is ../../apps/mcp-server/wrangler.json.
It contains no account ID, routes, remote storage, service bindings or Worker Loader.
workers_dev and preview_urls are false. Development uses --local on 127.0.0.1:8788.
A bundle uses Wrangler deploy --dry-run; this does not upload a Worker.

Future staging requires a separately approved account/project and separately named Workers, storage,
queues, OAuth apps and secrets. Record resource IDs only after approval.
Do not use aiwebc.in DNS, the existing Pages project, production bindings, production database,
Resend keys, or shared preview domains. Existing Cloudflare login state grants no deployment authorization.
Disabling public URLs is not itself a deployment prevention mechanism; reviewers and access control remain required.

Before any deployment: implement verified auth, remove the local fixture path, review data isolation,
approve the exact resource manifest and diff, test rollback, then obtain deployment approval.
No CI deployment or production environment is defined here.

## Prepared M2-06 template

wrangler.staging.json is an inert, separate staging template, not an approved deployment manifest.
Its host ends in .invalid, D1 ID is synthetic, OAuth/callbacks are false, and no routes/account are set.
`npm run staging:prepare` compiles the unchanged SPA into work/staging/web and bundles the Worker with
an ASSETS binding and run_worker_first=true. `npm run staging:migrations` uses only isolated local D1.
Owner configuration goes in the ignored wrangler.staging.owner.json after reviewing
../../docs/M2_06_OWNER_SETUP.md. That guide lists all manual configuration and separate approvals.
The earlier local-only config stays unchanged; existing production resources remain out of scope.
