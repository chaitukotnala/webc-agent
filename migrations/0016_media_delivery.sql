-- H031-B additive capability ledger. No credentials or bearer URLs are stored.
-- Historical dispatcher events remain unchanged and never use an egress operation.
CREATE TABLE media_delivery_capabilities (
  organization_id TEXT NOT NULL,
  job_id TEXT NOT NULL,
  token_hash TEXT NOT NULL CHECK(length(token_hash)=64),
  actor_id TEXT NOT NULL,
  asset_id TEXT NOT NULL,
  asset_hash TEXT NOT NULL CHECK(length(asset_hash)=64),
  manifest_digest TEXT NOT NULL CHECK(length(manifest_digest)=64),
  connection_generation INTEGER NOT NULL CHECK(connection_generation>0),
  kid TEXT NOT NULL,
  purpose TEXT NOT NULL CHECK(purpose='photo'),
  issued_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL CHECK(expires_at>issued_at AND expires_at-issued_at<=3600000),
  validator TEXT NOT NULL,
  assurance TEXT NOT NULL CHECK(assurance IN ('trusted','synthetic')),
  window_start INTEGER NOT NULL,
  window_requests INTEGER NOT NULL DEFAULT 0 CHECK(window_requests BETWEEN 0 AND 10),
  total_requests INTEGER NOT NULL DEFAULT 0 CHECK(total_requests BETWEEN 0 AND 100),
  PRIMARY KEY(organization_id,job_id),
  UNIQUE(token_hash),
  FOREIGN KEY(organization_id,job_id) REFERENCES photo_jobs(organization_id,id),
  FOREIGN KEY(organization_id,asset_id) REFERENCES media_assets(organization_id,id),
  FOREIGN KEY(organization_id,actor_id) REFERENCES organization_memberships(organization_id,user_id)
);
CREATE INDEX media_delivery_expiry ON media_delivery_capabilities(expires_at);
CREATE TABLE media_delivery_events (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  job_id TEXT NOT NULL,
  request_id TEXT,
  event TEXT NOT NULL CHECK(event IN ('issued','reserved','verified')),
  method TEXT NOT NULL CHECK(method IN ('NONE','GET','HEAD')),
  created_at INTEGER NOT NULL,
  UNIQUE(organization_id,job_id,request_id,event),
  FOREIGN KEY(organization_id,job_id) REFERENCES media_delivery_capabilities(organization_id,job_id)
);
CREATE INDEX media_delivery_job_events ON media_delivery_events(organization_id,job_id,created_at);
CREATE TRIGGER media_delivery_binding_immutable BEFORE UPDATE OF organization_id,job_id,token_hash,actor_id,asset_id,asset_hash,manifest_digest,connection_generation,kid,purpose,issued_at,expires_at,validator,assurance ON media_delivery_capabilities
BEGIN
  SELECT RAISE(ABORT,'Immutable media capability');
END;
CREATE TRIGGER media_delivery_event_no_update BEFORE UPDATE ON media_delivery_events
BEGIN
  SELECT RAISE(ABORT,'Immutable media delivery evidence');
END;
CREATE TRIGGER media_delivery_event_no_delete BEFORE DELETE ON media_delivery_events
BEGIN
  SELECT RAISE(ABORT,'Immutable media delivery evidence');
END;
CREATE TABLE media_delivery_schema(version INTEGER PRIMARY KEY CHECK(version=1));
INSERT INTO media_delivery_schema VALUES(1);
