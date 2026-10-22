CREATE TABLE instagram_oauth_transactions (
  organization_id TEXT NOT NULL,
  state_hash TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  provider TEXT NOT NULL CHECK(provider='instagram'),
  redirect_uri TEXT NOT NULL,
  connection_id TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  consumed INTEGER NOT NULL DEFAULT 0 CHECK(consumed IN (0,1)),
  consent TEXT NOT NULL CHECK(consent='profile-v1'),
  PRIMARY KEY(organization_id,state_hash),
  FOREIGN KEY(organization_id,actor_id) REFERENCES organization_memberships(organization_id,user_id)
);
CREATE TABLE instagram_credentials (
  organization_id TEXT NOT NULL,
  id TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  ciphertext TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  scope TEXT NOT NULL CHECK(scope='instagram_business_basic'),
  consent TEXT NOT NULL CHECK(consent='profile-v1'),
  PRIMARY KEY(organization_id,id),
  FOREIGN KEY(organization_id,actor_id) REFERENCES organization_memberships(organization_id,user_id)
);
CREATE TABLE instagram_budgets (
  organization_id TEXT NOT NULL REFERENCES organizations(id),
  window_start INTEGER NOT NULL,
  calls INTEGER NOT NULL CHECK(calls BETWEEN 1 AND 20),
  PRIMARY KEY(organization_id,window_start)
);
CREATE TABLE instagram_audit_events (
  organization_id TEXT NOT NULL,
  id TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  action TEXT NOT NULL CHECK(action IN ('oauth.started','oauth.consumed','credential.saved','profile.requested','connection.disconnected')),
  resource_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY(organization_id,id),
  FOREIGN KEY(organization_id,actor_id) REFERENCES organization_memberships(organization_id,user_id)
);
