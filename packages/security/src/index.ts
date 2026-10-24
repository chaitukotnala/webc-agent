export type Scope = 'connections:read' | 'posts:preview' | 'posts:publish';
export interface Principal {
  readonly subject: string;
  readonly tenantId: string;
  readonly scopes: readonly Scope[];
  readonly role: 'viewer' | 'editor' | 'admin';
}
export class AccessDenied extends Error {
  constructor() { super('Access denied'); this.name = 'AccessDenied'; }
}
export function authorize(principal: Principal, tenantId: string, scope: Scope): void {
  if (!principal.subject || !principal.tenantId || principal.tenantId !== tenantId ||
      !principal.scopes.includes(scope)) throw new AccessDenied();
  if (scope !== 'connections:read' && principal.role === 'viewer') throw new AccessDenied();
  // No real writes are enabled in the scaffold, even for an administrator.
  if (scope === 'posts:publish') throw new AccessDenied();
}

/** Development fixture, never an authentication provider. No caller-selected tenant. */
export function localPrincipal(): Principal {
  return Object.freeze({
    subject: 'local-developer',
    tenantId: 'demo-tenant',
    scopes: Object.freeze(['connections:read', 'posts:preview'] as const),
    role: 'editor'
  });
}

export interface OAuthTransaction {
  readonly state: string;
  readonly subject: string;
  readonly tenantId: string;
  readonly provider: 'linkedin' | 'instagram';
  readonly redirectUri: string;
  readonly expiresAt: number;
}
/** In-memory test harness only. Replace with an atomic TTL store before OAuth is enabled. */
export class MockOAuthTransactions {
  #pending = new Map<string, OAuthTransaction>();
  save(transaction: OAuthTransaction): void {
    if (this.#pending.has(transaction.state)) throw new Error('Duplicate state');
    this.#pending.set(transaction.state, Object.freeze({ ...transaction }));
  }
  consume(state: string, principal: Principal, provider: OAuthTransaction['provider'],
    redirectUri: string, now: number): OAuthTransaction {
    const item = this.#pending.get(state);
    if (!item || item.expiresAt <= now || item.subject !== principal.subject ||
        item.tenantId !== principal.tenantId || item.provider !== provider ||
        item.redirectUri !== redirectUri) throw new AccessDenied();
    this.#pending.delete(state);
    return item;
  }
}
export { CredentialCipher, hashOAuthState, newOAuthState, INSTAGRAM_BASIC_CIPHER_PURPOSE, INSTAGRAM_PUBLISHING_CIPHER_PURPOSE } from './credentials.ts';
export { createInstagramBrowserProof, readInstagramBrowserProof, clearInstagramBrowserCookie,
  instagramCookieName, validateInstagramCallback, parseInstagramCallback, requireInstagramRedirect,
  instagramResultCookieName, clearInstagramCallbackResultCookie, sealInstagramCallbackResult,
  readInstagramCallbackResult, INSTAGRAM_RESULT_TTL_SECONDS, type InstagramCallback } from './instagram-callback.ts';
export { verifyMetaSignedRequest, importMetaSignedRequestKey, hashInstagramUserId, META_SIGNED_REQUEST_MAX_AGE_MS,
  META_SIGNED_REQUEST_MAX_SKEW_MS, META_SIGNED_REQUEST_MAX_LENGTH, type MetaSignedRequest } from './meta-signed-request.ts';
export {
  MediaValidationError,
  validateJpeg,
  validateSourceJpeg,
  validateInstagramDerivative,
  calculateInstagramTransformation,
  stripJpegMetadata,
  computeMediaHash,
  MAX_UPLOAD_BYTES,
  MAX_SOURCE_PIXELS,
  MAX_DERIVATIVE_PIXELS,
  type JpegValidationResult,
  type SourceJpegValidationResult,
  type TransformationGeometry
} from './media-validation.ts';
