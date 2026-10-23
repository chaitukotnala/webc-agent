import type { D1Database } from '@cloudflare/workers-types';
import { HttpError, type Identity } from '@aiwebc/identity';
import { Store } from './index.ts';

const unavailable = () => new HttpError(404, 'Resource unavailable');
const fixture = 'synthetic-photo-v1';
const day = 86_400_000;
export interface MockJob { id: string; approval_id: string; state: 'scheduled' | 'simulated' | 'canceled' | 'blocked' }

/** Deliberately has no fetch, credentials, live adapter or externally supplied media URL.
 * Identity must come from the existing verified server authentication boundary. */
export class M3MockStore {
  readonly #db: D1Database;
  readonly #identity: Identity;
  readonly #now: () => number;
  constructor(db: D1Database, identity: Identity, now: () => number = Date.now) {
    this.#db = db; this.#identity = identity; this.#now = now;
  }
  #gate(): string {
    return `EXISTS (SELECT 1 FROM organization_memberships m JOIN users u ON u.id=m.user_id
      JOIN organizations o ON o.id=m.organization_id WHERE m.organization_id=? AND m.user_id=?
      AND m.role='owner' AND m.status='active' AND u.status='active' AND o.status='active')`;
  }
  #sql(query: string, args: unknown[]) { return this.#db.prepare(query).bind(...args); }
  #audit(org: string, id: string, action: string, now: number) {
    return this.#sql(`INSERT INTO m3_mock_audit SELECT ?,?,?,?,?,? WHERE changes()=1`,
      [org, crypto.randomUUID(), this.#identity.subject, id, action, now]);
  }
  async preview(org: string, draftId: string, dueAt: number) {
    await new Store(this.#db, this.#identity).principal(org, 'manage');
    const now = this.#now();
    if (!Number.isSafeInteger(dueAt) || dueAt < now - 60_000 || dueAt > now + 7 * day)
      throw new HttpError(400, 'Schedule must be within seven days');
    const draft = await new Store(this.#db, this.#identity).draft(org, draftId);
    const manifest = { mode: 'local-simulation' as const, organizationId: org, draftId,
      version: draft.version, caption: draft.body, media: fixture, account: 'synthetic-account-v1', dueAt };
    const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(manifest)));
    const digest = Array.from(new Uint8Array(bytes), value => value.toString(16).padStart(2, '0')).join('');
    return { manifest, digest, warning: 'Synthetic photo only. This does not publish to Instagram.' };
  }
  async approve(org: string, draftId: string, dueAt: number, expectedDigest: string) {
    const preview = await this.preview(org, draftId, dueAt);
    if (expectedDigest !== preview.digest) throw new HttpError(409, 'Preview changed; review again');
    const id = crypto.randomUUID(), now = this.#now();
    const result = await this.#db.batch([
      this.#sql(`INSERT INTO m3_mock_approvals
        (organization_id,id,draft_id,draft_version,actor_id,digest,due_at,expires_at)
        SELECT ?,?,?,?,?,?,?,? WHERE ${this.#gate()} AND EXISTS
        (SELECT 1 FROM content_drafts WHERE organization_id=? AND id=? AND version=? AND body=?)`,
      [org,id,draftId,preview.manifest.version,this.#identity.subject,preview.digest,dueAt,dueAt+900_000,
        org,this.#identity.subject,org,draftId,preview.manifest.version,preview.manifest.caption]),
      this.#audit(org,id,'approved',now)
    ]);
    if (!result[0]?.meta.changes) throw unavailable();
    return { id, digest: preview.digest, mode: 'local-simulation' as const };
  }
  async jobs(org: string): Promise<MockJob[]> {
    await new Store(this.#db,this.#identity).principal(org,'manage');
    const rows = await this.#sql(`SELECT id,approval_id,state FROM m3_mock_jobs
      WHERE organization_id=? AND ${this.#gate()} ORDER BY created_at DESC,id LIMIT 100`,
    [org,org,this.#identity.subject]).all<MockJob>();
    return rows.results;
  }
  async audits(org: string) {
    await new Store(this.#db,this.#identity).principal(org,'manage');
    return (await this.#sql(`SELECT action,resource_id,created_at FROM m3_mock_audit
      WHERE organization_id=? AND ${this.#gate()} ORDER BY created_at DESC,id LIMIT 100`,
    [org,org,this.#identity.subject]).all<{action:string;resource_id:string;created_at:number}>()).results;
  }
  async enqueue(org: string, approvalId: string, key: string) {
    await new Store(this.#db,this.#identity).principal(org,'manage');
    if (!/^[A-Za-z0-9_-]{8,100}$/.test(key)) throw new HttpError(400,'Invalid idempotency key');
    const existing = await this.#sql(`SELECT id,approval_id,state FROM m3_mock_jobs
      WHERE organization_id=? AND idempotency_key=? AND ${this.#gate()}`,
    [org,key,org,this.#identity.subject]).first<MockJob>();
    if (existing) {
      if (existing.approval_id !== approvalId) throw new HttpError(409,'Idempotency key conflict');
      return existing;
    }
    const id = crypto.randomUUID(), now = this.#now();
    const result = await this.#db.batch([
      this.#sql(`INSERT OR IGNORE INTO m3_mock_jobs
        (organization_id,id,approval_id,idempotency_key,state,created_at)
        SELECT ?,?,?,?,'scheduled',? WHERE ${this.#gate()} AND EXISTS
        (SELECT 1 FROM m3_mock_approvals a JOIN content_drafts d ON
        d.organization_id=a.organization_id AND d.id=a.draft_id
        WHERE a.organization_id=? AND a.id=? AND a.actor_id=? AND a.consumed=0
        AND a.expires_at>? AND d.version=a.draft_version)
        AND (SELECT COUNT(*) FROM m3_mock_jobs WHERE organization_id=? AND created_at>?)<10`,
      [org,id,approvalId,key,now,org,this.#identity.subject,org,approvalId,this.#identity.subject,now,org,now-day]),
      this.#audit(org,id,'scheduled',now),
      this.#sql(`UPDATE m3_mock_approvals SET consumed=1 WHERE organization_id=? AND id=?
        AND EXISTS(SELECT 1 FROM m3_mock_jobs WHERE organization_id=? AND id=?)`,[org,approvalId,org,id])
    ]);
    if (!result[0]?.meta.changes) {
      const race = await this.#sql(`SELECT id,approval_id,state FROM m3_mock_jobs
        WHERE organization_id=? AND idempotency_key=? AND ${this.#gate()}`,
      [org,key,org,this.#identity.subject]).first<MockJob>();
      if (race?.approval_id === approvalId) return race;
      throw new HttpError(409,'Approval unavailable or daily simulation budget reached');
    }
    return { id,approval_id:approvalId,state:'scheduled' as const };
  }
  async dispatch(org: string, id: string) {
    await new Store(this.#db,this.#identity).principal(org,'manage');
    const now = this.#now();
    // One atomic simulated side effect. This is NOT a model for atomic real Meta publishing.
    await this.#db.batch([
      this.#sql(`UPDATE m3_mock_jobs SET state=CASE WHEN EXISTS(
        SELECT 1 FROM m3_mock_approvals a JOIN content_drafts d ON
        d.organization_id=a.organization_id AND d.id=a.draft_id
        JOIN organization_memberships m ON m.organization_id=a.organization_id AND m.user_id=a.actor_id
        JOIN users u ON u.id=m.user_id
        WHERE a.organization_id=m3_mock_jobs.organization_id AND a.id=m3_mock_jobs.approval_id
        AND a.expires_at>? AND d.version=a.draft_version
        AND m.status='active' AND m.role='owner' AND u.status='active') THEN 'simulated' ELSE 'blocked' END,
        completed_at=? WHERE organization_id=? AND id=? AND state='scheduled' AND ${this.#gate()}
        AND EXISTS(SELECT 1 FROM m3_mock_approvals a WHERE a.organization_id=?
          AND a.id=m3_mock_jobs.approval_id AND a.due_at<=?)`,
      [now,now,org,id,org,this.#identity.subject,org,now]),
      this.#sql(`INSERT INTO m3_mock_audit SELECT ?,?,?,id,state,? FROM m3_mock_jobs
        WHERE organization_id=? AND id=? AND changes()=1`,
      [org,crypto.randomUUID(),this.#identity.subject,now,org,id])
    ]);
    const job = (await this.jobs(org)).find(item => item.id===id);
    if (!job) throw unavailable();
    return job;
  }
  async cancel(org: string, id: string) {
    await new Store(this.#db,this.#identity).principal(org,'manage');
    const now = this.#now();
    await this.#db.batch([
      this.#sql(`UPDATE m3_mock_jobs SET state='canceled',completed_at=?
        WHERE organization_id=? AND id=? AND state='scheduled' AND ${this.#gate()}`,
      [now,org,id,org,this.#identity.subject]), this.#audit(org,id,'canceled',now)
    ]);
    const job = (await this.jobs(org)).find(item=>item.id===id);
    if (!job) throw unavailable();
    return job;
  }
}
