CREATE TABLE photo_approvals (
  organization_id TEXT NOT NULL,
  id TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  draft_id TEXT NOT NULL,
  draft_version INTEGER NOT NULL,
  source_body TEXT NOT NULL,
  connection_id TEXT NOT NULL,
  live_connection_id TEXT,
  live_grant_id TEXT,
  connection_generation INTEGER NOT NULL,
  publishing_account_id TEXT NOT NULL,
  grant_version INTEGER NOT NULL,
  asset_id TEXT NOT NULL,
  asset_hash TEXT NOT NULL,
  manifest TEXT NOT NULL,
  digest TEXT NOT NULL,
  consent TEXT NOT NULL CHECK(consent='photo-publish-v1'),
  due_at INTEGER,
  expires_at INTEGER NOT NULL,
  state TEXT NOT NULL DEFAULT 'active' CHECK(state IN ('active','consumed','canceled','expired')),
  created_at INTEGER NOT NULL,
  PRIMARY KEY(organization_id,id),
  FOREIGN KEY(organization_id,actor_id) REFERENCES organization_memberships(organization_id,user_id),
  FOREIGN KEY(organization_id,draft_id) REFERENCES content_drafts(organization_id,id),
  FOREIGN KEY(organization_id,asset_id) REFERENCES media_assets(organization_id,id),
  FOREIGN KEY(organization_id,live_connection_id) REFERENCES instagram_credentials(organization_id,id),
  FOREIGN KEY(organization_id,live_grant_id) REFERENCES instagram_publishing_grants(organization_id,connection_id)
);
CREATE TABLE photo_jobs (
  organization_id TEXT NOT NULL,
  id TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  approval_id TEXT NOT NULL,
  asset_id TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  fingerprint TEXT NOT NULL,
  state TEXT NOT NULL CHECK(state IN ('queued','scheduled','canceled')),
  due_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  lease_token TEXT,
  lease_until INTEGER,
  attempts INTEGER NOT NULL DEFAULT 0,
  completed_at INTEGER,
  created_at INTEGER NOT NULL,
  PRIMARY KEY(organization_id,id),
  UNIQUE(organization_id,approval_id),
  UNIQUE(organization_id,idempotency_key),
  FOREIGN KEY(organization_id,actor_id) REFERENCES organization_memberships(organization_id,user_id),
  FOREIGN KEY(organization_id,approval_id) REFERENCES photo_approvals(organization_id,id),
  FOREIGN KEY(organization_id,asset_id) REFERENCES media_assets(organization_id,id)
);
CREATE TABLE photo_budget_reservations (
  organization_id TEXT NOT NULL,
  job_id TEXT NOT NULL,
  account_id TEXT NOT NULL,
  state TEXT NOT NULL CHECK(state IN ('held','released')),
  created_at INTEGER NOT NULL,
  PRIMARY KEY(organization_id,job_id),
  FOREIGN KEY(organization_id,job_id) REFERENCES photo_jobs(organization_id,id)
);
CREATE TABLE photo_audit_events (
  organization_id TEXT NOT NULL,
  id TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  resource_id TEXT NOT NULL,
  action TEXT NOT NULL CHECK(action IN ('approved','enqueued','canceled','approval_released')),
  created_at INTEGER NOT NULL,
  PRIMARY KEY(organization_id,id),
  FOREIGN KEY(organization_id,actor_id) REFERENCES organization_memberships(organization_id,user_id)
);
CREATE INDEX photo_jobs_due ON photo_jobs(organization_id,state,due_at);
CREATE INDEX photo_approvals_expiry ON photo_approvals(organization_id,state,expires_at);
CREATE INDEX photo_budget_account ON photo_budget_reservations(account_id,state,created_at);
CREATE TRIGGER photo_approval_pin BEFORE INSERT ON photo_approvals BEGIN
  SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM media_assets a JOIN media_object_operations p
    ON p.organization_id=a.organization_id AND p.asset_id=a.id WHERE a.organization_id=NEW.organization_id
    AND a.id=NEW.asset_id AND a.status='ready' AND p.state='ready' AND a.sha256_hash=NEW.asset_hash)
    THEN RAISE(ABORT,'photo_media_unavailable') END;
END;
CREATE TRIGGER photo_approval_pinned AFTER INSERT ON photo_approvals BEGIN
  UPDATE photo_approvals SET live_connection_id=NEW.connection_id,live_grant_id=NEW.connection_id WHERE organization_id=NEW.organization_id AND id=NEW.id;
  INSERT INTO media_references VALUES(NEW.organization_id,NEW.asset_id,'approval',NEW.id,NEW.created_at);
END;
CREATE TRIGGER photo_disconnect_history BEFORE DELETE ON instagram_credentials BEGIN
  UPDATE photo_approvals SET live_connection_id=NULL WHERE organization_id=OLD.organization_id AND live_connection_id=OLD.id;
END;
CREATE TRIGGER photo_grant_history BEFORE DELETE ON instagram_publishing_grants BEGIN
  UPDATE photo_approvals SET live_grant_id=NULL WHERE organization_id=OLD.organization_id AND live_grant_id=OLD.connection_id;
END;
CREATE TRIGGER photo_approval_release AFTER UPDATE OF state ON photo_approvals
WHEN NEW.state<>'active' BEGIN
  DELETE FROM media_references WHERE organization_id=NEW.organization_id AND asset_id=NEW.asset_id
    AND reference_type='approval' AND reference_id=NEW.id;
END;
CREATE TRIGGER photo_job_create BEFORE INSERT ON photo_jobs BEGIN
  SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM photo_approvals a WHERE a.organization_id=NEW.organization_id
    AND a.id=NEW.approval_id AND a.asset_id=NEW.asset_id AND a.state='active' AND a.expires_at>NEW.created_at)
    THEN RAISE(ABORT,'photo_approval_unavailable') END;
END;
CREATE TRIGGER photo_job_pin AFTER INSERT ON photo_jobs BEGIN
  INSERT INTO media_references VALUES(NEW.organization_id,NEW.asset_id,'job',NEW.id,NEW.created_at);
  UPDATE photo_approvals SET state='consumed' WHERE organization_id=NEW.organization_id AND id=NEW.approval_id;
  INSERT INTO photo_budget_reservations SELECT NEW.organization_id,NEW.id,publishing_account_id,'held',NEW.created_at
    FROM photo_approvals WHERE organization_id=NEW.organization_id AND id=NEW.approval_id;
END;
CREATE TRIGGER photo_job_release AFTER UPDATE OF state ON photo_jobs WHEN NEW.state='canceled' BEGIN
  DELETE FROM media_references WHERE organization_id=NEW.organization_id AND asset_id=NEW.asset_id
    AND reference_type='job' AND reference_id=NEW.id;
  UPDATE photo_budget_reservations SET state='released' WHERE organization_id=NEW.organization_id AND job_id=NEW.id;
END;
CREATE TRIGGER photo_manifest_immutable BEFORE UPDATE OF manifest,digest,draft_id,draft_version,source_body,connection_id,
  connection_generation,publishing_account_id,grant_version,asset_id,asset_hash,consent,due_at,expires_at,actor_id ON photo_approvals BEGIN
  SELECT RAISE(ABORT,'photo_manifest_immutable');
END;
