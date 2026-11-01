"""One bounded codec job, no outbound sockets, sanitized CLI errors."""
import runpy
import socket
from pathlib import Path
from service import worker_limits
worker_limits()
def denied(*args,**kwargs):
    raise RuntimeError('network_disabled')
socket.socket=denied
socket.create_connection=denied
runpy.run_path(str(Path(__file__).with_name('processor.py')),run_name='__main__')
