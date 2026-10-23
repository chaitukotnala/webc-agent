-- Local simulation only. No credential or provider publishing capability.
CREATE TABLE m3_mock_approvals (
  organization_id TEXT NOT NULL,
  id TEXT NOT NULL,
  draft_id TEXT NOT NULL,
  draft_version INTEGER NOT NULL,
  actor_id TEXT NOT NULL,
  digest TEXT NOT NULL,
  due_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  consumed INTEGER NOT NULL DEFAULT 0 CHECK(consumed IN (0,1)),
  PRIMARY KEY(organization_id,id),
  FOREIGN KEY(organization_id,actor_id) REFERENCES organization_memberships(organization_id,user_id)
);
CREATE TABLE m3_mock_jobs (
  organization_id TEXT NOT NULL,
  id TEXT NOT NULL,
  approval_id TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  state TEXT NOT NULL CHECK(state IN ('scheduled','simulated','canceled','blocked')),
  created_at INTEGER NOT NULL,
  completed_at INTEGER,
  PRIMARY KEY(organization_id,id),
  UNIQUE(organization_id,idempotency_key),
  UNIQUE(organization_id,approval_id),
  FOREIGN KEY(organization_id,approval_id) REFERENCES m3_mock_approvals(organization_id,id)
);
CREATE TABLE m3_mock_audit (
  organization_id TEXT NOT NULL,
  id TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  resource_id TEXT NOT NULL,
  action TEXT NOT NULL CHECK(action IN ('approved','scheduled','simulated','canceled','blocked')),
  created_at INTEGER NOT NULL,
  PRIMARY KEY(organization_id,id),
  FOREIGN KEY(organization_id,actor_id) REFERENCES organization_memberships(organization_id,user_id)
);
CREATE INDEX m3_mock_due ON m3_mock_jobs(organization_id,state,created_at);
