-- Shared nonce consumption is independent of signing-key identity.
CREATE TABLE processor_replay_claims (
 environment TEXT NOT NULL CHECK(environment IN ('local','staging')),
 nonce TEXT NOT NULL CHECK(length(nonce)=36),
 expires_at INTEGER NOT NULL,
 PRIMARY KEY(environment,nonce)
);
CREATE INDEX processor_replay_expiry ON processor_replay_claims(expires_at);

CREATE TRIGGER media_processing_terminal_tombstone BEFORE UPDATE OF state ON media_processing_jobs
WHEN OLD.state='deleted' AND NEW.state<>'deleted' BEGIN
 SELECT RAISE(ABORT,'Processing job is deleted');
END;
