-- D3 extends execution modes only. Explicit copy preserves every execution column.
-- No tables reference photo_executions. Jobs and immutable event history are unchanged.
CREATE TABLE photo_executions_d3 (
 organization_id TEXT NOT NULL, job_id TEXT NOT NULL, mode TEXT NOT NULL DEFAULT 'mock' CHECK(mode IN ('mock','meta')),
 state TEXT NOT NULL CHECK(state IN ('claimed','creating','processing','publishing','published','failed','blocked','canceled','create_unknown','publish_unknown','published_reference_pending')),
 lease_token TEXT, lease_until INTEGER, next_at INTEGER NOT NULL, reads INTEGER NOT NULL DEFAULT 0 CHECK(reads>=0 AND reads<=20),
 container_id TEXT, media_id TEXT, cancel_requested INTEGER NOT NULL DEFAULT 0 CHECK(cancel_requested IN (0,1)),
 reason TEXT NOT NULL DEFAULT 'none', updated_at INTEGER NOT NULL,
 PRIMARY KEY(organization_id,job_id), FOREIGN KEY(organization_id,job_id) REFERENCES photo_jobs(organization_id,id)
);
INSERT INTO photo_executions_d3 SELECT * FROM photo_executions;
DROP TABLE photo_executions;
ALTER TABLE photo_executions_d3 RENAME TO photo_executions;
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
CREATE TABLE photo_meta_dispatch_schema(version INTEGER PRIMARY KEY CHECK(version=1));
INSERT INTO photo_meta_dispatch_schema VALUES(1);
