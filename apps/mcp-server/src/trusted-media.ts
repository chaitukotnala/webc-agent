import {validateInstagramDerivative,computeMediaHash} from '@aiwebc/security';
import type {MediaAssetRecord} from '@aiwebc/data';

/** Server-selected implementation only. An upload, DB flag or browser claim cannot supply this. */
export interface TrustedJpegVerifier {
  readonly id: string;
  readonly assurance: 'trusted' | 'synthetic';
  /** Must fully decode, prove supported sRGB, and check canonical derivative bytes under bounded resources. */
  verify(bytes: Uint8Array, asset: MediaAssetRecord): Promise<boolean>;
}

/** No vetted Worker decoder/color implementation is installed. Deliberately fail closed. */
export const trustedJpegVerifier: TrustedJpegVerifier | null = null;

export async function verifyDeliveryMedia(bytes: Uint8Array, asset: MediaAssetRecord,
  verifier: TrustedJpegVerifier | null): Promise<boolean> {
  if (!verifier || !/^[a-zA-Z0-9_-]{1,64}$/.test(verifier.id) || asset.mime_type !== 'image/jpeg' ||
    bytes.length !== asset.byte_size || bytes.length > 2_000_000 || asset.status !== 'ready') return false;
  try {
    const approvedHash=asset.sha256_hash;
    const parsed = validateInstagramDerivative(bytes);
    if (parsed.width !== asset.width || parsed.height !== asset.height || parsed.hasExif ||
      await computeMediaHash(bytes) !== asset.sha256_hash) return false;
    // A validator must not turn normalization into substitution of the already approved bytes.
    return await verifier.verify(bytes,{...asset}) && await computeMediaHash(bytes) === approvedHash;
  } catch { return false; }
}
