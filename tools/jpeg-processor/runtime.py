"""Credential-free bounded worker launcher shared by local service and isolated decoder."""
import os
import subprocess
import sys
from pathlib import Path

def worker_limits():
    if sys.platform != 'win32':
        import resource
        resource.setrlimit(resource.RLIMIT_CPU, (5,5))
        resource.setrlimit(resource.RLIMIT_AS, (512*1024*1024,512*1024*1024))
        resource.setrlimit(resource.RLIMIT_FSIZE, (3_000_000,3_000_000))
        resource.setrlimit(resource.RLIMIT_NOFILE, (32,32))

def run_worker(args):
    return subprocess.run([sys.executable,'-B',str(Path(__file__).with_name('worker.py')),*args],
        capture_output=True,timeout=4,check=True,env={'PATH':os.environ.get('PATH',''),
        'SYSTEMROOT':os.environ.get('SYSTEMROOT',''),'PYTHONDONTWRITEBYTECODE':'1'},
        creationflags=subprocess.CREATE_NO_WINDOW if os.name=='nt' else 0)
