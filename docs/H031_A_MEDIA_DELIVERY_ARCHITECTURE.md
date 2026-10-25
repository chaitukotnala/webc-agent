# H031-A — Secure Instagram Media Delivery Architecture (Refinement R2)

**Date:** 2026-10-25 (Asia/Calcutta)  
**Role:** Lead Architect / Architecture Reviewer  
**Repository:** `C:\my apps\AIwebC\webc-agent`  
**Branch:** `m3-ai-content-studio`  
**Baseline HEAD:** `28b3c42` ("feat: H028-B3 durable mock publishing and H029 QA")  
**Status:** Architecture Proposal — Refinement R2 (Review Only — Zero code edits, zero cloud deployments, zero real provider calls)

---

## Executive Summary

To publish a photo to Instagram, Meta's Graph API v25.0 (`POST /{ig-user-id}/media`) requires a publicly reachable, HTTPS `image_url` from which Meta's server crawler (`facebookexternalhit`) downloads the image bytes to create a container.

WebC Agent stores all user media in a **private Cloudflare R2 bucket** using native Worker bindings (`env.MEDIA_BUCKET: R2Bucket`), private keys (`org/asset-id/file.jpg`), hardcoded synthetic domains (`https://media.invalid/photo/:id`), and `publishEligible: false`.

Following owner review of H031-A-R1, this **Refinement R2** establishes the finalized implementation contract:
1. **Disentangles the initial dispatch deadline from in-flight container processing:** Separates `photo_jobs.expires_at = dueAt + 15m` (the deadline to claim initial dispatch) from the in-flight container processing horizon. Defines fail-closed behavior for delayed Meta fetches, cancellations, revocations, and uncertain provider outcomes (`create_unknown`), while recognizing that Meta provides no mechanism to update a container's URL once created.
2. **Replaces marker heuristics with positive trusted JPEG decoding and color management:** Specifies actual pixel rasterization, full ICC profile interpretation, deterministic sRGB conversion, derivative generation, pre-exposure complete-byte hash verification, and immutable D1 validation provenance. Retains `publishEligible: false` until independent acceptance.
3. **Specifies a concurrency-safe abuse-control policy:** Compares durable D1 request counting against a two-tier edge rate-limiting and audit ledger model, detailing schema implications, simultaneous crawler requests, and Worker restarts.
4. **Corrects cryptographic verification:** Replaces unsupported `timingSafeEqual()` references with native Web Crypto `crypto.subtle.verify("HMAC", ...)`, defines deterministic delimited signed-byte encoding, strict `kid` whitelisting, 512-byte token bounds, key rotation, and constant-time rejection.

---

## 1. Current Implementation Reused

The media delivery architecture directly builds upon and reuses existing, fully-tested components:

```
┌────────────────────────────────────────────────────────────────────────┐
│                        EXISTING REUSED ASSETS                          │
├────────────────────────────────┬───────────────────────────────────────┤
│ Module / Component             │ Reused Contract & Responsibility      │
├────────────────────────────────┼───────────────────────────────────────┤
│ packages/data:                 │ Native R2Bucket binding get(), stat() │
│ R2MediaStorageAdapter          │ Immutable SHA-256 verification        │
├────────────────────────────────┼───────────────────────────────────────┤
│ packages/security:             │ validateInstagramDerivative()         │
│ media-validation.ts            │ MAX_UPLOAD_BYTES (2 MB ceiling)       │
│                                │ Aspect ratio bounds (0.80 to 1.91)    │
│                                │ EXIF/GPS stripping, active content ban│
├────────────────────────────────┼───────────────────────────────────────┤
│ packages/data:                 │ Canonical PhotoManifest               │
│ photo-publishing.ts            │ media_references pinning (type='job') │
│                                │ photo_job_invalidations tracking      │
├────────────────────────────────┼───────────────────────────────────────┤
│ packages/data:                 │ photo_executions state machine        │
│ 0014_photo_dispatch.sql        │ photo_dispatch_events append-only log │
│                                │ photo_execution_terminal triggers     │
├────────────────────────────────┼───────────────────────────────────────┤
│ packages/integrations:         │ Graph API v25.0 payload definitions   │
│ instagram-photo.ts             │ Container lifecycle polling           │
└────────────────────────────────┴───────────────────────────────────────┘
```

Zero modifications are needed to the underlying storage schema (migrations 0001–0014) or core data store interfaces for baseline execution.

---

## 2. Verified Meta Image Retrieval Requirements and Uncertainties

### A. Authoritative Requirements (Documented by Meta)
1. **Public HTTPS Endpoint:** The `image_url` parameter passed to `POST /{ig-user-id}/media` must resolve over HTTPS to a publicly accessible web server.
2. **Unauthenticated Crawler Access:** Meta's crawler does not support HTTP Authorization headers, cookies, API tokens in headers, or mutual TLS. Authentication must be self-contained within the URL (path or query string).
3. **User-Agent:** Meta fetches media using its web crawler, typically identifying as `facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.html)`.
4. **Content-Type & Headers:** The endpoint must return `Content-Type: image/jpeg` with accurate `Content-Length`. Redirects (HTTP 301/302) are discouraged and frequently cause crawler timeouts or fetch failures.
5. **Format & Limits:**
   - Format: JPEG only for single feed photos.
   - Dimensions: Width between 320 px and 1440 px; Height between 160 px and 1800 px; Aspect ratio between 4:5 (0.80) and 1.91:1 (1.91).
   - Maximum byte size: Meta allows up to 8 MB; WebC Agent enforces a stricter 2 MB (2,000,000-byte) limit.
   - Color profile: sRGB.
6. **Container Lifespan:** Once created, a media container remains valid for **24 hours**. If not published via `POST /{ig-user-id}/media_publish` within 24 hours, the container transitions to `EXPIRED`.
7. **No In-Flight Container URL Mutation:** Meta provides **zero API endpoints to update the `image_url` on an existing container**. Once Meta begins processing a container ID, it will only ever fetch from the original URL provided. If that URL fails or expires before Meta finishes processing, the container transitions irreversibly to `ERROR` (code 9004).

### B. Observed Behavior & Uncertainties
1. **Asynchronous Fetch Window:** Meta does not guarantee synchronous download during `POST /{ig-user-id}/media`. Often container creation returns immediately with an ID and state `IN_PROGRESS`, while the crawler downloads and validates the image asynchronously seconds or minutes later.
2. **Multi-Request & Range Requests:** Meta's crawler may issue an initial `HEAD` request to inspect headers, followed by one or more `GET` requests (potentially using `Range: bytes=...` headers from multiple edge IPs within Meta's AS32934 network). A delivery mechanism that naively self-destructs after a single HTTP hit will break if a `HEAD` request precedes the `GET`.
3. **Retry Behavior:** If the hosting server returns a transient error (e.g., 503 or 429), Meta may retry the fetch once or twice within a 60–120 second window before transitioning the container to `ERROR`.

---

## 3. Recommended Architecture: Worker Capability Endpoint (Option B)

### Architectural Decision
**Option B (Cloudflare Worker Capability Route) is adopted.** It guarantees zero long-lived AWS S3 credentials, instantaneous revocation upon job cancellation, complete hiding of Cloudflare bucket infrastructure, and transactional integration with D1.

```
┌────────────────────────────────────────────────────────────────────────┐
│                        OPTION B ARCHITECTURE                           │
├────────────────────────────────────────────────────────────────────────┤
│ 1. Zero Root Credentials: Native env.MEDIA_BUCKET binding only.        │
│ 2. Branded Clean Origin: https://api.aiwebc.in/media/egress/:token     │
│ 3. Instant Revocation: Real-time D1 invalidation check (HTTP 410).     │
│ 4. Decoupled Lease: Valid across asynchronous container processing.    │
│ 5. Audit Logging: Crawler requests recorded in event journal.          │
└────────────────────────────────────────────────────────────────────────┘
```

---

## 4. Capability Token, Lifecycles, and Deadlines

```mermaid
sequenceDiagram
    autonumber
    actor Owner as Organization Owner
    participant Studio as Studio SPA
    participant Worker as Cloudflare Worker (API)
    participant D1 as Cloudflare D1
    participant Meta as Meta Graph API
    participant Crawler as Meta Crawler (facebookexternalhit)
    participant R2 as Private Cloudflare R2

    Owner->>Studio: Approves & Dispatches Photo
    Studio->>Worker: POST /api/.../publishing/jobs/:id/step
    Worker->>D1: Verify initial claim deadline (now <= photo_jobs.expires_at)
    Note over Worker: Generate HMAC-SHA256 Capability Token (Configurable TTL: 15m default)
    Worker->>Meta: POST /{ig-user-id}/media (image_url=https://worker/media/egress/{token})
    Meta-->>Worker: HTTP 200 { id: "container_123" }
    Worker->>D1: Update execution: state='processing', container_id='123'

    par Asynchronous Ingestion by Meta
        Crawler->>Worker: GET /media/egress/{token} (User-Agent: facebookexternalhit)
        Worker->>Worker: Verify Key-ID (kid) & Web Crypto HMAC (crypto.subtle.verify)
        Worker->>D1: Query: Job active? NOT canceled? Media pinned? Egress enabled?
        alt Job In-Flight & Egress Active
            Worker->>R2: env.MEDIA_BUCKET.get(key)
            R2-->>Worker: Stream JPEG bytes (verify complete SHA-256 before completion)
            Worker-->>Crawler: HTTP 200 image/jpeg (Cache-Control: no-store)
        else Job Canceled / Disconnected / Egress Disabled
            Worker-->>Crawler: HTTP 410 Gone / 404 Not Found / 503 Unavailable
        end
    end

    Note over Worker: Dispatcher polls container status until FINISHED
    Worker->>Meta: POST /{ig-user-id}/media_publish (creation_id="container_123")
    Meta-->>Worker: HTTP 200 { id: "media_456" }
    Worker->>D1: Execution 'published', release pins & reservations
```

### A. Capability Token Structure & Deterministic Encoding
The capability token is a compact, URL-safe base64url string with bounded length (max 512 bytes):

```
capability_token = base64url(canonical_data) + "." + base64url(hmac_signature)
```

**Deterministic Delimited Payload Specification:**  
To prevent JSON serialization ambiguities (key ordering, whitespace, number formatting), the signed data string is strictly formatted as:
```
canonical_data = "v1" + ":" + kid + ":" + orgId + ":" + jobId + ":" + assetId + ":" + assetSha256 + ":" + exp + ":" + nonce
```
- `v1`: Protocol version literal.
- `kid`: Key Identifier (e.g. `egress-v1`), matching an explicit server-side whitelist.
- `orgId`: Organization UUID string.
- `jobId`: Photo Job UUID string.
- `assetId`: Media Asset UUID string.
- `assetSha256`: Lowercase 64-character hex SHA-256 digest of the verified JPEG derivative.
- `exp`: Decimal integer string of the expiration Unix timestamp in seconds.
- `nonce`: Exactly 32 lowercase hex characters (16 cryptographically random bytes).

### B. Disentangling Initial Dispatch Deadlines from In-Flight Processing Horizons
In the existing B2/B3 schema, `photo_jobs.expires_at = dueAt + 15m`. Conflating this with the media capability lifetime creates an operational conflict. We strictly separate two orthogonal deadlines:

```
┌──────────────────────────────────────────────────────────────────────────────────┐
│                             DEADLINE SEPARATION                                  │
├─────────────────────────────────────┬────────────────────────────────────────────┤
│ 1. Initial Claim Deadline           │ 2. In-Flight Processing Horizon            │
│ (photo_jobs.expires_at = dueAt + 15m)│ (photo_executions container processing)   │
├─────────────────────────────────────┼────────────────────────────────────────────┤
│ • Defined by B2 approval contract   │ • Commences upon successful claim          │
│ • Hard gate for STARTING dispatch   │ • Covers Meta asynchronous container fetch │
│ • Cannot be extended implicitly     │ • Governed by MEDIA_EGRESS_TTL_SECONDS     │
│ • Unclaimed job becomes expired     │ • Bounded by 20-read budget and lease CAS  │
└─────────────────────────────────────┴────────────────────────────────────────────┘
```

1. **Initial Claim Deadline:**
   - Evaluated exclusively during initial claim acquisition (`attempts = 0`, state transition from `queued`/`scheduled` to `claimed`).
   - If `now() > photo_jobs.expires_at` before initial claim, the job is refused claim and fails closed (`blocked`).
   - This preserves the immutable B2 approval authorization boundary without implicit extension.
2. **In-Flight Processing Horizon:**
   - Once a job is claimed before `photo_jobs.expires_at`, it enters `photo_executions` with state `claimed`, `creating`, or `processing`.
   - The capability token expiration `token.exp` is set to `now() + MEDIA_EGRESS_TTL_SECONDS` (default 900s, bounded 300s–3600s).
   - The capability retrieval route evaluates:
     1. `token.exp > now()` (Token is unexpired).
     2. `photo_jobs.id == payload.jobId` and `photo_jobs.completed_at IS NULL`.
     3. `photo_executions.state IN ('claimed', 'creating', 'processing')`.
     4. `photo_job_invalidations` contains zero rows for `payload.jobId`.
     5. `media_references` pins `payload.assetId` referencing `payload.jobId`.
   - **Crucial Rule:** The capability route does **not** reject requests simply because `now() > photo_jobs.expires_at`, provided the job was claimed before that deadline and remains active in `photo_executions`.

3. **Additive Schema Implications (Design for H031-B):**
   - In the current schema, `photo_executions.updated_at` and `photo_executions.next_at` manage execution timing.
   - To make the processing deadline explicit and auditable in D1 without overloading `photo_jobs.expires_at`, a future additive migration (e.g. `0015_photo_capability_lifecycle.sql`) may optionally add:
     ```sql
     ALTER TABLE photo_executions ADD COLUMN processing_expires_at INTEGER;
     ```
   - For H031-A, no migration is executed; existing D1 constraints (`completed_at IS NULL`, state machine, invalidation triggers) are fully sufficient.

### C. Behavior on Delays, Revocation, Cancellation, and Uncertain Outcomes
1. **Delayed Meta Crawler Retrieval:**
   - Because Meta fetches asynchronously, the capability URL remains valid throughout `MEDIA_EGRESS_TTL_SECONDS` regardless of whether the dispatcher's 30-second lease is currently active, idling, or between status polling steps.
2. **Immediate Invalidation on Cancellation & Revocation:**
   - If the owner cancels the job (`photo_executions.cancel_requested = 1` or `/cancel`), or if an Instagram account disconnect occurs:
     - `photo_job_invalidations` records the invalidation event.
     - `photo_execution_terminal` trigger sets `photo_jobs.completed_at = now()`.
     - The capability endpoint queries D1 and immediately returns **HTTP 410 Gone** without querying R2.
3. **Uncertain Provider Outcomes (`create_unknown`, `publish_unknown`):**
   - If a network drop occurs during container creation, the job transitions to `create_unknown`.
   - Because Meta may have received the request and spawned a container, the existing capability URL remains active until its natural `token.exp` so any in-flight crawler download can finish.
   - **No Replacement URL / Re-Minting:** Because Meta provides no container URL update API, the dispatcher cannot change or replace the URL of an existing container. Issuing a replacement capability URL to an in-flight container is impossible.
   - If the container creation definitively failed, or if the container transitions to `ERROR`, the dispatcher records `failed`.

---

## 5. Security Threat Model, Cryptographic Verification, and Abuse Accounting

| Threat Scenario | Attack Vector | Architecture Defense |
| :--- | :--- | :--- |
| **1. Public Egress / Proxy Abuse** | Attacker uses WebC Agent as an open image proxy or CDN to serve unauthorized content. | **Cryptographic Binding:** Delimited payload signed with HMAC-SHA256. Binds `org`, `job`, `asset`, and `hash`. Bounded TTL (15m default). Bounded abuse controls. |
| **2. Cross-Tenant Asset Scraping** | Attacker tampers with `asset_id` or `org_id` in URL to download another tenant's confidential media. | **Tamper-Proof HMAC & DB Cross-Check:** Any modified bit invalidates the signature. D1 validates that `asset_id` belongs to `organization_id` and is pinned by `job_id`. |
| **3. Post-Cancellation Snooping** | Owner revokes consent or cancels scheduled post, but crawler/attacker attempts to fetch URL. | **D1 Invalidation Gate:** Egress route queries `photo_job_invalidations` and `photo_jobs.completed_at`. Returns HTTP 410 Gone; R2 is never touched. |
| **4. Premature Media Deletion** | Clean-up job or user deletes media while Meta is still processing container. | **Media Reference Pin:** H026 reference-safe deletion blocks deletion while `media_references` has an active row for `reference_type='job'`. |
| **5. Egress Enumeration / Timing Attacks** | Attacker scans `/media/egress/` attempting to guess active URLs or infer MAC bytes. | **Native Web Crypto Verification:** Uses `crypto.subtle.verify("HMAC", ...)` executing in constant time in the runtime; 256 bits of entropy (HMAC + 128-bit random nonce). |
| **6. Secret Leakage in Logs** | Capability tokens captured in Cloudflare, proxy, or application access logs. | **Path & Query Redaction:** Ingress logging explicitly redacts capability tokens from URLs: logs record `/media/egress/[REDACTED]` and log only a truncated SHA-256 fingerprint of the token ID. |
| **7. Downstream Cache Poisoning** | Intermediate CDNs or proxies cache private media and serve it publicly. | **Strict No-Cache Headers:** Response headers include `Cache-Control: private, no-store, no-cache, must-revalidate, max-age=0` and `Pragma: no-cache`. |
| **8. Infrastructure Outages (D1/R2)** | Database or storage is degraded or unreachable during crawler fetch. | **Fail-Closed Availability:** If D1 fails, Worker returns HTTP 503 (never serve bytes without authorization). If R2 fails or byte hash mismatches, returns HTTP 503/500 and aborts stream. |

### A. Supported Web Crypto Verification Contract
1. **API Call:** Verification MUST use standard Web Crypto:
   ```ts
   const isValid = await crypto.subtle.verify(
     "HMAC",
     cryptoKey,
     signatureBytes,
     new TextEncoder().encode(canonicalData)
   );
   ```
2. **Removal of Unsupported APIs:** All references to non-existent `crypto.subtle.timingSafeEqual()` are eliminated. `crypto.subtle.verify()` natively provides constant-time comparison inside the Cloudflare Workers / V8 Web Crypto implementation.
3. **Key Whitelisting & Rotation:**
   - The token's `kid` must match an active key in `MEDIA_EGRESS_KEYS = { "egress-v1": keyV1, "egress-v2": keyV2 }`.
   - If `kid` is unknown, malformed, or inactive, the Worker rejects the request with HTTP 404 in constant time without invoking crypto operations.
4. **Token Size Ceiling:**
   - Raw URL token path length is checked before parsing. If length > 512 characters, return HTTP 404 immediately.
5. **Safe Telemetry & Redaction:**
   - Server logs never record the raw capability token or signature.
   - URLs are redacted: `/media/egress/[REDACTED]`.
   - Request telemetry logs only the 16-character hex fingerprint: `computeMediaHash(rawToken).slice(0, 16)`.

### B. Concurrency-Safe Request Accounting & Abuse Control
Meta crawlers frequently issue multiple concurrent requests (`HEAD` followed by parallel `GET` range requests across edge nodes). Naive database counters cause high latency and lock contention. We specify two concrete models:

```
┌──────────────────────────────────────────────────────────────────────────────────┐
│                         ABUSE CONTROL ARCHITECTURE                               │
├─────────────────────────────────────┬────────────────────────────────────────────┤
│ Model 1: Durable D1 Accounting      │ Model 2 (RECOMMENDED): Two-Tier Abuse Control│
├─────────────────────────────────────┼────────────────────────────────────────────┤
│ • Additive column in D1             │ • Tier 1: Cloudflare Edge Rate Limiting    │
│ • Atomic SQL UPDATE on every hit    │ • Tier 2: Durable Event Ledger for serving │
│ • Trade-off: High write latency,    │ • Trade-off: Bounded edge memory, absorbs  │
│   lock contention on parallel hits  │   bursts, zero D1 write churn on crawler   │
└─────────────────────────────────────┴────────────────────────────────────────────┘
```

#### Recommended Model: Two-Tier Bounded Abuse Control
1. **Tier 1 — Edge Burst & Concurrency Protection:**
   - Handled at Cloudflare edge ingress via Worker Native Rate Limiting binding (`env.MEDIA_EGRESS_LIMITER`) or in-memory sliding window keyed by `payload.jobId`.
   - Configured limit: **Maximum 10 requests per 60 seconds per capability token**.
   - Handles parallel `HEAD` and `GET` requests seamlessly without D1 write latency. Excess requests return HTTP 429 Too Many Requests (`Retry-After: 60`).
2. **Tier 2 — Durable Audit Ledger:**
   - On the first successful media delivery, Worker asynchronously records a `photo_dispatch_events` row:
     `phase='result', operation='egress', outcome='delivered'`.
3. **Tier 3 — Finite Token Lifetime:**
   - With `MEDIA_EGRESS_TTL_SECONDS = 900` (15 minutes) and unguessable 128-bit random nonces, the window of exposure is mathematically bounded even across Worker restarts.

#### Alternative Model: Durable D1 Accounting (If Explicitly Required by Owner)
- If strictly durable request counting across Worker restarts is required, an additive schema change is mandatory:
  ```sql
  -- Additive migration 0015_photo_capability_lifecycle.sql
  ALTER TABLE photo_executions ADD COLUMN egress_requests INTEGER NOT NULL DEFAULT 0;
  ```
- Handled via atomic SQL:
  ```sql
  UPDATE photo_executions 
  SET egress_requests = egress_requests + 1, updated_at = ? 
  WHERE organization_id = ? AND job_id = ? AND egress_requests < 10 
  RETURNING egress_requests;
  ```
- *Limitation:* Adds ~15–30ms D1 write coordination latency to every crawler request.

---

## 6. Positive Trusted JPEG Eligibility Gate & Validation Provenance

Meta requires standard compliant JPEG files encoded in the **sRGB color space**.

### Why Marker Parsing Alone is Insufficient
- SOF0/SOF2 marker inspection confirms dimensions and declared channel counts, but **does not verify JPEG entropy integrity** (Huffman tables, scan lines, or decompression bomb safety).
- Checking for the ASCII string `"sRGB"` in an APP2 ICC profile is vulnerable to spoofing, malformed profile headers, and unsupported non-matrix color spaces (e.g. CMYK profiles masquerading as sRGB).

### Positive Trusted Ingestion & Validation Pipeline
To ensure complete media trustworthiness, WebC Agent enforces a positive, bounded rasterization and color-management pipeline:

```
[Raw User Upload / Mobile Photo]
       │
       ▼
[Stage 1: Bounded Pixel Rasterization (Canvas 2D / Wasm Decoder)]
  • Fully decodes JPEG scanlines to uncompressed RGBA pixel buffer
  • Enforces memory ceiling: max 1440 × 1800 × 4 = 10.3 MB buffer
  • Enforces timeout: decoding must finish within 1000ms
  • Rejects corrupted Huffman tables, truncated scans, or invalid markers
       │
       ▼
[Stage 2: Full ICC Profile Interpretation & sRGB Normalization]
  • Parses ICC.1:2010 profile structure if present:
    - Inspects profile class ('mntr', 'prtr', 'spac')
    - Verifies color space signature ('RGB ')
    - Interprets matrix/TRC tags (rXYZ, gXYZ, bXYZ, rTRC, gTRC, bTRC)
  • Converts wide-gamut profiles (Display P3, Adobe RGB) to sRGB IEC 61966-2.1
  • Strips non-standard color tables; rejects CMYK and DeviceLink profiles
       │
       ▼
[Stage 3: Canonical Derivative Encoding & Metadata Stripping]
  • Re-encodes sRGB pixel buffer to clean baseline JPEG (quality 0.92)
  • Bounds dimensions: Width 320–1440 px, Height 160–1800 px, Aspect 0.80 to 1.91
  • Strips all APP1 (EXIF/GPS) and custom APP markers
  • Guarantees exactly 3 color components (YCbCr / standard sRGB JFIF)
       │
       ▼
[Stage 4: Immutable Derivative Integrity & Provenance Recording]
  • Computes SHA-256 over entire re-encoded byte sequence
  • Stores immutable derivative in private R2: org/asset-id/file.jpg
  • D1 records validation provenance:
    sha256_hash, byte_size, width, height, aspect_ratio, color_space='sRGB'
       │
       ▼
[Pre-Egress Verification Gate (apps/mcp-server)]
  • Reads bytes from private R2
  • Verifies complete-byte SHA-256 matches media_assets.sha256_hash
    BEFORE any successful media response exposes bytes to Meta
```

### Pre-Exposure Complete-Byte Hash Verification
At the `/media/egress/:token` endpoint:
- The Worker streams the object from R2 via `env.MEDIA_BUCKET.get(key)`.
- The storage adapter's `readVerified()` contract verifies that the SHA-256 checksum stored in R2 metadata and computed on the stream matches `payload.assetSha256`.
- **Pre-Exposure Invariant:** If R2 object metadata, size, or stream checksum fails to match the expected hash, the Worker **aborts immediately** and emits HTTP 500 / TCP reset; zero unverified bytes are exposed to the crawler.

### Hardcoded Safeguard
`publishEligible: false` remains strictly hardcoded across all manifests, previews, and database records until this complete positive decoding and ICC verification pipeline is implemented and independently accepted in H031-B.

---

## 7. Cloudflare Cost & Resource Implications

Accurate accounting of Cloudflare resource usage across publishing operations:

| Resource Dimension | Usage per Published Photo | Cost & Allowance Impact | Operational Boundary |
| :--- | :--- | :--- | :--- |
| **R2 Egress Bandwidth** | ~1 to 2 MB (1–3 crawler fetches) | **Free** ($0.00). Cloudflare does not charge egress bandwidth between R2 and Workers in the same account. | Bounded by 2 MB file ceiling. |
| **Worker Invocations & CPU** | 5 to 15 Worker requests (OAuth, approvals, job step, 2–4 container polls, 1–3 crawler fetches) | Consumes standard Worker requests (included in 10M requests/month on Workers Paid, or 100K/day on Free). CPU wall time applies during streaming. | Bounded by 10s streaming deadline; no in-memory file buffering. |
| **R2 Class B Operations** | 1–3 `R2Bucket.get()` / `head()` calls per publication | Incurs Class B operations ($0.36 per 1,000,000 operations). Cloudflare includes 10M Class B operations/month free. | Bounded by abuse control ceiling per capability token. |
| **D1 Database Operations** | ~10–25 read rows and 5–8 write rows per job lifecycle | Incurs D1 read/write units (Cloudflare includes 5M read rows and 100K write rows/day free; Paid includes 25B reads/month). | Protected by 10 jobs/day rolling quota and transaction batching. |
| **Media Processing Compute** | SHA-256 hash calculation, bounded pixel rasterization, and ICC color conversion | Consumes 15–35ms of Worker CPU execution time per upload. | Bounded by 8.4 MP source decompression limit and 2 MB upload ceiling. |

---

## 8. Operational Controls & Emergency Kill-Switches

To ensure complete control over live effects and external network access, two independent operational switches are established:

```
┌────────────────────────────────────────────────────────────────────────┐
│                   INDEPENDENT OPERATIONAL CONTROLS                     │
├──────────────────────────────────┬─────────────────────────────────────┤
│ Environment Variable             │ Scope & Default Value               │
├──────────────────────────────────┼─────────────────────────────────────┤
│ INSTAGRAM_MEDIA_EGRESS_ENABLED   │ "false" (Default: Disabled)         │
│                                  │ Controls Worker /media/egress route │
├──────────────────────────────────┼─────────────────────────────────────┤
│ INSTAGRAM_PUBLISHING_ENABLED     │ "false" (Default: Disabled)         │
│                                  │ Controls Meta Graph API mutations   │
└──────────────────────────────────┴─────────────────────────────────────┘
```

### Hierarchy of Authorization
Operational switches function as **negative fail-closed gates**, never positive overrides:
```
Authorized Dispatch = (Job Authorization Proof) 
                    AND (Explicit Owner Approval Consent) 
                    AND (INSTAGRAM_PUBLISHING_ENABLED === "true") 
                    AND (INSTAGRAM_MEDIA_EGRESS_ENABLED === "true")
```
- Enabling either switch **never overrides** job-level authorization (`dispatchProof()`, active owner role, unexpired approval digest, or valid grant).
- If `INSTAGRAM_MEDIA_EGRESS_ENABLED === "false"`, the `/media/egress/:token` route immediately returns HTTP 503 Service Unavailable without checking D1 or R2.
- If `INSTAGRAM_PUBLISHING_ENABLED === "false"`, the dispatcher immediately blocks any outbound call to Meta Graph API (`createPhoto`, `publish`).

### Emergency Shutdown, Revocation & Recovery
1. **Emergency Egress Shutdown:** Setting `INSTAGRAM_MEDIA_EGRESS_ENABLED = "false"` instantly disables external media downloading globally across all active tokens without modifying database state.
2. **Emergency Publishing Shutdown:** Setting `INSTAGRAM_PUBLISHING_ENABLED = "false"` halts all container creation and publishing calls.
3. **Revocation & Cancellation:** Owner cancellation or Instagram disconnect marks `photo_job_invalidations` and sets `photo_jobs.completed_at`. The capability route immediately returns HTTP 410 Gone, regardless of operational switch states.
4. **Recovery:** When an operational switch is restored to `"true"`, active jobs that were not canceled can resume polling or execution within their remaining read budget and schedule horizons. Uncertain jobs (`create_unknown`, `publish_unknown`) remain held for operator review.

---

## 9. Minimal Implementation Scope for H031-B

When authorized for implementation in H031-B, work is strictly contained within five modules, with zero required database migrations:

```
apps/mcp-server/src/
├── media-routes.ts            # Implement GET /media/egress/:token handler with kid, Web Crypto verify(), log redaction
├── photo-dispatcher.ts        # Generate delimited capability token with configurable TTL; distinguish claim deadline
├── staging-ingress.ts         # Edge rate-limiting and crawler bypass rules on /media/egress route
└── api.ts                     # Mount egress route outside Clerk session auth with kill-switch check

packages/integrations/src/
└── instagram-photo.ts         # Validate https://.../media/egress/... format in adapter
```

---

## 10. Revised H031-B Implementation Acceptance Checklist

- [ ] **Initial Claim vs In-Flight Separation:** The 15-minute claim deadline (`photo_jobs.expires_at = dueAt + 15m`) is enforced only for initial claim. Once claimed and in-flight, retrieval is governed by `MEDIA_EGRESS_TTL_SECONDS` (default 900s, bounded 300s–3600s) and active execution state.
- [ ] **No In-Flight Container URL Mutation:** The system does not attempt to mutate or update the `image_url` on an existing Meta container; container errors transition to `failed`.
- [ ] **Web Crypto HMAC Verification:** Token signature verification uses native `crypto.subtle.verify("HMAC", ...)` matching the whitelisted `kid`. All references to `timingSafeEqual()` are eliminated.
- [ ] **Deterministic Signed-Byte Encoding:** Tokens use canonical delimited format (`v1:kid:org:job:asset:hash:exp:nonce`), strictly bounded to <= 512 bytes.
- [ ] **Key Rotation via `kid`:** Zero-downtime rotation verified using `MEDIA_EGRESS_SECRET_CURRENT` and `MEDIA_EGRESS_SECRET_PREVIOUS`.
- [ ] **Positive Bounded JPEG & sRGB Validation:** Positive rasterization pipeline verifies complete pixel decode, 3-component YCbCr, APP2 ICC profile sRGB conformance, and rejects CMYK/P3 profiles.
- [ ] **Pre-Exposure Complete-Byte Hash Verification:** Egress endpoint confirms complete stream SHA-256 matches expected hash before completing successful response.
- [ ] **Concurrency-Safe Abuse Control:** Edge rate-limiting enforces maximum 10 requests per minute per token; excess requests return HTTP 429 Too Many Requests (`Retry-After: 60`).
- [ ] **Instant Revocation:** Cancellation or account disconnect returns HTTP 410 Gone without querying R2.
- [ ] **Strict No-Cache & Security Headers:** Responses strictly return `Content-Type: image/jpeg`, `Cache-Control: private, no-store, no-cache, must-revalidate, max-age=0`, `Pragma: no-cache`, `X-Content-Type-Options: nosniff`.
- [ ] **Telemetry Log Redaction:** Capability tokens are completely redacted from server logs, console logs, and error responses (`/media/egress/[REDACTED]`), logging only the 16-hex fingerprint.
- [ ] **Independent Operational Switches:** `INSTAGRAM_MEDIA_EGRESS_ENABLED` and `INSTAGRAM_PUBLISHING_ENABLED` default to `"false"`. Disabling egress returns HTTP 503; neither switch can override job-level authorization.
- [ ] **Hardcoded Safeguard:** `publishEligible: false` remains strictly hardcoded across all manifests until H031-B verification passes.

---

## 11. Addendum: Implementation Contract Corrections (H031-A-R2)

### Contract Clarifications
1. **Claim Deadline vs. Processing Horizon:** Disentangled `photo_jobs.expires_at` (claim deadline) from `token.exp` (in-flight processing horizon). Clarified that Meta provides no API to update container URLs.
2. **Positive Rasterization & Color Decoding:** Replaced marker inspection with full bounded pixel decoding, ICC structure parsing, sRGB conversion, and pre-exposure complete-byte hash verification.
3. **Abuse Control Model:** Replaced naive global request counting with a two-tier edge rate-limiting and audit ledger model, documenting schema implications for durable counters if desired.
4. **Web Crypto Contract:** Adopted native `crypto.subtle.verify("HMAC", ...)`, eliminated unsupported `timingSafeEqual()`, established deterministic delimited byte serialization, whitelisted `kid`, and bounded token size to 512 bytes.

---

*Report prepared autonomously by Architecture Reviewer under engineering playbook standards.*  
*Baseline preserved: HEAD `28b3c42`, owner `.gitignore` intact, local `.vscode/settings.json` intact.*
