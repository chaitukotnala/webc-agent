import { newOAuthState, type CredentialCipher } from './credentials.ts';

const proofPattern = /^[A-Za-z0-9_-]{43}$/;
const cookiePrefix = '__Host-webc-instagram-';
const cookieAttributes = '; Path=/; Secure; HttpOnly; SameSite=Lax';
const resultPrefix = '__Host-webc-igcb-';
// Strict: only same-site requests (the SPA's authenticated completion POST) may carry the sealed result.
const resultAttributes = '; Path=/; Secure; HttpOnly; SameSite=Strict';
export const INSTAGRAM_RESULT_TTL_SECONDS = 120;
const invalid = () => new Error('Invalid Instagram callback');

export type InstagramCallback = { state: string; code: string; denied?: never }
  | { state: string; denied: true; code?: never };

function requireProof(value: unknown): asserts value is string {
  if (typeof value !== 'string' || !proofPattern.test(value)) throw invalid();
}
export function instagramCookieName(state: string): string {
  requireProof(state);
  return cookiePrefix + state;
}
/** Internal server result: copy setCookie into an HTTP header, never a JSON body or logs. */
export function createInstagramBrowserProof(state: string): { nonce: string; setCookie: string } {
  const name = instagramCookieName(state);
  const nonce = newOAuthState();
  return { nonce, setCookie: name + '=' + nonce + '; Max-Age=600' + cookieAttributes };
}
export function clearInstagramBrowserCookie(state: string): string {
  return instagramCookieName(state) + '=; Max-Age=0' + cookieAttributes;
}
export function readInstagramBrowserProof(cookieHeader: string | null, state: string): string {
  const value = readSingleCookie(cookieHeader, instagramCookieName(state));
  requireProof(value);
  return value;
}
function readSingleCookie(cookieHeader: string | null, name: string): string {
  if (!cookieHeader || cookieHeader.length > 8192) throw invalid();
  const matches = cookieHeader.split(';').map(part => part.trim())
    .filter(part => part.split('=',1)[0] === name);
  if (matches.length !== 1) throw invalid();
  return matches[0]!.slice(name.length + 1);
}
export function instagramResultCookieName(state: string): string {
  requireProof(state);
  return resultPrefix + state;
}
export function clearInstagramCallbackResultCookie(state: string): string {
  return instagramResultCookieName(state) + '=; Max-Age=0' + resultAttributes;
}
/** Seals a parsed callback for the authenticated completion step. Server header only, never JSON/logs. */
export async function sealInstagramCallbackResult(cipher: CredentialCipher, callback: InstagramCallback,
  browserNonce: string, now: number): Promise<string> {
  const valid = validateInstagramCallback(callback);
  requireProof(browserNonce);
  const expires = now + INSTAGRAM_RESULT_TTL_SECONDS * 1000;
  const payload = JSON.stringify(valid.denied ? { d: true, e: expires } : { c: valid.code, e: expires });
  let sealed: string;
  try { sealed = await cipher.sealCallback(valid.state, browserNonce, payload); } catch { throw invalid(); }
  const cookie = instagramResultCookieName(valid.state) + '=' + sealed + '; Max-Age=' + INSTAGRAM_RESULT_TTL_SECONDS + resultAttributes;
  if (cookie.length > 4000) throw invalid();
  return cookie;
}
/** Opens the sealed result only together with the matching browser proof; expired or tampered input fails closed. */
export async function readInstagramCallbackResult(cipher: CredentialCipher, cookieHeader: string | null,
  state: string, now: number): Promise<InstagramCallback> {
  const browserNonce = readInstagramBrowserProof(cookieHeader, state);
  const sealed = readSingleCookie(cookieHeader, instagramResultCookieName(state));
  if (!/^[A-Za-z0-9._-]{1,3900}$/.test(sealed)) throw invalid();
  let payload: Record<string, unknown>;
  try {
    const value: unknown = JSON.parse(await cipher.openCallback(state, browserNonce, sealed));
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw invalid();
    payload = value as Record<string, unknown>;
  } catch { throw invalid(); }
  const expires = payload.e;
  if (typeof expires !== 'number' || !Number.isSafeInteger(expires) || expires <= now ||
    expires > now + INSTAGRAM_RESULT_TTL_SECONDS * 1000) throw invalid();
  const keys = Object.keys(payload).sort().join(',');
  if (keys === 'd,e' && payload.d === true) return validateInstagramCallback({ state, denied: true });
  if (keys === 'c,e') return validateInstagramCallback({ state, code: payload.c });
  throw invalid();
}
export function validateInstagramCallback(value: unknown): InstagramCallback {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw invalid();
  const input = value as Record<string, unknown>;
  requireProof(input.state);
  if (Object.keys(input).some(key => !['state','code','denied'].includes(key))) throw invalid();
  if (input.denied === true && !Object.hasOwn(input,'code')) return { state: input.state, denied: true };
  if (Object.hasOwn(input,'denied') || typeof input.code !== 'string' || !input.code ||
    input.code.length > 4096 || /[\s\u0000-\u001f\u007f\ufffd]/u.test(input.code)) throw invalid();
  return { state: input.state, code: input.code };
}
export function requireInstagramRedirect(redirectUri: string): URL {
  let redirect: URL;
  try { redirect = new URL(redirectUri); } catch { throw invalid(); }
  if (redirect.protocol !== 'https:' || redirect.username || redirect.password || redirect.search || redirect.hash)
    throw invalid();
  return redirect;
}
/** Parsing is NOT authentication. A future controller must resolve a verified same-user session. */
export function parseInstagramCallback(request: Request, redirectUri: string): InstagramCallback {
  const redirect = requireInstagramRedirect(redirectUri);
  const url = new URL(request.url);
  const host = request.headers.get('host');
  if (request.method !== 'GET' || request.body !== null || request.url.length > 8192 ||
    url.origin !== redirect.origin || url.pathname !== redirect.pathname || url.username || url.password ||
    (url.hash !== '' && url.hash !== '#_') || (host !== null && host !== url.host)) throw invalid();
  const query = url.searchParams;
  const seen = new Set<string>();
  for (const [key] of query) {
    if (!['state','code','error','error_reason','error_description'].includes(key) || seen.has(key)) throw invalid();
    seen.add(key);
  }
  const state = query.get('state');
  if (query.has('error')) {
    if (query.get('error') !== 'access_denied' || query.has('code')) throw invalid();
    // Provider descriptions/reasons are deliberately ignored, never reflected or logged.
    return validateInstagramCallback({ state, denied: true });
  }
  if (query.has('error_reason') || query.has('error_description')) throw invalid();
  return validateInstagramCallback({ state, code: query.get('code') });
}
