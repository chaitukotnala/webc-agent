-- H3 extension of H031. Legacy photo ledger/events are untouched.
CREATE TABLE media_delivery_verified (
 organization_id TEXT NOT NULL,job_id TEXT NOT NULL,asset_id TEXT NOT NULL,ordinal INTEGER NOT NULL CHECK(ordinal BETWEEN 0 AND 9),
 token_hash TEXT NOT NULL UNIQUE CHECK(length(token_hash)=64),actor_id TEXT NOT NULL,asset_hash TEXT NOT NULL,
 manifest_digest TEXT NOT NULL,connection_generation INTEGER NOT NULL,kid TEXT NOT NULL,purpose TEXT NOT NULL CHECK(purpose IN ('photo','carousel','reel')),
 verification_id TEXT NOT NULL,issued_at INTEGER NOT NULL,expires_at INTEGER NOT NULL CHECK(expires_at>issued_at AND expires_at-issued_at<=3600000),
 window_start INTEGER NOT NULL,window_requests INTEGER NOT NULL DEFAULT 0 CHECK(window_requests BETWEEN 0 AND 10),
 total_requests INTEGER NOT NULL DEFAULT 0 CHECK(total_requests BETWEEN 0 AND 100),
 reserved_bytes INTEGER NOT NULL DEFAULT 0 CHECK(reserved_bytes BETWEEN 0 AND 20000000),
 retired_at INTEGER,
 PRIMARY KEY(organization_id,job_id,asset_id),UNIQUE(organization_id,job_id,ordinal),
 FOREIGN KEY(organization_id,job_id) REFERENCES photo_jobs(organization_id,id),
 FOREIGN KEY(organization_id,asset_id) REFERENCES media_assets(organization_id,id),
 FOREIGN KEY(verification_id) REFERENCES media_verifications(id)
);
CREATE INDEX media_delivery_verified_expiry ON media_delivery_verified(expires_at,retired_at);
CREATE TRIGGER media_delivery_verified_binding BEFORE UPDATE OF organization_id,job_id,asset_id,ordinal,token_hash,actor_id,asset_hash,manifest_digest,connection_generation,kid,purpose,verification_id,issued_at,expires_at ON media_delivery_verified BEGIN
 SELECT RAISE(ABORT,'Immutable verified delivery binding');
END;
CREATE TABLE media_delivery_verified_events (
 id TEXT PRIMARY KEY,token_hash TEXT NOT NULL,event TEXT NOT NULL CHECK(event IN ('issued','reserved','verified','retired')),
 method TEXT NOT NULL CHECK(method IN ('NONE','GET','HEAD')),created_at INTEGER NOT NULL,
 FOREIGN KEY(token_hash) REFERENCES media_delivery_verified(token_hash)
);
CREATE TRIGGER media_delivery_verified_event_update BEFORE UPDATE ON media_delivery_verified_events BEGIN
 SELECT RAISE(ABORT,'Immutable verified delivery event');
END;
CREATE TRIGGER media_delivery_verified_event_delete BEFORE DELETE ON media_delivery_verified_events BEGIN
 SELECT RAISE(ABORT,'Immutable verified delivery event');
END;
CREATE TABLE media_delivery_verified_schema(version INTEGER PRIMARY KEY CHECK(version=1));
INSERT INTO media_delivery_verified_schema VALUES(1);
