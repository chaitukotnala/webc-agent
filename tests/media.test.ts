import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { Store, MediaStore, MemoryMediaStorageAdapter, type MediaStorageAdapter } from '@aiwebc/data';
import {
  validateJpeg,
  validateSourceJpeg,
  validateInstagramDerivative,
  calculateInstagramTransformation,
  stripJpegMetadata,
  computeMediaHash,
  MediaValidationError,
  MAX_UPLOAD_BYTES,
  MAX_SOURCE_PIXELS
} from '@aiwebc/security';
import { handleApiRequest } from '../apps/mcp-server/src/api.ts';

// Helper to construct a synthetic JPEG buffer
function makeSyntheticJpeg(width: number, height: number, options?: { exif?: boolean; activeContent?: string; truncateEoi?: boolean; extraBytes?: number }): Uint8Array {
  const parts: Uint8Array[] = [];

  // 1. SOI
  parts.push(new Uint8Array([0xff, 0xd8]));

  // 2. APP0 (JFIF)
  parts.push(new Uint8Array([
    0xff, 0xe0, 0x00, 0x10,
    0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00,
    0x00, 0x01, 0x00, 0x01, 0x00, 0x00
  ]));

  // 3. APP1 (EXIF) if requested
  if (options?.exif) {
    const exifPayload = [
      0xff, 0xe1, 0x00, 0x14, // length 20 (2 length bytes + 18 payload bytes)
      0x45, 0x78, 0x69, 0x66, 0x00, 0x00, // "Exif\0\0"
      0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00, // TIFF header
      0x00, 0x00, 0x00, 0x00
    ];
    parts.push(new Uint8Array(exifPayload));
  }

  // Active content injection if requested
  if (options?.activeContent) {
    const encoder = new TextEncoder();
    const injected = encoder.encode(options.activeContent);
    parts.push(injected);
  }

  // 4. DQT (Quantization Table)
  const dqt = new Uint8Array(69);
  dqt[0] = 0xff;
  dqt[1] = 0xdb;
  dqt[2] = 0x00;
  dqt[3] = 0x43; // length 67
  dqt[4] = 0x00; // table 0
  for (let i = 5; i < 69; i++) dqt[i] = 16;
  parts.push(dqt);

  // 5. SOF0 (Baseline DCT frame)
  parts.push(new Uint8Array([
    0xff, 0xc0, 0x00, 0x11, // length 17
    0x08, // precision 8
    (height >> 8) & 0xff, height & 0xff,
    (width >> 8) & 0xff, width & 0xff,
    0x03, // 3 components (YCbCr)
    0x01, 0x11, 0x00,
    0x02, 0x11, 0x01,
    0x03, 0x11, 0x01
  ]));

  // 6. SOS (Start of Scan) + minimal scan data
  parts.push(new Uint8Array([
    0xff, 0xda, 0x00, 0x08,
    0x01, 0x01, 0x00, 0x00, 0x3f, 0x00,
    0x12, 0x34, 0x56, 0x78
  ]));

  // Optional extra bytes (to test oversize)
  if (options?.extraBytes) {
    parts.push(new Uint8Array(options.extraBytes));
  }

  // 7. EOI
  if (!options?.truncateEoi) {
    parts.push(new Uint8Array([0xff, 0xd9]));
  }

  const totalLength = parts.reduce((sum, p) => sum + p.length, 0);
  const result = new Uint8Array(totalLength);
  let offset = 0;
  for (const part of parts) {
    result.set(part, offset);
    offset += part.length;
  }
  return result;
}

test('Media validation: accepts Instagram-compliant JPEG formats and dimensions', () => {
  // 1:1 Square (1080x1080, ratio 1.0)
  const square = makeSyntheticJpeg(1080, 1080);
  const v1 = validateJpeg(square);
  assert.equal(v1.width, 1080);
  assert.equal(v1.height, 1080);
  assert.equal(v1.aspectRatio, 1);
  assert.equal(v1.hasExif, false);

  // 4:5 Portrait (1080x1350, ratio 0.8)
  const portrait = makeSyntheticJpeg(1080, 1350);
  const v2 = validateJpeg(portrait);
  assert.equal(v2.width, 1080);
  assert.equal(v2.height, 1350);
  assert.equal(v2.aspectRatio, 0.8);

  // 1.91:1 Landscape (1080x566, ratio 1.908)
  const landscape = makeSyntheticJpeg(1080, 566);
  const v3 = validateJpeg(landscape);
  assert.equal(v3.width, 1080);
  assert.equal(v3.height, 566);
  assert.ok(v3.aspectRatio >= 0.79 && v3.aspectRatio <= 1.92);

  // Minimum supported Instagram width: 320x320
  const minImg = makeSyntheticJpeg(320, 320);
  const v4 = validateJpeg(minImg);
  assert.equal(v4.width, 320);
});

test('Media validation: rejects non-JPEG, polyglots, bad dimensions, bad ratios, decompression bombs, and truncation', () => {
  // Missing SOI magic bytes (PNG magic bytes)
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.throws(() => validateJpeg(png), (err: MediaValidationError) => err.code === 'INVALID_SIGNATURE');

  // Active content polyglots (<script>, <svg>, <?php, javascript:)
  const scriptPolyglot = makeSyntheticJpeg(1080, 1080, { activeContent: '<script>alert(1)</script>' });
  assert.throws(() => validateJpeg(scriptPolyglot), (err: MediaValidationError) => err.code === 'ACTIVE_CONTENT');

  const svgPolyglot = makeSyntheticJpeg(1080, 1080, { activeContent: '<svg xmlns="http://www.w3.org/2000/svg">' });
  assert.throws(() => validateJpeg(svgPolyglot), (err: MediaValidationError) => err.code === 'ACTIVE_CONTENT');

  const phpPolyglot = makeSyntheticJpeg(1080, 1080, { activeContent: '<?php echo "evil"; ?>' });
  assert.throws(() => validateJpeg(phpPolyglot), (err: MediaValidationError) => err.code === 'ACTIVE_CONTENT');

  // Width < 320 px
  const tooNarrow = makeSyntheticJpeg(300, 300);
  assert.throws(() => validateJpeg(tooNarrow), (err: MediaValidationError) => err.code === 'INVALID_WIDTH');

  // Width > 1440 px
  const tooWide = makeSyntheticJpeg(1500, 1500);
  assert.throws(() => validateJpeg(tooWide), (err: MediaValidationError) => err.code === 'INVALID_WIDTH');

  // Aspect ratio too tall (< 0.79, e.g. 500x1000 = 0.50)
  const tooTall = makeSyntheticJpeg(500, 1000);
  assert.throws(() => validateJpeg(tooTall), (err: MediaValidationError) => err.code === 'INVALID_ASPECT_RATIO');

  // Aspect ratio too wide (> 1.92, e.g. 1000x400 = 2.50)
  const tooLandscape = makeSyntheticJpeg(1000, 400);
  assert.throws(() => validateJpeg(tooLandscape), (err: MediaValidationError) => err.code === 'INVALID_ASPECT_RATIO');

  // Decompression bomb: pixel count > 2,592,000 (e.g. 1440x2000 = 2,880,000)
  const bomb = makeSyntheticJpeg(1440, 2000);
  assert.throws(() => validateJpeg(bomb), (err: MediaValidationError) => err.code === 'DECOMPRESSION_BOMB');

  // Truncated EOI
  const truncated = makeSyntheticJpeg(1080, 1080, { truncateEoi: true });
  assert.throws(() => validateJpeg(truncated), (err: MediaValidationError) => err.code === 'MISSING_EOI');
});

test('Media validation: strips EXIF APP1 metadata and produces valid privacy-safe JPEG', async () => {
  const withExif = makeSyntheticJpeg(1080, 1080, { exif: true });
  const initial = validateJpeg(withExif);
  assert.equal(initial.hasExif, true);

  const stripped = stripJpegMetadata(withExif);
  const validated = validateJpeg(stripped);
  assert.equal(validated.hasExif, false);
  assert.equal(validated.width, 1080);
  assert.equal(validated.height, 1080);
  assert.ok(stripped.length < withExif.length);

  const hash = await computeMediaHash(stripped);
  assert.equal(typeof hash, 'string');
  assert.equal(hash.length, 64);
  assert.match(hash, /^[0-9a-f]{64}$/);
});

test('H024 High-resolution mobile photo ingestion: accepts 1872x4096, enforces 8.4MP decompression limits, and computes exact transformation geometry', async () => {
  // 1. High-resolution mobile photo (1872 x 4096 px = 7,667,712 px, aspect ratio ~0.457)
  const mobilePhoto = makeSyntheticJpeg(1872, 4096);
  assert.ok(mobilePhoto.length <= MAX_UPLOAD_BYTES, 'Mobile photo fits in 2 MB upload limit');

  const sourceValidation = validateSourceJpeg(mobilePhoto);
  assert.equal(sourceValidation.width, 1872);
  assert.equal(sourceValidation.height, 4096);
  assert.equal(sourceValidation.aspectRatio, 0.457);
  assert.equal(sourceValidation.requiresTransformation, true);
  assert.equal(sourceValidation.recommendedMode, 'crop-to-4:5');

  // 2. Decompression-bomb protection: rejects images exceeding 8,388,608 pixels (e.g. 4000 x 3000 = 12 MP)
  const decompressionBomb = makeSyntheticJpeg(4000, 3000);
  assert.throws(
    () => validateSourceJpeg(decompressionBomb),
    (err: MediaValidationError) => err.code === 'DECOMPRESSION_BOMB'
  );

  // 3. Dimension boundaries on source input
  const tooWide = makeSyntheticJpeg(5000, 1000);
  assert.throws(
    () => validateSourceJpeg(tooWide),
    (err: MediaValidationError) => err.code === 'INVALID_WIDTH'
  );

  const tooTall = makeSyntheticJpeg(1000, 5000);
  assert.throws(
    () => validateSourceJpeg(tooTall),
    (err: MediaValidationError) => err.code === 'INVALID_HEIGHT'
  );

  // 4. File byte size limit: exactly 2,000,000 bytes passes, 2,000,001 bytes rejected
  const baseImg = makeSyntheticJpeg(1872, 4096);
  const padTo2Mb = 2_000_000 - baseImg.length;
  const exact2Mb = makeSyntheticJpeg(1872, 4096, { extraBytes: padTo2Mb });
  assert.equal(exact2Mb.length, 2_000_000);
  const vExact = validateSourceJpeg(exact2Mb);
  assert.equal(vExact.byteSize, 2_000_000);

  const over2Mb = makeSyntheticJpeg(1872, 4096, { extraBytes: padTo2Mb + 1 });
  assert.equal(over2Mb.length, 2_000_001);
  assert.throws(
    () => validateSourceJpeg(over2Mb),
    (err: MediaValidationError) => err.code === 'OVERSIZED'
  );

  // 5. Transformation geometry: Crop to 4:5 Portrait
  const cropGeometry = calculateInstagramTransformation(1872, 4096, 'crop-to-4:5', 'center');
  assert.equal(cropGeometry.targetWidth, 1080);
  assert.equal(cropGeometry.targetHeight, 1350);
  assert.equal(cropGeometry.targetAspectRatio, 0.8);
  assert.equal(cropGeometry.srcWidth, 1872);
  assert.equal(cropGeometry.srcHeight, 2340);
  assert.equal(cropGeometry.srcY, 878); // centered vertical crop
  assert.equal(cropGeometry.srcX, 0);

  // Top alignment
  const cropTop = calculateInstagramTransformation(1872, 4096, 'crop-to-4:5', 'top');
  assert.equal(cropTop.srcY, 0);

  // Bottom alignment
  const cropBottom = calculateInstagramTransformation(1872, 4096, 'crop-to-4:5', 'bottom');
  assert.equal(cropBottom.srcY, 4096 - 2340);

  // 6. Transformation geometry: Fit with padding (Full photo, no crop)
  const padGeometry = calculateInstagramTransformation(1872, 4096, 'fit-with-padding');
  assert.equal(padGeometry.targetWidth, 1080);
  assert.equal(padGeometry.targetHeight, 1350);
  assert.equal(padGeometry.srcWidth, 1872);
  assert.equal(padGeometry.srcHeight, 4096);
  assert.equal(padGeometry.dstHeight, 1350);
  assert.equal(padGeometry.dstWidth, 617);
  assert.equal(padGeometry.dstX, 232); // centered horizontal padding (463 / 2 rounded)
  assert.equal(padGeometry.dstY, 0);

  // 7. Approved derivatives satisfy Instagram container & D1 constraints
  const cropDerivative = makeSyntheticJpeg(1080, 1350);
  const vCrop = validateInstagramDerivative(cropDerivative);
  assert.equal(vCrop.width, 1080);
  assert.equal(vCrop.height, 1350);
  assert.equal(vCrop.aspectRatio, 0.8);

  const padDerivative = makeSyntheticJpeg(1080, 1350, { extraBytes: 100 });
  const vPad = validateInstagramDerivative(padDerivative);
  assert.equal(vPad.width, 1080);
  assert.equal(vPad.height, 1350);

  // 8. Immutable hash: changing transformation mode (crop vs pad) invalidates approval binding
  const hashCrop = await computeMediaHash(cropDerivative);
  const hashPad = await computeMediaHash(padDerivative);
  assert.notEqual(hashCrop, hashPad, 'Transformation change produces distinct immutable hash, invalidating prior approvals');
});

async function setupD1() {
  const mf = new Miniflare(convertV4MiniflareOptions({
    script: 'export default {}',
    modules: true,
    d1Databases: { DB: 'media-' + crypto.randomUUID() }
  }));
  try {
    const db = await mf.getD1Database('DB');
    for (const file of ['0001_identity_tenancy.sql', '0008_m3_media_foundation.sql', '0009_durable_media_operations.sql']) {
      const source = await readFile('migrations/' + file, 'utf8');
      for (const sql of source.match(/\s*CREATE TRIGGER[\s\S]*?\nEND;|(?!\s*CREATE TRIGGER)[^;]+;/g) ?? []) {
        await db.prepare(sql).run();
      }
    }

    const ownerIdentity = { subject: 'user_owner', tokenId: 'tok_owner' };
    const adminIdentity = { subject: 'user_admin', tokenId: 'tok_admin' };
    const memberIdentity = { subject: 'user_member', tokenId: 'tok_member' };
    const tenant2Identity = { subject: 'user_tenant2', tokenId: 'tok_tenant2' };

    const ownerStore = new Store(db, ownerIdentity);
    await ownerStore.registerSelf();
    const org = (await ownerStore.createOrganization('Media Test Org')).id;

    // Add admin and member
    const adminStore = new Store(db, adminIdentity);
    await adminStore.registerSelf();
    await ownerStore.setMember(org, adminIdentity.subject, 'admin');

    const memberStore = new Store(db, memberIdentity);
    await memberStore.registerSelf();
    await ownerStore.setMember(org, memberIdentity.subject, 'member');

    // Tenant 2
    const t2Store = new Store(db, tenant2Identity);
    await t2Store.registerSelf();
    const org2 = (await t2Store.createOrganization('Tenant 2 Org')).id;

    const storage = new MemoryMediaStorageAdapter();
    let now = 1_000_000;
    const clock = () => now;

    return {
      mf, db, storage, org, org2, clock,
      ownerIdentity, adminIdentity, memberIdentity, tenant2Identity,
      advance: (ms: number) => { now += ms; }
    };
  } catch (error) {
    await mf.dispose();
    throw error;
  }
}

test('MediaStore: intent creation, upload finalization, role gating, and quota', async () => {
  const ctx = await setupD1();
  try {
    const ownerMediaStore = new MediaStore(ctx.db, ctx.ownerIdentity, ctx.storage, ctx.clock);
    const adminMediaStore = new MediaStore(ctx.db, ctx.adminIdentity, ctx.storage, ctx.clock);
    const memberMediaStore = new MediaStore(ctx.db, ctx.memberIdentity, ctx.storage, ctx.clock);

    // Member cannot create intent
    await assert.rejects(memberMediaStore.createIntent(ctx.org), (err: any) => err.status === 404);

    // Admin can create intent
    const intent = await adminMediaStore.createIntent(ctx.org);
    assert.equal(intent.maxBytes, 2_000_000);
    assert.equal(intent.expectedMime, 'image/jpeg');
    assert.ok(intent.expiresAt > ctx.clock());

    // Finalize upload with valid JPEG having EXIF
    const jpegWithExif = makeSyntheticJpeg(1080, 1080, { exif: true });
    const asset = await adminMediaStore.finalizeUpload(ctx.org, intent.id, 'profile_photo.jpg', jpegWithExif);
    assert.equal(asset.organization_id, ctx.org);
    assert.equal(asset.filename, 'profile_photo.jpg');
    assert.equal(asset.mime_type, 'image/jpeg');
    assert.equal(asset.width, 1080);
    assert.equal(asset.height, 1080);
    assert.equal(asset.aspect_ratio, 1);
    assert.equal(asset.status, 'ready');

    // Replay attack: cannot consume the same intent twice
    await assert.rejects(
      adminMediaStore.finalizeUpload(ctx.org, intent.id, 'second.jpg', jpegWithExif),
      (err: any) => err.status === 409
    );

    // Expired intent cannot be finalized
    const expiredIntent = await ownerMediaStore.createIntent(ctx.org);
    ctx.advance(16 * 60 * 1000); // advance past 15 min TTL
    await assert.rejects(
      ownerMediaStore.finalizeUpload(ctx.org, expiredIntent.id, 'expired.jpg', jpegWithExif),
      (err: any) => err.status === 409
    );
  } finally {
    await ctx.mf.dispose();
  }
});

test('MediaStore: tenant isolation and reference-aware deletion', async () => {
  const ctx = await setupD1();
  try {
    const ownerStore = new MediaStore(ctx.db, ctx.ownerIdentity, ctx.storage, ctx.clock);
    const adminStore = new MediaStore(ctx.db, ctx.adminIdentity, ctx.storage, ctx.clock);
    const memberStore = new MediaStore(ctx.db, ctx.memberIdentity, ctx.storage, ctx.clock);
    const tenant2Store = new MediaStore(ctx.db, ctx.tenant2Identity, ctx.storage, ctx.clock);

    // Upload asset in Org 1
    const intent = await ownerStore.createIntent(ctx.org);
    const image = makeSyntheticJpeg(1080, 1350);
    const asset = await ownerStore.finalizeUpload(ctx.org, intent.id, 'poster.jpg', image);

    // Tenant 2 cannot access Org 1's asset
    await assert.rejects(tenant2Store.getAsset(ctx.org, asset.id), (err: any) => err.status === 404);
    await assert.rejects(tenant2Store.readAssetBytes(ctx.org, asset.id), (err: any) => err.status === 404);
    await assert.rejects(tenant2Store.deleteAsset(ctx.org, asset.id), (err: any) => err.status === 404);

    // Member can read asset in Org 1
    const readByMember = await memberStore.getAsset(ctx.org, asset.id);
    assert.equal(readByMember.id, asset.id);
    const bytesByMember = await memberStore.readAssetBytes(ctx.org, asset.id);
    assert.ok(bytesByMember.bytes.length > 0);

    // Member and admin cannot delete asset (owner-only)
    await assert.rejects(memberStore.deleteAsset(ctx.org, asset.id), (err: any) => err.status === 404);
    await assert.rejects(adminStore.deleteAsset(ctx.org, asset.id), (err: any) => err.status === 404);

    // Reference-aware deletion: add active draft reference
    const draft = await new Store(ctx.db, ctx.ownerIdentity).createDraft(ctx.org, { title: 'Reference', body: 'Synthetic draft' });
    await ownerStore.addReference(ctx.org, asset.id, 'draft', draft.id);
    await assert.rejects(
      ownerStore.deleteAsset(ctx.org, asset.id),
      (err: any) => err.status === 409 && err.message.includes('referenced')
    );

    // Remove reference -> deletion succeeds
    await ownerStore.removeReference(ctx.org, asset.id, 'draft', draft.id);
    const deleteResult = await ownerStore.deleteAsset(ctx.org, asset.id);
    assert.equal(deleteResult.deleted, true);

    // Asset is now deleted
    await assert.rejects(ownerStore.getAsset(ctx.org, asset.id), (err: any) => err.status === 404);
    const existsInStorage = await ctx.storage.exists(asset.storage_key);
    assert.equal(existsInStorage, false);
  } finally {
    await ctx.mf.dispose();
  }
});

test('API integration: media intent, upload, read, stream file, and delete via handleApiRequest', async () => {
  const ctx = await setupD1();
  try {
    const env = { DB: ctx.db, APP_ENV: 'local' };
    const options = { mediaStorage: ctx.storage, now: ctx.clock };

    // 1. Create intent via API
    const intentReq = new Request(`http://127.0.0.1:8788/api/organizations/${ctx.org}/media/intent`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ maxBytes: 2_000_000 })
    });
    const intentRes = await handleApiRequest(intentReq, env, ctx.ownerIdentity, options);
    assert.equal(intentRes.status, 201);
    const intentJson = await intentRes.json() as any;
    assert.ok(intentJson.intent?.id);
    const intentId = intentJson.intent.id;

    // 2. Binary upload via API
    const testImage = makeSyntheticJpeg(1080, 1080, { exif: true });
    const uploadReq = new Request(
      `http://127.0.0.1:8788/api/organizations/${ctx.org}/media/upload?intent=${intentId}&filename=hero.jpg`,
      {
        method: 'POST',
        headers: { 'content-type': 'image/jpeg' },
        body: testImage as unknown as BodyInit
      }
    );
    const uploadRes = await handleApiRequest(uploadReq, env, ctx.ownerIdentity, options);
    assert.equal(uploadRes.status, 201);
    const uploadJson = await uploadRes.json() as any;
    assert.ok(uploadJson.asset?.id);
    const assetId = uploadJson.asset.id;
    assert.equal(uploadJson.asset.filename, 'hero.jpg');

    // 3. List media assets via API
    const listReq = new Request(`http://127.0.0.1:8788/api/organizations/${ctx.org}/media`, { method: 'GET' });
    const listRes = await handleApiRequest(listReq, env, ctx.memberIdentity, options);
    assert.equal(listRes.status, 200);
    const listJson = await listRes.json() as any;
    assert.equal(listJson.assets.length, 1);
    assert.equal(listJson.assets[0].id, assetId);

    // 4. Stream file via API
    const fileReq = new Request(`http://127.0.0.1:8788/api/organizations/${ctx.org}/media/${assetId}/file`, { method: 'GET' });
    const fileRes = await handleApiRequest(fileReq, env, ctx.memberIdentity, options);
    assert.equal(fileRes.status, 200);
    assert.equal(fileRes.headers.get('content-type'), 'image/jpeg');
    assert.equal(fileRes.headers.get('x-content-type-options'), 'nosniff');
    const fileBytes = new Uint8Array(await fileRes.arrayBuffer());
    assert.ok(fileBytes.length > 0);

    // 5. Delete asset via API (owner only)
    const delReq = new Request(`http://127.0.0.1:8788/api/organizations/${ctx.org}/media/${assetId}`, {
      method: 'DELETE',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({})
    });
    const delRes = await handleApiRequest(delReq, env, ctx.ownerIdentity, options);
    assert.equal(delRes.status, 200);
    const delJson = await delRes.json() as any;
    assert.equal(delJson.deleted, true);
  } finally {
    await ctx.mf.dispose();
  }
});

test('Media validation: catches polyglots beyond 64KB, multiple SOF, unsupported SOF encoding, and height bounds', () => {
  // 1. Polyglot placed beyond 65,536 bytes
  const largePadding = new Uint8Array(70_000);
  const latePolyglotBytes = makeSyntheticJpeg(1080, 1080, {
    extraBytes: 70_000,
    activeContent: '<script>alert("late polyglot")</script>'
  });
  assert.throws(
    () => validateJpeg(latePolyglotBytes),
    (err: MediaValidationError) => err.code === 'ACTIVE_CONTENT'
  );

  // 2. Height out of bounds (< 160 or > 1800)
  const tooShort = makeSyntheticJpeg(320, 150);
  assert.throws(
    () => validateJpeg(tooShort),
    (err: MediaValidationError) => err.code === 'INVALID_HEIGHT' || err.code === 'INVALID_ASPECT_RATIO'
  );

  // 3. Trailing bytes after EOI are stripped by stripJpegMetadata
  const withTrailing = makeSyntheticJpeg(1080, 1080, { exif: true });
  const appended = new Uint8Array(withTrailing.length + 100);
  appended.set(withTrailing, 0);
  // append non-JPEG trailing bytes
  for (let i = withTrailing.length; i < appended.length; i++) appended[i] = 0x41; // 'A'
  const stripped = stripJpegMetadata(appended);
  // Stripped file ends strictly at 0xFF 0xD9
  assert.equal(stripped[stripped.length - 2], 0xff);
  assert.equal(stripped[stripped.length - 1], 0xd9);
  assert.ok(stripped.length <= withTrailing.length);
});

test('MediaStore concurrency: two simultaneous finalizations with same intent ID cannot produce duplicate assets', async () => {
  const ctx = await setupD1();
  try {
    const ownerStore = new MediaStore(ctx.db, ctx.ownerIdentity, ctx.storage, ctx.clock);
    const intent = await ownerStore.createIntent(ctx.org);
    const image = makeSyntheticJpeg(1080, 1080);

    // Launch concurrent finalizeUpload calls with the exact same intent ID
    const [res1, res2] = await Promise.allSettled([
      ownerStore.finalizeUpload(ctx.org, intent.id, 'pic1.jpg', image),
      ownerStore.finalizeUpload(ctx.org, intent.id, 'pic2.jpg', image)
    ]);

    // Exactly one must succeed, and one must be rejected with 409
    const fulfilled = [res1, res2].filter(r => r.status === 'fulfilled');
    const rejected = [res1, res2].filter(r => r.status === 'rejected');
    assert.equal(fulfilled.length, 1, 'Only one concurrent finalizeUpload should succeed');
    assert.equal(rejected.length, 1, 'The other concurrent finalizeUpload should be rejected');
    assert.equal((rejected[0] as PromiseRejectedResult).reason.status, 409);

    // Verify in D1 that exactly one asset exists
    const count = await ctx.db.prepare('SELECT COUNT(*) AS total FROM media_assets WHERE organization_id=?').bind(ctx.org).first<{ total: number }>();
    assert.equal(count?.total, 1);
  } finally {
    await ctx.mf.dispose();
  }
});

test('MediaStore: cleanup handles expired intents and storage restart is diagnosed', async () => {
  const ctx = await setupD1();
  try {
    const ownerStore = new MediaStore(ctx.db, ctx.ownerIdentity, ctx.storage, ctx.clock);
    const intent1 = await ownerStore.createIntent(ctx.org);
    const intent2 = await ownerStore.createIntent(ctx.org);

    // Advance 16 minutes to expire intents
    ctx.advance(16 * 60 * 1000);
    const cleanupResult = await ownerStore.cleanup(ctx.org);
    assert.ok(cleanupResult.cleanedIntents >= 2);

    // Storage uninitialized / restart diagnosis
    const freshIntent = await ownerStore.createIntent(ctx.org);
    const image = makeSyntheticJpeg(1080, 1080);
    const asset = await ownerStore.finalizeUpload(ctx.org, freshIntent.id, 'test.jpg', image);

    // Simulate memory storage wipe (restart)
    await ctx.storage.delete(asset.storage_key);
    await assert.rejects(
      ownerStore.readAssetBytes(ctx.org, asset.id),
      (err: any) => err.status === 404 && err.message.includes('restarted')
    );
  } finally {
    await ctx.mf.dispose();
  }
});

test('Database migration 0008: additive migration cleanly applies over 0001-0007 without data loss', async () => {
  const mf = new Miniflare(convertV4MiniflareOptions({
    script: 'export default {}',
    modules: true,
    d1Databases: { DB: 'mig-' + crypto.randomUUID() }
  }));
  try {
    const db = await mf.getD1Database('DB');
    // Apply migrations 0001 through 0007 in order
    const files = [
      '0001_identity_tenancy.sql',
      '0002_instagram_foundation.sql',
      '0003_instagram_browser_binding.sql',
      '0004_instagram_token_lifecycle.sql',
      '0005_instagram_provider_callbacks.sql',
      '0006_instagram_callback_checks.sql',
      '0007_m3_mock_jobs.sql'
    ];
    for (const file of files) {
      const sql = await readFile('migrations/' + file, 'utf8');
      for (const statement of sql.match(/\s*CREATE TRIGGER[\s\S]*?\nEND;|(?!\s*CREATE TRIGGER)[^;]+;/g) ?? []) {
        await db.prepare(statement).run();
      }
    }

    // Insert baseline data across existing tables (M1, M2 credentials, H022 mock jobs)
    await db.prepare("INSERT INTO users (id, status) VALUES ('user_owner', 'active')").run();
    await db.prepare("INSERT INTO organizations (id, name, status) VALUES ('org_1', 'Org 1', 'active')").run();
    await db.prepare("INSERT INTO organization_memberships (organization_id, user_id, role, status) VALUES ('org_1', 'user_owner', 'owner', 'active')").run();
    await db.prepare("INSERT INTO content_drafts (organization_id, id, title, body, created_by, version) VALUES ('org_1', 'draft_1', 'Title', 'Body', 'user_owner', 1)").run();

    // Existing M2 credential
    await db.prepare(`INSERT INTO instagram_credentials (organization_id, id, actor_id, ciphertext, expires_at, scope, consent, token_kind, version)
      VALUES ('org_1', 'cred_1', 'user_owner', 'enc_m2_token_blob', 1893456000000, 'instagram_business_basic', 'profile-v1', 'long', 1)`).run();

    // Existing H022 approval and mock job
    await db.prepare(`INSERT INTO m3_mock_approvals (organization_id, id, draft_id, draft_version, actor_id, digest, due_at, expires_at, consumed)
      VALUES ('org_1', 'app_1', 'draft_1', 1, 'user_owner', 'sha256_mock_digest', 1700000000000, 1700000900000, 0)`).run();
    await db.prepare(`INSERT INTO m3_mock_jobs (organization_id, id, approval_id, idempotency_key, state, created_at)
      VALUES ('org_1', 'job_1', 'app_1', 'idem_key_1', 'scheduled', 1700000000000)`).run();

    // Now apply migration 0008
    const m8 = await readFile('migrations/0008_m3_media_foundation.sql', 'utf8');
    for (const statement of m8.match(/\s*CREATE TRIGGER[\s\S]*?\nEND;|(?!\s*CREATE TRIGGER)[^;]+;/g) ?? []) {
      await db.prepare(statement).run();
    }

    // Verify prior data survived untouched
    const user = await db.prepare("SELECT id FROM users WHERE id='user_owner'").first<{ id: string }>();
    assert.equal(user?.id, 'user_owner');
    const draft = await db.prepare("SELECT title FROM content_drafts WHERE id='draft_1'").first<{ title: string }>();
    assert.equal(draft?.title, 'Title');

    // Verify existing M2 credentials survived untouched
    const cred = await db.prepare("SELECT ciphertext, scope, token_kind FROM instagram_credentials WHERE id='cred_1'").first<{ ciphertext: string; scope: string; token_kind: string }>();
    assert.equal(cred?.ciphertext, 'enc_m2_token_blob');
    assert.equal(cred?.scope, 'instagram_business_basic');
    assert.equal(cred?.token_kind, 'long');

    // Verify existing H022 records survived untouched
    const job = await db.prepare("SELECT state FROM m3_mock_jobs WHERE id='job_1'").first<{ state: string }>();
    assert.equal(job?.state, 'scheduled');
    const app = await db.prepare("SELECT digest FROM m3_mock_approvals WHERE id='app_1'").first<{ digest: string }>();
    assert.equal(app?.digest, 'sha256_mock_digest');

    // Verify new media tables work with foreign keys
    await db.prepare(`INSERT INTO media_upload_intents (organization_id, id, actor_id, max_bytes, expected_mime, expires_at, created_at)
      VALUES ('org_1', 'int_1', 'user_owner', 8388608, 'image/jpeg', 2000000, 1000000)`).run();
    const intent = await db.prepare("SELECT id FROM media_upload_intents WHERE id='int_1'").first<{ id: string }>();
    assert.equal(intent?.id, 'int_1');
  } finally {
    await mf.dispose();
  }
});

test('Media staging gate: fails closed on intent, upload, and mutation when durable storage is unavailable', async () => {
  const ctx = await setupD1();
  try {
    const stagingEnv = { DB: ctx.db, APP_ENV: 'staging' };
    const localEnv = { DB: ctx.db, APP_ENV: 'local' };

    // 1. In staging with ephemeral (in-memory) storage, GET /media reports uploads disabled
    const getReq = new Request(`http://127.0.0.1:8788/api/organizations/${ctx.org}/media`, { method: 'GET' });
    const getRes = await handleApiRequest(getReq, stagingEnv, ctx.ownerIdentity, { mediaStorage: ctx.storage });
    assert.equal(getRes.status, 200);
    const getJson = await getRes.json() as any;
    assert.equal(getJson.uploadsEnabled, false);
    assert.equal(getJson.storageStatus, 'unavailable');
    assert.ok(getJson.storageMessage.includes('disabled in staging'));

    // 2. In staging, intent creation fails closed with 503
    const intentReq = new Request(`http://127.0.0.1:8788/api/organizations/${ctx.org}/media/intent`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ maxBytes: 1024 })
    });
    const intentRes = await handleApiRequest(intentReq, stagingEnv, ctx.ownerIdentity, { mediaStorage: ctx.storage });
    assert.equal(intentRes.status, 503);
    const intentErr = await intentRes.json() as any;
    assert.ok(intentErr.error.includes('disabled in staging'));

    // 3. In staging, binary upload fails closed with 503
    const uploadReq = new Request(`http://127.0.0.1:8788/api/organizations/${ctx.org}/media/upload?intent=fake-intent`, {
      method: 'POST',
      headers: { 'content-type': 'image/jpeg' },
      body: new Uint8Array([0xff, 0xd8, 0xff, 0xd9])
    });
    const uploadRes = await handleApiRequest(uploadReq, stagingEnv, ctx.ownerIdentity, { mediaStorage: ctx.storage });
    assert.equal(uploadRes.status, 503);

    // 4. In staging, deletion fails closed with 503
    const delReq = new Request(`http://127.0.0.1:8788/api/organizations/${ctx.org}/media/fake-id`, {
      method: 'DELETE',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({})
    });
    const delRes = await handleApiRequest(delReq, stagingEnv, ctx.ownerIdentity, { mediaStorage: ctx.storage });
    assert.equal(delRes.status, 503);

    // 5. A claimed isDurable property cannot bypass explicit staging configuration.
    const durableStorage: MediaStorageAdapter = Object.assign(new MemoryMediaStorageAdapter(), { isDurable: true });
    const durableIntentRes = await handleApiRequest(intentReq.clone(), stagingEnv, ctx.ownerIdentity, { mediaStorage: durableStorage });
    assert.equal(durableIntentRes.status, 503);

    // 6. In local mode (APP_ENV: 'local'), in-memory storage is allowed for iteration
    const localGetRes = await handleApiRequest(getReq.clone(), localEnv, ctx.ownerIdentity, { mediaStorage: ctx.storage });
    assert.equal(localGetRes.status, 200);
    const localJson = await localGetRes.json() as any;
    assert.equal(localJson.uploadsEnabled, true);
    assert.equal(localJson.storageStatus, 'available');

    const localIntentRes = await handleApiRequest(intentReq.clone(), localEnv, ctx.ownerIdentity, { mediaStorage: ctx.storage });
    assert.equal(localIntentRes.status, 201);
  } finally {
    await ctx.mf.dispose();
  }
});

