import type { D1Database } from '@cloudflare/workers-types';
import { HttpError, type Identity } from '@aiwebc/identity';
import { Store } from './index.ts';

export interface QuotaStatus {
  readonly used: number;
  readonly limit: 10;
  readonly remaining: number;
  readonly day: string;
}

export class ContentGenerationStore {
  readonly #db: D1Database;
  readonly #identity: Identity;
  readonly #now: () => number;

  constructor(db: D1Database, identity: Identity, now: () => number = Date.now) {
    this.#db = db;
    this.#identity = identity;
    this.#now = now;
  }

  async checkSchema(): Promise<void> {
    const row = await this.#db.prepare(
      "SELECT 1 FROM sqlite_master WHERE type='table' AND name='content_generation_schema'"
    ).first();
    if (!row || !await this.#db.prepare('SELECT version FROM content_generation_schema WHERE version=1').first())
      throw new HttpError(503, 'Content generation schema unavailable');
  }

  async getQuota(org: string): Promise<QuotaStatus> {
    await new Store(this.#db, this.#identity).principal(org, 'read');
    await this.checkSchema();
    const now = this.#now();
    const day = new Date(now).toISOString().slice(0, 10);
    const row = await this.#db.prepare(
      'SELECT request_count FROM content_generation_usage WHERE organization_id = ? AND day = ?'
    ).bind(org, day).first<{ request_count: number }>();
    const used = row?.request_count ?? 0;
    await new Store(this.#db, this.#identity).principal(org, 'read');
    return {
      used,
      limit: 10,
      remaining: Math.max(0, 10 - used),
      day
    };
  }

  /**
   * Concurrency-safe atomic quota reservation and generation audit ledger.
   * Enforces 10 requests per organization per UTC day.
   */
  async consumeQuotaAndLog(org: string, event: {
    promptHash: string;
    language: string;
    tone: string;
    variantsCount: number;
  }): Promise<QuotaStatus> {
    await new Store(this.#db, this.#identity).principal(org, 'write');
    await this.checkSchema();
    const now = this.#now();
    const day = new Date(now).toISOString().slice(0, 10);
    const eventId = crypto.randomUUID();
    const gate = `EXISTS(SELECT 1 FROM organization_memberships m JOIN users u ON u.id=m.user_id
      JOIN organizations o ON o.id=m.organization_id WHERE m.organization_id=? AND m.user_id=?
      AND m.role IN ('owner','admin') AND m.status='active' AND u.status='active' AND o.status='active')`;

    // Atomic increment: if request_count is already >= 10, the UPDATE WHERE clause fails and returns empty
    const result = await this.#db.batch([
      this.#db.prepare(
        `INSERT INTO content_generation_usage(organization_id, day, request_count, updated_at)
         SELECT ?, ?, 1, ? WHERE ${gate}
         ON CONFLICT(organization_id, day) DO UPDATE
         SET request_count = request_count + 1, updated_at = ?
         WHERE request_count < 10
         RETURNING request_count`
      ).bind(org, day, now, org, this.#identity.subject, now),
      this.#db.prepare(
        `INSERT INTO content_generation_events(organization_id, id, actor_id, prompt_hash, language, tone, variants_count, created_at)
         SELECT ?, ?, ?, ?, ?, ?, ?, ?
         WHERE changes()=1`
      ).bind(org, eventId, this.#identity.subject, event.promptHash, event.language, event.tone, event.variantsCount, now)
    ]);

    await new Store(this.#db, this.#identity).principal(org, 'write');
    const updated = result[0]?.results?.[0] as { request_count: number } | undefined;
    if (!updated || typeof updated.request_count !== 'number') {
      throw new HttpError(429, 'Daily generation quota exceeded (10 requests per organization per day)');
    }

    return {
      used: updated.request_count,
      limit: 10,
      remaining: Math.max(0, 10 - updated.request_count),
      day
    };
  }
}

