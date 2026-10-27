/**
 * M3-01 / H024 Media validation, high-resolution mobile photo ingestion,
 * and EXIF metadata stripping.
 *
 * Enforces two distinct tiers of bounds:
 * 1. SOURCE INPUT BOUNDS (Safe Ingestion of User Photos):
 *    - Max upload file size: 2 MB (2,000,000 bytes).
 *    - Max dimensions: up to 4096 × 4096 px (supports high-res mobile photos including 1872 × 4096).
 *    - Min dimensions: 320 px width, 160 px height.
 *    - Max declared source pixel count: 8,388,608 pixels (not a full decoder memory guarantee).
 *    - Any mobile aspect ratio accepted; flags if transformation (crop/pad) is needed.
 *
 * 2. INSTAGRAM DERIVATIVE BOUNDS (Publishing Constraints & Storage):
 *    - JPEG format only (magic bytes 0xFF 0xD8 0xFF).
 *    - Maximum byte size: 2 MB (2,000,000 bytes).
 *    - Width: 320 px to 1440 px; Height: 160 px to 1800 px.
 *    - Aspect ratio: 4:5 (0.80) to 1.91:1 (1.91), without publication-invalid tolerance.
 *    - Maximum derivative pixel count: 1440 × 1800 = 2,592,000 pixels.
 *    - EXIF / APP1 location and device metadata stripped.
 *    - Rejects known active-content signatures across the buffer.
 * Structural validation only: not complete JPEG entropy decoding, malware detection or sRGB certification.
 * Public/Meta retrieval remains unavailable until a bounded decoder/color pipeline is reviewed.
 */

export class MediaValidationError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'MediaValidationError';
    this.code = code;
  }
}

export interface JpegValidationResult {
  width: number;
  height: number;
  aspectRatio: number;
  byteSize: number;
  mimeType: 'image/jpeg';
  hasExif: boolean;
}

export interface SourceJpegValidationResult {
  width: number;
  height: number;
  aspectRatio: number;
  byteSize: number;
  mimeType: 'image/jpeg';
  hasExif: boolean;
  requiresTransformation: boolean;
  recommendedMode?: 'crop-to-4:5' | 'fit-with-padding' | 'crop-to-landscape' | undefined;
}

export interface TransformationGeometry {
  targetWidth: number;
  targetHeight: number;
  targetAspectRatio: number;
  srcX: number;
  srcY: number;
  srcWidth: number;
  srcHeight: number;
  dstX: number;
  dstY: number;
  dstWidth: number;
  dstHeight: number;
}

// 2 MB strict upload limit across client and server
export const MAX_UPLOAD_BYTES = 2_000_000;

// Source ingestion limits (protecting against decompression bombs and memory exhaustion)
export const MIN_SOURCE_WIDTH = 320;
export const MAX_SOURCE_WIDTH = 4096;
export const MIN_SOURCE_HEIGHT = 160;
export const MAX_SOURCE_HEIGHT = 4096;
export const MAX_SOURCE_PIXELS = 8_388_608; // 8,388,608 pixels (comfortably covers 1872 x 4096 = 7,667,712 px)

// Instagram derivative limits (enforced for publishing and D1 storage)
export const MIN_DERIVATIVE_WIDTH = 320;
export const MAX_DERIVATIVE_WIDTH = 1440;
export const MIN_DERIVATIVE_HEIGHT = 160;
export const MAX_DERIVATIVE_HEIGHT = 1800;
export const MIN_INSTAGRAM_ASPECT_RATIO = 0.80;
export const MAX_INSTAGRAM_ASPECT_RATIO = 1.91;
export const MAX_DERIVATIVE_PIXELS = 1440 * 1800; // 2,592,000 pixels

// Dangerous active-content signatures (polyglot protection)
const DANGEROUS_PATTERNS = [
  /<script/i,
  /<\/script>/i,
  /<html/i,
  /<svg/i,
  /<\?php/i,
  /javascript:/i,
  /<!doctype/i,
  /<iframe/i,
  /<object/i,
  /<embed/i
];

/**
 * Scans buffer for polyglots and extracts JPEG dimensions and EXIF presence.
 */
function parseJpegStructure(bytes: Uint8Array): { width: number; height: number; hasExif: boolean } {
  if (!(bytes instanceof Uint8Array) || bytes.length === 0) {
    throw new MediaValidationError('INVALID_BUFFER', 'Media data must be a non-empty byte buffer');
  }

  if (bytes.length > MAX_UPLOAD_BYTES) {
    throw new MediaValidationError('OVERSIZED', `Image exceeds 2 MB limit (${bytes.length} bytes > ${MAX_UPLOAD_BYTES} bytes)`);
  }

  // 1. Verify JPEG SOI (Start Of Image) magic bytes
  if (bytes.length < 2 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    throw new MediaValidationError('INVALID_SIGNATURE', 'File signature is not a valid JPEG (missing SOI 0xFFD8)');
  }

  if (bytes.length < 32) {
    throw new MediaValidationError('TRUNCATED', 'Image buffer is too short to be a valid JPEG');
  }

  // 2. Scan entire buffer for polyglot active content
  const textDecoder = new TextDecoder('utf-8', { fatal: false });
  const rawText = textDecoder.decode(bytes);
  for (const pattern of DANGEROUS_PATTERNS) {
    if (pattern.test(rawText)) {
      throw new MediaValidationError('ACTIVE_CONTENT', 'File contains forbidden active content or script tags');
    }
  }

  // 3. Parse JPEG segments to locate SOF0/SOF2 and EXIF
  let offset = 2;
  let width = 0;
  let height = 0;
  let hasExif = false;
  let hasSof = false;

  while (offset < bytes.length) {
    if (bytes[offset] !== 0xff) {
      offset++;
      continue;
    }

    // Skip consecutive 0xFF padding
    while (offset < bytes.length && bytes[offset] === 0xff) {
      offset++;
    }

    if (offset >= bytes.length) break;

    const marker = bytes[offset]!;
    offset++;

    // Markers without length
    if (marker === 0xd8 || marker === 0xd9 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x00) {
      continue;
    }

    // Read 16-bit big-endian length
    if (offset + 1 >= bytes.length) {
      throw new MediaValidationError('MALFORMED_JPEG', 'Truncated marker length in JPEG stream');
    }
    const length = (bytes[offset]! << 8) | bytes[offset + 1]!;
    if (length < 2 || offset + length > bytes.length) {
      throw new MediaValidationError('MALFORMED_JPEG', 'Invalid segment length in JPEG stream');
    }

    // APP1 marker (EXIF / XMP)
    if (marker === 0xe1) {
      hasExif = true;
    }

    // SOF frame headers (0xC0..0xCF except DHT 0xC4, JPG 0xC8, DAC 0xCC)
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      if (hasSof) {
        throw new MediaValidationError('MALFORMED_JPEG', 'Multiple SOF frame headers found in JPEG stream');
      }
      if (marker !== 0xc0 && marker !== 0xc2) {
        throw new MediaValidationError('UNSUPPORTED_ENCODING', `Only baseline (SOF0) and progressive (SOF2) JPEGs are supported (marker 0x${marker.toString(16).toUpperCase()})`);
      }
      if (length < 8) {
        throw new MediaValidationError('MALFORMED_JPEG', 'SOF header too short');
      }
      const precision = bytes[offset + 2]!;
      if (precision !== 8) {
        throw new MediaValidationError('UNSUPPORTED_PRECISION', `Only 8-bit precision JPEGs are supported (found ${precision})`);
      }
      height = (bytes[offset + 3]! << 8) | bytes[offset + 4]!;
      width = (bytes[offset + 5]! << 8) | bytes[offset + 6]!;
      const components = bytes[offset + 7]!;
      if (components !== 1 && components !== 3) {
        throw new MediaValidationError('UNSUPPORTED_COLOR_SPACE', `Expected grayscale (1) or sRGB/YCbCr (3) components (found ${components})`);
      }
      hasSof = true;
    }

    // SOS (Start of Scan 0xDA) — entropy-coded image data begins
    if (marker === 0xda) {
      break;
    }

    offset += length;
  }

  if (!hasSof || width <= 0 || height <= 0) {
    throw new MediaValidationError('MISSING_SOF', 'Could not determine image dimensions from JPEG SOF header');
  }

  // 4. Verify EOI (0xFF 0xD9) marker is present in the final 512 bytes
  let foundEoi = false;
  const tailStart = Math.max(0, bytes.length - 512);
  for (let i = tailStart; i < bytes.length - 1; i++) {
    if (bytes[i] === 0xff && bytes[i + 1] === 0xd9) {
      foundEoi = true;
      break;
    }
  }
  if (!foundEoi) {
    throw new MediaValidationError('MISSING_EOI', 'JPEG image is truncated (missing EOI 0xFFD9 marker)');
  }

  return { width, height, hasExif };
}

/**
 * Validates a raw source JPEG file (e.g. from a mobile camera up to 1872 × 4096 px)
 * before any transformation is applied.
 * Enforces resource-limited safety bounds against decompression bombs.
 */
export function validateSourceJpeg(bytes: Uint8Array): SourceJpegValidationResult {
  const { width, height, hasExif } = parseJpegStructure(bytes);

  // Decompression bomb protection: bounded to 8,388,608 pixels (approx 32 MB uncompressed bitmap)
  const totalPixels = width * height;
  if (totalPixels > MAX_SOURCE_PIXELS) {
    throw new MediaValidationError(
      'DECOMPRESSION_BOMB',
      `Total pixel count (${totalPixels.toLocaleString()}) exceeds safe source limit of ${MAX_SOURCE_PIXELS.toLocaleString()} pixels`
    );
  }

  if (width < MIN_SOURCE_WIDTH) {
    throw new MediaValidationError('INVALID_WIDTH', `Image width (${width}px) is below minimum allowed width of ${MIN_SOURCE_WIDTH}px`);
  }
  if (width > MAX_SOURCE_WIDTH) {
    throw new MediaValidationError('INVALID_WIDTH', `Image width (${width}px) exceeds maximum source width of ${MAX_SOURCE_WIDTH}px`);
  }

  if (height < MIN_SOURCE_HEIGHT) {
    throw new MediaValidationError('INVALID_HEIGHT', `Image height (${height}px) is below minimum allowed height of ${MIN_SOURCE_HEIGHT}px`);
  }
  if (height > MAX_SOURCE_HEIGHT) {
    throw new MediaValidationError('INVALID_HEIGHT', `Image height (${height}px) exceeds maximum source height of ${MAX_SOURCE_HEIGHT}px`);
  }

  const aspectRatio = Number((width / height).toFixed(4));
  let requiresTransformation = false;
  let recommendedMode: SourceJpegValidationResult['recommendedMode'];

  if (aspectRatio < MIN_INSTAGRAM_ASPECT_RATIO) {
    requiresTransformation = true;
    recommendedMode = 'crop-to-4:5';
  } else if (aspectRatio > MAX_INSTAGRAM_ASPECT_RATIO) {
    requiresTransformation = true;
    recommendedMode = 'crop-to-landscape';
  } else if (width > MAX_DERIVATIVE_WIDTH || height > MAX_DERIVATIVE_HEIGHT) {
    requiresTransformation = true;
  }

  return {
    width,
    height,
    aspectRatio,
    byteSize: bytes.length,
    mimeType: 'image/jpeg',
    hasExif,
    requiresTransformation,
    recommendedMode
  };
}

/**
 * Validates a JPEG file against Instagram constraints and active-content boundaries.
 * Enforces Instagram derivative publishing and storage bounds.
 */
export function validateInstagramDerivative(bytes: Uint8Array): JpegValidationResult {
  const { width, height, hasExif } = parseJpegStructure(bytes);

  // Instagram container bounds
  const totalPixels = width * height;
  if (totalPixels > MAX_DERIVATIVE_PIXELS) {
    throw new MediaValidationError('DECOMPRESSION_BOMB', `Total pixels (${totalPixels}) exceeds safe limit of ${MAX_DERIVATIVE_PIXELS}`);
  }

  if (width < MIN_DERIVATIVE_WIDTH || width > MAX_DERIVATIVE_WIDTH) {
    throw new MediaValidationError('INVALID_WIDTH', `Image width (${width}px) must be between ${MIN_DERIVATIVE_WIDTH}px and ${MAX_DERIVATIVE_WIDTH}px`);
  }

  if (height < MIN_DERIVATIVE_HEIGHT || height > MAX_DERIVATIVE_HEIGHT) {
    throw new MediaValidationError('INVALID_HEIGHT', `Image height (${height}px) must be between ${MIN_DERIVATIVE_HEIGHT}px and ${MAX_DERIVATIVE_HEIGHT}px`);
  }

  const aspectRatio = Number((width / height).toFixed(4));
  if (aspectRatio < MIN_INSTAGRAM_ASPECT_RATIO || aspectRatio > MAX_INSTAGRAM_ASPECT_RATIO) {
    throw new MediaValidationError(
      'INVALID_ASPECT_RATIO',
      `Aspect ratio ${aspectRatio}:1 is outside Instagram's supported 4:5 (0.80) to 1.91:1 range`
    );
  }

  return {
    width,
    height,
    aspectRatio,
    byteSize: bytes.length,
    mimeType: 'image/jpeg',
    hasExif
  };
}

// Backward-compatible alias for existing callers
export const validateJpeg = validateInstagramDerivative;

/**
 * Calculates exact crop and letterbox/pillarbox placement geometry to transform
 * any supported source image into an Instagram-compliant frame.
 */
export function calculateInstagramTransformation(
  srcWidth: number,
  srcHeight: number,
  mode: 'crop-to-4:5' | 'fit-with-padding' | 'crop-to-landscape',
  align: 'top' | 'center' | 'bottom' = 'center'
): TransformationGeometry {
  if (mode === 'crop-to-4:5') {
    // Target Instagram portrait frame: 1080 x 1350 (ratio 0.80)
    const targetWidth = 1080;
    const targetHeight = 1350;
    const targetRatio = 4 / 5; // 0.80
    const srcRatio = srcWidth / srcHeight;

    let srcCropW = srcWidth;
    let srcCropH = srcHeight;
    let srcX = 0;
    let srcY = 0;

    if (srcRatio < targetRatio) {
      // Image is taller than 4:5 (e.g. 1872 x 4096, ratio 0.457)
      srcCropW = srcWidth;
      srcCropH = Math.round(srcWidth / targetRatio);
      if (align === 'top') {
        srcY = 0;
      } else if (align === 'bottom') {
        srcY = Math.max(0, srcHeight - srcCropH);
      } else {
        srcY = Math.round((srcHeight - srcCropH) / 2);
      }
    } else {
      // Image is wider than 4:5
      srcCropH = srcHeight;
      srcCropW = Math.round(srcHeight * targetRatio);
      srcX = Math.round((srcWidth - srcCropW) / 2);
    }

    return {
      targetWidth,
      targetHeight,
      targetAspectRatio: 0.8,
      srcX,
      srcY,
      srcWidth: srcCropW,
      srcHeight: srcCropH,
      dstX: 0,
      dstY: 0,
      dstWidth: targetWidth,
      dstHeight: targetHeight
    };
  }

  if (mode === 'fit-with-padding') {
    // Preserves 100% of image inside a 4:5 frame (1080 x 1350) with white padding
    const targetWidth = 1080;
    const targetHeight = 1350;
    const scale = Math.min(targetWidth / srcWidth, targetHeight / srcHeight);
    const dstWidth = Math.round(srcWidth * scale);
    const dstHeight = Math.round(srcHeight * scale);
    const dstX = Math.round((targetWidth - dstWidth) / 2);
    const dstY = Math.round((targetHeight - dstHeight) / 2);

    return {
      targetWidth,
      targetHeight,
      targetAspectRatio: 0.8,
      srcX: 0,
      srcY: 0,
      srcWidth,
      srcHeight,
      dstX,
      dstY,
      dstWidth,
      dstHeight
    };
  }

  // crop-to-landscape: 1.91:1 ratio (1080 x 566)
  const targetWidth = 1080;
  const targetHeight = 566;
  const targetRatio = 1080 / 566; // 1.908
  const srcCropH = Math.min(srcHeight, Math.round(srcWidth / targetRatio));
  const srcCropW = Math.min(srcWidth, Math.round(srcCropH * targetRatio));
  const srcX = Math.round((srcWidth - srcCropW) / 2);
  const srcY = Math.round((srcHeight - srcCropH) / 2);

  return {
    targetWidth,
    targetHeight,
    targetAspectRatio: 1.91,
    srcX,
    srcY,
    srcWidth: srcCropW,
    srcHeight: srcCropH,
    dstX: 0,
    dstY: 0,
    dstWidth: targetWidth,
    dstHeight: targetHeight
  };
}

/** Frame and table segments that a privacy-safe derivative may retain (SOF0, SOF2, DHT, DQT, DRI). */
const RETAINED_TABLE_MARKERS = new Set([0xc0, 0xc2, 0xc4, 0xdb, 0xdd]);
const MAX_JPEG_SEGMENTS = 4096;

function isCanonicalJfif(bytes: Uint8Array, at: number, length: number): boolean {
  return length === 16 && bytes[at + 2] === 0x4a && bytes[at + 3] === 0x46 && bytes[at + 4] === 0x49 &&
    bytes[at + 5] === 0x46 && bytes[at + 6] === 0x00 && bytes[at + 14] === 0 && bytes[at + 15] === 0;
}

/**
 * Rebuilds a JPEG from an allowlist of segments across the whole marker stream, including between
 * progressive scans. Drops APP1–APP15 (EXIF/GPS, XMP, ICC), COM, non-canonical APP0 (thumbnails)
 * and all bytes after the first EOI. Unknown or unsupported markers fail closed.
 * Structural only: no entropy decoding, orientation application or colour conversion.
 */
export function stripJpegMetadata(bytes: Uint8Array): Uint8Array {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    throw new MediaValidationError('INVALID_SIGNATURE', 'Not a valid JPEG');
  }
  if (bytes.length > MAX_UPLOAD_BYTES) {
    throw new MediaValidationError('OVERSIZED', 'Image exceeds 2 MB limit');
  }

  const chunks: Uint8Array[] = [new Uint8Array([0xff, 0xd8])];
  let offset = 2;
  let segments = 0;
  let scans = 0;

  for (;;) {
    if (offset >= bytes.length) throw new MediaValidationError('MISSING_EOI', 'JPEG ended before EOI marker');
    if (bytes[offset] !== 0xff) throw new MediaValidationError('MALFORMED_JPEG', 'Unexpected data between JPEG segments');
    while (offset < bytes.length && bytes[offset] === 0xff) offset++;
    if (offset >= bytes.length) throw new MediaValidationError('MISSING_EOI', 'JPEG ended before EOI marker');

    const marker = bytes[offset]!;
    offset++;

    if (marker === 0xd9) {
      if (scans === 0) throw new MediaValidationError('MALFORMED_JPEG', 'JPEG contains no image scan');
      chunks.push(new Uint8Array([0xff, 0xd9]));
      break;
    }
    if (++segments > MAX_JPEG_SEGMENTS) throw new MediaValidationError('MALFORMED_JPEG', 'Too many JPEG segments');
    if (offset + 1 >= bytes.length) throw new MediaValidationError('MALFORMED_JPEG', 'Truncated marker segment');
    const length = (bytes[offset]! << 8) | bytes[offset + 1]!;
    if (length < 2 || offset + length > bytes.length) {
      throw new MediaValidationError('MALFORMED_JPEG', 'Invalid segment length');
    }

    const isMetadata = (marker >= 0xe0 && marker <= 0xef) || marker === 0xfe;
    const keep = RETAINED_TABLE_MARKERS.has(marker) || marker === 0xda ||
      (marker === 0xe0 && isCanonicalJfif(bytes, offset, length));
    if (!keep && !isMetadata) {
      throw new MediaValidationError('UNSUPPORTED_ENCODING', `Unsupported JPEG marker 0x${marker.toString(16).toUpperCase()}`);
    }
    if (keep) {
      chunks.push(new Uint8Array([0xff, marker]));
      chunks.push(bytes.subarray(offset, offset + length));
    }
    offset += length;

    if (marker === 0xda) {
      scans++;
      // Entropy-coded data ends at the first marker other than byte stuffing (FF00) or RSTn.
      const scanStart = offset;
      for (;;) {
        if (offset + 1 >= bytes.length) throw new MediaValidationError('MISSING_EOI', 'Scan data missing terminal EOI marker');
        if (bytes[offset] === 0xff) {
          const next = bytes[offset + 1]!;
          if (next === 0x00 || (next >= 0xd0 && next <= 0xd7)) { offset += 2; continue; }
          if (next !== 0xff) break;
        }
        offset++;
      }
      chunks.push(bytes.subarray(scanStart, offset));
    }
  }

  let totalSize = 0;
  for (const chunk of chunks) totalSize += chunk.length;

  const result = new Uint8Array(totalSize);
  let writeOffset = 0;
  for (const chunk of chunks) {
    result.set(chunk, writeOffset);
    writeOffset += chunk.length;
  }

  return result;
}

/**
 * Computes deterministic SHA-256 hash over stripped JPEG bytes for integrity and audit.
 */
export async function computeMediaHash(bytes: Uint8Array): Promise<string> {
  const hashBuffer = await crypto.subtle.digest('SHA-256', bytes as unknown as ArrayBuffer);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
}
