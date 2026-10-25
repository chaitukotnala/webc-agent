import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PhotoPublishingStore, photoSchedule, photoDigest } from '@aiwebc/data';
import { CredentialCipher, hashInstagramUserId, INSTAGRAM_PUBLISHING_CIPHER_PURPOSE } from '@aiwebc/security';
import { fixture, structuralJpeg } from './helpers/media-fixtures.ts';
import { handleApiRequest } from '../apps/mcp-server/src/api.ts';

async function setup() {
  const c = await fixture('9999');
  try {
    const cipher = await CredentialCipher.create(crypto.getRandomValues(new Uint8Array(32)), 'synthetic-test-key');
    const connectionId = crypto.randomUUID();
    const basicCiphertext = await cipher.seal(c.org, connectionId, 'synthetic-basic-token');

    // Insert active basic credential
    await c.db.prepare(
      `INSERT INTO instagram_credentials(organization_id, id, actor_id, ciphertext, expires_at, scope, consent, provider_user_hash)
       VALUES(?, ?, ?, ?, ?, 'instagram_business_basic', 'profile-v1', ?)`
    ).bind(c.org, connectionId, c.owner.subject, basicCiphertext, c.clock() + 9 * 86_400_000, await hashInstagramUserId('1111')).run();

    // Insert active publishing grant
    const publishCiphertext = await cipher.seal(c.org, connectionId, 'synthetic-publish-token', INSTAGRAM_PUBLISHING_CIPHER_PURPOSE);
    await c.db.prepare(
      `INSERT INTO instagram_publishing_grants(organization_id, connection_id, actor_id, state, granted_scopes, account_type,
       publishing_account_id, app_scoped_user_id, connection_generation, ciphertext, expires_at, issued_at, verified_at, created_at, updated_at)
       VALUES(?, ?, ?, 'verified', ?, 'BUSINESS', '2222', '1111', 1, ?, ?, 1, 1, 1, 1)`
    ).bind(
      c.org, connectionId, c.owner.subject,
      JSON.stringify(['instagram_business_basic', 'instagram_business_content_publish']),
      publishCiphertext, c.clock() + 9 * 86_400_000
    ).run();

    // Create a content draft
    const draft = await c.base.createDraft(c.org, {
      title: 'Studio Launch Announcement',
      body: 'Excited to announce our new studio opening! Join us for a tour and filter coffee tasting. #Coffee #Studio #Launch'
    });

    // Upload a valid 1:1 square JPEG media asset
    const intent = await c.store.createIntent(c.org);
    const asset = await c.store.finalizeUpload(c.org, intent.id, 'launch_square.jpg', structuralJpeg(1));

    // Runtime config for API options
    const forbidden = () => { throw new Error('No provider access allowed'); };
    const instagramConfig = {
      status: 'ready' as const,
      runtime: {
        origin: 'http://127.0.0.1:8788',
        callbackPath: '/oauth/instagram/callback',
        redirectUri: 'http://127.0.0.1:8788/oauth/instagram/callback',
        cipher,
        adapter: {
          authorizeUrl: forbidden,
          exchange: forbidden,
          longLived: forbidden,
          refresh: forbidden,
          profile: forbidden
        }
      }
    };

    const apiOptions = {
      instagram: instagramConfig,
      mediaStorage: c.storage,
      now: c.clock
    };

    const env = {
      DB: c.db,
      APP_ENV: 'local' as const,
      MEDIA_BUCKET: c.bucket
    };

    return {
      ...c,
      cipher,
      connectionId,
      draft,
      asset,
      env,
      apiOptions
    };
  } catch (error) {
    await c.mf.dispose();
    throw error;
  }
}

test('Studio publishing workflow: complete preview, approval, job enqueue and cancellation flow', async () => {
  const t = await setup();
  try {
    const base = 'http://127.0.0.1:8788';

    // 1. Request Canonical Preview (POST /api/organizations/:org/instagram/publishing/previews)
    const previewReq = new Request(`${base}/api/organizations/${t.org}/instagram/publishing/previews`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Host: '127.0.0.1:8788' },
      body: JSON.stringify({
        draftId: t.draft.id,
        connectionId: t.connectionId,
        assetId: t.asset.id,
        scheduledUtc: null,
        timeZone: 'Asia/Kolkata'
      })
    });

    const previewRes = await handleApiRequest(previewReq, t.env, t.owner, t.apiOptions);
    assert.equal(previewRes.status, 200);
    const previewData = await previewRes.json() as any;

    assert.ok(previewData.digest);
    assert.equal(previewData.publishEligible, false);
    assert.equal(previewData.dispatchEnabled, false);
    assert.ok(previewData.warning.includes('Private media validation only'));
    assert.equal(previewData.manifest.draftId, t.draft.id);
    assert.equal(previewData.manifest.assetId, t.asset.id);
    assert.equal(previewData.manifest.connectionId, t.connectionId);
    assert.equal(previewData.manifest.caption, t.draft.body);

    // 2. Owner approves the exact preview manifest (POST /api/organizations/:org/instagram/publishing/approvals)
    const approveReq = new Request(`${base}/api/organizations/${t.org}/instagram/publishing/approvals`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Host: '127.0.0.1:8788' },
      body: JSON.stringify({
        draftId: t.draft.id,
        connectionId: t.connectionId,
        assetId: t.asset.id,
        scheduledUtc: null,
        timeZone: 'Asia/Kolkata',
        digest: previewData.digest,
        consent: 'photo-publish-v1'
      })
    });

    const approveRes = await handleApiRequest(approveReq, t.env, t.owner, t.apiOptions);
    assert.equal(approveRes.status, 201);
    const approveData = await approveRes.json() as any;
    assert.ok(approveData.id);
    assert.equal(approveData.digest, previewData.digest);
    assert.equal(approveData.publishEligible, false);

    // 3. Enqueue publishing job (POST /api/organizations/:org/instagram/publishing/jobs)
    const idempotencyKey = 'req-publish-key-001';
    const enqueueReq = new Request(`${base}/api/organizations/${t.org}/instagram/publishing/jobs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Host: '127.0.0.1:8788' },
      body: JSON.stringify({
        approvalId: approveData.id,
        idempotencyKey,
        digest: previewData.digest
      })
    });

    const enqueueRes = await handleApiRequest(enqueueReq, t.env, t.owner, t.apiOptions);
    assert.equal(enqueueRes.status, 201);
    const jobData = await enqueueRes.json() as any;
    assert.ok(jobData.job.id);
    assert.equal(jobData.job.state, 'queued');
    assert.equal(jobData.job.approval_id, approveData.id);

    // 4. Query active publishing jobs (GET /api/organizations/:org/instagram/publishing/jobs)
    const listReq = new Request(`${base}/api/organizations/${t.org}/instagram/publishing/jobs`, {
      method: 'GET',
      headers: { Host: '127.0.0.1:8788' }
    });
    const listRes = await handleApiRequest(listReq, t.env, t.owner, t.apiOptions);
    assert.equal(listRes.status, 200);
    const listData = await listRes.json() as any;
    assert.equal(listData.jobs.length, 1);
    assert.equal(listData.jobs[0].id, jobData.job.id);
    assert.equal(listData.dispatchEnabled, false);

    // 5. Cancel the job (POST /api/organizations/:org/instagram/publishing/jobs/:jobId/cancel)
    const cancelReq = new Request(`${base}/api/organizations/${t.org}/instagram/publishing/jobs/${jobData.job.id}/cancel`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Host: '127.0.0.1:8788' },
      body: JSON.stringify({})
    });
    const cancelRes = await handleApiRequest(cancelReq, t.env, t.owner, t.apiOptions);
    assert.equal(cancelRes.status, 200);
    const cancelData = await cancelRes.json() as any;
    assert.equal(cancelData.job.state, 'canceled');

    // 6. Idempotent cancel
    const cancelAgainReq = new Request(`${base}/api/organizations/${t.org}/instagram/publishing/jobs/${jobData.job.id}/cancel`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Host: '127.0.0.1:8788' },
      body: JSON.stringify({})
    });
    const cancelAgainRes = await handleApiRequest(cancelAgainReq, t.env, t.owner, t.apiOptions);
    assert.equal(cancelAgainRes.status, 200);
    assert.equal((await cancelAgainRes.json() as any).job.state, 'canceled');
  } finally {
    await t.mf.dispose();
  }
});

test('Studio publishing workflow: owner versus non-owner permission enforcement', async () => {
  const t = await setup();
  try {
    const base = 'http://127.0.0.1:8788';

    // 1. Non-owner (admin) attempt to generate preview -> 404 (denied at tenancy/owner gate)
    const adminPreviewReq = new Request(`${base}/api/organizations/${t.org}/instagram/publishing/previews`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Host: '127.0.0.1:8788' },
      body: JSON.stringify({
        draftId: t.draft.id,
        connectionId: t.connectionId,
        assetId: t.asset.id,
        scheduledUtc: null,
        timeZone: 'UTC'
      })
    });
    const adminPreviewRes = await handleApiRequest(adminPreviewReq, t.env, t.admin, t.apiOptions);
    assert.equal(adminPreviewRes.status, 404);

    // 2. Non-owner (admin) attempt to list jobs -> 404
    const adminJobsReq = new Request(`${base}/api/organizations/${t.org}/instagram/publishing/jobs`, {
      method: 'GET',
      headers: { Host: '127.0.0.1:8788' }
    });
    const adminJobsRes = await handleApiRequest(adminJobsReq, t.env, t.admin, t.apiOptions);
    assert.equal(adminJobsRes.status, 404);

    // 3. Different tenant attempt -> 404
    const otherReq = new Request(`${base}/api/organizations/${t.org2}/instagram/publishing/previews`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Host: '127.0.0.1:8788' },
      body: JSON.stringify({
        draftId: t.draft.id,
        connectionId: t.connectionId,
        assetId: t.asset.id,
        scheduledUtc: null,
        timeZone: 'UTC'
      })
    });
    const otherRes = await handleApiRequest(otherReq, t.env, t.other, t.apiOptions);
    assert.equal(otherRes.status, 404);
  } finally {
    await t.mf.dispose();
  }
});

test('Studio publishing workflow: draft edits invalidate approval digest and preserve content', async () => {
  const t = await setup();
  try {
    const base = 'http://127.0.0.1:8788';

    // Generate initial preview
    const previewReq = new Request(`${base}/api/organizations/${t.org}/instagram/publishing/previews`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Host: '127.0.0.1:8788' },
      body: JSON.stringify({
        draftId: t.draft.id,
        connectionId: t.connectionId,
        assetId: t.asset.id,
        scheduledUtc: null,
        timeZone: 'UTC'
      })
    });
    const previewRes = await handleApiRequest(previewReq, t.env, t.owner, t.apiOptions);
    const { digest } = await previewRes.json() as any;

    // Approve the preview
    const approveReq = new Request(`${base}/api/organizations/${t.org}/instagram/publishing/approvals`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Host: '127.0.0.1:8788' },
      body: JSON.stringify({
        draftId: t.draft.id,
        connectionId: t.connectionId,
        assetId: t.asset.id,
        scheduledUtc: null,
        timeZone: 'UTC',
        digest,
        consent: 'photo-publish-v1'
      })
    });
    const approveRes = await handleApiRequest(approveReq, t.env, t.owner, t.apiOptions);
    const { id: approvalId } = await approveRes.json() as any;

    // Concurrently edit the draft (bump version to 2 and change body)
    await t.base.updateDraft(t.org, t.draft.id, {
      title: 'Studio Launch Announcement',
      body: 'Updated caption with exciting new tasting notes! #SpecialtyCoffee'
    }, 1);

    // Attempting to enqueue using the approval based on version 1 must reject with 409 Conflict
    const enqueueReq = new Request(`${base}/api/organizations/${t.org}/instagram/publishing/jobs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Host: '127.0.0.1:8788' },
      body: JSON.stringify({
        approvalId,
        idempotencyKey: 'stale-enqueue-key-1',
        digest
      })
    });
    const enqueueRes = await handleApiRequest(enqueueReq, t.env, t.owner, t.apiOptions);
    assert.equal(enqueueRes.status, 409);

    // Verify draft content is fully preserved in the drafts table
    const draftAfter = await t.base.draft(t.org, t.draft.id);
    assert.equal(draftAfter.version, 2);
    assert.equal(draftAfter.body, 'Updated caption with exciting new tasting notes! #SpecialtyCoffee');
  } finally {
    await t.mf.dispose();
  }
});

test('Studio publishing workflow: scheduling binds exact UTC instant and user timezone', async () => {
  const t = await setup();
  try {
    const base = 'http://127.0.0.1:8788';
    const futureUtc = new Date(t.clock() + 2 * 86_400_000).toISOString();

    const schedulePreviewReq = new Request(`${base}/api/organizations/${t.org}/instagram/publishing/previews`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Host: '127.0.0.1:8788' },
      body: JSON.stringify({
        draftId: t.draft.id,
        connectionId: t.connectionId,
        assetId: t.asset.id,
        scheduledUtc: futureUtc,
        timeZone: 'UTC'
      })
    });
    const previewRes = await handleApiRequest(schedulePreviewReq, t.env, t.owner, t.apiOptions);
    assert.equal(previewRes.status, 200);
    const previewData = await previewRes.json() as any;
    assert.equal(previewData.manifest.scheduledUtc, futureUtc);
    assert.equal(previewData.manifest.timeZone, 'UTC');

    const approveReq = new Request(`${base}/api/organizations/${t.org}/instagram/publishing/approvals`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Host: '127.0.0.1:8788' },
      body: JSON.stringify({
        draftId: t.draft.id,
        connectionId: t.connectionId,
        assetId: t.asset.id,
        scheduledUtc: futureUtc,
        timeZone: 'UTC',
        digest: previewData.digest,
        consent: 'photo-publish-v1'
      })
    });
    const approveRes = await handleApiRequest(approveReq, t.env, t.owner, t.apiOptions);
    assert.equal(approveRes.status, 201);
    const { id: approvalId } = await approveRes.json() as any;

    const enqueueReq = new Request(`${base}/api/organizations/${t.org}/instagram/publishing/jobs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Host: '127.0.0.1:8788' },
      body: JSON.stringify({
        approvalId,
        idempotencyKey: 'schedule-enqueue-key-1',
        digest: previewData.digest
      })
    });
    const enqueueRes = await handleApiRequest(enqueueReq, t.env, t.owner, t.apiOptions);
    assert.equal(enqueueRes.status, 201);
    const { job } = await enqueueRes.json() as any;
    assert.equal(job.state, 'scheduled');
    assert.equal(job.due_at, Date.parse(futureUtc));
  } finally {
    await t.mf.dispose();
  }
});
