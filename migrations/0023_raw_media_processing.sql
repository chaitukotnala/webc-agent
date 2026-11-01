-- Additive, local-only F6 journal. No existing asset is promoted or rewritten.
CREATE TABLE media_processing_jobs (
 organization_id TEXT NOT NULL,
 id TEXT NOT NULL,
 actor_id TEXT NOT NULL,
 raw_intent TEXT NOT NULL,
 output_intent TEXT NOT NULL,
 source_key TEXT NOT NULL,
 source_hash TEXT NOT NULL CHECK(length(source_hash)=64),
 source_bytes INTEGER NOT NULL CHECK(source_bytes BETWEEN 1 AND 2000000),
 original_asset TEXT,
 state TEXT NOT NULL CHECK(state IN ('raw_pending','raw_ready','processing','received','verified','complete','failed','deleted')),
 policy TEXT NOT NULL,
 processor_version TEXT NOT NULL,
 attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 3),
 lease TEXT,
 lease_until INTEGER NOT NULL DEFAULT 0,
 output_asset TEXT,
 output_key TEXT,
 output_hash TEXT,
 width INTEGER,
 height INTEGER,
 created_at INTEGER NOT NULL,
 updated_at INTEGER NOT NULL,
 PRIMARY KEY(organization_id,id),
 UNIQUE(organization_id,raw_intent),
 UNIQUE(organization_id,output_intent),
 UNIQUE(organization_id,original_asset,policy,processor_version),
 FOREIGN KEY(organization_id,original_asset) REFERENCES media_assets(organization_id,id),
 FOREIGN KEY(organization_id,raw_intent) REFERENCES media_upload_intents(organization_id,id),
 FOREIGN KEY(organization_id,output_intent) REFERENCES media_upload_intents(organization_id,id),
 FOREIGN KEY(organization_id,output_asset) REFERENCES media_assets(organization_id,id),
 CHECK(state<>'complete' OR (output_asset IS NOT NULL AND output_key IS NOT NULL AND length(output_hash)=64 AND width>0 AND height>0))
);
CREATE TRIGGER media_processing_binding BEFORE UPDATE OF organization_id,id,actor_id,raw_intent,output_intent,source_key,source_hash,source_bytes,original_asset,policy,processor_version ON media_processing_jobs BEGIN
 SELECT RAISE(ABORT,'Immutable processing binding');
END;
CREATE TABLE media_processing_evidence (
 organization_id TEXT NOT NULL, job_id TEXT NOT NULL, output_asset TEXT NOT NULL,
 source_key TEXT NOT NULL, source_hash TEXT NOT NULL, output_key TEXT NOT NULL, output_hash TEXT NOT NULL,
 metadata_hash TEXT NOT NULL, policy TEXT NOT NULL, processor_version TEXT NOT NULL,
 evidence_version INTEGER NOT NULL CHECK(evidence_version=1), assurance TEXT NOT NULL CHECK(assurance='unaccepted'),
 created_at INTEGER NOT NULL,
 PRIMARY KEY(organization_id,job_id), UNIQUE(organization_id,output_asset),
 FOREIGN KEY(organization_id,job_id) REFERENCES media_processing_jobs(organization_id,id),
 FOREIGN KEY(organization_id,output_asset) REFERENCES media_assets(organization_id,id)
);
CREATE TRIGGER media_processing_evidence_update BEFORE UPDATE ON media_processing_evidence BEGIN
 SELECT RAISE(ABORT,'Immutable processing evidence');
END;
CREATE TRIGGER media_processing_evidence_delete BEFORE DELETE ON media_processing_evidence BEGIN
 SELECT RAISE(ABORT,'Immutable processing evidence');
END;
CREATE TABLE media_processing_events (
 organization_id TEXT NOT NULL,
 job_id TEXT NOT NULL,
 id TEXT NOT NULL,
 state TEXT NOT NULL,
 created_at INTEGER NOT NULL,
 PRIMARY KEY(organization_id,id),
 FOREIGN KEY(organization_id,job_id) REFERENCES media_processing_jobs(organization_id,id)
);
CREATE TRIGGER media_processing_event_update BEFORE UPDATE ON media_processing_events BEGIN
 SELECT RAISE(ABORT,'Immutable processing event');
END;
CREATE TRIGGER media_processing_event_delete BEFORE DELETE ON media_processing_events BEGIN
 SELECT RAISE(ABORT,'Immutable processing event');
END;
