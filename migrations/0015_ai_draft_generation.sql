 -- M3-02A Content Generation Quotas and Safe Audit Ledger.
-- Additive tables only, historical snapshots and existing constraints preserved.
CREATE TABLE content_generation_usage (
  organization_id TEXT NOT NULL,
  day TEXT NOT NULL,
  request_count INTEGER NOT NULL DEFAULT 0 CHECK(request_count >= 0 AND request_count <= 10),
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (organization_id, day),
  FOREIGN KEY (organization_id) REFERENCES organizations(id)
);

CREATE TABLE content_generation_events (
  organization_id TEXT NOT NULL,
  id TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  prompt_hash TEXT NOT NULL,
  language TEXT NOT NULL,
  tone TEXT NOT NULL,
  variants_count INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id) REFERENCES organizations(id),
  FOREIGN KEY (organization_id, actor_id) REFERENCES organization_memberships(organization_id, user_id)
);

CREATE INDEX content_generation_history ON content_generation_events(organization_id, created_at);

CREATE TABLE content_generation_schema (
  version INTEGER PRIMARY KEY CHECK(version = 1)
);

INSERT INTO content_generation_schema VALUES(1);

