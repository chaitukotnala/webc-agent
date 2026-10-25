-- H028-B2 remediation. Preserve 0012 and historical rows/immutable manifests.
-- This journal is a lifecycle-service audit, not a fabricated interactive owner action.
-- A new lease or reactivation cannot erase an authorization tombstone. Expired leases remain uncertain.
-- Existing credential/grant deletion paths already null these live links inside their transaction.
-- Both manual disconnect and verified provider callbacks therefore share this exact policy.
-- Backfill already-disconnected/replaced histories through the same policy. never erase history.
-- Retain the oldest active duplicate, audit the others, and release only their approval pins.
CREATE TABLE photo_job_invalidations (
  organization_id TEXT NOT NULL,
  job_id TEXT NOT NULL,
  connection_id TEXT NOT NULL,
  connection_generation INTEGER NOT NULL,
  reason TEXT NOT NULL CHECK(reason='authorization_removed'),
  created_at INTEGER NOT NULL,
  PRIMARY KEY(organization_id,job_id),
  FOREIGN KEY(organization_id,job_id) REFERENCES photo_jobs(organization_id,id)
);
CREATE INDEX photo_approvals_connection ON photo_approvals(organization_id,connection_id,connection_generation);
CREATE INDEX photo_jobs_history ON photo_jobs(organization_id,created_at DESC,id);

CREATE TRIGGER photo_invalidation_immutable_update BEFORE UPDATE ON photo_job_invalidations BEGIN
  SELECT RAISE(ABORT,'photo_invalidation_immutable');
END;
CREATE TRIGGER photo_invalidation_immutable_delete BEFORE DELETE ON photo_job_invalidations BEGIN
  SELECT RAISE(ABORT,'photo_invalidation_immutable');
END;
CREATE TRIGGER photo_invalidated_job_cancel AFTER INSERT ON photo_job_invalidations BEGIN
  INSERT INTO photo_audit_events(organization_id,id,actor_id,resource_id,action,created_at)
    SELECT organization_id,lower(hex(randomblob(16))),actor_id,id,'canceled',NEW.created_at
    FROM photo_jobs WHERE organization_id=NEW.organization_id AND id=NEW.job_id
      AND state IN ('queued','scheduled') AND lease_token IS NULL AND lease_until IS NULL AND attempts=0;
  UPDATE photo_jobs SET state='canceled',completed_at=NEW.created_at
    WHERE organization_id=NEW.organization_id AND id=NEW.job_id
      AND state IN ('queued','scheduled') AND lease_token IS NULL AND lease_until IS NULL AND attempts=0;
END;
CREATE TRIGGER photo_invalidated_job_no_claim BEFORE UPDATE OF lease_token,lease_until,state ON photo_jobs
WHEN EXISTS(SELECT 1 FROM photo_job_invalidations WHERE organization_id=OLD.organization_id AND job_id=OLD.id)
  AND (NEW.lease_token IS NOT NULL OR (NEW.state IN ('queued','scheduled') AND NEW.state<>OLD.state)) BEGIN
  SELECT RAISE(ABORT,'photo_job_invalidated');
END;

CREATE TRIGGER photo_authorization_removed AFTER UPDATE OF live_connection_id,live_grant_id ON photo_approvals
WHEN NEW.live_connection_id IS NULL OR NEW.live_grant_id IS NULL BEGIN
  INSERT INTO photo_job_invalidations(organization_id,job_id,connection_id,connection_generation,reason,created_at)
    SELECT j.organization_id,j.id,NEW.connection_id,NEW.connection_generation,'authorization_removed',CAST(strftime('%s','now') AS INTEGER)*1000
    FROM photo_jobs j WHERE j.organization_id=NEW.organization_id AND j.approval_id=NEW.id
      AND j.state IN ('queued','scheduled') ON CONFLICT DO NOTHING;
  INSERT INTO photo_audit_events(organization_id,id,actor_id,resource_id,action,created_at)
    SELECT organization_id,lower(hex(randomblob(16))),actor_id,id,'approval_released',CAST(strftime('%s','now') AS INTEGER)*1000
    FROM photo_approvals WHERE organization_id=NEW.organization_id AND id=NEW.id AND state='active';
  UPDATE photo_approvals SET state='canceled' WHERE organization_id=NEW.organization_id AND id=NEW.id AND state='active';
END;
CREATE TRIGGER photo_connection_generation_removed AFTER UPDATE OF connection_generation ON instagram_credentials
WHEN NEW.connection_generation<>OLD.connection_generation BEGIN
  UPDATE photo_approvals SET live_connection_id=NULL,live_grant_id=NULL
    WHERE organization_id=NEW.organization_id AND connection_id=NEW.id AND connection_generation<>NEW.connection_generation;
END;

UPDATE photo_approvals SET live_connection_id=NULL,live_grant_id=NULL
  WHERE live_connection_id IS NULL OR live_grant_id IS NULL
    OR NOT EXISTS(SELECT 1 FROM instagram_credentials c WHERE c.organization_id=photo_approvals.organization_id
      AND c.id=photo_approvals.connection_id AND c.connection_generation=photo_approvals.connection_generation);

INSERT INTO photo_audit_events(organization_id,id,actor_id,resource_id,action,created_at)
  SELECT a.organization_id,lower(hex(randomblob(16))),a.actor_id,a.id,'approval_released',CAST(strftime('%s','now') AS INTEGER)*1000
  FROM photo_approvals a WHERE a.state='active' AND EXISTS(SELECT 1 FROM photo_approvals b
    WHERE b.organization_id=a.organization_id AND b.actor_id=a.actor_id AND b.digest=a.digest AND b.state='active'
      AND (b.created_at<a.created_at OR (b.created_at=a.created_at AND b.id<a.id)));
UPDATE photo_approvals AS a SET state='canceled' WHERE a.state='active' AND EXISTS(SELECT 1 FROM photo_approvals b
  WHERE b.organization_id=a.organization_id AND b.actor_id=a.actor_id AND b.digest=a.digest AND b.state='active'
    AND (b.created_at<a.created_at OR (b.created_at=a.created_at AND b.id<a.id)));
CREATE UNIQUE INDEX photo_active_approval_recovery ON photo_approvals(organization_id,actor_id,digest) WHERE state='active';
CREATE TABLE photo_recovery_schema(version INTEGER PRIMARY KEY CHECK(version=1));
INSERT INTO photo_recovery_schema VALUES(1);
