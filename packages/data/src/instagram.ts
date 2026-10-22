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

/** Internal credential boundary. Never serialize these rows into API/tool responses. */
export class InstagramStore {
  readonly #db: D1Database;
  readonly #identity: Identity;
  constructor(db: D1Database, identity: Identity) { this.#db = db; this.#identity = identity; }
  #sql(sql: string, values: unknown[]): D1PreparedStatement { return this.#db.prepare(sql).bind(...values); }
  #gate(): string {
    return `EXISTS(SELECT 1 FROM organization_memberships m JOIN users u ON u.id=m.user_id
      JOIN organizations o ON o.id=m.organization_id WHERE m.organization_id=? AND m.user_id=?
      AND m.status='active' AND m.role IN ('owner','admin') AND u.status='active' AND o.status='active')`;
  }
  #audit(org: string, action: string, resource: string): D1PreparedStatement {
    return this.#sql(`INSERT INTO instagram_audit_events(organization_id,id,actor_id,action,resource_id)
      SELECT ?,?,?,?,? WHERE changes()=1`, [org, crypto.randomUUID(), this.#identity.subject, action, resource]);
  }
  async authorize(org: string): Promise<void> {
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
    const row = await this.#sql(`SELECT id,ciphertext,expires_at FROM instagram_credentials
      WHERE organization_id=? AND id=? AND expires_at>? AND consent='profile-v1'
      AND scope='instagram_business_basic' AND ${this.#gate()}`,
      [org, id, now, org, this.#identity.subject]).first<StoredInstagram>();
    if (!row) throw unavailable();
    return row;
  }
  async connections(org: string, now: number): Promise<InstagramLifecycle[]> {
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
    const result = await this.#db.batch([
      // Cancels pending grants too, so an in-flight exchange cannot resurrect the connection.
      this.#sql('DELETE FROM instagram_oauth_transactions WHERE organization_id=? AND ' + this.#gate(),
        [org, org, this.#identity.subject]),
      this.#sql('DELETE FROM instagram_credentials WHERE organization_id=? AND id=? AND ' + this.#gate(),
        [org, id, org, this.#identity.subject]),
      this.#audit(org, 'connection.disconnected', id)
    ]);
    if (!result[1]?.meta.changes) throw unavailable();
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
  #purge(action: InstagramProviderAction, userHash: string, issuedAt: number, claimed: string, claim: [string, string, string]): D1PreparedStatement[] {
    if (!/^[0-9a-f]{64}$/.test(userHash) || !Number.isSafeInteger(issuedAt)) throw new HttpError(400, 'Invalid request');
    const match = `provider_user_hash=? AND connected_at IS NOT NULL AND connected_at<=? AND EXISTS (${claimed})`;
    const cutoff = issuedAt + INSTAGRAM_PROVIDER_SKEW_MS;
    return [
      // Audit first, in the same batch, attributed to the member who connected the account; IDs only.
      this.#db.prepare(`INSERT INTO instagram_audit_events(organization_id,id,actor_id,action,resource_id)
        SELECT organization_id,lower(hex(randomblob(16))),actor_id,?,id FROM instagram_credentials WHERE ${match}`)
        .bind(action, userHash, cutoff, ...claim),
      this.#db.prepare(`DELETE FROM instagram_credentials WHERE ${match}`).bind(userHash, cutoff, ...claim)
    ];
  }
  /** Returns how many connections were removed (for tests/telemetry only; never sent to Meta). Replays are no-ops. */
  async deauthorize(userHash: string, issuedAt: number, requestHash: string, now: number): Promise<number> {
    if (!/^[0-9a-f]{64}$/.test(requestHash)) throw new HttpError(400, 'Invalid request');
    const claim = randomHex();
    const claimed = 'SELECT 1 FROM instagram_deauthorize_requests WHERE request_hash=? AND claim=? AND NOT EXISTS ' +
      '(SELECT 1 FROM instagram_deletion_requests WHERE request_hash=?)';
    const result = await this.#db.batch([
      // Signed requests older than the verifier's 7-day window are rejected anyway; keep the table bounded.
      this.#db.prepare('DELETE FROM instagram_deauthorize_requests WHERE created_at<?').bind(now - 8 * 86_400_000),
      this.#db.prepare(`INSERT INTO instagram_deauthorize_requests(request_hash,claim,created_at) VALUES (?,?,?)
        ON CONFLICT(request_hash) DO NOTHING`).bind(requestHash, claim, now),
      ...this.#purge('provider.deauthorized', userHash, issuedAt, claimed, [requestHash, claim, requestHash])
    ]);
    return result[3]?.meta.changes ?? 0;
  }
  /** Idempotent per signed payload: a replay returns the original confirmation code. */
  async deleteData(userHash: string, issuedAt: number, requestHash: string, now: number): Promise<InstagramDeletionRecord> {
    if (!/^[0-9a-f]{64}$/.test(requestHash)) throw new HttpError(400, 'Invalid request');
    const code = randomHex();
    const claimed = 'SELECT 1 FROM instagram_deletion_requests WHERE request_hash=? AND confirmation_code=? AND NOT EXISTS ' +
      '(SELECT 1 FROM instagram_deauthorize_requests WHERE request_hash=?)';
    const result = await this.#db.batch([
      this.#db.prepare(`INSERT INTO instagram_deletion_requests(confirmation_code,request_hash,status,created_at)
        VALUES (?,?,'completed',?) ON CONFLICT(request_hash) DO NOTHING`).bind(code, requestHash, now),
      ...this.#purge('provider.data_deleted', userHash, issuedAt, claimed, [requestHash, code, requestHash]),
      this.#db.prepare('SELECT confirmation_code,created_at FROM instagram_deletion_requests WHERE request_hash=?').bind(requestHash)
    ]);
    const row = result[3]?.results[0] as { confirmation_code: string; created_at: number } | undefined;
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
