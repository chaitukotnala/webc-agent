# Local JPEG processor candidate

This prototype accepts genuine ICC-tagged baseline/progressive JPEGs, applies EXIF orientation, converts supported profiles to sRGB, fits/pads into derivative bounds, encodes fresh metadata-free JPEG and decodes the output again. Unknown/untagged colour, unsupported modes, invalid segments, truncation, excessive pixels/metadata/bytes and appended payloads fail closed. Original source bytes must be supplied before the application's legacy stripping step. No live upload route invokes this code.

F6 uses repository-local CPython 3.12.14, Pillow 13.0.0, libjpeg-turbo 3.2.0 and LittleCMS 2.19. The Windows wheel hash is pinned in requirements.windows.lock; the Linux wheel hash and base image digest are recorded in requirements.lock and build-inputs.json. The global/bundled Python installation was not modified. Runtime checks fail closed on version drift. Container execution and a complete platform SBOM/CVE review remain release gates.

```powershell
python tools/jpeg-processor/test_processor.py
node tools/jpeg-processor/browser-verify.mjs
python tools/jpeg-processor/processor.py normalize INPUT.jpg OUTPUT.jpg
python tools/jpeg-processor/processor.py verify OUTPUT.jpg SHA256 WIDTH HEIGHT
```

Run tests from the repository root. The generator creates original synthetic quadrant fixtures under `tests/fixtures/jpeg/`; no customer data or third-party image is included. Generated ICC header timestamps are fixed for repeatability. Fresh-process decode uses a ten-second subprocess timeout. Browser decoding blocks all network requests. Output reports deliberately retain `assurance:unaccepted` and `publishEligible:false`.

Local Windows processes are NOT an accepted security sandbox and the test timeout does not establish native memory/CPU confinement. Do not process customer input here or connect this prototype to staging. Production needs the isolated runtime controls and broker described in `docs/M3_TRUSTED_IMAGE_PROCESSOR_ARCHITECTURE.md`. Never restore metadata-less historical originals by guessing colour/orientation. No Docker build, image pull, service creation or billing activation is included.

License references: Pillow is MIT-CMU/HPND-family licensed; retain its LICENSE and bundled dependency notices. libjpeg-turbo has multiple component licenses (IJG, BSD-style and zlib); LittleCMS uses MIT. Complete platform artifact/license inventory remains required before distribution. Sources: https://github.com/python-pillow/Pillow/blob/13.0.0/LICENSE ; https://github.com/libjpeg-turbo/libjpeg-turbo/blob/main/LICENSE.md ; https://github.com/mm2/Little-CMS/blob/master/LICENSE .

## F6 local service

Set JPEG_PYTHON to the reviewed local runtime executable, then run `node --experimental-strip-types --test tools/jpeg-processor/integration.test.ts`. The harness creates random ephemeral credentials and a private nonce database, starts the loopback-only service, processes synthetic images into Miniflare R2/D1 and destroys its temporary credentials. Never supply customer images. Run `test_service.py` and `test_processor.py` with that same Python executable.

The service requires PROCESSOR_KEY_FILE (32 binary bytes), PROCESSOR_ENV=local, PROCESSOR_NONCE_DB (persistent SQLite file), and optionally PORT. No public health endpoint exists; `python -B health.py` is an offline probe. Neither the key nor raw payload is logged. A different environment fails startup. A successful signature is insufficient for publication; all results remain unaccepted.

## Container preparation (not executed here)

Prepare a dedicated build context containing Dockerfile, processor.py, service.py, worker.py, health.py, requirements.lock and wheelhouse containing exactly the Linux wheel named in build-inputs.json. Verify its SHA-256 before copying. Build with `docker build --platform linux/amd64 --network=none -t webc-jpeg-f6-local CONTEXT`. The base image must already be available for an entirely offline build. No floating base tag or online pip resolution is used.

Smoke the offline health probe with `docker run --rm --network=none --read-only --tmpfs /tmp:rw,noexec,nosuid,size=64m --memory=512m --cpus=1 --pids-limit=32 --cap-drop=ALL --security-opt=no-new-privileges --entrypoint python webc-jpeg-f6-local -B health.py`. Use the same controls for synthetic corpus/service tests inside the container, with read-only fixture/key mounts and a dedicated writable nonce volume. The service listens only on container loopback. Do not publish a host port or expose it to the internet. Future cloud transport, TLS/IAM, durable shared replay storage and native syscall containment need independent review. Pinning inputs alone does not prove bit-for-bit reproducibility or isolation.

## F7 broker and decoder preparation

See ../../docs/M3_F7_SECURE_PROCESSOR_INFRASTRUCTURE_REPORT.md for the verification ledger and gates. F7 remains incomplete against container/cloud acceptance. No application route activates these capabilities.

The F6 Docker build context must now also include runtime.py. For the decoder-only image, use a separate context containing Dockerfile.decoder, processor.py, runtime.py, worker.py, decoder.py, health.py, requirements.lock and the previously hash-verified Linux wheelhouse. The image excludes service.py and receives no signing key, nonce database, bearer token, storage credentials, bind mount or Docker socket.

After approval of a local Linux runtime and review of the existing pinned inputs, build offline with Dockerfile.decoder and record the resulting image digest. Supply only an already-available image@sha256 digest to container_probe.py. The runner uses confirmed create, attached start, no network, read-only root, UID/GID 65532, no capabilities, no-new-privileges, bounded tmpfs, memory/swap/CPU/PID/file-descriptor limits, bounded byte output and a wall deadline. It removes the daemon-owned container and checks absence. Failed/uncertain creation or cleanup is not evidence of quiescence.

Local synthetic verification commands from the repository root:

```powershell
$env:JPEG_PYTHON=(Resolve-Path 'work/m3-f6/runtime/Scripts/python.exe').Path
& $env:JPEG_PYTHON -B -m unittest discover -s tools/jpeg-processor -p 'test_*.py'
node --experimental-strip-types --test tools/jpeg-processor/broker-integration.test.ts
node --experimental-strip-types --test tools/jpeg-processor/broker-transport.test.ts tools/jpeg-processor/f7-adversarial.test.ts
# Requires a reviewed Linux image already present; NOT executed on this Windows host:
# python tools/jpeg-processor/container_probe.py IMAGE@sha256:DIGEST
```

The byte protocol is a four-byte network-order receipt length, bounded JSON receipt, then bounded JPEG bytes. decoder.py checks the pinned runtime, runs normalization and fresh-process verification, and reports only sanitized failures. The Windows test bridge intentionally has no inherited processor credentials, but it is not a security sandbox. Cloud Run hosting must not assume Docker CLI flags are available; IAM-protected broker hosting and a separately accepted decoder sandbox remain deployment gates.


## F9E offline artifact and isolation continuation

`prepare_artifact.py` verifies the cached Linux wheel hash and creates a new, exclusive decoder-only build context plus source/license hashes. It does not build or fetch. See `docs/M3_F9E_CANARY_AND_ISOLATION_REPORT.md` for exact commands and the BLOCKED ledger. The runner accepts a full local `sha256:` image configuration ID or repository manifest digest; tags remain forbidden and pulling remains disabled. Preserve both IDs separately in acceptance records. `artifact_inventory.py` collects exact package versions and wheel-license hashes inside the confined artifact; it explicitly does not claim a complete SBOM. Base OS and bundled-library licenses, full SPDX/CycloneDX inventory and independent review remain gates.


## F9F executed Linux evidence

The pinned decoder-only image has now been built and exercised locally on Docker Desktop Linux/amd64. See `docs/M3_F9F_LINUX_AND_RECOVERY_ACCEPTANCE_REPORT.md` for the immutable OCI identities, exact evidence hashes and review gates. `linux_acceptance.py IMMUTABLE_IMAGE NEW_EVIDENCE_JSON` runs the existing F7/F9E suite, real positive/adversarial JPEG corpus, acknowledged child timeout, explicit parent/child cancellation and mount/syscall checks without pulls or mounts. `collect_artifact_licenses.py IMMUTABLE_IMAGE NEW_JSON` collects installed notices under the same profile. New output paths are exclusive.

Local confinement evidence does not supply a Cloud Run decoder adapter or prove raw/output R2 writer quiescence. Gateway accepted-decoder remains absent and all processing defaults stay disabled. Independent F8/license/cloud acceptance is still required; raw quota remains held without durable all-writer proof.
