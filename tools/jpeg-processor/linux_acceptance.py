"""Local-only F9F evidence harness. No image pulls, bind mounts, secrets or cloud calls."""
import base64
import hashlib
import json
from pathlib import Path
import subprocess
import os
import queue
import threading
import uuid
import sys
from container_probe import main as reference_probes, run
from container_runner import decode, profile

ROOT=Path(__file__).resolve().parents[2]
def acceptance(image,destination):
    results=[]
    def check(name,action):
        action();results.append({'name':name,'status':'PASS'});print('PASS '+name,flush=True)
    def confined(code):
        result=run(image,code)
        if result.returncode:raise RuntimeError('Confined acceptance assertion failed')
        return result
    check('existing_f7_f9e_13_isolation_checks',lambda:reference_probes(image))
    for name in ['baseline','progressive','orientation-6','linear-rgb']:
        source=(ROOT/'tests/fixtures/jpeg'/(name+'.jpg')).read_bytes()
        def positive(source=source,name=name):
            receipt,output=decode(image,source)
            assert receipt['sourceHash']==hashlib.sha256(source).hexdigest()
            assert receipt['outputHash']==hashlib.sha256(output).hexdigest()
            assert receipt['providerVersion']=='pillow-13.0.0-f6-1'
            assert receipt['assurance']=='unaccepted' and receipt['publishEligible'] is False
            for marker in [b'Exif',b'ICC_PROFILE',b'SYNTHETIC-ARTIST']:assert marker not in output
            encoded=base64.b64encode(source).decode()
            pixel=""
            if name=='orientation-6':pixel=";assert image.size==(1080,1350);r=image.getpixel((720,400));b=image.getpixel((330,920));assert r[0]>r[2]+100 and b[2]>b[0]+100"
            if name=='linear-rgb':pixel=";assert image.getpixel((320,240))[0]>175"
            confined("import base64,io,struct;from PIL import Image;from decoder import decode;from processor import verify_output;framed=decode(base64.b64decode('"+encoded+"'));size=struct.unpack('!I',framed[:4])[0];data=framed[4+size:];verify_output(data,'"+receipt['outputHash']+"',"+str(receipt['width'])+","+str(receipt['height'])+");image=Image.open(io.BytesIO(data));image.load()"+pixel)
        check('jpeg_'+name,positive)
    base=(ROOT/'tests/fixtures/jpeg/baseline.jpg').read_bytes()
    at=base.index(b'\xff\xc0');dimension=bytearray(base);dimension[at+5:at+9]=b'\xff\xff\xff\xff'
    negatives={'truncated':base[:-1],'appended':base+b'GPS-SYNTHETIC','concatenated':base+base,
      'invalid_icc':base.replace(b'acsp',b'BAD!'),'dimension_bomb':bytes(dimension),
      'segment_bomb':base[:2]+b'\xff\xfe\0\2'*4097+base[2:],
      'metadata_bomb':base[:2]+b'\xff\xfe'+(65535).to_bytes(2,'big')+b'x'*65533+base[2:],'malformed':b'not jpeg'}
    # Metadata bound is 128KiB: use three maximal comments, as in existing F6 corpus.
    comment=b'\xff\xfe'+(65535).to_bytes(2,'big')+b'x'*65533
    negatives['metadata_bomb']=base[:2]+comment*3+base[2:]
    for name,data in negatives.items():
        def reject(data=data):
            try:decode(image,data)
            except (RuntimeError,ValueError):return
            raise AssertionError('Rejected corpus decoded')
        check('reject_'+name,reject)
    check('reject_unknown_colour_and_cmyk',lambda:confined("import io;from PIL import Image;from decoder import decode;\nfor mode in ['RGB','CMYK']:\n out=io.BytesIO();Image.new(mode,(640,480)).save(out,'JPEG')\n try:decode(out.getvalue())\n except Exception:pass\n else:raise AssertionError('Unknown colour accepted')"))
    def live_child():
        # ACK comes from the child only after a scratch write: timeout before startup is inconclusive.
        code="import os,time;pid=os.fork();\nif pid==0:\n open('/tmp/writer','wb').write(b'x');print('CHILD_WRITER_READY',flush=True)\nwhile True:time.sleep(.01)"
        try:run(image,code,timeout=2)
        except subprocess.TimeoutExpired as error:
            assert b'CHILD_WRITER_READY' in (error.stdout or b''),'Child startup not proven'
        else:raise AssertionError('Live child did not time out')
        # run() already force-removes the daemon container and requires absence; error overrides timeout.
    check('acknowledged_live_child_timeout_no_survivor',live_child)
    def explicit_cancel():
        name='webc-probe-'+uuid.uuid4().hex
        code="import os,time;pid=os.fork();\nif pid==0:\n open('/tmp/cancel-writer','wb').write(b'x');print('CANCEL_CHILD_READY',flush=True)\nwhile True:time.sleep(.01)"
        args=profile(image,name);args=args[:-1]+['--entrypoint=python',image,'-B','-c',code]
        flags=subprocess.CREATE_NO_WINDOW if os.name=='nt' else 0
        created=subprocess.run(args,capture_output=True,check=True,timeout=5,creationflags=flags)
        cid=created.stdout.decode().strip();child=None
        try:
            child=subprocess.Popen(['docker','start','--attach',cid],stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,creationflags=flags)
            ready=queue.Queue()
            reader=threading.Thread(target=lambda:ready.put(child.stdout.readline()),daemon=True);reader.start()
            assert ready.get(timeout=5).strip()==b'CANCEL_CHILD_READY'
            top=subprocess.run(['docker','top',cid,'-eo','pid,ppid,args'],capture_output=True,check=True,timeout=5,creationflags=flags)
            assert len(top.stdout.splitlines())>=3,'Parent and child not observed'
            subprocess.run(['docker','rm','--force',cid],capture_output=True,check=True,timeout=5,creationflags=flags)
            child.wait(timeout=3);reader.join(timeout=1);assert not reader.is_alive()
        finally:
            subprocess.run(['docker','rm','--force',cid],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,timeout=5,creationflags=flags)
            if child:
                if child.poll() is None:child.kill()
                child.wait(timeout=3);child.stdout.close()
            state=subprocess.run(['docker','container','ls','--all','--filter','name=^/'+name+'$','--format','{{.ID}}'],capture_output=True,check=True,timeout=5,creationflags=flags)
            assert not state.stdout.strip(),'Cancelled child container survived'
    check('explicit_cancel_observed_parent_child_no_survivor',explicit_cancel)
    check('runtime_syscall_mount_and_network_policy',lambda:confined("import os,socket;from pathlib import Path;assert len(socket.if_nameindex())==1 and socket.if_nameindex()[0][1]=='lo';s=Path('/proc/self/status').read_text();assert 'Seccomp:\t2' in s;mount=next(x for x in Path('/proc/mounts').read_text().splitlines() if x.split()[1]=='/tmp');assert all(x in mount.split()[3].split(',') for x in ['noexec','nosuid','nodev']);assert os.getuid()==65532;assert not Path('/var/run/secrets').exists()"))
    pending=subprocess.run(['docker','container','ls','--all','--filter','name=webc-probe-','--filter','name=webc-decoder-','--format','{{.ID}}'],capture_output=True,check=True)
    assert not pending.stdout.strip(),'Probe/decoder container survived'
    output={'schema':1,'imageIdentity':image,'platform':'linux/amd64','results':results,'passed':len(results),
      'referenceProbeChecks':13,'remainingProbeContainers':0,'assurance':'unaccepted','publishEligible':False,
      'independentQaAccepted':False,'cloudIsolationAccepted':False}
    with Path(destination).open('x',encoding='utf-8') as stream:json.dump(output,stream,indent=2)
    print('Linux acceptance checks PASS: '+str(len(results)),flush=True)
if __name__=='__main__':
    if len(sys.argv)!=3:raise SystemExit('Usage: linux_acceptance.py IMMUTABLE_IMAGE NEW_EVIDENCE_JSON')
    acceptance(sys.argv[1],sys.argv[2])
