CREATE TABLE instagram_publishing_grants (
  organization_id TEXT NOT NULL,
  connection_id TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  state TEXT NOT NULL CHECK(state IN ('pending','verified','missing_permission','expired','revoked','identity_unverified')),
  granted_scopes TEXT NOT NULL,
  account_type TEXT NOT NULL CHECK(account_type IN ('BUSINESS','CREATOR','UNKNOWN')),
  publishing_account_id TEXT,
  app_scoped_user_id TEXT,
  connection_generation INTEGER NOT NULL DEFAULT 1,
  version INTEGER NOT NULL DEFAULT 1 CHECK(version>=1),
  ciphertext TEXT,
  expires_at INTEGER,
  issued_at INTEGER,
  verified_at INTEGER,
  provider_version TEXT NOT NULL DEFAULT 'v25.0',
  refresh_lease TEXT,
  refresh_lease_until INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY(organization_id,connection_id),
  FOREIGN KEY(organization_id,connection_id) REFERENCES instagram_credentials(organization_id,id) ON DELETE CASCADE,
  FOREIGN KEY(organization_id,actor_id) REFERENCES organization_memberships(organization_id,user_id)
);

CREATE TABLE instagram_publishing_oauth_transactions (
  organization_id TEXT NOT NULL,
  state_hash TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  connection_id TEXT NOT NULL,
  connection_generation INTEGER NOT NULL,
  redirect_uri TEXT NOT NULL,
  requested_scopes TEXT NOT NULL,
  consent TEXT NOT NULL CHECK(consent='publishing-v1'),
  purpose TEXT NOT NULL CHECK(purpose='instagram_publish_upgrade'),
  browser_nonce_hash TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  consumed INTEGER NOT NULL DEFAULT 0 CHECK(consumed IN (0,1)),
  created_at INTEGER NOT NULL,
  PRIMARY KEY(organization_id,state_hash),
  FOREIGN KEY(organization_id,connection_id) REFERENCES instagram_credentials(organization_id,id) ON DELETE CASCADE,
  FOREIGN KEY(organization_id,actor_id) REFERENCES organization_memberships(organization_id,user_id)
);

CREATE INDEX idx_instagram_publishing_grants_account ON instagram_publishing_grants(organization_id,publishing_account_id);
CREATE INDEX idx_instagram_publishing_grants_state ON instagram_publishing_grants(organization_id,state);
CREATE INDEX idx_instagram_publishing_tx_expires ON instagram_publishing_oauth_transactions(organization_id,expires_at);

CREATE TABLE instagram_audit_events_v4 (
  organization_id TEXT NOT NULL,
  id TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  action TEXT NOT NULL CHECK(action IN ('oauth.started','oauth.consumed','credential.saved','profile.requested',
    'connection.disconnected','credential.refreshed','credential.refresh_failed',
    'provider.deauthorized','provider.data_deleted',
    'publishing.upgrade_started','publishing.upgrade_consumed','publishing.grant_verified','publishing.upgrade_rejected','publishing.grant_revoked')),
  resource_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY(organization_id,id),
  FOREIGN KEY(organization_id,actor_id) REFERENCES organization_memberships(organization_id,user_id)
);
INSERT INTO instagram_audit_events_v4(organization_id,id,actor_id,action,resource_id,created_at)
  SELECT organization_id,id,actor_id,action,resource_id,created_at FROM instagram_audit_events;
DROP TABLE instagram_audit_events;
ALTER TABLE instagram_audit_events_v4 RENAME TO instagram_audit_events;

