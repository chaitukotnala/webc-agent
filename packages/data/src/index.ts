import type { D1Database, D1PreparedStatement } from '@cloudflare/workers-types';
import { HttpError, type Identity } from '@aiwebc/identity';
import type { Principal } from '@aiwebc/security';

export type Role = 'owner' | 'admin' | 'member';
type Operation = 'read' | 'write' | 'manage';
export interface Organization { id: string; name: string; role: Role }
export interface Draft {
  id: string; title: string; body: string; provider: 'instagram'; status: 'draft';
  version: number; created_at: string; updated_at: string;
}
export interface DraftInput { title: string; body: string }
const unavailable = () => new HttpError(404, 'Resource unavailable');
const roles = { read: "'owner','admin','member'", write: "'owner','admin'", manage: "'owner'" } as const;

function requireName(name: string): string {
  const value = name.trim();
  if (value.length < 1 || value.length > 80) throw new HttpError(400, 'Invalid organization name');
  return value;
}

function requireDraft(input: DraftInput): DraftInput {
  const title = input.title.trim();
  const body = input.body.trim();
  if (title.length < 1 || title.length > 120 || body.length < 1 || body.length > 2200)
    throw new HttpError(400, 'Invalid draft');
  return { title, body };
}

/** Every SQL access to an organization repeats the live membership gate.
 * No membership cache; conditional writes and their audit event share a D1 transaction. */
export class Store {
  readonly #db: D1Database;
  readonly #identity: Identity;
  constructor(db: D1Database, identity: Identity) { this.#db = db; this.#identity = identity; }
  #gate(operation: Operation): string {
    return `EXISTS (SELECT 1 FROM organization_memberships m
      JOIN users u ON u.id=m.user_id JOIN organizations o ON o.id=m.organization_id
      WHERE m.organization_id=? AND m.user_id=? AND m.status='active'
      AND u.status='active' AND o.status='active' AND m.role IN (${roles[operation]}))`;
  }
  #statement(sql: string, values: unknown[]): D1PreparedStatement {
    return this.#db.prepare(sql).bind(...values);
  }
  async registerSelf(): Promise<void> {
    if(this.#identity.execution)throw unavailable();
    await this.#statement('INSERT INTO users(id) VALUES (?) ON CONFLICT(id) DO NOTHING', [this.#identity.subject]).run();
    const user = await this.#statement("SELECT id FROM users WHERE id=? AND status='active'", [this.#identity.subject]).first();
    if (!user) throw new HttpError(403, 'Account unavailable');
  }
  async organizations(): Promise<Organization[]> {
    if(this.#identity.execution)throw unavailable();
    const { results } = await this.#statement(`SELECT o.id,o.name,m.role FROM organizations o
      JOIN organization_memberships m ON m.organization_id=o.id JOIN users u ON u.id=m.user_id
      WHERE m.user_id=? AND m.status='active' AND u.status='active' AND o.status='active' ORDER BY o.name LIMIT 100`,
      [this.#identity.subject]).all<Organization>();
    return results;
  }
  async principal(org: string, operation: Operation = 'read'): Promise<Principal> {
    if(this.#identity.execution&&this.#identity.execution.organizationId!==org)throw unavailable();
    const row = await this.#statement(`SELECT role FROM organization_memberships
      WHERE organization_id=? AND user_id=? AND ${this.#gate(operation)}`,
      [org, this.#identity.subject, org, this.#identity.subject]).first<{ role: Role }>();
    if (!row) throw unavailable();
    const principalRole = row.role === 'owner' ? 'admin' : 'editor';
    return Object.freeze({ subject: this.#identity.subject, tenantId: org, role: principalRole,
      scopes: Object.freeze(['connections:read', 'posts:preview'] as const) });
  }
  #audit(org: string, action: string, resource: string): D1PreparedStatement {
    return this.#statement(`INSERT INTO audit_events(organization_id,id,actor_id,action,resource_id)
      SELECT ?,?,?,?,? WHERE changes()=1`, [org, crypto.randomUUID(), this.#identity.subject, action, resource]);
  }
  async createOrganization(name: string): Promise<Organization> {
    if(this.#identity.execution)throw unavailable();
    name = requireName(name);
    const id = crypto.randomUUID();
    const subject = this.#identity.subject;
    const result = await this.#db.batch([
      this.#statement(`INSERT INTO organizations(id,name) SELECT ?,? WHERE EXISTS
        (SELECT 1 FROM users WHERE id=? AND status='active')`,
        [id, name, subject]),
      this.#statement(`INSERT INTO organization_memberships(organization_id,user_id,role)
        SELECT ?,?,'owner' WHERE EXISTS(SELECT 1 FROM organizations WHERE id=?)`, [id, subject, id]),
      this.#audit(id, 'organization.created', id)
    ]);
    if (!result[0]?.meta.changes) throw new HttpError(403, 'Workspace creation unavailable');
    return { id, name, role: 'owner' };
  }
  async drafts(org: string): Promise<Draft[]> {
    if(this.#identity.execution)throw unavailable();
    await this.principal(org);
    const result = await this.#statement(`SELECT id,title,body,provider,status,version,created_at,updated_at
      FROM content_drafts WHERE organization_id=? AND ${this.#gate('read')}
      ORDER BY updated_at DESC,id LIMIT 100`, [org, org, this.#identity.subject]).all<Draft>();
    return result.results;
  }
  async draft(org: string, id: string): Promise<Draft> {
    const scope=this.#identity.execution;
    if(scope&&!await this.#statement(`SELECT 1 FROM publishing_scheduler_runs r JOIN photo_jobs j ON j.organization_id=r.organization_id AND j.id=r.job_id
      JOIN photo_approvals a ON a.organization_id=j.organization_id AND a.id=j.approval_id WHERE r.id=? AND r.organization_id=? AND r.job_id=?
      AND r.owner_id=? AND r.finished_at IS NULL AND a.draft_id=?`,[scope.runId,org,scope.jobId,this.#identity.subject,id]).first())throw unavailable();
    await this.principal(org);
    const row = await this.#statement(`SELECT id,title,body,provider,status,version,created_at,updated_at
      FROM content_drafts WHERE organization_id=? AND id=? AND ${this.#gate('read')}`,
      [org, id, org, this.#identity.subject]).first<Draft>();
    if (!row) throw unavailable();
    return row;
  }
  async createDraft(org: string, input: DraftInput): Promise<Draft> {
    if(this.#identity.execution)throw unavailable();
    await this.principal(org, 'write');
    input = requireDraft(input);
    const id = crypto.randomUUID();
    const result = await this.#db.batch([
      this.#statement(`INSERT INTO content_drafts(organization_id,id,title,body,created_by)
        SELECT ?,?,?,?,? WHERE ${this.#gate('write')}`,
        [org, id, input.title, input.body, this.#identity.subject, org, this.#identity.subject]),
      this.#audit(org, 'draft.created', id)
    ]);
    if (!result[0]?.meta.changes) throw unavailable();
    return this.draft(org, id);
  }
  async updateDraft(org: string, id: string, input: DraftInput, version: number): Promise<Draft> {
    if(this.#identity.execution)throw unavailable();
    await this.principal(org, 'write');
    input = requireDraft(input);
    if (!Number.isSafeInteger(version) || version < 1) throw new HttpError(400, 'Invalid draft version');
    const result = await this.#db.batch([
      this.#statement(`UPDATE content_drafts SET title=?,body=?,version=version+1,
        updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')
        WHERE organization_id=? AND id=? AND version=? AND ${this.#gate('write')}`,
        [input.title, input.body, org, id, version, org, this.#identity.subject]),
      this.#audit(org, 'draft.updated', id)
    ]);
    if (!result[0]?.meta.changes) throw unavailable();
    return this.draft(org, id);
  }
  async deleteDraft(org: string, id: string, version: number): Promise<void> {
    if(this.#identity.execution)throw unavailable();
    await this.principal(org, 'write');
    if (!Number.isSafeInteger(version) || version < 1) throw new HttpError(400, 'Invalid draft version');
    const result = await this.#db.batch([
      this.#statement(`DELETE FROM content_drafts WHERE organization_id=? AND id=? AND version=? AND ${this.#gate('write')}`,
        [org, id, version, org, this.#identity.subject]),
      this.#audit(org, 'draft.deleted', id)
    ]);
    if (!result[0]?.meta.changes) throw unavailable();
  }
  async members(org: string) {
    if(this.#identity.execution)throw unavailable();
    await this.principal(org, 'manage');
    const result = await this.#statement(`SELECT user_id,role,status FROM organization_memberships
      WHERE organization_id=? AND ${this.#gate('manage')} ORDER BY user_id LIMIT 100`,
      [org, org, this.#identity.subject]).all<{ user_id: string; role: Role; status: string }>();
    return result.results;
  }
  async setMember(org: string, user: string, role: Role): Promise<void> {
    if(this.#identity.execution)throw unavailable();
    await this.principal(org, 'manage');
    if (!user.startsWith('user_') || !['owner', 'admin', 'member'].includes(role))
      throw new HttpError(400, 'Invalid membership');
    const result = await this.#db.batch([
      this.#statement(`INSERT INTO organization_memberships(organization_id,user_id,role,status)
        SELECT ?,?,?,'active' WHERE ${this.#gate('manage')}
        AND EXISTS(SELECT 1 FROM users WHERE id=? AND status='active')
        ON CONFLICT(organization_id,user_id) DO UPDATE SET role=excluded.role,status='active'
        WHERE organization_memberships.role!='owner' OR organization_memberships.status!='active'
        OR excluded.role='owner' OR (SELECT COUNT(*) FROM organization_memberships
          WHERE organization_id=? AND role='owner' AND status='active')>1`,
        [org, user, role, org, this.#identity.subject, user, org]),
      this.#audit(org, 'membership.changed', user)
    ]);
    if (!result[0]?.meta.changes) throw unavailable();
  }
  async removeMember(org: string, user: string): Promise<void> {
    if(this.#identity.execution)throw unavailable();
    await this.principal(org, 'manage');
    const result = await this.#db.batch([
      this.#statement(`UPDATE organization_memberships SET status='removed'
        WHERE organization_id=? AND user_id=? AND status='active' AND ${this.#gate('manage')}
        AND (role!='owner' OR (SELECT COUNT(*) FROM organization_memberships
          WHERE organization_id=? AND role='owner' AND status='active')>1)`,
        [org, user, org, this.#identity.subject, org]),
      this.#audit(org, 'membership.removed', user)
    ]);
    if (!result[0]?.meta.changes) throw unavailable();
  }
  async audits(org: string) {
    if(this.#identity.execution)throw unavailable();
    await this.principal(org, 'read');
    const result = await this.#statement(`SELECT id,actor_id,action,resource_id,created_at FROM audit_events
      WHERE organization_id=? AND ${this.#gate('read')} ORDER BY created_at DESC,id LIMIT 100`,
      [org, org, this.#identity.subject]).all();
    return result.results;
  }
}
export { InstagramStore, INSTAGRAM_REFRESH_MIN_AGE_MS, INSTAGRAM_REFRESH_LEASE_MS, type PendingInstagram, type StoredInstagram,
  type InstagramRefreshLease, type InstagramLifecycle, InstagramProviderStore, INSTAGRAM_PROVIDER_SKEW_MS,
  type InstagramDeletionRecord, type InstagramPublishingState, type PendingInstagramPublishingUpgrade,
  type InstagramPublishingGrantRecord, type InstagramPublishingCapability } from './instagram.ts';
export { M3MockStore, type MockJob } from './m3-mock.ts';
export { PhotoPublishingStore, photoDigest, photoSchedule, type PhotoInput, type PhotoManifest, type PhotoJob } from './photo-publishing.ts';
export { MediaStore, MemoryMediaStorageAdapter, sharedMediaStorage, type MediaAssetRecord,
  type MediaUploadIntent, type MediaStorageAdapter } from './media-store.ts';
export { type MediaLimits } from './media-store.ts';
export { MediaIntegrityError, verifyMediaBytes, storedObjectContentType, type DurableMediaStorage,
  type ObjectIdentity, type ObjectReceipt, type CreateOutcome, type StoredMediaContentType } from './media-storage.ts';
export { R2MediaStorageAdapter } from './r2-media-storage.ts';
export { ContentGenerationStore, type QuotaStatus } from './content-generation-store.ts';
