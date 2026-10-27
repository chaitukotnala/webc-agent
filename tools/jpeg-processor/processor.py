"""Local isolated-process candidate implementation. Never issues trusted attestations.

Run only on synthetic fixtures until deployment isolation and provenance are accepted.
Pillow 12.3.0; native codec versions are recorded in test evidence.
"""
import hashlib
import io
import json
import sys
import warnings
from pathlib import Path
from PIL import Image, ImageCms, ImageFile, ImageOps, features

LIMIT = 2_000_000
PIXELS = 8_388_608
Image.MAX_IMAGE_PIXELS = PIXELS
ImageFile.LOAD_TRUNCATED_IMAGES = False
warnings.simplefilter('error', Image.DecompressionBombWarning)
POLICY = 'jpeg-srgb-normalize-v1'
VERSION = 'pillow-12.3.0-poc-1'

def digest(data):
    return hashlib.sha256(data).hexdigest()

def envelope(data, private=False):
    """Bound complete marker walk, including scans; no trailing payload accepted."""
    if not 32 <= len(data) <= LIMIT or data[:2] != b'\xff\xd8':
        raise ValueError('invalid_jpeg')
    at, scans, frames, count, metadata = 2, 0, 0, 0, 0
    while at < len(data):
        if data[at] != 255:
            raise ValueError('segment_boundary')
        while at < len(data) and data[at] == 255:
            at += 1
        if at >= len(data):
            raise ValueError('truncated_marker')
        marker = data[at]; at += 1
        if marker == 217:
            if at != len(data) or not scans or frames != 1:
                raise ValueError('terminal_or_frame')
            return
        count += 1
        if count > 4096 or at + 2 > len(data):
            raise ValueError('segment_limit')
        size = int.from_bytes(data[at:at+2], 'big')
        if size < 2 or at + size > len(data):
            raise ValueError('segment_length')
        if marker in (192, 194):
            frames += 1
            if frames != 1 or size < 8 or data[at+2] != 8 or data[at+7] not in (1, 3):
                raise ValueError('unsupported_frame')
            h = int.from_bytes(data[at+3:at+5], 'big'); w = int.from_bytes(data[at+5:at+7], 'big')
            if size != 8 + 3 * data[at+7] or min(w,h) < 1 or max(w,h) > 4096 or w*h > PIXELS:
                raise ValueError('dimensions')
        elif marker not in (196, 219, 221, 218) and not (224 <= marker <= 239 or marker == 254):
            raise ValueError('unsupported_marker')
        if 224 <= marker <= 239 or marker == 254:
            metadata += size
            if metadata > 131072:
                raise ValueError('metadata_limit')
            if private and not (marker == 224 and size == 16 and data[at+2:at+7] == b'JFIF\0' and data[at+14:at+16] == b'\0\0'):
                raise ValueError('private_metadata')
        at += size
        if marker == 218:
            scans += 1
            if scans > 64 or frames != 1:
                raise ValueError('scan_limit')
            while at + 1 < len(data):
                if data[at] == 255:
                    nxt = data[at+1]
                    if nxt == 0 or 208 <= nxt <= 215:
                        at += 2; continue
                    if nxt != 255:
                        break
                at += 1
    raise ValueError('missing_eoi')

def verify_output(data, expected_hash, width, height):
    if digest(data) != expected_hash:
        raise ValueError('hash_mismatch')
    envelope(data, private=True)
    with Image.open(io.BytesIO(data), formats=['JPEG']) as image:
        image.load()  # Full entropy decode, not only Image.verify/header parsing.
        if image.size != (width, height) or image.mode != 'RGB' or image.getexif() or image.info.get('icc_profile'):
            raise ValueError('output_contract')
        if not (320 <= width <= 1440 and 160 <= height <= 1800 and .8 <= width/height <= 1.91):
            raise ValueError('output_dimensions')
    return {'decoded': True, 'privacy': True, 'hashMatches': True, 'width': width, 'height': height}

def normalize(data):
    if Image.__version__ != '12.3.0' or features.version('libjpeg_turbo') != '3.1.4.1' or features.version('littlecms2') != '2.19':
        raise ValueError('unaccepted_runtime_version')
    envelope(data)
    with Image.open(io.BytesIO(data), formats=['JPEG']) as opened:
        if opened.mode not in ('RGB', 'L'):
            raise ValueError('unsupported_color')
        opened.load()
        exif = opened.getexif()
        orientation = exif.get(274, 1)
        if orientation not in range(1, 9):
            raise ValueError('unsupported_orientation')
        icc = opened.info.get('icc_profile')
        if not icc or len(icc) > 65536:
            # Untagged legacy bytes have lost provenance; never manufacture sRGB proof.
            raise ValueError('color_profile_required')
        source_profile = ImageCms.ImageCmsProfile(io.BytesIO(icc))
        oriented = ImageOps.exif_transpose(opened)
        converted = ImageCms.profileToProfile(oriented, source_profile, ImageCms.createProfile('sRGB'), outputMode='RGB')
        if converted.width < 320 or converted.height < 160:
            raise ValueError('source_too_small')
        converted.thumbnail((1440,1800), Image.Resampling.LANCZOS)
        if .8 <= converted.width/converted.height <= 1.91:
            canvas = Image.new('RGB', converted.size, 'white'); canvas.paste(converted)
        else:
            canvas = Image.new('RGB', (1080,1350), 'white')
            converted.thumbnail(canvas.size, Image.Resampling.LANCZOS)
            canvas.paste(converted, ((1080-converted.width)//2,(1350-converted.height)//2))
        if canvas.width < 320 or canvas.height < 160:
            raise ValueError('output_too_small')
        for quality in (90,80,70,60,50):
            out = io.BytesIO()
            canvas.save(out, format='JPEG', quality=quality, subsampling=2, progressive=False, optimize=False)
            output = out.getvalue()
            if len(output) <= LIMIT:
                break
        else:
            raise ValueError('output_byte_limit')
        verify_output(output, digest(output), *canvas.size)
        return output, {'policy': POLICY, 'providerVersion': VERSION, 'sourceHash': digest(data), 'outputHash': digest(output),
                        'width': canvas.width, 'height': canvas.height, 'bytes': len(output),
                        'orientationApplied': orientation, 'outputColorSpace': 'sRGB',
                        'assurance': 'unaccepted', 'publishEligible': False}

if __name__ == '__main__':
    try:
        if len(sys.argv) == 4 and sys.argv[1] == 'normalize':
            with open(sys.argv[2], 'rb') as src:
                data = src.read(LIMIT+1)
            output, receipt = normalize(data)
            Path(sys.argv[3]).write_bytes(output)
            print(json.dumps(receipt))
        elif len(sys.argv) == 6 and sys.argv[1] == 'verify':
            with open(sys.argv[2], 'rb') as src:
                data = src.read(LIMIT+1)
            print(json.dumps(verify_output(data, sys.argv[3], int(sys.argv[4]), int(sys.argv[5]))))
        else:
            raise ValueError('invalid_arguments')
    except Exception:
        # No source metadata, paths, parser diagnostics or request bytes in errors.
        print('{"error":"jpeg_processing_rejected"}', file=sys.stderr)
        sys.exit(1)
