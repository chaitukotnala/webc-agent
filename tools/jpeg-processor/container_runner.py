"""Local broker-side Docker runner. No credentials, mounts or daemon socket enter the decoder."""
import json
import os
import re
import struct
import subprocess
import tempfile
import threading
import time
import uuid

LIMIT = 2_000_000
def profile(image, name):
    if not re.fullmatch(r'(?:[a-z0-9./:_-]+@)?sha256:[a-f0-9]{64}', image):
        raise ValueError('Pinned image digest required')
    return ['docker','create','--pull=never','--rm','--name',name,'--network=none','--read-only',
            '--user=65532:65532','--cap-drop=ALL','--security-opt=no-new-privileges',
            '--pids-limit=16','--memory=512m','--memory-swap=512m','--cpus=1',
            '--ulimit=nofile=32:32','--ulimit=core=0:0','--log-driver=none','--no-healthcheck',
            '--tmpfs=/tmp:rw,noexec,nosuid,nodev,size=16m','-i',image]

def decode(image, data, timeout=10):
    if not 0 < len(data) <= LIMIT or not 0 < timeout <= 10:
        raise ValueError('Decoder input rejected')
    name = 'webc-decoder-' + uuid.uuid4().hex
    flags = subprocess.CREATE_NO_WINDOW if os.name == 'nt' else 0
    process=None;container_id=None
    try:
        # Confirm creation before start: killing an in-flight docker run could race a late create.
        created=subprocess.run(profile(image,name),capture_output=True,timeout=5,creationflags=flags)
        container_id=created.stdout.decode().strip()
        if created.returncode!=0 or not re.fullmatch(r'[a-f0-9]{64}',container_id):
            raise RuntimeError('Decoder creation unconfirmed')
        with tempfile.TemporaryFile() as inp:
            inp.write(data);inp.seek(0)
            process=subprocess.Popen(['docker','start','--attach','--interactive',container_id],stdin=inp,stdout=subprocess.PIPE,
                stderr=subprocess.DEVNULL,creationflags=flags)
            chunks=[];failed=threading.Event()
            def drain():
                total=0
                try:
                    while True:
                        part=process.stdout.read(65536)
                        if not part:break
                        total+=len(part)
                        if total>LIMIT+4100:
                            failed.set();break
                        chunks.append(part)
                except Exception:
                    failed.set()
            reader=threading.Thread(target=drain,daemon=True);reader.start()
            deadline=time.monotonic()+timeout
            while process.poll() is None:
                if failed.is_set() or time.monotonic()>=deadline:
                    raise RuntimeError('Decoder bounded execution rejected')
                time.sleep(.02)
            reader.join(timeout=1)
            if process.returncode!=0 or failed.is_set() or reader.is_alive():
                raise RuntimeError('Decoder execution rejected')
            payload=b''.join(chunks)
            if len(payload)<5:raise ValueError()
            size=struct.unpack('!I',payload[:4])[0]
            if not 0<size<=4096 or not 0<len(payload)-4-size<=LIMIT:
                raise ValueError()
            return json.loads(payload[4:4+size]),payload[4+size:]
    finally:
        # Killing the CLI does NOT kill its daemon-owned container.
        if process is not None:
            if process.poll() is None:process.kill()
            process.wait(timeout=3)
        if container_id:
            subprocess.run(['docker','rm','--force',container_id],stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,timeout=5,creationflags=flags)
            state=subprocess.run(['docker','container','ls','--all','--filter','name=^/'+name+'$','--format','{{.ID}}'],
                capture_output=True,timeout=5,creationflags=flags)
            if state.returncode!=0 or state.stdout.strip():
                raise RuntimeError('Decoder quiescence unconfirmed')
            if process is not None and process.stdout:process.stdout.close()
