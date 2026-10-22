import type { D1Database, D1PreparedStatement } from '@cloudflare/workers-types';
import { HttpError, type Identity } from '@aiwebc/identity';

const unavailable = () => new HttpError(404, 'Connection unavailable');
export interface PendingInstagram {
  state_hash: string; connection_id: string; redirect_uri: string; expires_at: number;
}
export interface StoredInstagram {
  id: string; ciphertext: string; expires_at: number;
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
  async save(org: string, pending: PendingInstagram, ciphertext: string, expires: number, now: number): Promise<void> {
    const result = await this.#db.batch([
      this.#sql(`INSERT INTO instagram_credentials(organization_id,id,actor_id,ciphertext,expires_at,scope,consent)
        SELECT organization_id,connection_id,actor_id,?,?,'instagram_business_basic','profile-v1'
        FROM instagram_oauth_transactions WHERE organization_id=? AND state_hash=? AND connection_id=?
        AND actor_id=? AND consumed=1 AND expires_at>? AND ${this.#gate()}`,
        [ciphertext, expires, org, pending.state_hash, pending.connection_id, this.#identity.subject, now, org, this.#identity.subject]),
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
