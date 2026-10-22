import { CredentialCipher, importMetaSignedRequestKey, requireInstagramRedirect } from '@aiwebc/security';
import { MetaInstagramAdapter, type InstagramReadAdapter } from '@aiwebc/integrations';

/** Server-only secrets (wrangler secrets / .dev.vars). Never VITE_* or browser-visible values. */
export interface InstagramEnv {
  INSTAGRAM_OAUTH_ENABLED?: string;
  INSTAGRAM_APP_ID?: string;
  INSTAGRAM_APP_SECRET?: string;
  INSTAGRAM_CALLBACKS_ENABLED?: string;
  INSTAGRAM_CALLBACK_APP_SECRET?: string;
  INSTAGRAM_CALLBACK_ID_MODE?: string;
  INSTAGRAM_REDIRECT_URI?: string;
  INSTAGRAM_CREDENTIAL_KEY?: string;
  INSTAGRAM_CREDENTIAL_KEY_ID?: string;
}

export interface InstagramRuntime {
  readonly origin: string;
  readonly callbackPath: string;
  readonly redirectUri: string;
  readonly cipher: CredentialCipher;
  readonly adapter: InstagramReadAdapter;
}

export interface InstagramProviderRuntime {
  readonly origin: string;
  readonly signedRequestKey: CryptoKey;
  readonly idsVerified: boolean;
}

export type InstagramSetup =
  | { readonly status: 'disabled' }
  | { readonly status: 'misconfigured' }
  | { readonly status: 'ready'; readonly runtime: InstagramRuntime };

const reservedPaths = /^\/(?:api|mcp|health)(?:\/|$)/;

/** Fixed provider-callback paths registered in the Meta app dashboard (same HTTPS origin as the redirect). */
export const INSTAGRAM_DEAUTHORIZE_PATH = '/oauth/instagram/deauthorize';
export const INSTAGRAM_DATA_DELETION_PATH = '/oauth/instagram/data-deletion';
export const INSTAGRAM_DELETION_STATUS_PATH = '/oauth/instagram/deletion-status';
const providerPaths = new Set([INSTAGRAM_DEAUTHORIZE_PATH, INSTAGRAM_DATA_DELETION_PATH, INSTAGRAM_DELETION_STATUS_PATH]);

function decodeKey(value: string): Uint8Array {
  if (!/^[A-Za-z0-9+/]{43}=$/.test(value)) throw new Error();
  return Uint8Array.from(atob(value), c => c.charCodeAt(0));
}

/** Fail closed: anything other than a complete, valid configuration keeps live OAuth unreachable. */
export async function loadInstagramSetup(env: InstagramEnv,
  transport: typeof fetch = (input, init) => fetch(input, init)): Promise<InstagramSetup> {
  if (env.INSTAGRAM_OAUTH_ENABLED !== 'true') return { status: 'disabled' };
  try {
    const { INSTAGRAM_APP_ID: appId, INSTAGRAM_APP_SECRET: appSecret, INSTAGRAM_REDIRECT_URI: redirectUri,
      INSTAGRAM_CREDENTIAL_KEY: key, INSTAGRAM_CREDENTIAL_KEY_ID: keyId } = env;
    if (!appId || !appSecret || appSecret.length < 16 || !redirectUri || !key || !keyId) throw new Error();
    const redirect = requireInstagramRedirect(redirectUri);
    if (redirect.port || redirect.pathname === '/' || reservedPaths.test(redirect.pathname) ||
      providerPaths.has(redirect.pathname)) throw new Error();
    const cipher = await CredentialCipher.create(decodeKey(key), keyId);
    const adapter = new MetaInstagramAdapter({ appId, appSecret, redirectUri }, transport);
    return { status: 'ready', runtime: Object.freeze({ origin: redirect.origin, callbackPath: redirect.pathname,
      redirectUri, cipher, adapter }) };
  } catch {
    return { status: 'misconfigured' };
  }
}

/** Callbacks survive the OAuth kill switch; signing context is explicit, never guessed from OAuth. */
export async function loadInstagramProviderSetup(env: InstagramEnv): Promise<InstagramProviderRuntime | null> {
  if (env.INSTAGRAM_CALLBACKS_ENABLED !== 'true') return null;
  try {
    const secret = env.INSTAGRAM_CALLBACK_APP_SECRET;
    const redirect = requireInstagramRedirect(env.INSTAGRAM_REDIRECT_URI ?? '');
    if (!secret || secret.length < 16 || redirect.port ||
        !['observe', 'verified-exchange-id'].includes(env.INSTAGRAM_CALLBACK_ID_MODE ?? '')) return null;
    return Object.freeze({ origin: redirect.origin, signedRequestKey: await importMetaSignedRequestKey(secret),
      idsVerified: env.INSTAGRAM_CALLBACK_ID_MODE === 'verified-exchange-id' });
  } catch { return null; }
}
