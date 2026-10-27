import type { D1Database, D1PreparedStatement } from '@cloudflare/workers-types';
import { HttpError, type Identity } from '@aiwebc/identity';

const unavailable = () => new HttpError(404, 'Connection unavailable');
const refreshUnavailable = () => new HttpError(409, 'Credential refresh unavailable');
/** Meta: a long-lived token can be refreshed only once it is at least 24 hours old (and unexpired). */
export const INSTAGRAM_REFRESH_MIN_AGE_MS = 24 * 3_600_000;
export const INSTAGRAM_REFRESH_LEASE_MS = 60_000;
const REFRESH_DUE_WINDOW_MS = 10 * 86_400_000;
export interface PendingInstagram {
  state_hash: string; connection_id: string; redirect_uri: string; expires_at: number;
}
export interface StoredInstagram {
  id: string; ciphertext: string; expires_at: number;
}
export interface InstagramRefreshLease { lease: string; version: number; ciphertext: string }
/** Non-secret lifecycle view; safe to return to an authorized owner/admin. */
export interface InstagramLifecycle {
  id: string; kind: 'short' | 'long'; expiresAt: number; expired: boolean;
  refreshableAt: number | null; refreshDue: boolean; refreshing: boolean;
}

export type InstagramPublishingState = 'pending' | 'verified' | 'missing_permission' | 'expired' | 'revoked' | 'identity_unverified';

export interface PendingInstagramPublishingUpgrade {
  state_hash: string;
  connection_id: string;
  connection_generation: number;
  expected_grant_version: number;
  redirect_uri: string;
  expires_at: number;
  provider_user_hash: string;
}

export interface InstagramPublishingGrantRecord {
  organization_id: string;
  connection_id: string;
  actor_id: string;
  state: InstagramPublishingState;
  granted_scopes: string;
  account_type: 'BUSINESS' | 'CREATOR' | 'UNKNOWN';
  publishing_account_id: string | null;
  app_scoped_user_id: string | null;
  connection_generation: number;
  version: number;
  ciphertext: string | null;
  expires_at: number | null;
  issued_at: number | null;
  verified_at: number | null;
  provider_version: string;
  created_at: number;
  updated_at: number;
}

export interface InstagramPublishingCapability {
  connectionId: string;
  canPublish: boolean;
  state: InstagramPublishingState | 'unlinked';
  accountType: 'BUSINESS' | 'CREATOR' | 'UNKNOWN' | null;
  publishingAccountId: string | null;
  expiresAt: number | null;
  expired: boolean;
  reasons: string[];
}

/** Internal credential boundary. Never serialize these rows into API/tool responses. */
export class InstagramStore {
  readonly #db: D1Database;
  readonly #identity: Identity;
  constructor(db: D1Database, identity: Identity) { this.#db = db; this.#identity = identity; }
  #sql(sql: string, values: unknown[]): D1PreparedStatement {
    if(this.#identity.execution && !/^\s*SELECT\b/i.test(sql))throw unavailable();
    return this.#db.prepare(sql).bind(...values);
  }
  #gate(): string {
    return `EXISTS(SELECT 1 FROM organization_memberships m JOIN users u ON u.id=m.user_id
      JOIN organizations o ON o.id=m.organization_id WHERE m.organization_id=? AND m.user_id=?
      AND m.status='active' AND m.role IN ('owner','admin') AND u.status='active' AND o.status='active')`;
  }
  #ownerGate(): string {
    return `EXISTS(SELECT 1 FROM organization_memberships m JOIN users u ON u.id=m.user_id
      JOIN organizations o ON o.id=m.organization_id WHERE m.organization_id=? AND m.user_id=?
      AND m.status='active' AND m.role='owner' AND u.status='active' AND o.status='active')`;
  }
  #audit(org: string, action: string, resource: string): D1PreparedStatement {
    return this.#sql(`INSERT INTO instagram_audit_events(organization_id,id,actor_id,action,resource_id)
      SELECT ?,?,?,?,? WHERE changes()=1`, [org, crypto.randomUUID(), this.#identity.subject, action, resource]);
  }
  async authorize(org: string): Promise<void> {
    if(this.#identity.execution&&this.#identity.execution.organizationId!==org)throw unavailable();
    const row = await this.#sql(`SELECT 1 WHERE ${this.#gate()}`, [org, this.#identity.subject]).first();
    if (!row) throw unavailable();
  }
  async start(org: string, stateHash: string, redirect: string, connection: string, now: number, browserHash: string): Promise<void> {
    const result = await this.#db.batch([
      this.#sql('DELETE FROM instagram_oauth_transactions WHERE organization_id=? AND expires_at<=? AND ' + this.#gate(),
        [org, now, org, this.#identity.subject]),
      this.#sql(`INSERT INTO instagram_oauth_transactions
        (organization_id,state_hash,actor_id,provider,redirect_uri,connection_id,expires_at,consent,browser_nonce_hash)
        SELECT ?,?,?,'instagram',?,?,?,'profile-v1',? WHERE ${this.#gate()}
        AND (SELECT COUNT(*) FROM instagram_oauth_transactions WHERE organization_id=?)<5`,
        [org, stateHash, this.#identity.subject, redirect, connection, now + 600_000, browserHash, org, this.#identity.subject, org]),
      this.#audit(org, 'oauth.started', connection)
    ]);
    if (!result[1]?.meta.changes) throw new HttpError(429, 'Connection attempt unavailable');
  }
  async consume(org: string, stateHash: string, redirect: string, now: number, browserHash: string): Promise<PendingInstagram> {
    const result = await this.#db.batch([
      this.#sql(`UPDATE instagram_oauth_transactions SET consumed=1
        WHERE organization_id=? AND state_hash=? AND actor_id=? AND provider='instagram'
        AND redirect_uri=? AND browser_nonce_hash=? AND expires_at>? AND consumed=0 AND consent='profile-v1' AND ${this.#gate()}
        RETURNING state_hash,connection_id,redirect_uri,expires_at`,
        [org, stateHash, this.#identity.subject, redirect, browserHash, now, org, this.#identity.subject]),
      // Resource is a fixed label: never record state or authorization codes in audits.
      this.#audit(org, 'oauth.consumed', 'instagram')
    ]);
    const row = result[0]?.results[0] as PendingInstagram | undefined;
    if (!row) throw new HttpError(400, 'Connection attempt expired or invalid');
    return row;
  }
  /** Stores a long-lived credential; issuedAt is local receipt time (conservative for refresh eligibility). */
  async save(org: string, pending: PendingInstagram, ciphertext: string, expires: number, now: number,
    providerUserHash: string): Promise<void> {
    if (!/^[0-9a-f]{64}$/.test(providerUserHash)) throw unavailable();
    const result = await this.#db.batch([
      this.#sql(`INSERT INTO instagram_credentials(organization_id,id,actor_id,ciphertext,expires_at,scope,consent,token_kind,issued_at,version,
        provider_user_hash,connected_at)
        SELECT organization_id,connection_id,actor_id,?,?,'instagram_business_basic','profile-v1','long',?,1,?,?
        FROM instagram_oauth_transactions WHERE organization_id=? AND state_hash=? AND connection_id=?
        AND actor_id=? AND consumed=1 AND expires_at>? AND ${this.#gate()}`,
        [ciphertext, expires, now, providerUserHash, now, org, pending.state_hash, pending.connection_id, this.#identity.subject, now,
          org, this.#identity.subject]),
      this.#audit(org, 'credential.saved', pending.connection_id),
      this.#sql('DELETE FROM instagram_oauth_transactions WHERE organization_id=? AND state_hash=? AND actor_id=? AND ' + this.#gate(),
        [org, pending.state_hash, this.#identity.subject, org, this.#identity.subject])
    ]);
    if (!result[0]?.meta.changes) throw unavailable();
  }
  async credential(org: string, id: string, now: number): Promise<StoredInstagram> {
    if(this.#identity.execution)throw unavailable();
    const row = await this.#sql(`SELECT id,ciphertext,expires_at FROM instagram_credentials
      WHERE organization_id=? AND id=? AND expires_at>? AND consent='profile-v1'
      AND scope='instagram_business_basic' AND ${this.#gate()}`,
      [org, id, now, org, this.#identity.subject]).first<StoredInstagram>();
    if (!row) throw unavailable();
    return row;
  }
  async connections(org: string, now: number): Promise<InstagramLifecycle[]> {
    if(this.#identity.execution)throw unavailable();
    await this.authorize(org);
    const result = await this.#sql(`SELECT id,token_kind,issued_at,expires_at,refresh_lease_until FROM instagram_credentials
      WHERE organization_id=? AND consent='profile-v1' AND scope='instagram_business_basic' AND ${this.#gate()}
      ORDER BY rowid DESC`,
      [org, org, this.#identity.subject]).all<{ id: string; token_kind: 'short' | 'long'; issued_at: number | null;
        expires_at: number; refresh_lease_until: number | null }>();
    return (result.results ?? []).map(row => {
      const expired = row.expires_at <= now;
      const refreshableAt = row.token_kind === 'long' && row.issued_at !== null ? row.issued_at + INSTAGRAM_REFRESH_MIN_AGE_MS : null;
      return {
        id: row.id, kind: row.token_kind, expiresAt: row.expires_at, expired, refreshableAt,
        refreshDue: !expired && refreshableAt !== null && now >= refreshableAt && row.expires_at - now <= REFRESH_DUE_WINDOW_MS,
        refreshing: row.refresh_lease_until !== null && row.refresh_lease_until > now
      };
    });
  }
  async lifecycle(org: string, id: string, now: number): Promise<InstagramLifecycle> {
    if(this.#identity.execution)throw unavailable();
    const row = await this.#sql(`SELECT id,token_kind,issued_at,expires_at,refresh_lease_until FROM instagram_credentials
      WHERE organization_id=? AND id=? AND consent='profile-v1' AND scope='instagram_business_basic' AND ${this.#gate()}`,
      [org, id, org, this.#identity.subject]).first<{ id: string; token_kind: 'short' | 'long'; issued_at: number | null;
        expires_at: number; refresh_lease_until: number | null }>();
    if (!row) throw unavailable();
    const expired = row.expires_at <= now;
    const refreshableAt = row.token_kind === 'long' && row.issued_at !== null ? row.issued_at + INSTAGRAM_REFRESH_MIN_AGE_MS : null;
    return { id: row.id, kind: row.token_kind, expiresAt: row.expires_at, expired, refreshableAt,
      refreshDue: !expired && refreshableAt !== null && now >= refreshableAt && row.expires_at - now <= REFRESH_DUE_WINDOW_MS,
      refreshing: row.refresh_lease_until !== null && row.refresh_lease_until > now };
  }
  /** Single-flight claim: at most one live lease per connection; an expired lease can be taken over. */
  async claimRefresh(org: string, id: string, now: number): Promise<InstagramRefreshLease> {
    await this.credential(org, id, now);
    const lease = crypto.randomUUID();
    const row = await this.#sql(`UPDATE instagram_credentials SET refresh_lease=?, refresh_lease_until=?
      WHERE organization_id=? AND id=? AND token_kind='long' AND issued_at IS NOT NULL AND issued_at<=?
      AND expires_at>? AND consent='profile-v1' AND scope='instagram_business_basic'
      AND (refresh_lease IS NULL OR refresh_lease_until IS NULL OR refresh_lease_until<=?) AND ${this.#gate()}
      RETURNING version,ciphertext`,
      [lease, now + INSTAGRAM_REFRESH_LEASE_MS, org, id, now - INSTAGRAM_REFRESH_MIN_AGE_MS, now, now, org, this.#identity.subject])
      .first<{ version: number; ciphertext: string }>();
    if (!row) throw refreshUnavailable();
    return { lease, version: row.version, ciphertext: row.ciphertext };
  }
  /** Commits only if our lease and version still hold and the actor is still authorized; otherwise the caller discards the token. */
  async commitRefresh(org: string, id: string, claim: InstagramRefreshLease, ciphertext: string, expires: number, now: number): Promise<void> {
    const result = await this.#db.batch([
      this.#sql(`UPDATE instagram_credentials SET ciphertext=?, expires_at=?, issued_at=?, version=version+1,
        refresh_lease=NULL, refresh_lease_until=NULL
        WHERE organization_id=? AND id=? AND token_kind='long' AND version=? AND refresh_lease=? AND ${this.#gate()}`,
        [ciphertext, expires, now, org, id, claim.version, claim.lease, org, this.#identity.subject]),
      this.#audit(org, 'credential.refreshed', id)
    ]);
    if (!result[0]?.meta.changes) throw unavailable();
  }
  /** Releases only this caller's lease; the stored credential is left unchanged. */
  async releaseRefresh(org: string, id: string, claim: InstagramRefreshLease): Promise<void> {
    await this.#db.batch([
      this.#sql(`UPDATE instagram_credentials SET refresh_lease=NULL, refresh_lease_until=NULL
        WHERE organization_id=? AND id=? AND refresh_lease=? AND ${this.#gate()}`,
        [org, id, claim.lease, org, this.#identity.subject]),
      this.#audit(org, 'credential.refresh_failed', id)
    ]);
  }
  /** Durable conservative budget: all attempts (including errors) count, no automatic retries. */
  async reserve(org: string, now: number, connection?: string): Promise<void> {
    const window = Math.floor(now / 60_000) * 60_000;
    const connectionGate = connection ? `AND EXISTS(SELECT 1 FROM instagram_credentials
      WHERE organization_id=? AND id=? AND expires_at>? AND consent='profile-v1')` : '';
    const values: unknown[] = [org, window, org, this.#identity.subject];
    if (connection) values.push(org, connection, now);
    const statements = [
      this.#sql(`INSERT INTO instagram_budgets(organization_id,window_start,calls)
        SELECT ?,?,1 WHERE ${this.#gate()} ${connectionGate}
        ON CONFLICT(organization_id,window_start) DO UPDATE SET calls=calls+1 WHERE calls<20`, values)
    ];
    if (connection) statements.push(this.#audit(org, 'profile.requested', connection));
    const result = await this.#db.batch(statements);
    if (!result[0]?.meta.changes) throw new HttpError(429, 'Provider request unavailable');
  }
  async disconnect(org: string, id: string): Promise<void> {
    await this.authorize(org);
    const hasPublishing = await this.#db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='instagram_publishing_grants'").first();
    const statements: D1PreparedStatement[] = [
      // Cancels pending grants too, so an in-flight exchange cannot resurrect the connection.
      this.#sql('DELETE FROM instagram_oauth_transactions WHERE organization_id=? AND ' + this.#gate(),
        [org, org, this.#identity.subject]),
    ];
    if (hasPublishing) {
      statements.push(
        this.#sql('DELETE FROM instagram_publishing_oauth_transactions WHERE organization_id=? AND connection_id=? AND ' + this.#gate(),
          [org, id, org, this.#identity.subject]),
        this.#sql('DELETE FROM instagram_publishing_grants WHERE organization_id=? AND connection_id=? AND ' + this.#gate(),
          [org, id, org, this.#identity.subject])
      );
    }
    statements.push(
      this.#sql('DELETE FROM instagram_credentials WHERE organization_id=? AND id=? AND ' + this.#gate(),
        [org, id, org, this.#identity.subject]),
      this.#audit(org, 'connection.disconnected', id)
    );
    const result = await this.#db.batch(statements);
    const credChange = result[result.length - 2]?.meta.changes;
    if (!credChange) throw unavailable();
  }
  async startPublishingUpgrade(org: string, connectionId: string, stateHash: string, redirect: string, now: number, browserHash: string): Promise<void> {
    const conn = await this.#sql(`SELECT connection_generation, provider_user_hash FROM instagram_credentials
      WHERE organization_id=? AND id=? AND expires_at>? AND consent='profile-v1' AND ${this.#ownerGate()}`,
      [org, connectionId, now, org, this.#identity.subject]).first<{ connection_generation: number; provider_user_hash: string }>();
    if (!conn) throw unavailable();

    const result = await this.#db.batch([
      this.#sql(`DELETE FROM instagram_publishing_oauth_transactions WHERE organization_id=? AND expires_at<=? AND ${this.#ownerGate()}`,
        [org, now, org, this.#identity.subject]),
      this.#sql(`INSERT INTO instagram_publishing_oauth_transactions
        (organization_id, state_hash, actor_id, connection_id, connection_generation, redirect_uri, requested_scopes, consent, purpose, browser_nonce_hash, expires_at, created_at, expected_grant_version)
        SELECT ?, ?, ?, ?, ?, ?, 'instagram_business_basic,instagram_business_content_publish', 'publishing-v1', 'instagram_publish_upgrade', ?, ?, ?,
          COALESCE((SELECT version FROM instagram_publishing_grants WHERE organization_id=? AND connection_id=? AND verified_at IS NOT NULL),0)
        WHERE ${this.#ownerGate()}
        AND EXISTS(SELECT 1 FROM instagram_credentials WHERE organization_id=? AND id=? AND connection_generation=? AND expires_at>?)
        AND (SELECT COUNT(*) FROM instagram_publishing_oauth_transactions WHERE organization_id=?) < 5`,
        [org, stateHash, this.#identity.subject, connectionId, conn.connection_generation, redirect, browserHash, now + 600_000, now,
          org, connectionId, org, this.#identity.subject, org, connectionId, conn.connection_generation, now, org]),
      this.#audit(org, 'publishing.upgrade_started', connectionId)
    ]);
    if (!result[1]?.meta.changes) throw new HttpError(429, 'Publishing upgrade attempt unavailable');
  }
  async consumePublishingUpgrade(org: string, stateHash: string, redirect: string, now: number, browserHash: string): Promise<PendingInstagramPublishingUpgrade> {
    const result = await this.#db.batch([
      this.#sql(`UPDATE instagram_publishing_oauth_transactions SET consumed=1
        WHERE organization_id=? AND state_hash=? AND actor_id=? AND redirect_uri=? AND browser_nonce_hash=?
        AND expires_at>? AND consumed=0 AND consent='publishing-v1' AND purpose='instagram_publish_upgrade'
        AND expected_grant_version>=0 AND outcome='pending'
        AND requested_scopes='instagram_business_basic,instagram_business_content_publish' AND ${this.#ownerGate()}
        RETURNING state_hash, connection_id, connection_generation, expected_grant_version, redirect_uri, expires_at`,
        [org, stateHash, this.#identity.subject, redirect, browserHash, now, org, this.#identity.subject]),
      this.#audit(org, 'publishing.upgrade_consumed', 'instagram')
    ]);
    const row = result[0]?.results[0] as Omit<PendingInstagramPublishingUpgrade, 'provider_user_hash'> | undefined;
    if (!row) throw new HttpError(400, 'Publishing upgrade attempt expired or invalid');
    const cred = await this.#sql(`SELECT provider_user_hash FROM instagram_credentials
      WHERE organization_id=? AND id=? AND connection_generation=? AND expires_at>? AND ${this.#ownerGate()}`,
      [org, row.connection_id, row.connection_generation, now, org, this.#identity.subject])
      .first<{ provider_user_hash: string }>();
    if (!cred || !cred.provider_user_hash) throw new HttpError(409, 'Connection modified or expired');
    return { ...row, provider_user_hash: cred.provider_user_hash };
  }
  async savePublishingGrant(
    org: string,
    pending: PendingInstagramPublishingUpgrade,
    expectedUserHash: string,
    grant: { scopes: readonly string[]; userId: string },
    profile: { userId: string; username: string; accountType: 'BUSINESS' | 'CREATOR' },
    ciphertext: string,
    expiresAt: number,
    now: number
  ): Promise<void> {
    const scopesJson = JSON.stringify(grant.scopes);
    const result = await this.#db.batch([
      this.#sql(`INSERT INTO instagram_publishing_grants
        (organization_id, connection_id, actor_id, state, granted_scopes, account_type, publishing_account_id, app_scoped_user_id,
         connection_generation, version, ciphertext, expires_at, issued_at, verified_at, provider_version, created_at, updated_at)
        SELECT organization_id, connection_id, actor_id, 'verified', ?, ?, ?, ?, connection_generation, 1, ?, ?, ?, ?, 'v25.0', ?, ?
        FROM instagram_publishing_oauth_transactions
        WHERE organization_id=? AND state_hash=? AND connection_id=? AND actor_id=? AND consumed=1 AND expires_at>?
        AND expected_grant_version=? AND expected_grant_version>=0 AND outcome='pending'
        AND consent='publishing-v1' AND purpose='instagram_publish_upgrade'
        AND EXISTS (
          SELECT 1 FROM instagram_credentials
          WHERE organization_id=? AND id=? AND connection_generation=? AND provider_user_hash=? AND expires_at>?
        )
        AND (EXISTS(SELECT 1 FROM instagram_publishing_grants WHERE organization_id=? AND connection_id=?) OR expected_grant_version=0)
        AND ${this.#ownerGate()}
        ON CONFLICT(organization_id, connection_id) DO UPDATE SET
          actor_id=excluded.actor_id,
          state='verified',
          granted_scopes=excluded.granted_scopes,
          account_type=excluded.account_type,
          publishing_account_id=excluded.publishing_account_id,
          app_scoped_user_id=excluded.app_scoped_user_id,
          connection_generation=excluded.connection_generation,
          version=instagram_publishing_grants.version+1,
          ciphertext=excluded.ciphertext,
          expires_at=excluded.expires_at,
          issued_at=excluded.issued_at,
          verified_at=excluded.verified_at,
          updated_at=excluded.updated_at
        WHERE (instagram_publishing_grants.publishing_account_id IS NULL OR instagram_publishing_grants.publishing_account_id=excluded.publishing_account_id)
        AND (instagram_publishing_grants.app_scoped_user_id IS NULL OR instagram_publishing_grants.app_scoped_user_id=excluded.app_scoped_user_id)
        AND CASE WHEN instagram_publishing_grants.verified_at IS NULL THEN 0 ELSE instagram_publishing_grants.version END = ?
        AND EXISTS (
          SELECT 1 FROM instagram_credentials
          WHERE organization_id=? AND id=? AND connection_generation=? AND provider_user_hash=? AND expires_at>?
        )`,
        [scopesJson, profile.accountType, profile.userId, grant.userId, ciphertext, expiresAt, now, now, now, now,
         org, pending.state_hash, pending.connection_id, this.#identity.subject, now, pending.expected_grant_version,
         org, pending.connection_id, pending.connection_generation, expectedUserHash, now,
         org, pending.connection_id, org, this.#identity.subject, pending.expected_grant_version,
         org, pending.connection_id, pending.connection_generation, expectedUserHash, now]),
      this.#audit(org, 'publishing.grant_verified', pending.connection_id),
      this.#sql(`DELETE FROM instagram_publishing_oauth_transactions WHERE organization_id=? AND state_hash=? AND actor_id=? AND ${this.#ownerGate()}`,
        [org, pending.state_hash, this.#identity.subject, org, this.#identity.subject])
    ]);
    if (!result[0]?.meta.changes) throw new HttpError(409, 'Publishing grant storage failed: connection modified or invalid');
  }
  async recordPublishingFailure(
    org: string,
    pending: PendingInstagramPublishingUpgrade,
    state: 'missing_permission' | 'revoked' | 'identity_unverified',
    now: number
  ): Promise<void> {
    await this.#db.batch([
      this.#sql(`UPDATE instagram_publishing_oauth_transactions SET outcome=?
        WHERE organization_id=? AND state_hash=? AND connection_id=? AND actor_id=? AND consumed=1
        AND outcome='pending' AND expires_at>? AND expected_grant_version=? AND connection_generation=? AND ${this.#ownerGate()}
        AND EXISTS(SELECT 1 FROM instagram_credentials WHERE organization_id=? AND id=? AND connection_generation=? AND provider_user_hash=?)`,
        [state, org, pending.state_hash, pending.connection_id, this.#identity.subject, now, pending.expected_grant_version,
          pending.connection_generation, org, this.#identity.subject, org, pending.connection_id, pending.connection_generation, pending.provider_user_hash]),
      this.#audit(org, 'publishing.upgrade_rejected', pending.connection_id),
      this.#sql(`INSERT INTO instagram_publishing_grants
        (organization_id, connection_id, actor_id, state, granted_scopes, account_type, connection_generation, version, created_at, updated_at)
        SELECT organization_id, id, ?, ?, '[]', 'UNKNOWN', connection_generation, 1, ?, ?
        FROM instagram_credentials WHERE organization_id=? AND id=? AND connection_generation=? AND ${this.#ownerGate()}
        AND EXISTS(SELECT 1 FROM instagram_publishing_oauth_transactions WHERE organization_id=? AND state_hash=? AND outcome=? AND expected_grant_version=0)
        ON CONFLICT(organization_id, connection_id) DO UPDATE SET
          state=excluded.state,
          updated_at=excluded.updated_at
        WHERE instagram_publishing_grants.verified_at IS NULL AND instagram_publishing_grants.ciphertext IS NULL`,
        [this.#identity.subject, state, now, now, org, pending.connection_id, pending.connection_generation,
          org, this.#identity.subject, org, pending.state_hash, state])
    ]);
  }
  async publishingCapability(org: string, connectionId: string, now: number,
    verifyCredential?: (grant: InstagramPublishingGrantRecord, expectedUserHash: string) => Promise<boolean>): Promise<InstagramPublishingCapability> {
    await this.authorize(org);
    const scope=this.#identity.execution;
    if(scope&&!await this.#sql(`SELECT 1 FROM publishing_scheduler_runs r JOIN photo_jobs j ON j.organization_id=r.organization_id AND j.id=r.job_id
      JOIN photo_approvals a ON a.organization_id=j.organization_id AND a.id=j.approval_id
      WHERE r.id=? AND r.organization_id=? AND r.job_id=? AND r.owner_id=? AND r.expires_at>? AND r.finished_at IS NULL AND a.connection_id=?`,
      [scope.runId,org,scope.jobId,this.#identity.subject,now,connectionId]).first())throw unavailable();
    const columns = await this.#db.prepare('PRAGMA table_info(instagram_credentials)').all<{name:string}>();
    if (!columns.results.some(column => column.name === 'connection_generation')) {
      await this.credential(org, connectionId, now);
      return {connectionId,canPublish:false,state:'unlinked',accountType:null,publishingAccountId:null,
        expiresAt:null,expired:false,reasons:['Publishing authorization schema unavailable']};
    }

    const cred = await this.#sql(`SELECT id, connection_generation, provider_user_hash, expires_at FROM instagram_credentials
      WHERE organization_id=? AND id=? AND ${this.#gate()}`,
      [org, connectionId, org, this.#identity.subject]).first<{ id: string; connection_generation: number; provider_user_hash: string; expires_at: number }>();

    if (!cred) throw unavailable();

    if (cred.expires_at <= now) {
      return {
        connectionId,
        canPublish: false,
        state: 'expired',
        accountType: null,
        publishingAccountId: null,
        expiresAt: cred.expires_at,
        expired: true,
        reasons: ['Basic Instagram credential expired']
      };
    }

    const grant = await this.#sql(`SELECT *
      FROM instagram_publishing_grants WHERE organization_id=? AND connection_id=? AND ${this.#gate()}`,
      [org, connectionId, org, this.#identity.subject]).first<InstagramPublishingGrantRecord>();

    if (!grant) {
      return {
        connectionId,
        canPublish: false,
        state: 'unlinked',
        accountType: null,
        publishingAccountId: null,
        expiresAt: null,
        expired: false,
        reasons: ['Publishing permission not granted']
      };
    }

    const reasons: string[] = [];
    let state = grant.state;

    if (grant.connection_generation !== cred.connection_generation) {
      reasons.push('Connection generation mismatch; re-authorization required');
      state = 'expired';
    }

    const isExpired = grant.expires_at !== null && Number.isSafeInteger(grant.expires_at) && grant.expires_at <= now;
    if (grant.expires_at === null || !Number.isSafeInteger(grant.expires_at)) reasons.push('Publishing credential expiry unverified');
    if (isExpired) {
      reasons.push('Publishing grant token expired');
      state = 'expired';
    }

    if (state !== 'verified') {
      reasons.push(`Publishing grant is in state: ${state}`);
    }

    if (grant.account_type !== 'BUSINESS' && grant.account_type !== 'CREATOR') {
      reasons.push('Instagram account is not a Business or Creator account');
    }
    let scopes: unknown;
    try { scopes = JSON.parse(grant.granted_scopes); } catch { scopes = null; }
    if (!Array.isArray(scopes) || !scopes.every(scope => typeof scope === 'string' && /^[a-z_]+$/.test(scope)) ||
      new Set(scopes).size !== scopes.length || !scopes.includes('instagram_business_basic') || !scopes.includes('instagram_business_content_publish'))
      reasons.push('Publishing scopes unverified');
    if (!grant.publishing_account_id || !/^\d{1,32}$/.test(grant.publishing_account_id) ||
      !grant.app_scoped_user_id || !/^\d{1,32}$/.test(grant.app_scoped_user_id) ||
      grant.verified_at === null || !Number.isSafeInteger(grant.verified_at) || grant.verified_at > now ||
      grant.issued_at === null || !Number.isSafeInteger(grant.issued_at) || grant.issued_at > now || grant.provider_version !== 'v25.0')
      reasons.push('Publishing identity or verification evidence unavailable');
    if (!grant.ciphertext || !verifyCredential || !(await verifyCredential(grant, cred.provider_user_hash)))
      reasons.push('Publishing credential unavailable');

    // Crypto verification awaits must not authorize stale grants, disconnected accounts or revoked members.
    const current = await this.#sql(`SELECT g.* FROM instagram_publishing_grants g JOIN instagram_credentials c
      ON c.organization_id=g.organization_id AND c.id=g.connection_id
      WHERE g.organization_id=? AND g.connection_id=? AND c.connection_generation=? AND c.provider_user_hash=?
      AND c.expires_at>? AND ${this.#gate()}`,
      [org,connectionId,cred.connection_generation,cred.provider_user_hash,now,org,this.#identity.subject]).first<InstagramPublishingGrantRecord>();
    if (!current || JSON.stringify(current) !== JSON.stringify(grant)) reasons.push('Publishing authorization changed during verification');

    const canPublish = reasons.length === 0;

    return {
      connectionId,
      canPublish,
      state,
      accountType: grant.account_type,
      publishingAccountId: grant.publishing_account_id,
      expiresAt: grant.expires_at,
      expired: isExpired,
      reasons
    };
  }
}

/** Grace for clock skew between Meta's issued_at and our connected_at. */
export const INSTAGRAM_PROVIDER_SKEW_MS = 5 * 60_000;
export type InstagramProviderAction = 'provider.deauthorized' | 'provider.data_deleted';
export interface InstagramDeletionRecord { confirmationCode: string; createdAt: number }

/**
 * Provider principal boundary for HMAC-verified Meta callbacks. It has no user Identity and exactly one
 * capability: delete credentials of one provider account connected no later than the signed request.
 * It never returns tenant, connection or credential data.
 */
const randomHex = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');

export class InstagramProviderStore {
  readonly #db: D1Database;
  constructor(db: D1Database) { this.#db = db; }
  /** A verified signature proves its configured app context, not the ID namespace. No purge/claim here. */
  async observe(callbackKind: 'deauthorize' | 'data-deletion', userHash: string, issuedAt: number, now: number): Promise<void> {
    if (!/^[0-9a-f]{64}$/.test(userHash) || !Number.isSafeInteger(issuedAt)) throw new HttpError(400, 'Invalid request');
    await this.#db.prepare(`INSERT INTO instagram_callback_checks(callback_kind,observed_at,matched)
      VALUES (?,?,EXISTS(SELECT 1 FROM instagram_credentials WHERE provider_user_hash=? AND connected_at IS NOT NULL
        AND connected_at<=?)) ON CONFLICT(callback_kind) DO UPDATE SET observed_at=excluded.observed_at,matched=excluded.matched`)
      .bind(callbackKind, now, userHash, issuedAt + INSTAGRAM_PROVIDER_SKEW_MS).run();
  }
  /**
   * Purges only when this request won its replay claim (claim nonce matches) within the same atomic batch,
   * so a replayed signed request can never delete a connection made inside the skew grace window. Claims are
   * exclusive across both callback paths: one signed payload authorizes at most one purge.
   */
  async #purgeStatements(action: InstagramProviderAction, userHash: string, issuedAt: number, claimed: string, claim: [string, string, string]): Promise<D1PreparedStatement[]> {
    if (!/^[0-9a-f]{64}$/.test(userHash) || !Number.isSafeInteger(issuedAt)) throw new HttpError(400, 'Invalid request');
    const match = `provider_user_hash=? AND connected_at IS NOT NULL AND connected_at<=? AND EXISTS (${claimed})`;
    const cutoff = issuedAt + INSTAGRAM_PROVIDER_SKEW_MS;
    const hasPublishing = await this.#db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='instagram_publishing_grants'").first();
    const stmts: D1PreparedStatement[] = [
      // Audit first, in the same batch, attributed to the member who connected the account; IDs only.
      this.#db.prepare(`INSERT INTO instagram_audit_events(organization_id,id,actor_id,action,resource_id)
        SELECT organization_id,lower(hex(randomblob(16))),actor_id,?,id FROM instagram_credentials WHERE ${match}`)
        .bind(action, userHash, cutoff, ...claim),
    ];
    if (hasPublishing) {
      stmts.push(
        this.#db.prepare(`DELETE FROM instagram_publishing_grants WHERE (organization_id, connection_id) IN (SELECT organization_id, id FROM instagram_credentials WHERE ${match})`)
          .bind(userHash, cutoff, ...claim),
        this.#db.prepare(`DELETE FROM instagram_publishing_oauth_transactions WHERE (organization_id, connection_id) IN (SELECT organization_id, id FROM instagram_credentials WHERE ${match})`)
          .bind(userHash, cutoff, ...claim)
      );
    }
    stmts.push(this.#db.prepare(`DELETE FROM instagram_credentials WHERE ${match}`).bind(userHash, cutoff, ...claim));
    return stmts;
  }
  /** Returns how many connections were removed (for tests/telemetry only; never sent to Meta). Replays are no-ops. */
  async deauthorize(userHash: string, issuedAt: number, requestHash: string, now: number): Promise<number> {
    if (!/^[0-9a-f]{64}$/.test(requestHash)) throw new HttpError(400, 'Invalid request');
    const claim = randomHex();
    const claimed = 'SELECT 1 FROM instagram_deauthorize_requests WHERE request_hash=? AND claim=? AND NOT EXISTS ' +
      '(SELECT 1 FROM instagram_deletion_requests WHERE request_hash=?)';
    const purge = await this.#purgeStatements('provider.deauthorized', userHash, issuedAt, claimed, [requestHash, claim, requestHash]);
    const result = await this.#db.batch([
      // Signed requests older than the verifier's 7-day window are rejected anyway; keep the table bounded.
      this.#db.prepare('DELETE FROM instagram_deauthorize_requests WHERE created_at<?').bind(now - 8 * 86_400_000),
      this.#db.prepare(`INSERT INTO instagram_deauthorize_requests(request_hash,claim,created_at) VALUES (?,?,?)
        ON CONFLICT(request_hash) DO NOTHING`).bind(requestHash, claim, now),
      ...purge
    ]);
    return result[result.length - 1]?.meta.changes ?? 0;
  }
  /** Idempotent per signed payload: a replay returns the original confirmation code. */
  async deleteData(userHash: string, issuedAt: number, requestHash: string, now: number): Promise<InstagramDeletionRecord> {
    if (!/^[0-9a-f]{64}$/.test(requestHash)) throw new HttpError(400, 'Invalid request');
    const code = randomHex();
    const claimed = 'SELECT 1 FROM instagram_deletion_requests WHERE request_hash=? AND confirmation_code=? AND NOT EXISTS ' +
      '(SELECT 1 FROM instagram_deauthorize_requests WHERE request_hash=?)';
    const purge = await this.#purgeStatements('provider.data_deleted', userHash, issuedAt, claimed, [requestHash, code, requestHash]);
    const result = await this.#db.batch([
      this.#db.prepare(`INSERT INTO instagram_deletion_requests(confirmation_code,request_hash,status,created_at)
        VALUES (?,?,'completed',?) ON CONFLICT(request_hash) DO NOTHING`).bind(code, requestHash, now),
      ...purge,
      this.#db.prepare('SELECT confirmation_code,created_at FROM instagram_deletion_requests WHERE request_hash=?').bind(requestHash)
    ]);
    const row = result[result.length - 1]?.results[0] as { confirmation_code: string; created_at: number } | undefined;
    if (!row) throw new HttpError(500, 'Deletion unavailable');
    return { confirmationCode: row.confirmation_code, createdAt: row.created_at };
  }
  async deletionStatus(code: string): Promise<InstagramDeletionRecord | null> {
    if (!/^[0-9a-f]{32}$/.test(code)) return null;
    const row = await this.#db.prepare('SELECT confirmation_code,created_at FROM instagram_deletion_requests WHERE confirmation_code=?')
      .bind(code).first<{ confirmation_code: string; created_at: number }>();
    return row ? { confirmationCode: row.confirmation_code, createdAt: row.created_at } : null;
  }
}
