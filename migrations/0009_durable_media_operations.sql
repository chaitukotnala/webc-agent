-- H026: additive journal and reservations. Historical migrations remain unchanged.
CREATE TABLE media_object_operations (
  organization_id TEXT NOT NULL,
  id TEXT NOT NULL,
  asset_id TEXT NOT NULL,
  intent_id TEXT,
  actor_id TEXT NOT NULL,
  storage_key TEXT NOT NULL UNIQUE,
  sha256_hash TEXT NOT NULL,
  byte_size INTEGER NOT NULL CHECK(byte_size > 0 AND byte_size <= 8388608),
  fingerprint TEXT NOT NULL,
  state TEXT NOT NULL CHECK(state IN ('reserved','writing','uncertain','ready','missing','corrupt','delete_pending','deleted')),
  lease_token TEXT,
  lease_until INTEGER NOT NULL DEFAULT 0,
  attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts >= 0),
  next_attempt_at INTEGER NOT NULL DEFAULT 0,
  last_reason TEXT NOT NULL DEFAULT '',
  last_actor TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  tombstoned_at INTEGER,
  PRIMARY KEY(organization_id,id),
  UNIQUE(organization_id,asset_id),
  UNIQUE(organization_id,intent_id),
  FOREIGN KEY(organization_id,asset_id) REFERENCES media_assets(organization_id,id),
  FOREIGN KEY(organization_id,intent_id) REFERENCES media_upload_intents(organization_id,id),
  FOREIGN KEY(organization_id,actor_id) REFERENCES organization_memberships(organization_id,user_id)
);
CREATE TABLE media_quota_reservations (
  organization_id TEXT NOT NULL,
  intent_id TEXT NOT NULL,
  bytes INTEGER NOT NULL CHECK(bytes > 0 AND bytes <= 2000000),
  state TEXT NOT NULL CHECK(state IN ('held','released')),
  created_at INTEGER NOT NULL,
  PRIMARY KEY(organization_id,intent_id),
  FOREIGN KEY(organization_id,intent_id) REFERENCES media_upload_intents(organization_id,id)
);
CREATE TABLE media_operation_events (
  sequence INTEGER PRIMARY KEY AUTOINCREMENT,
  organization_id TEXT NOT NULL,
  operation_id TEXT NOT NULL,
  actor TEXT NOT NULL,
  state TEXT NOT NULL,
  reason TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  FOREIGN KEY(organization_id,operation_id) REFERENCES media_object_operations(organization_id,id)
);
CREATE INDEX idx_media_operations_due ON media_object_operations(organization_id,next_attempt_at,state);
CREATE INDEX idx_media_reservations_quota ON media_quota_reservations(organization_id,state);
CREATE TRIGGER media_operation_created AFTER INSERT ON media_object_operations BEGIN
  INSERT INTO media_operation_events(organization_id,operation_id,actor,state,reason,created_at)
    VALUES(NEW.organization_id,NEW.id,NEW.last_actor,NEW.state,NEW.last_reason,NEW.updated_at);
END;
CREATE TRIGGER media_operation_transition AFTER UPDATE OF state ON media_object_operations
WHEN OLD.state <> NEW.state BEGIN
  INSERT INTO media_operation_events(organization_id,operation_id,actor,state,reason,created_at)
    VALUES(NEW.organization_id,NEW.id,NEW.last_actor,NEW.state,NEW.last_reason,NEW.updated_at);
END;
-- Preserve old rows, including old size limits, but never advertise unverified legacy storage.
INSERT INTO media_object_operations(organization_id,id,asset_id,actor_id,storage_key,sha256_hash,
  byte_size,fingerprint,state,last_actor,created_at,updated_at,tombstoned_at)
SELECT organization_id,'legacy:' || id,id,actor_id,storage_key,sha256_hash,byte_size,
  'legacy',CASE WHEN status='deleted' THEN 'delete_pending' ELSE 'missing' END,
  'migration:0009',created_at,updated_at,deleted_at FROM media_assets;
UPDATE media_assets SET status='quarantined' WHERE status='ready';
-- Clamp unconsumed legacy intent limits, preserving their identity and expiry.
UPDATE media_upload_intents SET max_bytes=2000000 WHERE max_bytes>2000000 AND consumed=0;
INSERT INTO media_quota_reservations(organization_id,intent_id,bytes,state,created_at)
SELECT organization_id,id,MIN(max_bytes,2000000),'held',created_at FROM media_upload_intents WHERE consumed=0;
CREATE TRIGGER media_assets_size_insert BEFORE INSERT ON media_assets
WHEN NEW.byte_size>2000000 BEGIN
  SELECT RAISE(ABORT,'media_byte_limit');
END;
CREATE TRIGGER media_assets_size_update BEFORE UPDATE OF byte_size ON media_assets
WHEN NEW.byte_size>2000000 BEGIN
  SELECT RAISE(ABORT,'media_byte_limit');
END;
CREATE TRIGGER media_intents_size_insert BEFORE INSERT ON media_upload_intents
WHEN NEW.max_bytes>2000000 BEGIN
  SELECT RAISE(ABORT,'media_byte_limit');
END;
CREATE TRIGGER media_intents_size_update BEFORE UPDATE OF max_bytes ON media_upload_intents
WHEN NEW.max_bytes>2000000 BEGIN
  SELECT RAISE(ABORT,'media_byte_limit');
END;
CREATE TRIGGER media_operations_size_insert BEFORE INSERT ON media_object_operations
WHEN NEW.byte_size>2000000 BEGIN
  SELECT RAISE(ABORT,'media_byte_limit');
END;
CREATE TRIGGER media_operations_size_update BEFORE UPDATE OF byte_size ON media_object_operations
WHEN NEW.byte_size>2000000 BEGIN
  SELECT RAISE(ABORT,'media_byte_limit');
END;
CREATE TABLE media_storage_schema(version INTEGER PRIMARY KEY CHECK(version=1));
INSERT INTO media_storage_schema(version) VALUES(1);
