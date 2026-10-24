import type { R2Bucket } from '@cloudflare/workers-types';
import { R2MediaStorageAdapter, sharedMediaStorage, type MediaStorageAdapter } from '@aiwebc/data';

export interface MediaEnv {
  APP_ENV?: string;
  MEDIA_STORAGE_MODE?: string;
  MEDIA_UPLOADS_ENABLED?: string;
  MEDIA_BUCKET?: R2Bucket;
}
/** No public retrieval capability exists in H026, regardless of environment variables. */
export function mediaStorageConfig(env: MediaEnv, injected?: MediaStorageAdapter): {
  storage: MediaStorageAdapter; available: boolean;
} {
  const local = env.APP_ENV === 'local' || env.APP_ENV === 'test';
  const mode = env.MEDIA_STORAGE_MODE ?? (local ? 'memory' : 'disabled');
  if (mode === 'memory' && local) return { storage: injected ?? sharedMediaStorage, available: true };
  if (mode === 'r2' && (local || (env.APP_ENV === 'staging' && env.MEDIA_UPLOADS_ENABLED === 'true')) && env.MEDIA_BUCKET)
    return { storage: new R2MediaStorageAdapter(env.MEDIA_BUCKET), available: true };
  return { storage: sharedMediaStorage, available: false };
}
