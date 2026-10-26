-- D4 scoped scheduler delegation and immutable invocation evidence. No deployed Cron configuration.
CREATE TABLE publishing_scheduler_runs (
 id TEXT PRIMARY KEY, service TEXT NOT NULL CHECK(service='local-mock-scheduler'),
 organization_id TEXT NOT NULL, job_id TEXT NOT NULL, owner_id TEXT NOT NULL,
 started_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, finished_at INTEGER, outcome TEXT,
 FOREIGN KEY(organization_id,job_id) REFERENCES photo_jobs(organization_id,id),
 FOREIGN KEY(organization_id,owner_id) REFERENCES organization_memberships(organization_id,user_id)
);
CREATE INDEX publishing_scheduler_due ON photo_jobs(state,due_at,completed_at);
CREATE TRIGGER publishing_scheduler_identity_immutable BEFORE UPDATE OF id,service,organization_id,job_id,owner_id,started_at,expires_at ON publishing_scheduler_runs BEGIN
 SELECT RAISE(ABORT,'scheduler_delegation_immutable');
END;
CREATE TRIGGER publishing_scheduler_finished_immutable BEFORE UPDATE ON publishing_scheduler_runs WHEN OLD.finished_at IS NOT NULL BEGIN
 SELECT RAISE(ABORT,'scheduler_history_immutable');
END;
CREATE TRIGGER publishing_scheduler_no_delete BEFORE DELETE ON publishing_scheduler_runs BEGIN
 SELECT RAISE(ABORT,'scheduler_history_immutable');
END;
CREATE TABLE publishing_scheduler_schema(version INTEGER PRIMARY KEY CHECK(version=1));
INSERT INTO publishing_scheduler_schema VALUES(1);
