-- B3 additive mock execution journal. Historical enqueue records remain untouched.
-- Terminal cleanup applies only to definitive outcomes. Unknown outcomes retain references.
CREATE TABLE photo_executions (
 organization_id TEXT NOT NULL, job_id TEXT NOT NULL, mode TEXT NOT NULL DEFAULT 'mock' CHECK(mode='mock'),
 state TEXT NOT NULL CHECK(state IN ('claimed','creating','processing','publishing','published','failed','blocked','canceled','create_unknown','publish_unknown','published_reference_pending')),
 lease_token TEXT, lease_until INTEGER, next_at INTEGER NOT NULL, reads INTEGER NOT NULL DEFAULT 0 CHECK(reads>=0 AND reads<=20),
 container_id TEXT, media_id TEXT, cancel_requested INTEGER NOT NULL DEFAULT 0 CHECK(cancel_requested IN (0,1)),
 reason TEXT NOT NULL DEFAULT 'none', updated_at INTEGER NOT NULL,
 PRIMARY KEY(organization_id,job_id), FOREIGN KEY(organization_id,job_id) REFERENCES photo_jobs(organization_id,id)
);
CREATE TABLE photo_dispatch_events (
 organization_id TEXT NOT NULL, id TEXT NOT NULL, job_id TEXT NOT NULL, actor_id TEXT NOT NULL,
 attempt_id TEXT NOT NULL, phase TEXT NOT NULL CHECK(phase IN ('claim','intent','result','recovery','cancel')),
 operation TEXT NOT NULL CHECK(operation IN ('claim','create','container','publish','verify','quota','cancel','recover')),
 fingerprint TEXT NOT NULL, outcome TEXT NOT NULL, created_at INTEGER NOT NULL,
 PRIMARY KEY(organization_id,id), UNIQUE(organization_id,attempt_id,phase),
 FOREIGN KEY(organization_id,job_id) REFERENCES photo_jobs(organization_id,id),
 FOREIGN KEY(organization_id,actor_id) REFERENCES organization_memberships(organization_id,user_id)
);
CREATE INDEX photo_execution_due ON photo_executions(organization_id,state,next_at,lease_until);
CREATE INDEX photo_dispatch_history ON photo_dispatch_events(organization_id,job_id,created_at);
CREATE TRIGGER photo_dispatch_event_no_update BEFORE UPDATE ON photo_dispatch_events BEGIN
 SELECT RAISE(ABORT,'photo_dispatch_event_immutable');
END;
CREATE TRIGGER photo_dispatch_event_no_delete BEFORE DELETE ON photo_dispatch_events BEGIN
 SELECT RAISE(ABORT,'photo_dispatch_event_immutable');
END;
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
CREATE TABLE photo_dispatch_schema(version INTEGER PRIMARY KEY CHECK(version=1));
INSERT INTO photo_dispatch_schema VALUES(1);
