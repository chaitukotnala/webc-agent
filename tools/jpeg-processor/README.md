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
