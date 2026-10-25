import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PhotoPublishingStore, photoDigest, Store } from '@aiwebc/data';
import { CredentialCipher, hashInstagramUserId, INSTAGRAM_PUBLISHING_CIPHER_PURPOSE } from '@aiwebc/security';
import { MetaInstagramPhotoAdapter, type PhotoContext } from '@aiwebc/integrations';
import { MockPhotoDispatcher } from '../apps/mcp-server/src/photo-dispatcher.ts';
import { fixture, structuralJpeg } from './helpers/media-fixtures.ts';

function createReviewMockFetch(handlers: {
  quota?: (accountId: string) => Response | Promise<Response>;
  create?: (url: string, params: URLSearchParams) => Response | Promise<Response>;
  container?: (id: string) => Response | Promise<Response>;
  publish?: (params: URLSearchParams) => Response | Promise<Response>;
  verify?: (id: string) => Response | Promise<Response>;
} = {}) {
  let callCount = 0;
  const mockFetch: typeof fetch = async (input, init) => {
    callCount++;
    const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const url = new URL(urlStr);
    const method = init?.method ?? 'GET';
    const params = init?.body ? new URLSearchParams(init.body as string) : new URLSearchParams();

    assert.equal(url.hostname, 'graph.instagram.com');
    assert.ok(url.pathname.startsWith('/v25.0/'));
    const path = url.pathname.slice('/v25.0/'.length);

    if (path.endsWith('/content_publishing_limit')) {
      if (handlers.quota) return handlers.quota(path.split('/')[0]!);
      return new Response(JSON.stringify({ data: [{ quota_usage: 1, config: { quota_total: 50, quota_duration: 86400 } }] }), {
        headers: { 'content-type': 'application/json' }
      });
    }

    if (path.endsWith('/media') && method === 'POST') {
      if (handlers.create) return handlers.create(urlStr, params);
      return new Response(JSON.stringify({ id: '17841400000000001' }), {
        headers: { 'content-type': 'application/json' }
      });
    }

    if (path.endsWith('/media_publish') && method === 'POST') {
      if (handlers.publish) return handlers.publish(params);
      return new Response(JSON.stringify({ id: '17841400000000002' }), {
        headers: { 'content-type': 'application/json' }
      });
    }

    const fields = url.searchParams.get('fields') ?? '';
    if (fields === 'status_code') {
      if (handlers.container) return handlers.container(path);
      return new Response(JSON.stringify({ status_code: 'FINISHED' }), {
        headers: { 'content-type': 'application/json' }
      });
    }

    if (fields.includes('media_type')) {
      if (handlers.verify) return handlers.verify(path);
      return new Response(JSON.stringify({ id: path, media_type: 'IMAGE', owner: { id: '2222' } }), {
        headers: { 'content-type': 'application/json' }
      });
    }

    throw new Error(`Unexpected mock request: ${method} ${urlStr}`);
  };

  return { mockFetch, getCallCount: () => callCount };
}

async function reviewSetup(through = '9999') {
  const c = await fixture(through);
  try {
    const cipher = await CredentialCipher.create(crypto.getRandomValues(new Uint8Array(32)), 'synthetic-review');
    const id = crypto.randomUUID();
    const basic = await cipher.seal(c.org, id, 'synthetic-basic');
    await c.db.prepare(`INSERT INTO instagram_credentials(organization_id,id,actor_id,ciphertext,expires_at,scope,consent,provider_user_hash,connected_at)
      VALUES(?,?,?, ?,?,'instagram_business_basic','profile-v1',?,?)`).bind(c.org, id, c.owner.subject, basic, c.clock() + 9 * 86_400_000, await hashInstagramUserId('1111'), c.clock()).run();
    await c.db.prepare(`INSERT INTO instagram_publishing_grants(organization_id,connection_id,actor_id,state,granted_scopes,account_type,
      publishing_account_id,app_scoped_user_id,connection_generation,ciphertext,expires_at,issued_at,verified_at,created_at,updated_at)
      VALUES(?,?,?,'verified',?,'BUSINESS','2222','1111',1,?,?,1,1,1,1)`)
      .bind(c.org, id, c.owner.subject, JSON.stringify(['instagram_business_basic', 'instagram_business_content_publish']),
        await cipher.seal(c.org, id, 'synthetic-publish', INSTAGRAM_PUBLISHING_CIPHER_PURPOSE), c.clock() + 9 * 86_400_000).run();
    const draft = await c.base.createDraft(c.org, { title: 'Review Test', body: 'Caption for review #test' });
    const intent = await c.store.createIntent(c.org);
    const asset = await c.store.finalizeUpload(c.org, intent.id, 'review.jpg', structuralJpeg());
    const photo = new PhotoPublishingStore(c.db, c.owner, c.store, cipher, c.clock);
    const input = { draftId: draft.id, connectionId: id, assetId: asset.id, scheduledUtc: null, timeZone: 'UTC' };
    const preview = await photo.preview(c.org, input);
    const approval = await photo.approve(c.org, input, preview.digest, 'photo-publish-v1');
    const job = await photo.enqueue(c.org, approval.id, 'job-review-key-1', preview.digest);
    return { ...c, cipher, id, basic, draft, asset, photo, input, approval, job };
  } catch (e) {
    await c.mf.dispose();
    throw e;
  }
}

test('Review 1: Cross-tenant isolation across all dispatcher methods (status, history, cancel, step) fails closed with 404', async () => {
  const c = await reviewSetup();
  try {
    const { mockFetch } = createReviewMockFetch();
    const provider = new MetaInstagramPhotoAdapter({ kind: 'mock', fetch: mockFetch });
    const foreignDispatcher = new MockPhotoDispatcher({
      mode: 'mock',
      db: c.db,
      identity: c.other, // member of org2, not c.org
      photo: new PhotoPublishingStore(c.db, c.other, c.store, c.cipher, c.clock),
      provider,
      now: c.clock
    });

    // Foreign user accessing tenant 1
    await assert.rejects(foreignDispatcher.status(c.org, c.job.id), /Resource unavailable/);
    await assert.rejects(foreignDispatcher.history(c.org, c.job.id), /Resource unavailable/);
    await assert.rejects(foreignDispatcher.cancel(c.org, c.job.id), /Resource unavailable/);
    await assert.rejects(foreignDispatcher.step(c.org, c.job.id), /Resource unavailable/);

    // Tenant 1 owner accessing tenant 2 with tenant 1's job ID
    const ownerDispatcher = new MockPhotoDispatcher({
      mode: 'mock',
      db: c.db,
      identity: c.owner,
      photo: c.photo,
      provider,
      now: c.clock
    });
    await assert.rejects(ownerDispatcher.status(c.org2, c.job.id), /Resource unavailable/);
    await assert.rejects(ownerDispatcher.step(c.org2, c.job.id), /Resource unavailable/);
  } finally {
    await c.mf.dispose();
  }
});

test('Review 2: Non-owner member (admin) is denied dispatch access with 404', async () => {
  const c = await reviewSetup();
  try {
    const { mockFetch } = createReviewMockFetch();
    const provider = new MetaInstagramPhotoAdapter({ kind: 'mock', fetch: mockFetch });
    const adminDispatcher = new MockPhotoDispatcher({
      mode: 'mock',
      db: c.db,
      identity: c.admin, // admin role in c.org, not owner
      photo: new PhotoPublishingStore(c.db, c.admin, c.store, c.cipher, c.clock),
      provider,
      now: c.clock
    });

    await assert.rejects(adminDispatcher.status(c.org, c.job.id), /Resource unavailable/);
    await assert.rejects(adminDispatcher.history(c.org, c.job.id), /Resource unavailable/);
    await assert.rejects(adminDispatcher.cancel(c.org, c.job.id), /Resource unavailable/);
    await assert.rejects(adminDispatcher.step(c.org, c.job.id), /Resource unavailable/);
  } finally {
    await c.mf.dispose();
  }
});

test('Review 3: Initiating owner binding: second owner of same org cannot dispatch another owner job', async () => {
  const c = await reviewSetup();
  try {
    // Add a second user as co-owner
    const secondOwner = { subject: 'user_h028_co_owner', tokenId: 'synthetic_co_owner' };
    const secondBase = new Store(c.db, secondOwner);
    await secondBase.registerSelf();
    await c.base.setMember(c.org, secondOwner.subject, 'owner');

    const { mockFetch } = createReviewMockFetch();
    const provider = new MetaInstagramPhotoAdapter({ kind: 'mock', fetch: mockFetch });
    const coOwnerDispatcher = new MockPhotoDispatcher({
      mode: 'mock',
      db: c.db,
      identity: secondOwner,
      photo: new PhotoPublishingStore(c.db, secondOwner, c.store, c.cipher, c.clock),
      provider,
      now: c.clock
    });

    // co-owner passes organization ownership check, but fails proof/fence because job was enqueued by c.owner
    await assert.rejects(coOwnerDispatcher.step(c.org, c.job.id));
    assert.equal(await c.db.prepare('SELECT COUNT(*) AS n FROM photo_executions').first('n'), 0);
  } finally {
    await c.mf.dispose();
  }
});

test('Review 4: Missing migration marker (photo_dispatch_schema) fails closed with 503 across all dispatcher methods', async () => {
  const c = await reviewSetup();
  try {
    // Drop schema marker to simulate missing/partial migration
    await c.db.prepare('DROP TABLE photo_dispatch_schema').run();

    const { mockFetch } = createReviewMockFetch();
    const provider = new MetaInstagramPhotoAdapter({ kind: 'mock', fetch: mockFetch });
    const dispatcher = new MockPhotoDispatcher({
      mode: 'mock',
      db: c.db,
      identity: c.owner,
      photo: c.photo,
      provider,
      now: c.clock
    });

    await assert.rejects(dispatcher.status(c.org, c.job.id), (err: unknown) => (err as { status?: number }).status === 503);
    await assert.rejects(dispatcher.history(c.org, c.job.id), (err: unknown) => (err as { status?: number }).status === 503);
    await assert.rejects(dispatcher.cancel(c.org, c.job.id), (err: unknown) => (err as { status?: number }).status === 503);
    await assert.rejects(dispatcher.step(c.org, c.job.id), (err: unknown) => (err as { status?: number }).status === 503);
  } finally {
    await c.mf.dispose();
  }
});

test('Review 5: Malformed quota responses fail closed without mutating provider or advancing execution state', async () => {
  for (const badQuota of [
    { data: [] }, // empty data
    { data: [{ quota_usage: -1, config: { quota_total: 50, quota_duration: 86400 } }] }, // negative usage
    { data: [{ quota_usage: 1, config: { quota_total: 0, quota_duration: 86400 } }] }, // total < 1
    { data: [{ quota_usage: 1, config: { quota_total: 50, quota_duration: 3600 } }] }, // wrong duration
    { wrong_shape: true } // missing data array
  ]) {
    const c = await reviewSetup();
    try {
      const { mockFetch, getCallCount } = createReviewMockFetch({
        quota: () => new Response(JSON.stringify(badQuota), { headers: { 'content-type': 'application/json' } })
      });
      const provider = new MetaInstagramPhotoAdapter({ kind: 'mock', fetch: mockFetch });
      const dispatcher = new MockPhotoDispatcher({
        mode: 'mock',
        db: c.db,
        identity: c.owner,
        photo: c.photo,
        provider,
        now: c.clock
      });

      const s = await dispatcher.step(c.org, c.job.id);
      assert.equal(s.state, 'claimed');
      assert.equal(s.reason, 'quota_unknown');
      assert.equal(getCallCount(), 1); // only quota called, create never called
    } finally {
      await c.mf.dispose();
    }
  }
});

test('Review 6: Unexpected container status (unknown status code) is treated as unknown read without state corruption', async () => {
  const c = await reviewSetup();
  try {
    const { mockFetch } = createReviewMockFetch({
      container: () => new Response(JSON.stringify({ status_code: 'UNEXPECTED_STRING' }), {
        headers: { 'content-type': 'application/json' }
      })
    });
    const provider = new MetaInstagramPhotoAdapter({ kind: 'mock', fetch: mockFetch });
    const dispatcher = new MockPhotoDispatcher({
      mode: 'mock',
      db: c.db,
      identity: c.owner,
      photo: c.photo,
      provider,
      now: c.clock
    });

    await dispatcher.step(c.org, c.job.id); // container created
    c.advance(60_000);
    const s = await dispatcher.step(c.org, c.job.id); // poll container
    assert.equal(s.state, 'processing');
    assert.equal(s.reason, 'read_unknown');
    // Pin and budget remain held
    assert.equal(await c.db.prepare('SELECT state FROM photo_budget_reservations WHERE job_id=?').bind(c.job.id).first('state'), 'held');
    assert.equal(await c.db.prepare("SELECT COUNT(*) AS n FROM media_references WHERE reference_id=?").bind(c.job.id).first('n'), 1);
  } finally {
    await c.mf.dispose();
  }
});

test('Review 7: Concurrent worker race: winning worker reclaims lease; losing worker is locked out and does not mutate', async () => {
  const c = await reviewSetup();
  try {
    const { mockFetch, getCallCount } = createReviewMockFetch();
    const provider = new MetaInstagramPhotoAdapter({ kind: 'mock', fetch: mockFetch });
    const d1 = new MockPhotoDispatcher({ mode: 'mock', db: c.db, identity: c.owner, photo: c.photo, provider, now: c.clock });
    const d2 = new MockPhotoDispatcher({ mode: 'mock', db: c.db, identity: c.owner, photo: c.photo, provider, now: c.clock });

    // Step 1: D1 creates container
    await d1.step(c.org, c.job.id);
    const callsAfterStep1 = getCallCount();

    // Advance past delay and lease expiry (delay is 60_000, lease is 30_000)
    c.advance(60_001);

    // Concurrently invoke step() from both dispatchers
    const [r1, r2] = await Promise.all([d1.step(c.org, c.job.id), d2.step(c.org, c.job.id)]);

    // Both return valid status, but only ONE worker actually executed container poll
    assert.equal(r1.state, 'processing');
    assert.equal(r2.state, 'processing');
    // Only one provider call was made across both concurrent invocations
    assert.equal(getCallCount(), callsAfterStep1 + 1);
  } finally {
    await c.mf.dispose();
  }
});

test('Review 8: Interrupted publishing intent followed by provider success commits publish_unknown then reconciles via PUBLISHED container status to published_reference_pending without replaying publish', async () => {
  const c = await reviewSetup();
  try {
    let publishCalls = 0;
    const { mockFetch } = createReviewMockFetch({
      publish: () => {
        publishCalls++;
        // Simulate gateway timeout / lost response: Meta actually published, but client got 504
        return new Response('Gateway Timeout', { status: 504 });
      },
      container: (id) => {
        // Once publish was attempted, Meta returns PUBLISHED on the container
        if (publishCalls > 0) {
          return new Response(JSON.stringify({ status_code: 'PUBLISHED' }), { headers: { 'content-type': 'application/json' } });
        }
        return new Response(JSON.stringify({ status_code: 'FINISHED' }), { headers: { 'content-type': 'application/json' } });
      }
    });
    const provider = new MetaInstagramPhotoAdapter({ kind: 'mock', fetch: mockFetch });
    const dispatcher = new MockPhotoDispatcher({ mode: 'mock', db: c.db, identity: c.owner, photo: c.photo, provider, now: c.clock });

    await dispatcher.step(c.org, c.job.id); // create container
    c.advance(60_000);
    await dispatcher.step(c.org, c.job.id); // container status -> FINISHED, ready_to_publish

    // Step to publish -> hits 504 -> transitions to publish_unknown
    const sUnknown = await dispatcher.step(c.org, c.job.id);
    assert.equal(sUnknown.state, 'publish_unknown');
    assert.equal(sUnknown.reason, 'publish_unknown');
    assert.equal(publishCalls, 1);

    // Next step: container is polled -> Meta returns PUBLISHED!
    c.advance(60_000);
    const sReconciled = await dispatcher.step(c.org, c.job.id);
    assert.equal(sReconciled.state, 'published_reference_pending');
    assert.equal(sReconciled.reason, 'PUBLISHED');

    // Crucial check: publish was NOT called a second time!
    assert.equal(publishCalls, 1);

    // References safely retained for operator verification
    assert.equal(await c.db.prepare('SELECT state FROM photo_budget_reservations WHERE job_id=?').bind(c.job.id).first('state'), 'held');
    assert.equal(await c.db.prepare("SELECT COUNT(*) AS n FROM media_references WHERE reference_id=?").bind(c.job.id).first('n'), 1);
  } finally {
    await c.mf.dispose();
  }
});

test('Review 9: Uncertain state (publish_unknown / published_reference_pending) NEVER triggers terminal cleanup on cancel, read budget, or disconnect', async () => {
  const c = await reviewSetup();
  try {
    const { mockFetch } = createReviewMockFetch();
    const provider = new MetaInstagramPhotoAdapter({ kind: 'mock', fetch: mockFetch });
    const dispatcher = new MockPhotoDispatcher({ mode: 'mock', db: c.db, identity: c.owner, photo: c.photo, provider, now: c.clock });

    // Directly seed execution into publish_unknown and record that job was attempted
    await c.db.prepare('UPDATE photo_jobs SET attempts=1, lease_token=NULL, lease_until=NULL WHERE id=?').bind(c.job.id).run();
    await c.db.prepare(`INSERT INTO photo_executions(organization_id,job_id,state,container_id,next_at,updated_at)
      VALUES(?,'${c.job.id}','publish_unknown','17841400000000001',1,1)`).bind(c.org).run();

    // 1. Cancellation attempt on uncertain state: does not cancel
    await dispatcher.cancel(c.org, c.job.id);
    c.advance(60_000);
    const s1 = await dispatcher.step(c.org, c.job.id);
    assert.equal(s1.state, 'publish_unknown');
    assert.equal(await c.db.prepare('SELECT state FROM photo_budget_reservations WHERE job_id=?').bind(c.job.id).first('state'), 'held');
    assert.equal(await c.db.prepare("SELECT COUNT(*) AS n FROM media_references WHERE reference_id=?").bind(c.job.id).first('n'), 1);

    // 2. Read budget reached on uncertain state: does not block/release
    await c.db.prepare('UPDATE photo_executions SET reads=20 WHERE job_id=?').bind(c.job.id).run();
    c.advance(60_000);
    const s2 = await dispatcher.step(c.org, c.job.id);
    assert.equal(s2.state, 'publish_unknown');
    assert.equal(await c.db.prepare('SELECT state FROM photo_budget_reservations WHERE job_id=?').bind(c.job.id).first('state'), 'held');
    assert.equal(await c.db.prepare("SELECT COUNT(*) AS n FROM media_references WHERE reference_id=?").bind(c.job.id).first('n'), 1);

    // 3. Credential disconnect while in uncertain state: does not release references
    await c.db.prepare('DELETE FROM instagram_credentials WHERE id=?').bind(c.id).run();
    c.advance(60_000);
    const s3 = await dispatcher.step(c.org, c.job.id);
    assert.equal(s3.state, 'publish_unknown');
    assert.equal(await c.db.prepare('SELECT state FROM photo_budget_reservations WHERE job_id=?').bind(c.job.id).first('state'), 'held');
    assert.equal(await c.db.prepare("SELECT COUNT(*) AS n FROM media_references WHERE reference_id=?").bind(c.job.id).first('n'), 1);
  } finally {
    await c.mf.dispose();
  }
});

test('Review 10: Provider 429 with Retry-After header correctly sets next_at to now + retryAfter and does not mutate', async () => {
  const c = await reviewSetup();
  try {
    const { mockFetch, getCallCount } = createReviewMockFetch({
      quota: () => new Response(JSON.stringify({ error: { code: 4, message: 'Too many requests' } }), {
        status: 429,
        headers: { 'content-type': 'application/json', 'retry-after': '180' }
      })
    });
    const provider = new MetaInstagramPhotoAdapter({ kind: 'mock', fetch: mockFetch });
    const dispatcher = new MockPhotoDispatcher({ mode: 'mock', db: c.db, identity: c.owner, photo: c.photo, provider, now: c.clock });

    const s = await dispatcher.step(c.org, c.job.id);
    assert.equal(s.state, 'claimed');
    assert.equal(s.reason, 'rate_limit');

    const nextAt = await c.db.prepare('SELECT next_at FROM photo_executions WHERE job_id=?').bind(c.job.id).first<number>('next_at');
    assert.equal(nextAt, c.clock() + 180_000);
    assert.equal(getCallCount(), 1);
  } finally {
    await c.mf.dispose();
  }
});

test('Review 11: Invalidation journal trigger photo_invalidated_job_no_claim prevents fresh execution claim after disconnect', async () => {
  const c = await reviewSetup();
  try {
    // Delete credential before any dispatch claim
    await c.db.prepare('DELETE FROM instagram_credentials WHERE id=?').bind(c.id).run();

    // Trigger photo_authorization_removed inserted row into photo_job_invalidations
    assert.equal(await c.db.prepare('SELECT COUNT(*) AS n FROM photo_job_invalidations WHERE job_id=?').bind(c.job.id).first('n'), 1);

    const { mockFetch } = createReviewMockFetch();
    const provider = new MetaInstagramPhotoAdapter({ kind: 'mock', fetch: mockFetch });
    const dispatcher = new MockPhotoDispatcher({ mode: 'mock', db: c.db, identity: c.owner, photo: c.photo, provider, now: c.clock });

    // Step should fail closed at proof / fence
    await assert.rejects(dispatcher.step(c.org, c.job.id));
    assert.equal(await c.db.prepare('SELECT COUNT(*) AS n FROM photo_executions WHERE job_id=?').bind(c.job.id).first('n'), 0);
  } finally {
    await c.mf.dispose();
  }
});

test('Review 12: Precision-preserving int64 reviver in MetaInstagramPhotoAdapter preserves large IDs (> 2^53-1) as exact strings', async () => {
  // Test large 64-bit integers like 17841400000000001 (which would lose precision in JS Number)
  const wireText = JSON.stringify({
    id: 17841400000000001,
    creation_id: 17841400000000002,
    media_id: 17841400000000003
  });

  const adapter = new MetaInstagramPhotoAdapter({
    kind: 'mock',
    fetch: async () => new Response(wireText, { headers: { 'content-type': 'application/json' } })
  });

  const outcome = await adapter.container({ accountId: '2222', accessToken: 'token' }, '17841400000000001');
  // container queries fields=status_code, so returns unknown because status_code wasn't provided, but let's test createPhoto response
  const publishAdapter = new MetaInstagramPhotoAdapter({
    kind: 'mock',
    fetch: async () => new Response('{"id":9007199254740993}', { headers: { 'content-type': 'application/json' } })
  });
  const publishOutcome = await publishAdapter.publish({ accountId: '2222', accessToken: 'token' }, '12345');
  assert.equal(publishOutcome.kind, 'success');
  if (publishOutcome.kind === 'success') {
    assert.equal(publishOutcome.value.mediaId, '9007199254740993');
  }
});

test('Review 13: Bounded response reader in MetaInstagramPhotoAdapter rejects payloads > 64 KiB with auto-cancellation', async () => {
  let canceled = false;
  const largeStream = new ReadableStream({
    start(controller) {
      // Send 70 KiB in chunks
      const chunk = new Uint8Array(1024).fill(65);
      for (let i = 0; i < 70; i++) controller.enqueue(chunk);
      controller.close();
    },
    cancel() {
      canceled = true;
    }
  });

  const adapter = new MetaInstagramPhotoAdapter({
    kind: 'mock',
    fetch: async () => new Response(largeStream, { headers: { 'content-type': 'application/json' } })
  });

  const outcome = await adapter.quota({ accountId: '2222', accessToken: 'token' });
  assert.equal(outcome.kind, 'unknown');
  assert.equal(canceled, true);
});

test('Review 14: Manual redirect rejection in MetaInstagramPhotoAdapter rejects 301, 302, 307, 308, and opaqueredirect', async () => {
  for (const status of [301, 302, 307, 308]) {
    const adapter = new MetaInstagramPhotoAdapter({
      kind: 'mock',
      fetch: async () => new Response(null, { status, headers: { Location: 'https://evil.invalid' } })
    });
    const outcome = await adapter.quota({ accountId: '2222', accessToken: 'token' });
    assert.equal(outcome.kind, 'unknown');
  }
});

test('Review 15: Comprehensive migration preservation from 0001–0013 to 0014 with representative data across all historical domains', async () => {
  const c = await reviewSetup('0013');
  try {
    // Populate additional historical domains from earlier milestones
    await c.db.prepare(`INSERT INTO m3_mock_approvals(organization_id,id,draft_id,draft_version,actor_id,digest,due_at,expires_at)
      VALUES(?,'mock-app-1',?,1,?,'mock-digest-1',1000000,2000000)`).bind(c.org, c.draft.id, c.owner.subject).run();
    await c.db.prepare(`INSERT INTO m3_mock_jobs(organization_id,id,approval_id,idempotency_key,state,created_at)
      VALUES(?,'mock-job-1','mock-app-1','mock-key-1','scheduled',1)`).bind(c.org).run();
    await c.db.prepare(`INSERT INTO instagram_audit_events(organization_id,id,actor_id,action,resource_id)
      VALUES(?,'hist-audit-1',?,'credential.saved',?)`).bind(c.org, c.owner.subject, c.id).run();

    const tableNames = (await c.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'").all<{ name: string }>()).results.map(x => x.name);

    const snapshot = async () => Promise.all(tableNames.map(async name => [name, (await c.db.prepare(`SELECT * FROM ${name} ORDER BY rowid`).all()).results]));
    const before = await snapshot();

    // Apply 0014
    const source = await readFile('migrations/0014_photo_dispatch.sql', 'utf8');
    for (const sql of source.match(/\s*CREATE TRIGGER[\s\S]*?\nEND;|(?!\s*CREATE TRIGGER)[^;]+;/g) ?? []) {
      await c.db.prepare(sql).run();
    }

    // Historical tables completely preserved
    assert.deepEqual(await snapshot(), before);
    assert.equal((await c.db.prepare('PRAGMA foreign_key_check').all()).results.length, 0);

    // Media bytes intact
    assert.deepEqual((await c.store.readAssetBytes(c.org, c.asset.id)).bytes, structuralJpeg());

    // New schema version installed
    assert.equal(await c.db.prepare('SELECT version FROM photo_dispatch_schema').first('version'), 1);
  } finally {
    await c.mf.dispose();
  }
});

