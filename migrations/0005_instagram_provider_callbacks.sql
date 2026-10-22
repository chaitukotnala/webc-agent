ALTER TABLE instagram_credentials ADD COLUMN provider_user_hash TEXT CHECK(provider_user_hash IS NULL OR length(provider_user_hash)=64);
ALTER TABLE instagram_credentials ADD COLUMN connected_at INTEGER;
CREATE INDEX instagram_credentials_provider_user ON instagram_credentials(provider_user_hash);
CREATE TABLE instagram_deletion_requests (
  confirmation_code TEXT PRIMARY KEY CHECK(length(confirmation_code)=32),
  request_hash TEXT NOT NULL UNIQUE CHECK(length(request_hash)=64),
  status TEXT NOT NULL CHECK(status='completed'),
  created_at INTEGER NOT NULL
);
CREATE TABLE instagram_deauthorize_requests (
  request_hash TEXT PRIMARY KEY CHECK(length(request_hash)=64),
  claim TEXT NOT NULL CHECK(length(claim)=32),
  created_at INTEGER NOT NULL
);
CREATE TABLE instagram_audit_events_v3 (
  organization_id TEXT NOT NULL,
  id TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  action TEXT NOT NULL CHECK(action IN ('oauth.started','oauth.consumed','credential.saved','profile.requested',
    'connection.disconnected','credential.refreshed','credential.refresh_failed',
    'provider.deauthorized','provider.data_deleted')),
  resource_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY(organization_id,id),
  FOREIGN KEY(organization_id,actor_id) REFERENCES organization_memberships(organization_id,user_id)
);
INSERT INTO instagram_audit_events_v3(organization_id,id,actor_id,action,resource_id,created_at)
  SELECT organization_id,id,actor_id,action,resource_id,created_at FROM instagram_audit_events;
DROP TABLE instagram_audit_events;
ALTER TABLE instagram_audit_events_v3 RENAME TO instagram_audit_events;
