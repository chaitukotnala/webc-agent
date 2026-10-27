"""Genuine binary fixtures generated locally; no real customer data or copied images."""
import io
import json
import subprocess
import sys
import unittest
from pathlib import Path
from PIL import Image, ImageCms, ImageDraw, features
from processor import normalize, verify_output, digest, envelope, VERSION

ROOT = Path(__file__).resolve().parents[2]
FIXTURES = ROOT / 'tests' / 'fixtures' / 'jpeg'
WORK = ROOT / 'work' / 'm3-final-five'
FIXTURES.mkdir(parents=True, exist_ok=True)
WORK.mkdir(parents=True, exist_ok=True)

def srgb_profile():
    data=bytearray(ImageCms.ImageCmsProfile(ImageCms.createProfile('sRGB')).tobytes())
    data[24:36]=b''.join(n.to_bytes(2,'big') for n in (2026,1,1,0,0,0))
    data[84:100]=b'\0'*16
    return bytes(data)

def encoded(progressive=False, orientation=1, profile=None):
    image = Image.new('RGB', (640,480), '#808080')
    d=ImageDraw.Draw(image);d.rectangle((0,0,160,120),fill='red');d.rectangle((480,360,639,479),fill='blue')
    exif=Image.Exif();exif[274]=orientation;exif[315]='SYNTHETIC-ARTIST';exif[34853]={1:'N',2:(1.0,2.0,3.0)}
    out=io.BytesIO();image.save(out,'JPEG',quality=92,progressive=progressive,exif=exif,
                             icc_profile=profile or srgb_profile())
    return out.getvalue()

def linear_profile():
    profile=bytearray(srgb_profile())
    for n in range(int.from_bytes(profile[128:132],'big')):
        at=132+n*12
        if profile[at:at+4] in (b'rTRC',b'gTRC',b'bTRC'):
            start=int.from_bytes(profile[at+4:at+8],'big')
            if profile[start:start+4] != b'para': raise AssertionError('Unexpected generated ICC TRC')
            profile[start+8:start+10]=b'\0\0'  # parametric curve type 0: gamma only
            profile[start+12:start+16]=(65536).to_bytes(4,'big')  # gamma 1.0
    return bytes(profile)

BASE=encoded();PROGRESSIVE=encoded(True);ORIENTED=encoded(orientation=6);LINEAR=encoded(profile=linear_profile())
for name,data in [('baseline.jpg',BASE),('progressive.jpg',PROGRESSIVE),('orientation-6.jpg',ORIENTED),('linear-rgb.jpg',LINEAR)]:
    (FIXTURES/name).write_bytes(data)

class ProcessorTests(unittest.TestCase):
    def test_baseline_and_progressive_real_decode(self):
        for data in (BASE,PROGRESSIVE):
            output,r=normalize(data)
            self.assertFalse(r['publishEligible']);self.assertEqual(r['assurance'],'unaccepted')
            self.assertTrue(verify_output(output,r['outputHash'],r['width'],r['height'])['decoded'])
            for needle in (b'Exif',b'ICC_PROFILE',b'SYNTHETIC-ARTIST'):
                self.assertNotIn(needle,output)

    def test_orientation_is_applied_before_removal(self):
        output,r=normalize(ORIENTED);self.assertEqual((r['width'],r['height']),(1080,1350)) # upright .75 ratio is padded
        with Image.open(io.BytesIO(output)) as im:
            im.load();red=im.getpixel((720,400));blue=im.getpixel((330,920))
            self.assertGreater(red[0],red[2]+100);self.assertGreater(blue[2],blue[0]+100)

    def test_non_srgb_profile_actually_converts_pixels(self):
        output,_=normalize(LINEAR)
        with Image.open(io.BytesIO(output)) as im:
            im.load();self.assertGreater(im.getpixel((320,240))[0],175)

    def test_independent_fresh_process_redecodes_exact_output(self):
        output,r=normalize(BASE);path=WORK/'candidate.jpg';path.write_bytes(output)
        result=subprocess.run([sys.executable,str(Path(__file__).with_name('processor.py')),'verify',str(path),r['outputHash'],str(r['width']),str(r['height'])],capture_output=True,timeout=10,check=True)
        self.assertTrue(json.loads(result.stdout)['decoded'])
        (WORK/'candidate-receipt.json').write_text(json.dumps(r,indent=2))

    def test_rejects_unknown_colour_and_invalid_profile(self):
        image=Image.new('RGB',(640,480));out=io.BytesIO();image.save(out,'JPEG')
        with self.assertRaises(ValueError):normalize(out.getvalue())
        bad=BASE.replace(b'acsp',b'BAD!')
        with self.assertRaises(Exception):normalize(bad)

    def test_rejects_truncation_and_appended_bytes(self):
        for data in (BASE[:-1],BASE[:100],BASE+b'GPS-SYNTHETIC',BASE+BASE):
            with self.assertRaises(Exception):normalize(data)

    def test_rejects_dimension_and_byte_bombs(self):
        at=BASE.index(b'\xff\xc0');bad=bytearray(BASE);bad[at+5:at+9]=b'\xff\xff\xff\xff'
        for data in (bytes(bad),b'x'*2_000_001):
            with self.assertRaises(ValueError):normalize(data)

    def test_segment_and_metadata_resource_bounds(self):
        empty_comment=b'\xff\xfe\0\2'
        huge_comment=b'\xff\xfe'+(65535).to_bytes(2,'big')+b'x'*65533
        for data in (BASE[:2]+empty_comment*4097+BASE[2:],BASE[:2]+huge_comment*3+BASE[2:]):
            with self.assertRaises(ValueError):normalize(data)

    def test_rejects_cmyk(self):
        out=io.BytesIO();Image.new('CMYK',(640,480)).save(out,'JPEG')
        with self.assertRaises(ValueError):normalize(out.getvalue())

    def test_output_hash_and_privacy_fail_closed(self):
        output,r=normalize(BASE)
        with self.assertRaises(ValueError):verify_output(output,'0'*64,r['width'],r['height'])
        with self.assertRaises(ValueError):envelope(BASE,private=True)

    def test_stripper_real_fixtures_remain_decodable(self):
        payload=b'SYNTHETIC-GPS-COM!!!';marker=b'\xff\xfe'+(len(payload)+2).to_bytes(2,'big')+payload
        # Inject genuine COM metadata between progressive scans and after EOI.
        at=PROGRESSIVE.index(b'\xff\xda',PROGRESSIVE.index(b'\xff\xda')+2)
        laden=PROGRESSIVE[:at]+marker+PROGRESSIVE[at:]+BASE
        (FIXTURES/'progressive-metadata.jpg').write_bytes(laden)
        subprocess.run(['node','--experimental-strip-types','tools/jpeg-processor/strip-fixtures.ts'],cwd=ROOT,check=True,timeout=30)
        for name in ('baseline','progressive','orientation-6','linear-rgb','progressive-metadata'):
            data=(WORK/(name+'-stripped.jpg')).read_bytes()
            with Image.open(io.BytesIO(data)) as im, Image.open(FIXTURES/(name+'.jpg')) as original:
                im.load();original.load();self.assertEqual(im.size,(640,480));self.assertEqual(im.tobytes(),original.tobytes())
            self.assertNotIn(b'SYNTHETIC-GPS',data);self.assertNotIn(b'Exif',data)

if __name__=='__main__':
    run=unittest.main(exit=False)
    evidence={'pillow':Image.__version__,'jpeg':features.version('libjpeg_turbo'),'lcms':features.version('littlecms2'),'processor':VERSION,
              'fixtureHashes':{p.name:digest(p.read_bytes()) for p in FIXTURES.glob('*.jpg')}}
    (WORK/'processor-provenance.json').write_text(json.dumps(evidence,indent=2))
    sys.exit(0 if run.result.wasSuccessful() else 1)
