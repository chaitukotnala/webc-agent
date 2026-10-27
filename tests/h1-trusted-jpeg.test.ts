import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MediaStore, R2MediaStorageAdapter, storedObjectContentType, type StoredMediaContentType } from '@aiwebc/data';
import { computeMediaHash, stripJpegMetadata, validateJpeg, MediaValidationError } from '@aiwebc/security';
import { assertPrivateJpegEnvelope } from '../apps/mcp-server/src/jpeg-privacy-envelope.ts';
import { trustedJpegVerifier, verifyDeliveryMedia } from '../apps/mcp-server/src/trusted-media.ts';
import { fixture, structuralJpeg } from './helpers/media-fixtures.ts';

// Byte-level synthetic fixtures: real JPEG/EXIF/ICC/XMP segment layouts, but not decodable images.
const ascii = (text: string) => [...text].map(c => c.charCodeAt(0));
const seg = (marker: number, payload: number[]) => [0xff, marker, (payload.length + 2) >> 8, (payload.length + 2) & 0xff, ...payload];
const concat = (...parts: number[][]) => new Uint8Array(parts.flat());
const has = (bytes: Uint8Array, needle: string) => Buffer.from(bytes).includes(Buffer.from(needle, 'latin1'));

const JFIF = seg(0xe0, [...ascii('JFIF\0'), 1, 1, 0, 0, 1, 0, 1, 0, 0]);
const JFIF_THUMBNAIL = seg(0xe0, [...ascii('JFIF\0'), 1, 1, 0, 0, 1, 0, 1, 1, 1, 0xaa, 0xbb, 0xcc]);
// Little-endian TIFF: IFD0 {Orientation=6, GPSInfo -> GPS IFD {LatitudeRef='N'}}.
const EXIF_GPS = seg(0xe1, [...ascii('Exif\0\0'), 0x49, 0x49, 0x2a, 0, 8, 0, 0, 0,
  2, 0, 0x12, 0x01, 3, 0, 1, 0, 0, 0, 6, 0, 0, 0, 0x25, 0x88, 4, 0, 1, 0, 0, 0, 38, 0, 0, 0, 0, 0, 0, 0,
  1, 0, 1, 0, 2, 0, 2, 0, 0, 0, ...ascii('N\0'), 0, 0, 0, 0, 0, 0]);
const XMP = seg(0xe1, ascii('http://ns.adobe.com/xap/1.0/\0<x:xmpmeta><exif:GPSLatitude>12,30N</exif:GPSLatitude></x:xmpmeta>'));
const ICC = seg(0xe2, [...ascii('ICC_PROFILE\0'), 1, 1, ...ascii('acspAPPLDisplay P3 synthetic profile')]);
const COMMENT = seg(0xfe, ascii('camera serial SN-0000-SYNTHETIC'));
const DQT = seg(0xdb, [0, ...new Array<number>(64).fill(16)]);
const DHT = seg(0xc4, [0, 1, ...new Array<number>(15).fill(0), 0]);
const SOF = (marker: number, w = 1080, h = 1080, components = 3, precision = 8) => seg(marker, [precision, h >> 8, h & 0xff, w >> 8, w & 0xff,
  components, ...Array.from({ length: components }, (_, i) => [i + 1, 0x11, i ? 1 : 0]).flat()]);
const SOS = seg(0xda, [1, 1, 0, 0, 0x3f, 0]);
// Entropy data with byte stuffing (FF00) and a restart marker (FFD0).
const SCAN1 = [0x12, 0xff, 0x00, 0x34, 0xff, 0xd0, 0x56];
const SCAN2 = [0x9a, 0xff, 0x00, 0xbc];
const EOI = [0xff, 0xd9];

/** Progressive JPEG with metadata before the frame AND between scans, plus an appended JPEG. */
function metadataLadenProgressive(): Uint8Array {
  const appended = [0xff, 0xd8, ...EXIF_GPS, ...SOS, 1, ...EOI];
  return concat([0xff, 0xd8], JFIF, EXIF_GPS, XMP, ICC, COMMENT, DQT, SOF(0xc2), DHT, SOS, SCAN1,
    EXIF_GPS, COMMENT, DHT, SOS, SCAN2, EOI, appended);
}
const leaksMetadata = (bytes: Uint8Array) =>
  ['Exif', 'ICC_PROFILE', 'xmpmeta', 'camera serial', 'Display P3'].filter(needle => has(bytes, needle));

test('H1 stripping removes EXIF/GPS, XMP, ICC, COM, JFIF thumbnails and appended data from every marker position', () => {
  const input = metadataLadenProgressive();
  assert.deepEqual(leaksMetadata(input).length, 5);
  const output = stripJpegMetadata(input);
  assert.deepEqual(leaksMetadata(output), []);
  assert.doesNotThrow(() => assertPrivateJpegEnvelope(output));
  assert.deepEqual([...output], [0xff, 0xd8, ...JFIF, ...DQT, ...SOF(0xc2), ...DHT, ...SOS, ...SCAN1, ...DHT, ...SOS, ...SCAN2, ...EOI]);
  assert.deepEqual(stripJpegMetadata(output), output, 'stripping is idempotent');
  const { byteSize: _strippedSize, ...outputShape } = validateJpeg(output);
  const { byteSize: _inputSize, ...inputShape } = validateJpeg(input);
  assert.deepEqual(outputShape, { ...inputShape, hasExif: false });

  const thumbnail = stripJpegMetadata(concat([0xff, 0xd8], JFIF_THUMBNAIL, DQT, SOF(0xc0), DHT, SOS, SCAN1, EOI));
  assert.equal(has(thumbnail, 'JFIF'), false, 'non-canonical JFIF (embedded thumbnail) is dropped');
  assert.equal(has(thumbnail, '\xaa\xbb\xcc'), false);
  assert.doesNotThrow(() => assertPrivateJpegEnvelope(thumbnail));
  assert.doesNotThrow(() => assertPrivateJpegEnvelope(stripJpegMetadata(structuralJpeg())));
});

test('H1 stripping and validation fail closed on unsupported or malformed JPEG structures', () => {
  const rejectStrip = (bytes: Uint8Array) => assert.throws(() => stripJpegMetadata(bytes), MediaValidationError);
  const rejectValidate = (bytes: Uint8Array, code: string) =>
    assert.throws(() => validateJpeg(bytes), (error: MediaValidationError) => error.code === code);
  const body = (...frame: number[][]) => concat([0xff, 0xd8], JFIF, DQT, ...frame, DHT, SOS, SCAN1, EOI);
  rejectValidate(body(SOF(0xc1)), 'UNSUPPORTED_ENCODING');
  rejectValidate(body(SOF(0xc3)), 'UNSUPPORTED_ENCODING');
  rejectValidate(body(SOF(0xc9)), 'UNSUPPORTED_ENCODING');
  rejectValidate(body(SOF(0xc0, 1080, 1080, 4)), 'UNSUPPORTED_COLOR_SPACE'); // CMYK/YCCK
  rejectValidate(body(SOF(0xc0, 1080, 1080, 3, 12)), 'UNSUPPORTED_PRECISION');
  rejectValidate(body(SOF(0xc0, 1500, 1000)), 'INVALID_WIDTH');
  rejectValidate(body(SOF(0xc0, 4000, 4000)), 'DECOMPRESSION_BOMB');
  rejectValidate(body(SOF(0xc0, 1440, 400)), 'INVALID_ASPECT_RATIO');
  rejectValidate(concat([0xff, 0xd8], JFIF, DQT, SOF(0xc0), DHT, SOS, SCAN1), 'MISSING_EOI');
  rejectValidate(concat([0xff, 0xd8], COMMENT, ascii('<script>x</script>'), DQT, SOF(0xc0), DHT, SOS, SCAN1, EOI), 'ACTIVE_CONTENT');

  rejectStrip(body(SOF(0xc1)));
  rejectStrip(concat([0xff, 0xd8], JFIF, DQT, SOF(0xc0), seg(0xcc, [0, 0]), DHT, SOS, SCAN1, EOI)); // DAC
  rejectStrip(concat([0xff, 0xd8], JFIF, DQT, SOF(0xc0), DHT, SOS, SCAN1, seg(0xdc, [0, 1]), EOI)); // DNL
  rejectStrip(concat([0xff, 0xd8], JFIF, DQT, SOF(0xc0), DHT, SOS, SCAN1)); // no EOI
  rejectStrip(concat([0xff, 0xd8], JFIF, DQT, SOF(0xc0), DHT, EOI)); // no scan
  rejectStrip(concat([0xff, 0xd8], JFIF, [0x41, 0x41], DQT, SOF(0xc0), DHT, SOS, SCAN1, EOI)); // junk between segments
  rejectStrip(concat([0xff, 0xd8], DQT.slice(0, 10)));
});

test('H1 finalized uploads store only stripped bytes in private R2 with a validated JPEG content type', async () => {
  const ctx = await fixture();
  try {
    const store = new MediaStore(ctx.db, ctx.owner, new R2MediaStorageAdapter(ctx.bucket), ctx.clock);
    const intent = await store.createIntent(ctx.org);
    const asset = await store.finalizeUpload(ctx.org, intent.id, 'gps.jpg', metadataLadenProgressive());
    const stored = await ctx.bucket.get(asset.storage_key);
    assert.ok(stored);
    const bytes = new Uint8Array(await stored.arrayBuffer());
    assert.deepEqual(leaksMetadata(bytes), []);
    assert.doesNotThrow(() => assertPrivateJpegEnvelope(bytes));
    assert.equal(stored.httpMetadata?.contentType, 'image/jpeg');
    assert.equal(stored.httpMetadata?.cacheControl, 'private, no-store');
    assert.equal(asset.sha256_hash, await computeMediaHash(bytes));
    assert.equal(asset.mime_type, 'image/jpeg');
    assert.equal(asset.width, 1080);
    // Retrying the same intent is idempotent and does not rewrite or alter object metadata.
    const retry = await store.finalizeUpload(ctx.org, intent.id, 'gps.jpg', metadataLadenProgressive());
    assert.equal(retry.id, asset.id);
    assert.equal((await ctx.bucket.head(asset.storage_key))?.etag, stored.etag);
    // Structural stripping is not trusted processing: delivery remains fail-closed.
    assert.equal(trustedJpegVerifier, null);
    assert.equal(await verifyDeliveryMedia(bytes, { ...asset, status: 'ready' }, trustedJpegVerifier), false);
  } finally { await ctx.mf.dispose(); }
});

test('H1 R2 object content type is allowlisted and immutable after the first write', async () => {
  const ctx = await fixture();
  try {
    const adapter = new R2MediaStorageAdapter(ctx.bucket);
    const bytes = structuralJpeg(), sha256 = await computeMediaHash(bytes);
    const put = async (key: string, type?: unknown) => {
      const outcome = await adapter.createOnce({ key, sha256, bytes: bytes.length }, bytes, type as StoredMediaContentType);
      return { outcome: outcome.kind, head: await ctx.bucket.head(key) };
    };
    assert.equal((await put('t/jpeg', 'image/jpeg')).head?.httpMetadata?.contentType, 'image/jpeg');
    assert.equal((await put('t/none')).head?.httpMetadata?.contentType, 'application/octet-stream');
    for (const hostile of ['text/html', 'image/svg+xml', 'image/jpeg; charset=utf-8', 'IMAGE/JPEG', '', null])
      assert.equal((await put('t/' + String(hostile), hostile)).head?.httpMetadata?.contentType, 'application/octet-stream');
    const again = await put('t/none', 'image/jpeg');
    assert.equal(again.outcome, 'already_matching');
    assert.equal(again.head?.httpMetadata?.contentType, 'application/octet-stream', 'existing objects are never mutated');
    assert.equal(storedObjectContentType('video/mp4'), 'video/mp4');
  } finally { await ctx.mf.dispose(); }
});
