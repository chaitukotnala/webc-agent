-- M3-01 Media Foundation
CREATE TABLE media_assets (
  organization_id TEXT NOT NULL,
  id TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  filename TEXT NOT NULL,
  mime_type TEXT NOT NULL CHECK(mime_type IN ('image/jpeg')),
  byte_size INTEGER NOT NULL CHECK(byte_size > 0 AND byte_size <= 8388608),
  width INTEGER NOT NULL CHECK(width >= 320 AND width <= 1440),
  height INTEGER NOT NULL CHECK(height >= 160 AND height <= 1800),
  aspect_ratio REAL NOT NULL CHECK(aspect_ratio >= 0.79 AND aspect_ratio <= 1.92),
  sha256_hash TEXT NOT NULL,
  storage_key TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('quarantined','ready','deleted')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER,
  PRIMARY KEY(organization_id, id),
  FOREIGN KEY(organization_id, actor_id) REFERENCES organization_memberships(organization_id, user_id)
);

CREATE TABLE media_upload_intents (
  organization_id TEXT NOT NULL,
  id TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  max_bytes INTEGER NOT NULL CHECK(max_bytes > 0 AND max_bytes <= 8388608),
  expected_mime TEXT NOT NULL CHECK(expected_mime IN ('image/jpeg')),
  expires_at INTEGER NOT NULL,
  consumed INTEGER NOT NULL DEFAULT 0 CHECK(consumed IN (0,1)),
  created_at INTEGER NOT NULL,
  PRIMARY KEY(organization_id, id),
  FOREIGN KEY(organization_id, actor_id) REFERENCES organization_memberships(organization_id, user_id)
);

CREATE TABLE media_references (
  organization_id TEXT NOT NULL,
  asset_id TEXT NOT NULL,
  reference_type TEXT NOT NULL CHECK(reference_type IN ('draft','job','approval')),
  reference_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY(organization_id, asset_id, reference_type, reference_id),
  FOREIGN KEY(organization_id, asset_id) REFERENCES media_assets(organization_id, id) ON DELETE CASCADE
);

CREATE TABLE media_audit_events (
  organization_id TEXT NOT NULL,
  id TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  action TEXT NOT NULL CHECK(action IN ('intent.created','upload.completed','asset.deleted','upload.rejected')),
  resource_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY(organization_id, id),
  FOREIGN KEY(organization_id, actor_id) REFERENCES organization_memberships(organization_id, user_id)
);

CREATE INDEX idx_media_assets_org ON media_assets(organization_id, status, created_at);
CREATE INDEX idx_media_intents_org ON media_upload_intents(organization_id, expires_at, consumed);

