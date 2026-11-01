"""Local authenticated transport. Production requires reviewed front proxy and durable replay storage.
No request logging; no outbound networking. Codec workers are bounded child processes.
"""
import hashlib
import hmac
import json
import os
import re
import sqlite3
import subprocess
import sys
import tempfile
import time
from contextlib import closing
from pathlib import Path
from http.server import BaseHTTPRequestHandler, HTTPServer
from processor import LIMIT, POLICY, VERSION

class Rejected(Exception):
    pass

def canonical(headers):
    fields = ['x-processing-environment','x-processing-tenant','x-processing-job','x-processing-nonce',
              'x-processing-time','x-source-sha256','x-processing-policy','x-processor-version']
    values = [headers.get(k, '') for k in fields]
    if any(not isinstance(v,str) or '\n' in v or '\r' in v for v in values):
        raise Rejected()
    return '\n'.join(['f6-request-v1'] + values)

def mac(key, message):
    return hmac.new(key, message.encode(), hashlib.sha256).hexdigest()

def worker_limits():
    # Linux/container enforcement; Windows local tests additionally use subprocess wall deadlines.
    if sys.platform != 'win32':
        import resource
        resource.setrlimit(resource.RLIMIT_CPU, (5,5))
        resource.setrlimit(resource.RLIMIT_AS, (512*1024*1024,512*1024*1024))
        resource.setrlimit(resource.RLIMIT_FSIZE, (3_000_000,3_000_000))
        resource.setrlimit(resource.RLIMIT_NOFILE, (32,32))

def run_worker(args):
    return subprocess.run([sys.executable,'-B',str(Path(__file__).with_name('worker.py')),*args],
        capture_output=True,timeout=4,check=True,env={'PATH':os.environ.get('PATH',''),
        'SYSTEMROOT':os.environ.get('SYSTEMROOT',''),'PYTHONDONTWRITEBYTECODE':'1'})

class ProcessorService:
    def __init__(self,key,environment,nonce_path):
        # Updated runtime is locally tested but not accepted as an isolated deployment.
        # Keep this executable synthetic-local-only even if configured for staging.
        if len(key)!=32 or environment != 'local':
            raise Rejected()
        self.key=key; self.environment=environment; self.nonce_path=nonce_path
        with closing(sqlite3.connect(nonce_path)) as db, db:
            db.execute('CREATE TABLE IF NOT EXISTS nonces (nonce TEXT PRIMARY KEY, expires INTEGER NOT NULL)')

    def process(self,headers,body):
        request=canonical(headers); now=int(time.time())
        if headers.get('content-type')!='image/jpeg' or not 0<len(body)<=LIMIT:
            raise Rejected()
        if headers.get('x-processing-environment')!=self.environment or headers.get('x-processing-policy')!=POLICY or headers.get('x-processor-version')!=VERSION:
            raise Rejected()
        for field,pattern in [('x-processing-tenant',r'[a-f0-9]{64}'),('x-processing-job',r'[a-f0-9-]{36}'),
                              ('x-processing-nonce',r'[a-f0-9-]{36}'),('x-processing-time',r'[0-9]{10}'),('x-source-sha256',r'[a-f0-9]{64}')]:
            if not re.fullmatch(pattern,headers.get(field,'')): raise Rejected()
        stamp=int(headers['x-processing-time'])
        if stamp>now+5 or stamp<now-30 or not hmac.compare_digest(mac(self.key,request),headers.get('x-processing-auth','')):
            raise Rejected()
        if hashlib.sha256(body).hexdigest()!=headers['x-source-sha256']: raise Rejected()
        # Commit before any codec work. A crash consumes the nonce; retries use a new nonce.
        with closing(sqlite3.connect(self.nonce_path,timeout=1)) as db, db:
            db.execute('DELETE FROM nonces WHERE expires<?',(now,))
            db.execute('INSERT INTO nonces VALUES (?,?)',(headers['x-processing-nonce'],stamp+36))
        with tempfile.TemporaryDirectory(prefix='jpeg-') as root:
            source=Path(root)/'source.jpg'; output=Path(root)/'output.jpg'; source.write_bytes(body)
            result=run_worker(['normalize',str(source),str(output)])
            receipt=json.loads(result.stdout)
            data=output.read_bytes()
            # New process, new decoder state, exact output hash/dimensions; never trust a flag alone.
            run_worker(['verify',str(output),receipt['outputHash'],str(receipt['width']),str(receipt['height'])])
        response={'content-type':'image/jpeg','x-source-sha256':headers['x-source-sha256'],
                  'x-output-sha256':hashlib.sha256(data).hexdigest(),'x-processing-policy':POLICY,
                  'x-processor-version':VERSION,'x-independent-verified':'fresh-process-v1'}
        response['x-processing-auth']=mac(self.key,'\n'.join(['f6-response-v1',request,response['x-output-sha256'],'fresh-process-v1']))
        return response,data

def serve():
    from health import healthy
    if not healthy():raise Rejected()
    # Secret supplied by file mount, never argv, stdout or source. No fallback key.
    service=ProcessorService(Path(os.environ['PROCESSOR_KEY_FILE']).read_bytes(),os.environ['PROCESSOR_ENV'],os.environ['PROCESSOR_NONCE_DB'])
    class Handler(BaseHTTPRequestHandler):
        protocol_version='HTTP/1.1'
        def log_message(self,*args): pass
        def setup(self):
            super().setup();self.connection.settimeout(3)
        def do_GET(self):
            self.send_error(404)
        def do_POST(self):
            try:
                if self.path!='/v1/jpeg/normalize' or self.headers.get('Transfer-Encoding') or any(len(self.headers.get_all(k))!=1 for k in self.headers): raise Rejected()
                count=int(self.headers.get('Content-Length','0'))
                if not 0<count<=LIMIT: raise Rejected()
                body=self.rfile.read(count)
                if len(body)!=count: raise Rejected()
                headers,data=service.process({k.lower():v for k,v in self.headers.items()},body)
                self.send_response(200)
                for k,v in headers.items():self.send_header(k,v)
                self.send_header('Content-Length',str(len(data)));self.send_header('Connection','close');self.send_header('Cache-Control','no-store');self.end_headers();self.wfile.write(data)
            except Exception:
                data=b'{"error":"processing_rejected"}'
                self.send_response(422);self.send_header('Content-Type','application/json');self.send_header('Content-Length',str(len(data)));self.send_header('Connection','close');self.end_headers();self.wfile.write(data)
    HTTPServer(('127.0.0.1',int(os.environ.get('PORT','8080'))),Handler).serve_forever()

if __name__=='__main__':
    serve()
