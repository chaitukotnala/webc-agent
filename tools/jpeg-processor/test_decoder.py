import hashlib
import json
import struct
import unittest
from pathlib import Path
from decoder import decode
from container_runner import profile

class DecoderTests(unittest.TestCase):
    def test_real_byte_protocol(self):
        for name in ['baseline','progressive','orientation-6','linear-rgb']:
            source=(Path(__file__).resolve().parents[2]/'tests/fixtures/jpeg'/ (name+'.jpg')).read_bytes()
            framed=decode(source)
            size=struct.unpack('!I',framed[:4])[0]
            receipt=json.loads(framed[4:4+size]);output=framed[4+size:]
            self.assertEqual(receipt['sourceHash'],hashlib.sha256(source).hexdigest())
            self.assertEqual(receipt['outputHash'],hashlib.sha256(output).hexdigest())
            self.assertFalse(receipt['publishEligible'])
    def test_reject_malformed_and_oversize(self):
        for data in [b'',b'x'*2_000_001,b'not jpeg']:
            with self.assertRaises(Exception):decode(data)
    def test_profile_is_credential_free_and_pinned(self):
        args=profile('local/decoder@sha256:'+'a'*64,'synthetic')
        for value in ['--network=none','--read-only','--user=65532:65532','--cap-drop=ALL','--security-opt=no-new-privileges','--pull=never']:
            self.assertIn(value,args)
        for forbidden in ['-v','--mount','--env','--privileged','-p']:
            self.assertNotIn(forbidden,args)
        self.assertEqual(profile('sha256:'+'a'*64,'synthetic')[-1],'sha256:'+'a'*64)
        with self.assertRaises(ValueError):profile('floating:latest','synthetic')
if __name__=='__main__':unittest.main()
