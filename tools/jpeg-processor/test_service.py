import hashlib
import tempfile
import time
import unittest
import uuid
from pathlib import Path
from unittest.mock import patch
from service import ProcessorService, Rejected, canonical, mac
from processor import POLICY, VERSION

class SecurityTests(unittest.TestCase):
    def setUp(self):
        self.root=tempfile.TemporaryDirectory()
        self.addCleanup(self.root.cleanup)
        self.key=bytes(range(32))  # synthetic, local test only
        self.db=str(Path(self.root.name)/'nonces.db')
        self.service=ProcessorService(self.key,'local',self.db)
        self.body=(Path(__file__).resolve().parents[2]/'tests/fixtures/jpeg/baseline.jpg').read_bytes()
    def headers(self):
        h={'content-type':'image/jpeg','x-processing-environment':'local','x-processing-tenant':'a'*64,
           'x-processing-job':str(uuid.uuid4()),'x-processing-nonce':str(uuid.uuid4()),'x-processing-time':str(int(time.time())),
           'x-source-sha256':hashlib.sha256(self.body).hexdigest(),'x-processing-policy':POLICY,'x-processor-version':VERSION}
        h['x-processing-auth']=mac(self.key,canonical(h));return h
    def test_real_process_and_restart_replay(self):
        h=self.headers();response,data=self.service.process(h,self.body)
        self.assertEqual(response['x-output-sha256'],hashlib.sha256(data).hexdigest())
        self.assertEqual(response['x-independent-verified'],'fresh-process-v1')
        with self.assertRaises(Exception):ProcessorService(self.key,'local',self.db).process(h,self.body)
    def test_wrong_context_auth_mime(self):
        for field,value in [('x-processing-environment','staging'),('x-processing-tenant','b'*64),('x-processing-job',str(uuid.uuid4())),
                            ('x-processing-auth','0'*64),('content-type','text/plain'),('x-processor-version','other')]:
            h=self.headers();h[field]=value
            with self.assertRaises(Rejected):self.service.process(h,self.body)
    def test_expired_and_future(self):
        for offset in (-31,6):
            h=self.headers();h['x-processing-time']=str(int(time.time())+offset);h['x-processing-auth']=mac(self.key,canonical(h))
            with self.assertRaises(Rejected):self.service.process(h,self.body)
    def test_hash_size_corruption(self):
        for body in [self.body[:-1],b'x'*2_000_001,b'']:
            with self.assertRaises(Rejected):self.service.process(self.headers(),body)
        h=self.headers();bad=self.body[:100];h['x-source-sha256']=hashlib.sha256(bad).hexdigest();h['x-processing-auth']=mac(self.key,canonical(h))
        with self.assertRaises(Exception):self.service.process(h,bad)
    def test_timeout_consumes_nonce(self):
        h=self.headers()
        with patch('service.run_worker',side_effect=TimeoutError('synthetic timeout')):
            with self.assertRaises(TimeoutError):self.service.process(h,self.body)
        with self.assertRaises(Exception):self.service.process(h,self.body)
    def test_no_url_contract(self):
        h=self.headers();h['x-source-sha256']='https://example.invalid'
        with self.assertRaises(Rejected):self.service.process(h,self.body)

if __name__=='__main__':unittest.main()
