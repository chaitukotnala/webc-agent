ALTER TABLE instagram_credentials ADD COLUMN token_kind TEXT NOT NULL DEFAULT 'short' CHECK(token_kind IN ('short','long'));
ALTER TABLE instagram_credentials ADD COLUMN issued_at INTEGER;
ALTER TABLE instagram_credentials ADD COLUMN version INTEGER NOT NULL DEFAULT 1 CHECK(version>=1);
ALTER TABLE instagram_credentials ADD COLUMN refresh_lease TEXT;
ALTER TABLE instagram_credentials ADD COLUMN refresh_lease_until INTEGER;
CREATE TABLE instagram_audit_events_v2 (
  organization_id TEXT NOT NULL,
  id TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  action TEXT NOT NULL CHECK(action IN ('oauth.started','oauth.consumed','credential.saved','profile.requested',
    'connection.disconnected','credential.refreshed','credential.refresh_failed')),
  resource_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY(organization_id,id),
  FOREIGN KEY(organization_id,actor_id) REFERENCES organization_memberships(organization_id,user_id)
);
INSERT INTO instagram_audit_events_v2(organization_id,id,actor_id,action,resource_id,created_at)
  SELECT organization_id,id,actor_id,action,resource_id,created_at FROM instagram_audit_events;
DROP TABLE instagram_audit_events;
ALTER TABLE instagram_audit_events_v2 RENAME TO instagram_audit_events;
