/** Purpose-separated media capability. Never pass tokens or keys to telemetry. */
export interface MediaCapability {
  purpose?:'photo'|'carousel'|'reel';
  kid: string; org: string; job: string; asset: string; hash: string;
  generation: number; issued: number; expires: number; nonce: string;
}
export interface MediaSigningKey { kid: string; key: Uint8Array; verifyUntil?: number }
const encoder = new TextEncoder();
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const denied = () => new Error('Media capability unavailable');
function encode(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function decode(value: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) throw denied();
  const bytes = Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/')), x => x.charCodeAt(0));
  if (encode(bytes) !== value) throw denied();
  return bytes;
}
function canonical(p: MediaCapability): string {
  if (!/^[a-zA-Z0-9_-]{1,24}$/.test(p.kid) || ![p.org,p.job,p.asset].every(x => uuid.test(x)) ||
    !/^[a-f0-9]{64}$/.test(p.hash) || !/^[a-f0-9]{32}$/.test(p.nonce) ||
    ![p.generation,p.issued,p.expires].every(x => Number.isSafeInteger(x) && x > 0) ||
    p.expires <= p.issued || p.expires - p.issued > 3600) throw denied();
  if(p.purpose!==undefined&&!['photo','carousel','reel'].includes(p.purpose))throw denied();
  return [p.purpose===undefined?'v1':'v2',p.purpose??'photo',p.kid,p.org,p.job,p.asset,p.hash,p.generation,p.issued,p.expires,p.nonce].join(':');
}
export class MediaCapabilitySigner {
  readonly #keys: Map<string, { key: CryptoKey; verifyUntil: number | null }>;
  readonly #active: string;
  private constructor(keys: Map<string,{key:CryptoKey;verifyUntil:number|null}>, active: string) { this.#keys=keys; this.#active=active; }
  static async create(keys: readonly MediaSigningKey[], active: string): Promise<MediaCapabilitySigner> {
    if (keys.length < 1 || keys.length > 3 || !keys.some(k => k.kid === active)) throw denied();
    const imported = new Map<string, {key: CryptoKey; verifyUntil: number | null}>();
    for (const entry of keys) {
      if (!/^[a-zA-Z0-9_-]{1,24}$/.test(entry.kid) || imported.has(entry.kid) || entry.key.length !== 32 ||
        (entry.kid !== active && (!Number.isSafeInteger(entry.verifyUntil) || entry.verifyUntil! <= 0)) ||
        (entry.kid === active && entry.verifyUntil !== undefined)) throw denied();
      const key = await crypto.subtle.importKey('raw', new Uint8Array(entry.key), {name:'HMAC',hash:'SHA-256'}, false,
        entry.kid === active ? ['sign','verify'] : ['verify']);
      imported.set(entry.kid,{key,verifyUntil:entry.verifyUntil ?? null});
    }
    return new MediaCapabilitySigner(imported,active);
  }
  async mint(input: Omit<MediaCapability,'kid'|'nonce'>): Promise<{token:string; payload:MediaCapability}> {
    const nonce = Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2,'0')).join('');
    const payload = {...input,kid:this.#active,nonce};
    const bytes = encoder.encode(canonical(payload));
    const signature = await crypto.subtle.sign('HMAC',this.#keys.get(this.#active)!.key,bytes);
    const token = encode(bytes)+'.'+encode(new Uint8Array(signature));
    if (token.length > 512) throw denied();
    return {token,payload};
  }
  async verify(token: string, now: number): Promise<MediaCapability | null> {
    try {
      if (token.length > 512 || token.length < 100 || !Number.isSafeInteger(now)) return null;
      const parts = token.split('.'); if (parts.length !== 2) return null;
      const bytes = decode(parts[0]!), signature = decode(parts[1]!);
      const text = new TextDecoder('utf-8',{fatal:true}).decode(bytes), fields = text.split(':');
      if (fields.length !== 11 || !(fields[0]==='v1'&&fields[1]==='photo'||fields[0]==='v2'&&['photo','carousel','reel'].includes(fields[1]!)) || signature.length !== 32) return null;
      const p: MediaCapability = {kid:fields[2]!,org:fields[3]!,job:fields[4]!,asset:fields[5]!,hash:fields[6]!,
        generation:Number(fields[7]),issued:Number(fields[8]),expires:Number(fields[9]),nonce:fields[10]!,...(fields[0]==='v2'?{purpose:fields[1] as 'photo'|'carousel'|'reel'}:{})};
      if (canonical(p) !== text || p.issued > now || p.expires <= now) return null;
      const entry=this.#keys.get(p.kid);
      if (!entry || entry.verifyUntil !== null && (now >= entry.verifyUntil || p.expires > entry.verifyUntil)) return null;
      return await crypto.subtle.verify('HMAC',entry.key,new Uint8Array(signature),new Uint8Array(bytes)) ? p : null;
    } catch { return null; }
  }
}
