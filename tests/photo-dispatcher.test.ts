import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PhotoPublishingStore, photoDigest, Store } from '@aiwebc/data';
import { CredentialCipher, hashInstagramUserId, INSTAGRAM_PUBLISHING_CIPHER_PURPOSE } from '@aiwebc/security';
import { MetaInstagramPhotoAdapter, type PhotoOutcome, type PhotoContext } from '@aiwebc/integrations';
import { MockPhotoDispatcher } from '../apps/mcp-server/src/photo-dispatcher.ts';
import { fixture, structuralJpeg } from './helpers/media-fixtures.ts';

function createMockFetch(handlers: {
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

async function setup(through = '9999') {
  const c = await fixture(through);
  try {
    const cipher = await CredentialCipher.create(crypto.getRandomValues(new Uint8Array(32)), 'synthetic-b2');
    const id = crypto.randomUUID();
    const basic = await cipher.seal(c.org, id, 'synthetic-basic');
    await c.db.prepare(`INSERT INTO instagram_credentials(organization_id,id,actor_id,ciphertext,expires_at,scope,consent,provider_user_hash,connected_at)
      VALUES(?,?,?, ?,?,'instagram_business_basic','profile-v1',?,?)`).bind(c.org, id, c.owner.subject, basic, c.clock() + 9 * 86_400_000, await hashInstagramUserId('1111'), c.clock()).run();
    await c.db.prepare(`INSERT INTO instagram_publishing_grants(organization_id,connection_id,actor_id,state,granted_scopes,account_type,
      publishing_account_id,app_scoped_user_id,connection_generation,ciphertext,expires_at,issued_at,verified_at,created_at,updated_at)
      VALUES(?,?,?,'verified',?,'BUSINESS','2222','1111',1,?,?,1,1,1,1)`)
      .bind(c.org, id, c.owner.subject, JSON.stringify(['instagram_business_basic', 'instagram_business_content_publish']),
        await cipher.seal(c.org, id, 'synthetic-publish', INSTAGRAM_PUBLISHING_CIPHER_PURPOSE), c.clock() + 9 * 86_400_000).run();
    const draft = await c.base.createDraft(c.org, { title: 'Synthetic', body: 'Caption with #hashtag' });
    const intent = await c.store.createIntent(c.org);
    const asset = await c.store.finalizeUpload(c.org, intent.id, 'synthetic.jpg', structuralJpeg());
    const photo = new PhotoPublishingStore(c.db, c.owner, c.store, cipher, c.clock);
    const input = { draftId: draft.id, connectionId: id, assetId: asset.id, scheduledUtc: null, timeZone: 'UTC' };
    const preview = await photo.preview(c.org, input);
    const approval = await photo.approve(c.org, input, preview.digest, 'photo-publish-v1');
    const job = await photo.enqueue(c.org, approval.id, 'job-request-1', preview.digest);
    return { ...c, cipher, id, basic, draft, asset, photo, input, approval, job };
  } catch (e) {
    await c.mf.dispose();
    throw e;
  }
}

test('B3 Scenario 1: Successful simulated publishing through full lifecycle with terminal cleanup and immutable history', async () => {
  const c = await setup();
  try {
    const { mockFetch, getCallCount } = createMockFetch();
    const provider = new MetaInstagramPhotoAdapter({ kind: 'mock', fetch: mockFetch });
    const dispatcher = new MockPhotoDispatcher({
      mode: 'mock',
      db: c.db,
      identity: c.owner,
      photo: c.photo,
      provider,
      now: c.clock
    });

    const initial = await dispatcher.status(c.org, c.job.id);
    assert.equal(initial.state, 'not_started');
    assert.equal(initial.dispatchEnabled, false);
    assert.equal(initial.publishEligible, false);

    // Step 1: Claim -> Quota (1/50) -> Create container
    const s1 = await dispatcher.step(c.org, c.job.id);
    assert.equal(s1.state, 'processing');
    assert.equal(s1.reason, 'container_created');
    assert.equal(s1.mediaId, null);

    // Step 2: Container status poll -> FINISHED (delay: 0, reason: ready_to_publish)
    c.advance(60_000);
    const s2 = await dispatcher.step(c.org, c.job.id);
    assert.equal(s2.state, 'processing');
    assert.equal(s2.reason, 'ready_to_publish');

    // Step 3: Quota recheck -> Publish container -> published_reference_pending
    const s3 = await dispatcher.step(c.org, c.job.id);
    assert.equal(s3.state, 'published_reference_pending');
    assert.equal(s3.reason, 'verify_pending');

    // Step 4: Verify published media -> published
    c.advance(60_000);
    const s4 = await dispatcher.step(c.org, c.job.id);
    assert.equal(s4.state, 'published');
    assert.equal(s4.reason, 'verified');
    assert.equal(s4.mediaId, '17841400000000002');
    assert.equal(s4.publishEligible, false);
    assert.equal(s4.dispatchEnabled, false);

    // Terminal triggers: completed_at set, media reference released, budget released
    const jobRow = await c.db.prepare('SELECT completed_at, state FROM photo_jobs WHERE id=?').bind(c.job.id).first<{ completed_at: number; state: string }>();
    assert.ok(jobRow?.completed_at !== null && jobRow!.completed_at > 0);
    assert.equal(await c.db.prepare("SELECT COUNT(*) AS n FROM media_references WHERE reference_id=? AND reference_type='job'").bind(c.job.id).first('n'), 0);
    assert.equal(await c.db.prepare('SELECT state FROM photo_budget_reservations WHERE job_id=?').bind(c.job.id).first('state'), 'released');

    // Asset can now be safely deleted because job reference is released
    await c.store.deleteAsset(c.org, c.asset.id);

    // Terminal immutability: updating terminal execution throws
    await assert.rejects(
      c.db.prepare("UPDATE photo_executions SET state='claimed' WHERE job_id=?").bind(c.job.id).run(),
      /photo_execution_terminal/
    );

    // History and audit immutability
    const history = await dispatcher.history(c.org, c.job.id);
    assert.ok(history.length >= 6);
    assert.ok(history.some(e => e.operation === 'claim' && e.phase === 'claim'));
    assert.ok(history.some(e => e.operation === 'quota'));
    assert.ok(history.some(e => e.operation === 'create'));
    assert.ok(history.some(e => e.operation === 'container'));
    assert.ok(history.some(e => e.operation === 'publish'));
    assert.ok(history.some(e => e.operation === 'verify'));

    // Append-only triggers: updating or deleting events throws
    await assert.rejects(
      c.db.prepare("UPDATE photo_dispatch_events SET outcome='tampered' WHERE job_id=?").bind(c.job.id).run(),
      /photo_dispatch_event_immutable/
    );
    await assert.rejects(
      c.db.prepare('DELETE FROM photo_dispatch_events WHERE job_id=?').bind(c.job.id).run(),
      /photo_dispatch_event_immutable/
    );
  } finally {
    await c.mf.dispose();
  }
});

test('B3 Scenario 2: Container creation failure (4xx invalid request) transitions to failed and triggers terminal cleanup', async () => {
  const c = await setup();
  try {
    const { mockFetch } = createMockFetch({
      create: () => new Response(JSON.stringify({ error: { code: 100, message: 'Invalid parameter' } }), {
        status: 400,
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

    const s = await dispatcher.step(c.org, c.job.id);
    assert.equal(s.state, 'failed');
    assert.equal(s.reason, 'invalid_request');

    // Terminal trigger fired: media reference and budget reservation released
    assert.equal(await c.db.prepare("SELECT COUNT(*) AS n FROM media_references WHERE reference_id=? AND reference_type='job'").bind(c.job.id).first('n'), 0);
    assert.equal(await c.db.prepare('SELECT state FROM photo_budget_reservations WHERE job_id=?').bind(c.job.id).first('state'), 'released');
    assert.ok((await c.db.prepare('SELECT completed_at FROM photo_jobs WHERE id=?').bind(c.job.id).first<number>('completed_at'))! > 0);

    // Subsequent step returns failed immediately
    const next = await dispatcher.step(c.org, c.job.id);
    assert.equal(next.state, 'failed');
  } finally {
    await c.mf.dispose();
  }
});

test('B3 Scenario 3: Container processing delays (IN_PROGRESS) poll with delay and fail safe at 20-read budget', async () => {
  const c = await setup();
  try {
    const { mockFetch } = createMockFetch({
      container: () => new Response(JSON.stringify({ status_code: 'IN_PROGRESS' }), {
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

    // Step 1: container created
    const s1 = await dispatcher.step(c.org, c.job.id);
    assert.equal(s1.state, 'processing');

    // Step 2: container poll returns IN_PROGRESS
    c.advance(60_000);
    const s2 = await dispatcher.step(c.org, c.job.id);
    assert.equal(s2.state, 'processing');
    assert.equal(s2.reason, 'IN_PROGRESS');

    // Simulate reaching read limit (reads >= 20)
    await c.db.prepare('UPDATE photo_executions SET reads=20 WHERE job_id=?').bind(c.job.id).run();
    c.advance(60_000);
    const s3 = await dispatcher.step(c.org, c.job.id);
    assert.equal(s3.state, 'blocked');
    assert.equal(s3.reason, 'read_budget');

    // Terminal trigger fired
    assert.equal(await c.db.prepare("SELECT COUNT(*) AS n FROM media_references WHERE reference_id=?").bind(c.job.id).first('n'), 0);
    assert.equal(await c.db.prepare('SELECT state FROM photo_budget_reservations WHERE job_id=?').bind(c.job.id).first('state'), 'released');
  } finally {
    await c.mf.dispose();
  }
});

test('B3 Scenario 4: Account identity mismatch in verifyMedia retains published_reference_pending', async () => {
  const c = await setup();
  try {
    const { mockFetch } = createMockFetch({
      verify: (id: string) => new Response(JSON.stringify({ id, media_type: 'IMAGE', owner: { id: '9999_wrong_account' } }), {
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

    await dispatcher.step(c.org, c.job.id); // create
    c.advance(60_000);
    await dispatcher.step(c.org, c.job.id); // container finished
    await dispatcher.step(c.org, c.job.id); // publish -> published_reference_pending

    c.advance(60_000);
    const verifyStep = await dispatcher.step(c.org, c.job.id);
    assert.equal(verifyStep.state, 'published_reference_pending');
    assert.equal(verifyStep.reason, 'verification_pending');

    // References NOT released because publication is pending verification
    assert.equal(await c.db.prepare("SELECT COUNT(*) AS n FROM media_references WHERE reference_id=?").bind(c.job.id).first('n'), 1);
    assert.equal(await c.db.prepare('SELECT state FROM photo_budget_reservations WHERE job_id=?').bind(c.job.id).first('state'), 'held');
    assert.equal(await c.db.prepare('SELECT completed_at FROM photo_jobs WHERE id=?').bind(c.job.id).first('completed_at'), null);
  } finally {
    await c.mf.dispose();
  }
});

test('B3 Scenario 5: Revoked or expired publishing grant in dispatchProof blocks execution', async () => {
  const c = await setup();
  try {
    const { mockFetch } = createMockFetch();
    const provider = new MetaInstagramPhotoAdapter({ kind: 'mock', fetch: mockFetch });
    const dispatcher = new MockPhotoDispatcher({
      mode: 'mock',
      db: c.db,
      identity: c.owner,
      photo: c.photo,
      provider,
      now: c.clock
    });

    // Step 1: claim & create
    await dispatcher.step(c.org, c.job.id);

    // Revoke publishing grant
    await c.db.prepare("UPDATE instagram_publishing_grants SET state='revoked' WHERE connection_id=?").bind(c.id).run();

    c.advance(60_000);
    const blockedStep = await dispatcher.step(c.org, c.job.id);
    assert.equal(blockedStep.state, 'blocked');
    assert.equal(blockedStep.reason, 'authorization_or_media');

    // Terminal cleanup triggered
    assert.equal(await c.db.prepare("SELECT COUNT(*) AS n FROM media_references WHERE reference_id=?").bind(c.job.id).first('n'), 0);
    assert.equal(await c.db.prepare('SELECT state FROM photo_budget_reservations WHERE job_id=?').bind(c.job.id).first('state'), 'released');
  } finally {
    await c.mf.dispose();
  }
});

test('B3 Scenario 6: Revoked owner membership in dispatchProof or owner(org) blocks execution', async () => {
  const c = await setup();
  try {
    const { mockFetch } = createMockFetch();
    const provider = new MetaInstagramPhotoAdapter({ kind: 'mock', fetch: mockFetch });
    const dispatcher = new MockPhotoDispatcher({
      mode: 'mock',
      db: c.db,
      identity: c.owner,
      photo: c.photo,
      provider,
      now: c.clock
    });

    // Revoke owner membership
    await c.base.setMember(c.org, c.admin.subject, 'owner');
    await c.base.removeMember(c.org, c.owner.subject);

    await assert.rejects(dispatcher.step(c.org, c.job.id), /Resource unavailable/);
  } finally {
    await c.mf.dispose();
  }
});

test('B3 Scenario 7: Credential expiry (c.expires_at <= now or g.expires_at <= now) fails dispatchProof', async () => {
  const c = await setup();
  try {
    const { mockFetch } = createMockFetch();
    const provider = new MetaInstagramPhotoAdapter({ kind: 'mock', fetch: mockFetch });
    const dispatcher = new MockPhotoDispatcher({
      mode: 'mock',
      db: c.db,
      identity: c.owner,
      photo: c.photo,
      provider,
      now: c.clock
    });

    // Step 1: create container
    await dispatcher.step(c.org, c.job.id);

    // Fast-forward past grant and credential expiry (9 days)
    c.advance(10 * 86_400_000);

    const s = await dispatcher.step(c.org, c.job.id);
    assert.equal(s.state, 'blocked');
    assert.equal(s.reason, 'authorization_or_media');
    assert.equal(await c.db.prepare("SELECT COUNT(*) AS n FROM media_references WHERE reference_id=?").bind(c.job.id).first('n'), 0);
  } finally {
    await c.mf.dispose();
  }
});

test('B3 Scenario 8: Corrupted or missing media asset in R2/D1 fails dispatchProof', async () => {
  const c = await setup();
  try {
    const { mockFetch } = createMockFetch();
    const provider = new MetaInstagramPhotoAdapter({ kind: 'mock', fetch: mockFetch });
    const dispatcher = new MockPhotoDispatcher({
      mode: 'mock',
      db: c.db,
      identity: c.owner,
      photo: c.photo,
      provider,
      now: c.clock
    });

    // Corrupt storage object bytes
    await c.storage.write(c.asset.storage_key, new Uint8Array([1, 2, 3]));

    // Step 1 fails proof at claim time
    await assert.rejects(dispatcher.step(c.org, c.job.id));
    assert.equal(await c.db.prepare('SELECT COUNT(*) AS n FROM photo_executions').first('n'), 0);
  } finally {
    await c.mf.dispose();
  }
});

test('B3 Scenario 9: Duplicate dispatch / idempotent step() calls respect next_at delay and active lease_until', async () => {
  const c = await setup();
  try {
    const { mockFetch, getCallCount } = createMockFetch();
    const provider = new MetaInstagramPhotoAdapter({ kind: 'mock', fetch: mockFetch });
    const dispatcher = new MockPhotoDispatcher({
      mode: 'mock',
      db: c.db,
      identity: c.owner,
      photo: c.photo,
      provider,
      now: c.clock
    });

    const s1 = await dispatcher.step(c.org, c.job.id);
    assert.equal(s1.state, 'processing');
    const callsAfterStep1 = getCallCount();

    // Immediate second step returns current status without provider calls (next_at has not arrived)
    const s2 = await dispatcher.step(c.org, c.job.id);
    assert.equal(s2.state, 'processing');
    assert.equal(getCallCount(), callsAfterStep1);
  } finally {
    await c.mf.dispose();
  }
});

test('B3 Scenario 10: Concurrent worker claims: second worker cannot acquire active lease', async () => {
  const c = await setup();
  try {
    const { mockFetch } = createMockFetch();
    const provider = new MetaInstagramPhotoAdapter({ kind: 'mock', fetch: mockFetch });
    const dispatcher = new MockPhotoDispatcher({
      mode: 'mock',
      db: c.db,
      identity: c.owner,
      photo: c.photo,
      provider,
      now: c.clock
    });

    // Simulate worker 1 acquiring lease on execution row
    await dispatcher.step(c.org, c.job.id);
    await c.db.prepare('UPDATE photo_executions SET lease_token=?, lease_until=? WHERE job_id=?')
      .bind('foreign-worker-lease', c.clock() + 30_000, c.job.id).run();

    // Worker 2 calls step while lease is actively held
    const s = await dispatcher.step(c.org, c.job.id);
    assert.equal(s.state, 'processing');
    const lease = await c.db.prepare('SELECT lease_token FROM photo_executions WHERE job_id=?').bind(c.job.id).first('lease_token');
    assert.equal(lease, 'foreign-worker-lease');
  } finally {
    await c.mf.dispose();
  }
});

test('B3 Scenario 11: Lost provider responses on create -> create_unknown; on publish -> publish_unknown', async () => {
  // Test 11A: Lost create response
  {
    const c = await setup();
    try {
      const { mockFetch } = createMockFetch({
        create: () => new Response(JSON.stringify({ error: { code: 2, message: 'Service unavailable' } }), {
          status: 500,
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

      const s = await dispatcher.step(c.org, c.job.id);
      assert.equal(s.state, 'create_unknown');
      assert.equal(s.reason, 'create_unknown');

      // References retained for operator review
      assert.equal(await c.db.prepare("SELECT COUNT(*) AS n FROM media_references WHERE reference_id=?").bind(c.job.id).first('n'), 1);
      assert.equal(await c.db.prepare('SELECT state FROM photo_budget_reservations WHERE job_id=?').bind(c.job.id).first('state'), 'held');

      // Next step does not retry mutation: sets operator_review with 24h delay
      c.advance(60_000);
      const next = await dispatcher.step(c.org, c.job.id);
      assert.equal(next.state, 'create_unknown');
      assert.equal(next.reason, 'operator_review');
    } finally {
      await c.mf.dispose();
    }
  }

  // Test 11B: Lost publish response
  {
    const c = await setup();
    try {
      const { mockFetch } = createMockFetch({
        publish: () => new Response('Gateway Timeout', { status: 504 })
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

      await dispatcher.step(c.org, c.job.id); // create
      c.advance(60_000);
      await dispatcher.step(c.org, c.job.id); // container finished

      const publishStep = await dispatcher.step(c.org, c.job.id);
      assert.equal(publishStep.state, 'publish_unknown');
      assert.equal(publishStep.reason, 'publish_unknown');

      // References retained
      assert.equal(await c.db.prepare("SELECT COUNT(*) AS n FROM media_references WHERE reference_id=?").bind(c.job.id).first('n'), 1);
      assert.equal(await c.db.prepare('SELECT state FROM photo_budget_reservations WHERE job_id=?').bind(c.job.id).first('state'), 'held');
    } finally {
      await c.mf.dispose();
    }
  }
});

test('B3 Scenario 12: Lease expiry and Worker restart: interrupted intent reclaims lease and moves to create_unknown / publish_unknown', async () => {
  // 12A: Crash during create
  {
    const c = await setup();
    try {
      const { mockFetch } = createMockFetch();
      const provider = new MetaInstagramPhotoAdapter({ kind: 'mock', fetch: mockFetch });
      const dispatcher = new MockPhotoDispatcher({
        mode: 'mock',
        db: c.db,
        identity: c.owner,
        photo: c.photo,
        provider,
        now: c.clock
      });

      // Insert interrupted creating execution
      await c.db.prepare(`INSERT INTO photo_executions(organization_id,job_id,state,lease_token,lease_until,next_at,updated_at)
        VALUES(?,'${c.job.id}','creating','crashed-lease',?,1,1)`).bind(c.org, c.clock() - 1000).run();

      const s = await dispatcher.step(c.org, c.job.id);
      assert.equal(s.state, 'create_unknown');
      assert.equal(s.reason, 'interrupted_intent');
    } finally {
      await c.mf.dispose();
    }
  }

  // 12B: Crash during publish
  {
    const c = await setup();
    try {
      const { mockFetch } = createMockFetch();
      const provider = new MetaInstagramPhotoAdapter({ kind: 'mock', fetch: mockFetch });
      const dispatcher = new MockPhotoDispatcher({
        mode: 'mock',
        db: c.db,
        identity: c.owner,
        photo: c.photo,
        provider,
        now: c.clock
      });

      // Insert interrupted publishing execution
      await c.db.prepare(`INSERT INTO photo_executions(organization_id,job_id,state,lease_token,lease_until,next_at,container_id,updated_at)
        VALUES(?,'${c.job.id}','publishing','crashed-lease',?,1,'17841400000000001',1)`).bind(c.org, c.clock() - 1000).run();

      const s = await dispatcher.step(c.org, c.job.id);
      assert.equal(s.state, 'publish_unknown');
      assert.equal(s.reason, 'interrupted_intent');
    } finally {
      await c.mf.dispose();
    }
  }
});

test('B3 Scenario 13: Cancellation and disconnect races', async () => {
  // 13A: Cancel requested on active execution
  {
    const c = await setup();
    try {
      const { mockFetch } = createMockFetch();
      const provider = new MetaInstagramPhotoAdapter({ kind: 'mock', fetch: mockFetch });
      const dispatcher = new MockPhotoDispatcher({
        mode: 'mock',
        db: c.db,
        identity: c.owner,
        photo: c.photo,
        provider,
        now: c.clock
      });

      await dispatcher.step(c.org, c.job.id); // processing
      const cancelResult = await dispatcher.cancel(c.org, c.job.id);
      assert.equal(cancelResult.cancelRequested, true);

      // Next step processes cancellation
      c.advance(60_000);
      const s = await dispatcher.step(c.org, c.job.id);
      assert.equal(s.state, 'canceled');
      assert.equal(s.reason, 'cancellation_requested');

      // Terminal trigger fired
      assert.equal(await c.db.prepare('SELECT state FROM photo_jobs WHERE id=?').bind(c.job.id).first('state'), 'canceled');
      assert.equal(await c.db.prepare("SELECT COUNT(*) AS n FROM media_references WHERE reference_id=?").bind(c.job.id).first('n'), 0);
      assert.equal(await c.db.prepare('SELECT state FROM photo_budget_reservations WHERE job_id=?').bind(c.job.id).first('state'), 'released');
    } finally {
      await c.mf.dispose();
    }
  }

  // 13B: Disconnect cancels job via migration 0013 trigger
  {
    const c = await setup();
    try {
      await c.db.prepare('DELETE FROM instagram_credentials WHERE id=?').bind(c.id).run();
      assert.equal(await c.db.prepare('SELECT state FROM photo_jobs WHERE id=?').bind(c.job.id).first('state'), 'canceled');
    } finally {
      await c.mf.dispose();
    }
  }
});

test('B3 Scenario 14: Provider quota exhaustion delays next attempt without mutating; rate limit 429 respects Retry-After', async () => {
  // 14A: Quota exhausted (usage >= total)
  {
    const c = await setup();
    try {
      const { mockFetch, getCallCount } = createMockFetch({
        quota: () => new Response(JSON.stringify({ data: [{ quota_usage: 50, config: { quota_total: 50, quota_duration: 86400 } }] }), {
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

      const s = await dispatcher.step(c.org, c.job.id);
      assert.equal(s.state, 'claimed');
      assert.equal(s.reason, 'provider_quota');
      // No create call made
      assert.equal(getCallCount(), 1);
    } finally {
      await c.mf.dispose();
    }
  }

  // 14B: HTTP 429 rate limit with Retry-After: 300
  {
    const c = await setup();
    try {
      const { mockFetch, getCallCount } = createMockFetch({
        quota: () => new Response(JSON.stringify({ error: { code: 4, message: 'Application request limit reached' } }), {
          status: 429,
          headers: { 'content-type': 'application/json', 'retry-after': '300' }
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

      const s = await dispatcher.step(c.org, c.job.id);
      assert.equal(s.state, 'claimed');
      assert.equal(s.reason, 'rate_limit');
      const nextAt = await c.db.prepare('SELECT next_at FROM photo_executions WHERE job_id=?').bind(c.job.id).first<number>('next_at');
      assert.equal(nextAt, c.clock() + 300_000);
      assert.equal(getCallCount(), 1);
    } finally {
      await c.mf.dispose();
    }
  }
});

test('B3 Scenario 15: D1 write failure / simulated transaction rollback in call()', async () => {
  const c = await setup();
  try {
    const { mockFetch, getCallCount } = createMockFetch();
    const provider = new MetaInstagramPhotoAdapter({ kind: 'mock', fetch: mockFetch });
    const dispatcher = new MockPhotoDispatcher({
      mode: 'mock',
      db: c.db,
      identity: c.owner,
      photo: c.photo,
      provider,
      now: c.clock
    });

    // Abort intent update before provider mutation
    await c.db.prepare("CREATE TRIGGER b3_fault BEFORE UPDATE OF state ON photo_executions WHEN NEW.state='creating' BEGIN SELECT RAISE(ABORT, 'synthetic_d1_fault'); END;").run();

    await assert.rejects(dispatcher.step(c.org, c.job.id), /synthetic_d1_fault/);
    // Quota read happened, but create was aborted before call
    const calls = getCallCount();
    assert.equal(calls, 1); // only quota called
  } finally {
    await c.mf.dispose();
  }
});

test('B3 Scenario 16: Ambiguous publication reconciliation: container status PUBLISHED transitions publish_unknown to published_reference_pending', async () => {
  const c = await setup();
  try {
    const { mockFetch } = createMockFetch({
      container: () => new Response(JSON.stringify({ status_code: 'PUBLISHED' }), {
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

    // Insert publish_unknown execution with known container_id
    await c.db.prepare(`INSERT INTO photo_executions(organization_id,job_id,state,container_id,next_at,updated_at)
      VALUES(?,'${c.job.id}','publish_unknown','17841400000000001',1,1)`).bind(c.org).run();

    const s = await dispatcher.step(c.org, c.job.id);
    assert.equal(s.state, 'published_reference_pending');
    assert.equal(s.reason, 'PUBLISHED');

    // References retained pending operator / verification reference resolution
    assert.equal(await c.db.prepare("SELECT COUNT(*) AS n FROM media_references WHERE reference_id=?").bind(c.job.id).first('n'), 1);
    assert.equal(await c.db.prepare('SELECT state FROM photo_budget_reservations WHERE job_id=?').bind(c.job.id).first('state'), 'held');
  } finally {
    await c.mf.dispose();
  }
});

test('B3 Scenario 17: Zero real provider network calls (assert synthetic mock transport only)', async () => {
  // Non-mock transport rejects
  assert.throws(
    () => new MetaInstagramPhotoAdapter({ kind: 'live' as any, fetch }),
    /Mock photo transport required/
  );

  const mockProvider = new MetaInstagramPhotoAdapter({ kind: 'mock', fetch: async () => new Response('{}') });

  // Non-mock dispatcher mode rejects
  const c = await setup();
  try {
    assert.throws(
      () => new MockPhotoDispatcher({
        mode: 'live' as any,
        db: c.db,
        identity: c.owner,
        photo: c.photo,
        provider: mockProvider
      }),
      /Live publishing disabled/
    );

    // Non-synthetic imageUrl rejected by adapter
    const outcome = await mockProvider.createPhoto(
      { accountId: '2222', accessToken: 'token' },
      { caption: 'test', imageUrl: 'https://example.com/photo.jpg' }
    );
    assert.equal(outcome.kind, 'unknown');
  } finally {
    await c.mf.dispose();
  }
});

test('B3 Scenario 18: Populated migration 0001–0013 -> 0014 preservation', async () => {
  const c = await setup('0013');
  try {
    const tableNames = (await c.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'").all<{ name: string }>()).results.map(x => x.name);

    const snapshot = async () => Promise.all(tableNames.map(async name => [name, (await c.db.prepare(`SELECT * FROM ${name} ORDER BY rowid`).all()).results]));
    const before = await snapshot();

    // Apply migration 0014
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

