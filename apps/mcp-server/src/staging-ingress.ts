export type StagingEndpointCategory =
  | 'meta_callback'
  | 'deletion_status'
  | 'oauth_flow'
  | 'api_mcp'
  | 'health_asset';

export interface RateLimitRule {
  readonly windowMs: number;
  readonly maxRequests: number;
}

export interface CloudflareRateLimiter {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

export const DEFAULT_STAGING_LIMITS: Readonly<Record<StagingEndpointCategory, RateLimitRule>> = {
  meta_callback: { windowMs: 60_000, maxRequests: 60 },
  deletion_status: { windowMs: 60_000, maxRequests: 30 },
  oauth_flow: { windowMs: 60_000, maxRequests: 20 },
  api_mcp: { windowMs: 60_000, maxRequests: 120 },
  health_asset: { windowMs: 60_000, maxRequests: 120 },
};

export const MAX_RATE_LIMIT_BUCKETS = 1000;

// In-memory sliding log per category:ip (isolate-scoped)
const rateLimitBuckets = new Map<string, number[]>();

export function resetStagingRateLimits(): void {
  rateLimitBuckets.clear();
}

export function getStagingRateLimitBucketCount(): number {
  return rateLimitBuckets.size;
}

function sensitiveHeaders(): Headers {
  return new Headers({
    'cache-control': 'no-store',
    'referrer-policy': 'no-referrer',
    'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
    'x-content-type-options': 'nosniff'
  });
}

/**
 * Extract client IP: Cloudflare cf-connecting-ip is authoritative and set by the edge.
 * In staging, unverified requests without cf-connecting-ip are collapsed into a single
 * bucket ('unverified-edge-client') to prevent X-Forwarded-For spoofing attacks.
 */
export function extractClientIp(request: Request): string {
  const cfIp = request.headers.get('cf-connecting-ip');
  if (cfIp) {
    const trimmed = cfIp.trim();
    if (/^[a-fA-F0-9:.]+$/.test(trimmed) && trimmed.length <= 45) return trimmed.toLowerCase();
    return 'invalid-ip';
  }
  return 'unverified-edge-client';
}

/** Classify path into ingress security categories. */
export function categorizeStagingPath(pathname: string): StagingEndpointCategory {
  const normalized = pathname.toLowerCase().replace(/\/+$/, '') || '/';
  if (normalized === '/oauth/instagram/deauthorize' || normalized === '/oauth/instagram/data-deletion') {
    return 'meta_callback';
  }
  if (normalized === '/oauth/instagram/deletion-status') {
    return 'deletion_status';
  }
  if (normalized === '/oauth/instagram/callback' || (normalized.startsWith('/api/') && normalized.includes('/instagram/start'))) {
    return 'oauth_flow';
  }
  if (normalized.startsWith('/api/') || normalized === '/api' || normalized === '/mcp') {
    return 'api_mcp';
  }
  return 'health_asset';
}

/** Validate request against malicious inputs, traversal, null bytes, URI encoding errors, and header bombs. */
export function validateStagingRequest(request: Request, url: URL): { valid: true } | { valid: false; status: number; message: string } {
  const rawUrl = request.url;

  // URI decode integrity check
  try {
    decodeURIComponent(url.pathname);
    decodeURIComponent(url.search);
  } catch {
    return { valid: false, status: 400, message: 'Malformed URL encoding' };
  }

  // Path traversal check (raw and decoded)
  if (
    url.pathname.includes('/../') ||
    url.pathname.endsWith('/..') ||
    url.pathname.includes('\\') ||
    url.pathname.includes('..') ||
    /%(?:2e%2e|2e\.|%2e|2f|5c|252e)/i.test(rawUrl) ||
    /(?:^|\/)\.\.(?:\/|$)/.test(url.pathname)
  ) {
    return { valid: false, status: 400, message: 'Invalid request path' };
  }

  // Null bytes & control characters
  if (
    url.pathname.includes('\0') ||
    url.search.includes('\0') ||
    /%00/i.test(rawUrl) ||
    /[\x00-\x1F\x7F]/.test(url.pathname)
  ) {
    return { valid: false, status: 400, message: 'Invalid control characters in request' };
  }

  // Path segment length bound
  for (const segment of url.pathname.split('/')) {
    if (segment.length > 256) {
      return { valid: false, status: 400, message: 'Path segment too long' };
    }
  }

  // Bounded query string size
  if (url.search.length > 1024) {
    return { valid: false, status: 400, message: 'Query string rejected' };
  }

  // Header bounds & integrity
  let totalHeaderBytes = 0;
  for (const [name, value] of request.headers) {
    if (name.length + value.length > 4096) {
      return { valid: false, status: 400, message: 'Header line rejected' };
    }
    if (value.includes('\0') || name.includes('\0')) {
      return { valid: false, status: 400, message: 'Invalid header characters' };
    }
    totalHeaderBytes += name.length + value.length;
    if (totalHeaderBytes > 16384) {
      return { valid: false, status: 400, message: 'Headers rejected' };
    }
  }

  // Method constraints on fixed endpoints
  const normalized = url.pathname.toLowerCase().replace(/\/+$/, '') || '/';
  if (normalized === '/health' && !['GET', 'HEAD'].includes(request.method)) {
    return { valid: false, status: 405, message: 'Method not allowed' };
  }
  if (normalized === '/mcp' && request.method !== 'POST') {
    return { valid: false, status: 405, message: 'POST required' };
  }
  if ((normalized === '/oauth/instagram/deauthorize' || normalized === '/oauth/instagram/data-deletion') && request.method !== 'POST') {
    return { valid: false, status: 405, message: 'POST required' };
  }
  if (normalized === '/oauth/instagram/deletion-status' && !['GET', 'HEAD'].includes(request.method)) {
    return { valid: false, status: 405, message: 'GET required' };
  }
  if (normalized === '/oauth/instagram/callback' && !['GET', 'HEAD'].includes(request.method)) {
    return { valid: false, status: 405, message: 'GET required' };
  }

  return { valid: true };
}

/**
 * Check and atomically update in-memory rate limit bucket.
 * NOTE: Limits are per Worker isolate, not globally distributed across Cloudflare colos.
 * Synchronous operations ensure atomicity within the isolate without async race windows.
 */
export function checkStagingRateLimit(
  ip: string,
  category: StagingEndpointCategory,
  now = Date.now(),
  customLimits?: Partial<Record<StagingEndpointCategory, RateLimitRule>>,
  maxBuckets = MAX_RATE_LIMIT_BUCKETS
): { allowed: boolean; retryAfter: number } {
  const rule = customLimits?.[category] ?? DEFAULT_STAGING_LIMITS[category];
  const key = `${category}:${ip}`;
  const windowStart = now - rule.windowMs;
  const existing = rateLimitBuckets.get(key) ?? [];
  const active = existing.filter(t => t > windowStart);

  if (active.length >= rule.maxRequests) {
    const oldest = active[0] ?? now;
    const retryAfter = Math.max(1, Math.ceil((oldest + rule.windowMs - now) / 1000));
    rateLimitBuckets.set(key, active);
    return { allowed: false, retryAfter };
  }

  // Bounded memory: prune expired and evict FIFO if at capacity
  if (rateLimitBuckets.size >= maxBuckets && !rateLimitBuckets.has(key)) {
    for (const [k, ts] of rateLimitBuckets) {
      if (ts.length === 0 || ts[ts.length - 1]! <= windowStart) {
        rateLimitBuckets.delete(k);
      }
    }
    if (rateLimitBuckets.size >= maxBuckets) {
      const oldestKey = rateLimitBuckets.keys().next().value;
      if (oldestKey !== undefined) rateLimitBuckets.delete(oldestKey);
    }
  }

  active.push(now);
  rateLimitBuckets.set(key, active);

  return { allowed: true, retryAfter: 0 };
}

/**
 * Ingress gate for staging: checks malicious requests, applies native rate limiting
 * binding if configured, and falls back to in-Worker sliding window rate limiter.
 */
export async function checkStagingIngress(
  request: Request,
  url: URL,
  env?: {
    STAGING_RATE_LIMITS?: Partial<Record<StagingEndpointCategory, RateLimitRule>>;
    RATE_LIMITER?: CloudflareRateLimiter;
  },
  now = Date.now()
): Promise<Response | null> {
  const validation = validateStagingRequest(request, url);
  if (!validation.valid) {
    const headers = sensitiveHeaders();
    headers.set('content-type', 'application/json');
    return new Response(JSON.stringify({ error: validation.message }), {
      status: validation.status,
      headers
    });
  }

  const ip = extractClientIp(request);
  const category = categorizeStagingPath(url.pathname);

  // If native Cloudflare rate limiting binding is configured, check it first
  if (env?.RATE_LIMITER) {
    try {
      const result = await env.RATE_LIMITER.limit({ key: `${category}:${ip}` });
      if (!result.success) {
        const headers = sensitiveHeaders();
        headers.set('content-type', 'application/json');
        headers.set('retry-after', '60');
        return new Response(JSON.stringify({ error: 'Rate limit exceeded' }), {
          status: 429,
          headers
        });
      }
    } catch {
      // Fail closed to in-memory limiter if binding fails
    }
  }

  // In-Worker sliding window rate limiter (per-isolate defense-in-depth)
  const rateLimit = checkStagingRateLimit(ip, category, now, env?.STAGING_RATE_LIMITS);

  if (!rateLimit.allowed) {
    const headers = sensitiveHeaders();
    headers.set('content-type', 'application/json');
    headers.set('retry-after', String(rateLimit.retryAfter));
    return new Response(JSON.stringify({ error: 'Rate limit exceeded' }), {
      status: 429,
      headers
    });
  }

  return null;
}
