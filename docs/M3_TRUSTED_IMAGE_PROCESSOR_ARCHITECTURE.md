# M3 trusted JPEG processor architecture

Checkpoint M3-FINAL-FIVE, 27 October 2026. Implementation scope: owner-requested local proof of concept and inactive integration. No runtime trust acceptance or deployment approval.

Select an isolated process/container using pinned Pillow, libjpeg-turbo and LittleCMS for genuine decoding, EXIF transpose, ICC-to-sRGB conversion and fresh encoding. Independently re-open/decode final output in a fresh process and additionally exercise Chromium decoding. Raw source must enter this boundary BEFORE metadata stripping: previously stripped ICC/orientation cannot be reconstructed. Output is a NEW asset requiring fresh owner approval; never substitute bytes under an approved asset/hash. Existing uploads/objects remain untouched.

The Worker-facing adapter sends bounded JPEG bytes to a fixed private service binding, validates exact input/output hashes, dimensions, metadata envelope, policy and implementation version, and returns an ineligible candidate. No request or provider assertion can promote runtime trust. acceptedMediaProviders stays empty and trustedJpegVerifier stays null. No automatic fallback to local decoding or public HTTP is permitted.

Alternative Images binding is operationally simpler, but transformation success alone does not prove the full colour/privacy contract. A hybrid still needs independent verification and introduces a second dependency. Existing Free Worker request CPU/memory must not be assumed sufficient for native decoding. The local process is a prototype, NOT a production sandbox.

Before production: pin deployment image digest and platform wheels with hashes; vulnerability/license review; read-only non-root container, denied networking, no D1/R2/provider secrets, bounded stdin/stdout, 256 MiB memory candidate limit, one decode at a time, process/PID limits and hard wall/CPU termination. Benchmark memory/CPU under adversarial corpus before accepting those limits. Broker authorizes tenant/upload intent and checks live membership after processing, persists candidate and exact immutable evidence, then obtains fresh approval. This orchestration remains disabled pending infrastructure acceptance.

## Implemented contract and evidence

`tools/jpeg-processor/processor.py` uses the existing local Pillow 12.3.0, libjpeg-turbo 3.1.4.1 and LittleCMS 2.19; normalization rejects different runtime versions. No dependency was added to the Worker or installed. It accepts only tagged RGB/grayscale JPEGs with supported ICC conversion, applies EXIF 1–8 orientation, resizes/pads safely, strips metadata by creating a fresh RGB canvas, encodes within 2 MB and fully decodes the result. It rejects untagged colour rather than guessing. A custom valid linear-RGB ICC fixture proves actual pixel conversion, not merely profile removal. Source dimensions/pixels, frame/scan/segment/metadata limits are checked before native decoding. Output metadata envelope and SHA-256 are checked again.

Limits: 2 MB input/output; at most 4096 px each axis and 8,388,608 source pixels; 4096 segments/64 scans/128 KiB metadata/64 KiB ICC; output width 320–1440, height 160–1800, ratio .80–1.91. Unusual aspect ratios use white portrait padding. Real decoder/resource containment needs production fuzzing and deployment benchmarks; local limits are not a sandbox proof.

11 processor tests pass, including baseline/progressive decoding, actual ICC conversion, orientation pixel positions, fresh-process final decode, metadata removal, dimension/byte/segment limits, unsupported colour/CMYK, bad profile, truncation, appended data and hash rejection. Five stripped images preserve every decoded pixel of the originals. Six outputs independently decode in Chromium 156.0.8078.4 with zero network requests. The separate Worker adapter remains an ineligible candidate contract; its tests reject hash/policy/version mismatch, metadata, redirects and oversize, and protect the input from concurrent caller mutation.

New-asset upload/evidence orchestration, private service deployment, process containment, production artifact pinning and independent acceptance are **not implemented/accepted as a live trusted path**. No known partial implementation is labelled complete. Those are the exact infrastructure/integration gates remaining before trusted JPEG GO.

## Options, costs and provenance

| Option | Compatibility and cost | Decision |
|---|---|---|
| Decode in existing Free Worker | Official HTTP budget 10 ms, shared 128 MB isolate; native Pillow cannot run there | Reject for this design |
| Cloudflare Images only | Private binding transforms are available; Free includes 5,000 unique transforms/month; Paid overage $0.50/1,000 beyond that | Candidate only; missing full independently verified colour/privacy contract |
| Isolated process/container | Native decoder/colour support; explicit process limits and audit needed; operational overhead | Selected for local PoC and proposed runtime |
| Images plus isolated verifier | Adds a second transform/provider and more operational state | Defer until it demonstrably simplifies the accepted pipeline |

Cloudflare Containers pricing consulted 27 October 2026: Workers Paid base $5/month; included 25 GiB-hours memory, 375 vCPU-minutes, 200 GB-hours disk. Beyond allowances: $0.0000025/GiB-second memory, $0.000020/vCPU-second CPU, $0.00000007/GB-second disk, plus network/Worker/Durable Object charges as applicable. Total cost cannot be responsibly estimated without chosen instance, active/idle time, input volume and measured CPU; these are rates, not a purchase or fixed monthly quote. No paid resources were provisioned. The current Free account's future eligibility/limits require owner verification.

Pillow MIT-CMU/HPND-family terms, libjpeg-turbo component notices (IJG/BSD-style/zlib) and LittleCMS MIT must accompany distribution. Reviewed source-license references are in tools/jpeg-processor/README.md. Requirements pins Python package version; native versions are checked, but Linux wheel hashes, image digest, SBOM/CVE review and redistribution inventory remain blockers. Fixtures are original locally generated graphics with fixed ICC header timestamps; hashes and runtime versions are in work/m3-final-five/.

Official sources consulted: https://developers.cloudflare.com/workers/platform/limits/ ; https://developers.cloudflare.com/images/pricing/ ; https://developers.cloudflare.com/containers/platform/pricing/ ; https://pillow.readthedocs.io/en/stable/reference/ImageCms.html ; https://pillow.readthedocs.io/en/stable/reference/ImageOps.html .
