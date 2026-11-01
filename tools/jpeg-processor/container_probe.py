"""Run only against the reviewed, already-built local decoder digest. No pull/deploy."""
import os
import re
import subprocess
import sys
import uuid
from container_runner import profile, decode
from pathlib import Path

def run(image,code):
    name='webc-probe-'+uuid.uuid4().hex
    args=profile(image,name)
    args=args[:-1]+['--entrypoint=python',image,'-B','-c',code]
    flags=subprocess.CREATE_NO_WINDOW if os.name=='nt' else 0
    container_id=None
    try:
        created=subprocess.run(args,capture_output=True,timeout=5,creationflags=flags)
        value=created.stdout.decode().strip()
        if created.returncode!=0 or not re.fullmatch(r'[a-f0-9]{64}',value):raise RuntimeError('Probe creation unconfirmed')
        container_id=value
        return subprocess.run(['docker','start','--attach',container_id],capture_output=True,timeout=15,creationflags=flags)
    finally:
        if container_id:
            subprocess.run(['docker','rm','--force',container_id],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,timeout=5,creationflags=flags)
            state=subprocess.run(['docker','container','ls','--all','--filter','name=^/'+name+'$','--format','{{.ID}}'],
                capture_output=True,timeout=5,creationflags=flags)
            if state.returncode!=0 or state.stdout.strip():raise RuntimeError('Probe quiescence unconfirmed')

def main(image):
    assertions=[
        "import os; assert os.getuid()==65532; assert not any(k.startswith('PROCESSOR_') for k in os.environ)",
        "from pathlib import Path; s=Path('/proc/self/status').read_text(); assert 'NoNewPrivs:\\t1' in s; assert 'CapEff:\\t0000000000000000' in s",
        "from pathlib import Path; assert not Path('/var/run/docker.sock').exists(); assert not Path('/opt/processor/service.py').exists()",
        "from pathlib import Path;\ntry: Path('/opt/processor/escape').write_text('x')\nexcept OSError: pass\nelse: raise AssertionError('writable root')",
        "import socket; s=socket.socket(); s.settimeout(1);\ntry: s.connect(('169.254.169.254',80))\nexcept OSError: pass\nelse: raise AssertionError('metadata reachable')",
        "from pathlib import Path; assert int(Path('/sys/fs/cgroup/memory.max').read_text())==536870912; assert int(Path('/sys/fs/cgroup/pids.max').read_text())==16",
    ]
    for code in assertions:
        result=run(image,code)
        if result.returncode!=0:raise RuntimeError('Container isolation probe failed')
    # Memory exhaustion is tested in a disposable container, never on the host.
    if run(image,"x=bytearray(1024*1024*1024)").returncode==0:
        raise RuntimeError('Memory confinement failed')
    source=(Path(__file__).resolve().parents[2]/'tests/fixtures/jpeg/baseline.jpg').read_bytes()
    receipt,output=decode(image,source)
    assert output and receipt['publishEligible'] is False
    # A near-zero deadline must terminate and confirm absence, not merely kill docker CLI.
    try:decode(image,source,timeout=.001)
    except RuntimeError as error:
        if 'quiescence' in str(error):raise
    else:raise RuntimeError('Deadline did not terminate job')
    print('Container probes passed; independent review still required')
if __name__=='__main__':
    if len(sys.argv)!=2:raise SystemExit('Provide reviewed local image@sha256 digest')
    main(sys.argv[1])
