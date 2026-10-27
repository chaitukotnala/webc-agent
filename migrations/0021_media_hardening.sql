-- H1/H2 exact-byte verification evidence and H5 bounded scheduler recovery. No remote activation.
CREATE TABLE media_verifications (
 organization_id TEXT NOT NULL,asset_id TEXT NOT NULL,id TEXT NOT NULL UNIQUE,
 source_hash TEXT NOT NULL CHECK(length(source_hash)=64),metadata_hash TEXT NOT NULL CHECK(length(metadata_hash)=64),
 policy TEXT NOT NULL,provider TEXT NOT NULL,assurance TEXT NOT NULL CHECK(assurance IN ('none','synthetic','trusted')),
 state TEXT NOT NULL CHECK(state IN ('pending','verifying','verified','rejected','blocked')),
 attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 3),lease TEXT,lease_until INTEGER NOT NULL DEFAULT 0,
 next_at INTEGER NOT NULL DEFAULT 0,output_hash TEXT,verified_at INTEGER,expires_at INTEGER,reason TEXT NOT NULL DEFAULT '',
 created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,
 PRIMARY KEY(organization_id,id),
 FOREIGN KEY(organization_id,asset_id) REFERENCES media_assets(organization_id,id)
);
CREATE INDEX media_verification_recovery ON media_verifications(state,next_at,lease_until);
CREATE INDEX media_verification_lookup ON media_verifications(organization_id,asset_id,policy,provider,created_at);
CREATE TRIGGER media_verification_binding BEFORE UPDATE OF organization_id,asset_id,id,source_hash,metadata_hash,policy,provider,assurance ON media_verifications BEGIN
 SELECT RAISE(ABORT,'Immutable verification binding');
END;
CREATE TRIGGER media_verification_terminal BEFORE UPDATE ON media_verifications WHEN OLD.state IN ('verified','rejected','blocked') BEGIN
 SELECT RAISE(ABORT,'Immutable verification result');
END;
CREATE TABLE media_verification_events (
 id TEXT PRIMARY KEY,organization_id TEXT NOT NULL,verification_id TEXT NOT NULL,actor_id TEXT NOT NULL,
 state TEXT NOT NULL,reason TEXT NOT NULL,created_at INTEGER NOT NULL,
 FOREIGN KEY(verification_id) REFERENCES media_verifications(id)
);
CREATE TRIGGER media_verification_event_update BEFORE UPDATE ON media_verification_events BEGIN
 SELECT RAISE(ABORT,'Immutable verification event');
END;
CREATE TRIGGER media_verification_event_delete BEFORE DELETE ON media_verification_events BEGIN
 SELECT RAISE(ABORT,'Immutable verification event');
END;
CREATE TABLE publishing_scheduler_backoff (
 organization_id TEXT NOT NULL,job_id TEXT NOT NULL,failures INTEGER NOT NULL DEFAULT 0 CHECK(failures BETWEEN 0 AND 8),
 next_at INTEGER NOT NULL DEFAULT 0,updated_at INTEGER NOT NULL,
 PRIMARY KEY(organization_id,job_id),FOREIGN KEY(organization_id,job_id) REFERENCES photo_jobs(organization_id,id)
);
CREATE INDEX publishing_scheduler_backoff_due ON publishing_scheduler_backoff(next_at);
CREATE TABLE media_hardening_schema(version INTEGER PRIMARY KEY CHECK(version=1));
INSERT INTO media_hardening_schema VALUES(1);
