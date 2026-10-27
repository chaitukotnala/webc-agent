# H3 Meta media delivery readiness

Checkpoint M3-FINAL-FIVE, 27 October 2026. **GO for local integration testing; NO-GO for real egress.**

## Implemented and verified locally

The existing signed `/media/egress/:token` broker now supports an explicitly server-injected MediaVerificationService through the actual Worker ingress and configuration loader. Default Worker composition supplies no verifier/service, so it remains disabled even if flags are accidentally true. No new environment trust switch or public token-minting endpoint was introduced.

The route precedes Clerk/SPA routing, permitting a legitimate crawler capability without browser cookies. Verified delivery requires both publishing and egress flags, exact organization/job/asset/hash/purpose/ordinal, immutable verification identity, unexpired evidence, current owner/grant/generation, consumed approval, live job lifecycle, pin and budget. Original private R2 reads remain hash-verified. Genuine normalized JPEG bytes pass the route in explicit local synthetic-authority tests; that does not grant live trust.

Responses set image/jpeg, private/no-store cache controls, nosniff, no-referrer and no-index. GET/HEAD are bounded; photo ranges fail closed. Capabilities are signed, short-lived and non-enumerable; only token hashes enter the database. Ten full-size reservations cap retrieval work per token; replay is deliberately bounded rather than described as impossible. Restart, altered signatures, revoked owner/grant, cancellation, corruption, purpose substitution and expiry tests remain in the existing H3 suite.

## Delayed retrieval and retries

Default lifetime is 900 seconds, configurable within 300–3600 seconds and capped by job/approval/evidence expiry. Neither bound is proof of Meta accessibility. A container may remain pending beyond a URL's lifetime; never equate container lifetime with capability TTL or blindly create another container after an uncertain response. Preserve pins, journal and container identity; reconcile known status. Retire compromised tokens/disable egress. A replacement URL cannot retroactively change the URL Meta already received. Controlled crawler timing, repeated HEAD/GET, WAF behavior, expiry and failure handling are explicit live acceptance gates, not assumed covered by a short URL.

## Current Meta evidence

The repository's Instagram Login transport uses graph.instagram.com/v25.0 with instagram_business_basic and instagram_business_content_publish, a professional account, create-container → status polling → media_publish → retrieval verification. It checks current account/grant generation and never accepts a browser URL/token as authority. The exact controlled sequence is in M3_FIRST_REAL_INSTAGRAM_PHOTO_READINESS.md.

Official documentation was consulted on 27 October 2026. The direct content-publishing guide was inaccessible through the available retrieval tool, so this checkpoint does **not** certify current Meta image limits, rate limits or delayed-fetch guarantees. Meta's official Postman collection confirms the publishing permission; retrieval exposed limited content. Revalidate the full current Instagram Login publishing guide and deployed API version before activation. No third-party guide was treated as authoritative and no live Meta request was sent.

Sources: https://developers.facebook.com/docs/instagram-platform/instagram-api-with-instagram-login/content-publishing ; https://www.postman.com/meta/instagram/documentation/6yqw8pt/instagram-api?entity=request-23987686-fdf7020f-3cd0-4a5d-859b-66fb856b80b6 .

## External gate

Requires accepted isolated JPEG processor, fresh independent review of this new integration, owner-approved runtime composition and signing-key configuration, URL-log redaction/WAF review, and a separately approved synthetic-only retrieval window. Keep R2 public URL/custom domains disabled. No remote configuration, key, DNS, public bucket or publishing setting was changed.
