-- D5 ordered carousel extension. Photo manifest bytes and all historical rows are preserved.
-- Existing job/approval rows remain the common lifecycle envelope. Carousel semantics live in version 2 and these tables.
CREATE TABLE photo_executions_d5 (
 organization_id TEXT NOT NULL, job_id TEXT NOT NULL, mode TEXT NOT NULL DEFAULT 'mock' CHECK(mode IN ('mock','meta')),
 state TEXT NOT NULL CHECK(state IN ('claimed','creating','processing','publishing','published','failed','blocked','canceled','create_unknown','publish_unknown','published_reference_pending')),
 lease_token TEXT, lease_until INTEGER, next_at INTEGER NOT NULL, reads INTEGER NOT NULL DEFAULT 0 CHECK(reads>=0 AND reads<=64),
 container_id TEXT, media_id TEXT, cancel_requested INTEGER NOT NULL DEFAULT 0 CHECK(cancel_requested IN (0,1)),
 reason TEXT NOT NULL DEFAULT 'none', updated_at INTEGER NOT NULL,
 PRIMARY KEY(organization_id,job_id), FOREIGN KEY(organization_id,job_id) REFERENCES photo_jobs(organization_id,id)
);
INSERT INTO photo_executions_d5 SELECT * FROM photo_executions;
DROP TABLE photo_executions;
ALTER TABLE photo_executions_d5 RENAME TO photo_executions;
CREATE INDEX photo_execution_due ON photo_executions(organization_id,state,next_at,lease_until);
CREATE TRIGGER photo_execution_terminal AFTER UPDATE OF state ON photo_executions
WHEN NEW.state IN ('published','failed','blocked','canceled') AND NEW.state<>OLD.state BEGIN
 DELETE FROM media_references WHERE organization_id=NEW.organization_id AND reference_type='job' AND reference_id=NEW.job_id;
 UPDATE photo_budget_reservations SET state='released' WHERE organization_id=NEW.organization_id AND job_id=NEW.job_id;
 UPDATE photo_jobs SET completed_at=NEW.updated_at, state=CASE WHEN NEW.state='canceled' THEN 'canceled' ELSE state END WHERE organization_id=NEW.organization_id AND id=NEW.job_id;
END;
CREATE TRIGGER photo_execution_terminal_immutable BEFORE UPDATE ON photo_executions
WHEN OLD.state IN ('published','failed','blocked','canceled') BEGIN
 SELECT RAISE(ABORT,'photo_execution_terminal');
END;
CREATE TABLE carousel_approval_assets (
 organization_id TEXT NOT NULL, approval_id TEXT NOT NULL, ordinal INTEGER NOT NULL CHECK(ordinal>=0 AND ordinal<10),
 asset_id TEXT NOT NULL, asset_hash TEXT NOT NULL, consent TEXT NOT NULL CHECK(consent='carousel-publish-v1'),
 PRIMARY KEY(organization_id,approval_id,ordinal), UNIQUE(organization_id,approval_id,asset_id),
 FOREIGN KEY(organization_id,approval_id) REFERENCES photo_approvals(organization_id,id),
 FOREIGN KEY(organization_id,asset_id) REFERENCES media_assets(organization_id,id)
);
CREATE TABLE carousel_children (
 organization_id TEXT NOT NULL, job_id TEXT NOT NULL, ordinal INTEGER NOT NULL,
 container_id TEXT, state TEXT NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','processing','finished')),
 PRIMARY KEY(organization_id,job_id,ordinal), FOREIGN KEY(organization_id,job_id) REFERENCES photo_jobs(organization_id,id)
);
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
CREATE TRIGGER carousel_approval_release AFTER UPDATE OF state ON photo_approvals WHEN NEW.state<>'active' BEGIN
 DELETE FROM media_references WHERE organization_id=NEW.organization_id AND reference_type='approval' AND reference_id=NEW.id;
END;
CREATE TRIGGER carousel_job_insert AFTER INSERT ON photo_jobs BEGIN
 INSERT INTO media_references SELECT organization_id,asset_id,'job',NEW.id,NEW.created_at FROM carousel_approval_assets WHERE organization_id=NEW.organization_id AND approval_id=NEW.approval_id AND ordinal>0;
 INSERT INTO carousel_children(organization_id,job_id,ordinal) SELECT organization_id,NEW.id,ordinal FROM carousel_approval_assets WHERE organization_id=NEW.organization_id AND approval_id=NEW.approval_id;
END;
CREATE TRIGGER carousel_job_release AFTER UPDATE OF state ON photo_jobs WHEN NEW.state='canceled' BEGIN
 DELETE FROM media_references WHERE organization_id=NEW.organization_id AND reference_type='job' AND reference_id=NEW.id;
END;
CREATE TRIGGER carousel_assets_no_update BEFORE UPDATE ON carousel_approval_assets BEGIN
 SELECT RAISE(ABORT,'carousel_manifest_immutable');
END;
CREATE TRIGGER carousel_assets_no_delete BEFORE DELETE ON carousel_approval_assets BEGIN
 SELECT RAISE(ABORT,'carousel_manifest_immutable');
END;
CREATE TABLE carousel_schema(version INTEGER PRIMARY KEY CHECK(version=1));
CREATE TRIGGER carousel_child_identity_immutable BEFORE UPDATE OF organization_id,job_id,ordinal ON carousel_children BEGIN
 SELECT RAISE(ABORT,'carousel_child_immutable');
END;
CREATE TRIGGER carousel_child_finished_immutable BEFORE UPDATE ON carousel_children WHEN OLD.state='finished' BEGIN
 SELECT RAISE(ABORT,'carousel_child_finished');
END;
CREATE TRIGGER carousel_child_no_delete BEFORE DELETE ON carousel_children BEGIN
 SELECT RAISE(ABORT,'carousel_child_history');
END;
INSERT INTO carousel_schema VALUES(1);
