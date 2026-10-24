ALTER TABLE instagram_credentials ADD COLUMN connection_generation INTEGER NOT NULL DEFAULT 1 CHECK(connection_generation>=1);
ALTER TABLE instagram_publishing_oauth_transactions ADD COLUMN expected_grant_version INTEGER NOT NULL DEFAULT -1;
ALTER TABLE instagram_publishing_oauth_transactions ADD COLUMN outcome TEXT NOT NULL DEFAULT 'pending'
  CHECK(outcome IN ('pending','missing_permission','revoked','identity_unverified'));

UPDATE instagram_publishing_grants SET state='identity_unverified' WHERE state='verified';

CREATE TRIGGER instagram_connection_identity_generation
AFTER UPDATE OF provider_user_hash, connected_at ON instagram_credentials
WHEN NEW.provider_user_hash IS NOT OLD.provider_user_hash OR NEW.connected_at IS NOT OLD.connected_at
BEGIN
  UPDATE instagram_credentials SET connection_generation=OLD.connection_generation+1,
    refresh_lease=NULL, refresh_lease_until=NULL
    WHERE organization_id=NEW.organization_id AND id=NEW.id;
END;
