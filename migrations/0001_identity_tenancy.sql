CREATE TABLE users (
  id TEXT PRIMARY KEY CHECK(length(id) BETWEEN 1 AND 200),
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','disabled')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE organizations (
  id TEXT PRIMARY KEY CHECK(length(id) BETWEEN 1 AND 200),
  name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 80),
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','disabled')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE organization_memberships (
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id),
  role TEXT NOT NULL CHECK(role IN ('owner','admin','member')),
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','removed')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (organization_id,user_id)
);
CREATE INDEX memberships_by_user ON organization_memberships(user_id,status,organization_id);
CREATE TRIGGER prevent_last_owner_demotion
BEFORE UPDATE OF role,status ON organization_memberships
WHEN OLD.status='active' AND OLD.role='owner'
  AND (NEW.status!='active' OR NEW.role!='owner')
  AND NOT EXISTS (
    SELECT 1 FROM organization_memberships other
    WHERE other.organization_id=OLD.organization_id
      AND other.user_id!=OLD.user_id
      AND other.role='owner'
      AND other.status='active'
  )
BEGIN
  SELECT RAISE(ABORT,'last active owner required');
END;
CREATE TRIGGER prevent_last_owner_deletion
BEFORE DELETE ON organization_memberships
WHEN OLD.status='active' AND OLD.role='owner'
  AND NOT EXISTS (
    SELECT 1 FROM organization_memberships other
    WHERE other.organization_id=OLD.organization_id
      AND other.user_id!=OLD.user_id
      AND other.role='owner'
      AND other.status='active'
  )
BEGIN
  SELECT RAISE(ABORT,'last active owner required');
END;
CREATE TABLE content_drafts (
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 120),
  body TEXT NOT NULL CHECK(length(body) BETWEEN 1 AND 2200),
  provider TEXT NOT NULL DEFAULT 'instagram' CHECK(provider = 'instagram'),
  status TEXT NOT NULL DEFAULT 'draft' CHECK(status = 'draft'),
  created_by TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1 CHECK(version > 0),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (organization_id,id),
  FOREIGN KEY (organization_id,created_by) REFERENCES organization_memberships(organization_id,user_id)
);
CREATE INDEX drafts_by_org_updated ON content_drafts(organization_id,updated_at DESC,id);
CREATE TABLE audit_events (
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  action TEXT NOT NULL CHECK(action IN ('organization.created','draft.created','draft.updated','draft.deleted','membership.changed','membership.removed')),
  resource_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (organization_id,id),
  FOREIGN KEY (organization_id,actor_id) REFERENCES organization_memberships(organization_id,user_id)
);
CREATE INDEX audits_by_org_created ON audit_events(organization_id,created_at DESC,id);
