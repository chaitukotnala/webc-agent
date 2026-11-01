"""Credential-free single-job byte protocol; suitable only for the restrictive container runner."""
import json
import struct
import sys
import tempfile
from pathlib import Path
from runtime import run_worker
from processor import LIMIT

def decode(data):
    from health import healthy
    if not healthy():
        raise ValueError()
    if not 0 < len(data) <= LIMIT:
        raise ValueError()
    with tempfile.TemporaryDirectory(prefix='decoder-') as root:
        source = Path(root) / 'source.jpg'
        output = Path(root) / 'output.jpg'
        source.write_bytes(data)
        receipt = json.loads(run_worker(['normalize', str(source), str(output)]).stdout)
        result = output.read_bytes()
        if not 0 < len(result) <= LIMIT:
            raise ValueError()
        run_worker(['verify', str(output), receipt['outputHash'], str(receipt['width']), str(receipt['height'])])
    metadata = json.dumps(receipt, separators=(',', ':')).encode()
    if len(metadata) > 4096:
        raise ValueError()
    return struct.pack('!I', len(metadata)) + metadata + result

if __name__ == '__main__':
    try:
        sys.stdout.buffer.write(decode(sys.stdin.buffer.read(LIMIT + 1)))
    except Exception:
        # Never emit native parser errors, paths or source metadata.
        sys.stderr.write('decoder_rejected\n')
        sys.exit(1)
