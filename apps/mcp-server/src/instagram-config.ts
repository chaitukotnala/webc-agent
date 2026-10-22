import { CredentialCipher, requireInstagramRedirect } from '@aiwebc/security';
import { MetaInstagramAdapter, type InstagramReadAdapter } from '@aiwebc/integrations';

/** Server-only secrets (wrangler secrets / .dev.vars). Never VITE_* or browser-visible values. */
export interface InstagramEnv {
  INSTAGRAM_OAUTH_ENABLED?: string;
  INSTAGRAM_APP_ID?: string;
  INSTAGRAM_APP_SECRET?: string;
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

export type InstagramSetup =
  | { readonly status: 'disabled' }
  | { readonly status: 'misconfigured' }
  | { readonly status: 'ready'; readonly runtime: InstagramRuntime };

const reservedPaths = /^\/(?:api|mcp|health)(?:\/|$)/;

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
    if (redirect.port || redirect.pathname === '/' || reservedPaths.test(redirect.pathname)) throw new Error();
    const cipher = await CredentialCipher.create(decodeKey(key), keyId);
    const adapter = new MetaInstagramAdapter({ appId, appSecret, redirectUri }, transport);
    return { status: 'ready', runtime: Object.freeze({ origin: redirect.origin, callbackPath: redirect.pathname,
      redirectUri, cipher, adapter }) };
  } catch {
    return { status: 'misconfigured' };
  }
}
