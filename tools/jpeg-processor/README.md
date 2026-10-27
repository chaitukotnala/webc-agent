# Local JPEG processor candidate

This prototype accepts genuine ICC-tagged baseline/progressive JPEGs, applies EXIF orientation, converts supported profiles to sRGB, fits/pads into derivative bounds, encodes fresh metadata-free JPEG and decodes the output again. Unknown/untagged colour, unsupported modes, invalid segments, truncation, excessive pixels/metadata/bytes and appended payloads fail closed. Original source bytes must be supplied before the application's legacy stripping step. No live upload route invokes this code.

Use the approved local Python environment containing Pillow 12.3.0, libjpeg-turbo 3.1.4.1 and LittleCMS 2.19. No package installation was performed. `processor.py` checks those processing versions. Requirements alone are not a production supply-chain lock; Linux wheel hashes, base-image digest, SBOM/CVE review and native license notices remain release gates.

```powershell
python tools/jpeg-processor/test_processor.py
node tools/jpeg-processor/browser-verify.mjs
python tools/jpeg-processor/processor.py normalize INPUT.jpg OUTPUT.jpg
python tools/jpeg-processor/processor.py verify OUTPUT.jpg SHA256 WIDTH HEIGHT
```

Run tests from the repository root. The generator creates original synthetic quadrant fixtures under `tests/fixtures/jpeg/`; no customer data or third-party image is included. Generated ICC header timestamps are fixed for repeatability. Fresh-process decode uses a ten-second subprocess timeout. Browser decoding blocks all network requests. Output reports deliberately retain `assurance:unaccepted` and `publishEligible:false`.

Local Windows processes are NOT an accepted security sandbox and the test timeout does not establish native memory/CPU confinement. Do not process customer input here or connect this prototype to staging. Production needs the isolated runtime controls and broker described in `docs/M3_TRUSTED_IMAGE_PROCESSOR_ARCHITECTURE.md`. Never restore metadata-less historical originals by guessing colour/orientation. No Docker build, image pull, service creation or billing activation is included.

License references: Pillow 12.3.0 is MIT-CMU/HPND-family licensed; retain its LICENSE and bundled dependency notices. libjpeg-turbo has multiple component licenses (IJG, BSD-style and zlib); LittleCMS uses MIT. These permit the proposed evaluation subject to notices; a complete platform artifact/license inventory remains required before distribution. Sources: https://github.com/python-pillow/Pillow/blob/12.3.0/LICENSE ; https://github.com/libjpeg-turbo/libjpeg-turbo/blob/main/LICENSE.md ; https://github.com/mm2/Little-CMS/blob/master/LICENSE .
