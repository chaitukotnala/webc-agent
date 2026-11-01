# F7 local implementation design

2026-11-01, F7-LOCAL-01, baseline bf651a6. Owner F7 brief authorizes local hardening; no deployment authority.

Extend F6 without changing normalization: a server-only credential broker authenticates versioned requests, checks current job/owner authorization and atomically claims a nonce in existing D1 before invoking a credential-free decoder. Nonces are global within the environment across key rotation and expire only beyond request validity. Errors/unknown commits consume attempts; no automatic retries or memory fallback. Add migration 0024; preserve 0023.

Local Linux reference boundary: disposable decoder-only container with stdin/stdout, no bind mounts, credentials, Docker socket or network, nonroot/read-only/capability-free/resource-limited. Broker stays outside container. Actual runtime tests are mandatory; no Docker/Podman currently found. Cloud Run does not inherit Docker CLI isolation flags: its metadata/network and shared-instance boundaries require a separately accepted sandbox. Cloud activation remains blocked.

Implement fixed-host STS -> IAM generateIdToken -> audience-bound Cloud Run transport using an injected external subject-token issuer. There is no native Google workload identity in this Worker. Missing approved issuer means fail closed. No static service account JSON, bearer fallback or browser route. Owner must approve issuer/trust/IAM/region/budget before provisioning; no new resources here.

Recovery adds owner diagnostics and conditional reconciliation. Release raw quota only after tombstoning plus a server-injected infrastructure quiescence authority confirms all raw/output writers stopped; lease expiry alone is insufficient. Without such authority keep quota. Existing MediaStore owns output deletion/pin checks; never delete original assets or immutable evidence. No automatic cleanup/Cron.

Verification: real local D1 cross-instance/concurrent/restart replay, key rotation, fail-closed auth/store/authorization; genuine JPEG local integration; fault recovery and migration integrity; executable container probes (blocked without runtime); focused tests then required full check/UI/Studio/smoke/diff. Rollback retains additive tables/evidence and held quota, removes inactive composition only. Independent security review remains mandatory.
