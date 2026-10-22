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
