import type {D1Database} from '@cloudflare/workers-types';
import type {Identity} from '@aiwebc/identity';
import {HttpError} from '@aiwebc/identity';
import {Store} from '@aiwebc/data';

export async function mediaOperationalStatus(db:D1Database,identity:Identity,org:string,now=Date.now()){
 if(identity.execution)throw new HttpError(403,'Operations unavailable');await new Store(db,identity).principal(org,'manage');
 const summary=await db.prepare(`SELECT
  (SELECT COUNT(*) FROM media_object_operations WHERE organization_id=? AND state NOT IN ('ready','deleted')) AS mediaRecovery,
  (SELECT COUNT(*) FROM media_verifications WHERE organization_id=? AND state IN ('pending','verifying')) AS verificationPending,
  (SELECT COUNT(*) FROM media_verifications WHERE organization_id=? AND state IN ('rejected','blocked')) AS verificationBlocked,
  (SELECT COUNT(*) FROM publishing_scheduler_runs WHERE organization_id=? AND finished_at IS NULL AND expires_at<=?) AS staleServiceRuns,
  (SELECT COUNT(*) FROM publishing_scheduler_backoff WHERE organization_id=? AND failures>0) AS schedulerBackoff,
  (SELECT COUNT(*) FROM photo_executions WHERE organization_id=? AND state IN ('creating','publishing','create_unknown','publish_unknown','published_reference_pending')) AS unresolvedOutcomes,
  (SELECT COUNT(*) FROM media_delivery_verified WHERE organization_id=? AND expires_at<=? AND retired_at IS NULL) AS expiredCapabilities`)
  .bind(org,org,org,org,now,org,org,org,now).first();
 await new Store(db,identity).principal(org,'manage');return {summary,livePublishingEnabled:false,mediaEgressEnabled:false};
}
/** Explicit owner maintenance; immutable evidence and uncertain-job pins are never deleted. */
export async function maintainMediaEvidence(db:D1Database,identity:Identity,org:string,now=Date.now()){
 if(identity.execution)throw new HttpError(403,'Operations unavailable');await new Store(db,identity).principal(org,'manage');
 const gate=`EXISTS(SELECT 1 FROM organization_memberships m JOIN users u ON u.id=m.user_id JOIN organizations o ON o.id=m.organization_id
  WHERE m.organization_id=? AND m.user_id=? AND m.role='owner' AND m.status='active' AND u.status='active' AND o.status='active')`;
 const q=(s:string,args:unknown[])=>db.prepare(s).bind(...args);
 const result=await db.batch([
  q(`UPDATE publishing_scheduler_runs SET finished_at=?,outcome='interrupted' WHERE id IN(SELECT id FROM publishing_scheduler_runs WHERE organization_id=? AND finished_at IS NULL AND expires_at<=? ORDER BY expires_at LIMIT 20) AND ${gate}`,[now,org,now,org,identity.subject]),
  q(`UPDATE media_verifications SET state=CASE WHEN attempts>=3 THEN 'blocked' ELSE 'pending' END,reason='interrupted',lease=NULL,lease_until=0,next_at=?,updated_at=?
   WHERE id IN(SELECT id FROM media_verifications WHERE organization_id=? AND state='verifying' AND lease_until<=? ORDER BY lease_until LIMIT 20) AND ${gate}`,[now+60000,now,org,now,org,identity.subject]),
  q(`INSERT INTO media_delivery_verified_events SELECT lower(hex(randomblob(16))),token_hash,'retired','NONE',? FROM media_delivery_verified
    WHERE token_hash IN(SELECT token_hash FROM media_delivery_verified WHERE organization_id=? AND expires_at<=? AND retired_at IS NULL ORDER BY expires_at LIMIT 20) AND ${gate}`,[now,org,now,org,identity.subject]),
  q(`UPDATE media_delivery_verified SET retired_at=? WHERE token_hash IN(SELECT token_hash FROM media_delivery_verified WHERE organization_id=? AND expires_at<=? AND retired_at IS NULL ORDER BY expires_at LIMIT 20) AND ${gate}`,[now,org,now,org,identity.subject])]);
 return {serviceRuns:result[0]?.meta.changes??0,verifications:result[1]?.meta.changes??0,capabilities:result[3]?.meta.changes??0};
}
