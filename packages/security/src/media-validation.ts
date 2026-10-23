/**
 * M3-01 Media validation and EXIF metadata stripping.
 * Strictly enforces Meta Instagram photo publishing constraints:
 * - JPEG format only (magic bytes 0xFF 0xD8 0xFF).
 * - Maximum byte size: 8 MB (8,388,608 bytes).
 * - Width: 320 px to 1440 px; Height: 160 px to 1800 px.
 * - Aspect ratio: between 4:5 (0.80) and 1.91:1 (1.91) (with 0.01 rounding tolerance: 0.79 to 1.92).
 * - Maximum pixel count: 1440 x 1800 = 2,592,000 pixels (decompression bomb protection).
 * - Strips EXIF / APP1 location and device metadata without re-encoding.
 * - Rejects active content, polyglots, HTML, SVG, and script tags across full buffer.
 *
 * NOTE ON DECODABILITY LIMITATION:
 * This validator performs fast, secure structural marker parsing, segment length boundaries,
 * active content scanning, dimension extraction, and metadata stripping. Full entropy-coded
 * Huffman block decoding (IDCT / MCU validation) is not executed in this layer. Images passing
 * these checks satisfy Instagram's structural container constraints, but pixel decodability
 * ultimately relies on provider ingestion.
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

const MAX_BYTES = 8 * 1024 * 1024; // 8 MB
const MIN_WIDTH = 320;
const MAX_WIDTH = 1440;
const MIN_HEIGHT = 160;
const MAX_HEIGHT = 1800;
const MIN_ASPECT_RATIO = 0.79; // 4:5 is 0.80
const MAX_ASPECT_RATIO = 1.92; // 1.91:1 is 1.91
const MAX_TOTAL_PIXELS = 1440 * 1800; // 2,592,000 pixels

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
 * Validates a JPEG file against Instagram constraints and active-content boundaries.
 */
export function validateJpeg(bytes: Uint8Array): JpegValidationResult {
  if (!(bytes instanceof Uint8Array) || bytes.length === 0) {
    throw new MediaValidationError('INVALID_BUFFER', 'Media data must be a non-empty byte buffer');
  }

  if (bytes.length > MAX_BYTES) {
    throw new MediaValidationError('OVERSIZED', `Image exceeds 8 MB limit (${bytes.length} bytes)`);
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
    // Search for next marker prefix 0xFF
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
      // Only SOF0 (Baseline DCT 0xC0) and SOF2 (Progressive DCT 0xC2) are supported by Instagram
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

    // SOS (Start of Scan 0xDA) — image data begins
    if (marker === 0xda) {
      // Reached entropy-coded scan data. Verify EOI exists at the end
      break;
    }

    offset += length;
  }

  if (!hasSof || width <= 0 || height <= 0) {
    throw new MediaValidationError('MISSING_SOF', 'Could not determine image dimensions from JPEG SOF header');
  }

  // 4. Verify Instagram dimension and aspect ratio constraints
  const totalPixels = width * height;
  if (totalPixels > MAX_TOTAL_PIXELS) {
    throw new MediaValidationError('DECOMPRESSION_BOMB', `Total pixels (${totalPixels}) exceeds safe limit of ${MAX_TOTAL_PIXELS}`);
  }

  if (width < MIN_WIDTH || width > MAX_WIDTH) {
    throw new MediaValidationError('INVALID_WIDTH', `Image width (${width}px) must be between ${MIN_WIDTH}px and ${MAX_WIDTH}px`);
  }

  if (height < MIN_HEIGHT || height > MAX_HEIGHT) {
    throw new MediaValidationError('INVALID_HEIGHT', `Image height (${height}px) must be between ${MIN_HEIGHT}px and ${MAX_HEIGHT}px`);
  }

  const aspectRatio = Number((width / height).toFixed(4));
  if (aspectRatio < MIN_ASPECT_RATIO || aspectRatio > MAX_ASPECT_RATIO) {
    throw new MediaValidationError(
      'INVALID_ASPECT_RATIO',
      `Aspect ratio ${aspectRatio}:1 is outside Instagram's supported 4:5 (0.80) to 1.91:1 range`
    );
  }

  // 5. Verify EOI (0xFF 0xD9) marker is present in the final 512 bytes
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

  return {
    width,
    height,
    aspectRatio,
    byteSize: bytes.length,
    mimeType: 'image/jpeg',
    hasExif
  };
}

/**
 * Strips EXIF (APP1 0xE1), extended metadata (APP2-APP15), and comment (COM 0xFE) segments
 * from a validated JPEG buffer, producing a clean, privacy-preserving publish derivative.
 */
export function stripJpegMetadata(bytes: Uint8Array): Uint8Array {
  // Validate first to ensure valid stream
  validateJpeg(bytes);

  const chunks: Uint8Array[] = [];
  // Retain SOI
  chunks.push(bytes.subarray(0, 2));

  let offset = 2;
  while (offset < bytes.length) {
    if (bytes[offset] !== 0xff) {
      offset++;
      continue;
    }

    while (offset < bytes.length && bytes[offset] === 0xff) {
      offset++;
    }

    if (offset >= bytes.length) break;

    const marker = bytes[offset]!;
    const markerStart = offset - 1; // includes the 0xFF
    offset++;

    // Markers without length
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x00) {
      chunks.push(bytes.subarray(markerStart, offset));
      continue;
    }

    if (marker === 0xd9) {
      // EOI
      chunks.push(bytes.subarray(markerStart, offset));
      break;
    }

    if (offset + 1 >= bytes.length) break;
    const length = (bytes[offset]! << 8) | bytes[offset + 1]!;
    const segmentEnd = offset + length;

    // Filter out APP1 (EXIF 0xE1), APP2-APP15 (0xE2-0xEF), and COM (0xFE)
    const isExifOrMetadata = (marker >= 0xe1 && marker <= 0xef) || marker === 0xfe;

    if (!isExifOrMetadata) {
      chunks.push(bytes.subarray(markerStart, segmentEnd));
    }

    if (marker === 0xda) {
      // SOS: rest of stream is scan data up to EOI
      const scanData = bytes.subarray(segmentEnd);
      let eoiOffset = -1;
      // Search from the end backwards for the last 0xFF 0xD9 marker
      for (let i = scanData.length - 2; i >= 0; i--) {
        if (scanData[i] === 0xff && scanData[i + 1] === 0xd9) {
          eoiOffset = i + 2;
          break;
        }
      }
      chunks.push(eoiOffset > 0 ? scanData.subarray(0, eoiOffset) : scanData);
      break;
    }

    offset = segmentEnd;
  }

  // Concatenate chunks
  const totalLength = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const result = new Uint8Array(totalLength);
  let pos = 0;
  for (const chunk of chunks) {
    result.set(chunk, pos);
    pos += chunk.length;
  }

  return result;
}

/**
 * Computes deterministic SHA-256 hash of media bytes.
 */
export async function computeMediaHash(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes as unknown as ArrayBuffer);
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
}
