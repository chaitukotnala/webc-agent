-- D6: bounded private MP4, unverified and mock-only. Apply atomically.
PRAGMA defer_foreign_keys=ON;
DROP TRIGGER media_assets_size_insert;
DROP TRIGGER media_assets_size_update;
DROP TRIGGER media_intents_size_insert;
DROP TRIGGER media_intents_size_update;
DROP TRIGGER photo_approval_pin;
DROP TRIGGER carousel_approval_insert;
CREATE TABLE d6_saved_media_references AS SELECT * FROM media_references;
CREATE TABLE d6_saved_media_assets AS SELECT * FROM media_assets;
DROP TABLE media_assets;
CREATE TABLE media_assets (
  organization_id TEXT NOT NULL,
  id TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  filename TEXT NOT NULL,
  mime_type TEXT NOT NULL CHECK(mime_type IN ('image/jpeg','video/mp4')),
  byte_size INTEGER NOT NULL CHECK(byte_size > 0 AND byte_size <= 8388608),
  width INTEGER NOT NULL CHECK(width >= 320 AND width <= 1440),
  height INTEGER NOT NULL CHECK(height >= 160 AND height <= 1920),
  aspect_ratio REAL NOT NULL CHECK((mime_type='image/jpeg' AND height<=1800 AND aspect_ratio>=0.79 AND aspect_ratio<=1.92) OR (mime_type='video/mp4' AND width<=1080 AND aspect_ratio BETWEEN 0.55 AND 0.58)),
  sha256_hash TEXT NOT NULL,
  storage_key TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('quarantined','ready','deleted')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER,
  PRIMARY KEY(organization_id, id),
  FOREIGN KEY(organization_id, actor_id) REFERENCES organization_memberships(organization_id, user_id)
);
INSERT INTO media_assets SELECT * FROM d6_saved_media_assets;
DROP TABLE d6_saved_media_assets;
CREATE INDEX idx_media_assets_org ON media_assets(organization_id, status, created_at);
CREATE TABLE d6_saved_media_upload_intents AS SELECT * FROM media_upload_intents;
DROP TABLE media_upload_intents;
CREATE TABLE media_upload_intents (
  organization_id TEXT NOT NULL,
  id TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  max_bytes INTEGER NOT NULL CHECK(max_bytes > 0 AND max_bytes <= 8388608),
  expected_mime TEXT NOT NULL CHECK(expected_mime IN ('image/jpeg','video/mp4')),
  expires_at INTEGER NOT NULL,
  consumed INTEGER NOT NULL DEFAULT 0 CHECK(consumed IN (0,1)),
  created_at INTEGER NOT NULL,
  PRIMARY KEY(organization_id, id),
  FOREIGN KEY(organization_id, actor_id) REFERENCES organization_memberships(organization_id, user_id)
);
INSERT INTO media_upload_intents SELECT * FROM d6_saved_media_upload_intents;
DROP TABLE d6_saved_media_upload_intents;
CREATE INDEX idx_media_intents_org ON media_upload_intents(organization_id, expires_at, consumed);
INSERT INTO media_references SELECT * FROM d6_saved_media_references;
DROP TABLE d6_saved_media_references;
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
CREATE TRIGGER photo_approval_pin BEFORE INSERT ON photo_approvals BEGIN
  SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM media_assets a JOIN media_object_operations p
    ON p.organization_id=a.organization_id AND p.asset_id=a.id WHERE a.organization_id=NEW.organization_id
    AND a.id=NEW.asset_id AND a.status='ready' AND p.state='ready' AND a.sha256_hash=NEW.asset_hash)
    THEN RAISE(ABORT,'photo_media_unavailable') END;
END;
CREATE TRIGGER carousel_approval_insert AFTER INSERT ON photo_approvals WHEN json_extract(NEW.manifest,'$.kind')='CAROUSEL' BEGIN
 SELECT CASE WHEN json_extract(NEW.manifest,'$.schemaVersion')<>2 OR json_extract(NEW.manifest,'$.ownerId')<>NEW.actor_id
   OR json_extract(NEW.manifest,'$.consentVersion')<>'carousel-publish-v1' OR json_array_length(NEW.manifest,'$.items') NOT BETWEEN 2 AND 10
   THEN RAISE(ABORT,'carousel_manifest_invalid') END;
 INSERT INTO carousel_approval_assets SELECT NEW.organization_id,NEW.id,CAST(key AS INTEGER),json_extract(value,'$.assetId'),json_extract(value,'$.assetSha256'),'carousel-publish-v1'
   FROM json_each(NEW.manifest,'$.items');
 SELECT CASE WHEN EXISTS(SELECT 1 FROM carousel_approval_assets c WHERE c.organization_id=NEW.organization_id AND c.approval_id=NEW.id AND NOT EXISTS(
   SELECT 1 FROM media_assets a JOIN media_object_operations o ON o.organization_id=a.organization_id AND o.asset_id=a.id
   WHERE a.organization_id=c.organization_id AND a.id=c.asset_id AND a.sha256_hash=c.asset_hash AND a.status='ready' AND o.state='ready')) THEN RAISE(ABORT,'carousel_media_unavailable') END;
 INSERT INTO media_references SELECT organization_id,asset_id,'approval',approval_id,NEW.created_at FROM carousel_approval_assets WHERE organization_id=NEW.organization_id AND approval_id=NEW.id AND ordinal>0;
END;
CREATE TABLE video_properties (
 organization_id TEXT NOT NULL,asset_id TEXT NOT NULL,metadata TEXT NOT NULL CHECK(json_valid(metadata)),
 verification_state TEXT NOT NULL DEFAULT 'unverified' CHECK(verification_state IN ('unverified','verified')),
 verifier TEXT NOT NULL DEFAULT 'mp4-structure-v1',
 PRIMARY KEY(organization_id,asset_id),
 FOREIGN KEY(organization_id,asset_id) REFERENCES media_assets(organization_id,id)
);
CREATE TRIGGER video_properties_immutable BEFORE UPDATE ON video_properties BEGIN
 SELECT RAISE(ABORT,'Immutable video evidence');
END;
CREATE TRIGGER video_properties_retain BEFORE DELETE ON video_properties BEGIN
 SELECT RAISE(ABORT,'Retain video evidence');
END;
CREATE TRIGGER reel_approval_validate BEFORE INSERT ON photo_approvals WHEN json_extract(NEW.manifest,'$.kind')='REEL'
BEGIN
 SELECT CASE WHEN json_extract(NEW.manifest,'$.schemaVersion')<>3 OR json_extract(NEW.manifest,'$.ownerId')<>NEW.actor_id
 OR json_extract(NEW.manifest,'$.consentVersion')<>'reel-publish-v1'
 OR NOT EXISTS(SELECT 1 FROM media_assets a JOIN video_properties v ON v.organization_id=a.organization_id AND v.asset_id=a.id
 WHERE a.organization_id=NEW.organization_id AND a.id=NEW.asset_id AND a.mime_type='video/mp4'
 AND a.sha256_hash=NEW.asset_hash AND a.status='ready' AND v.metadata=json_extract(NEW.manifest,'$.video'))
 THEN RAISE(ABORT,'Invalid Reel approval') END;
END;
CREATE TABLE reels_schema(version INTEGER PRIMARY KEY CHECK(version=1));
INSERT INTO reels_schema VALUES(1);
