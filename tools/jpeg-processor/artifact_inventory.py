"""Run inside the exact confined decoder image; stdout is an aggregate dependency inventory."""
import hashlib
import importlib.metadata
import json
import subprocess
import sys
from pathlib import Path
from PIL import features
from health import healthy
if not healthy():raise SystemExit('Pinned runtime mismatch')
packages=[]
for dist in importlib.metadata.distributions():
    licenses=[]
    for entry in dist.files or []:
        if '/licenses/' in str(entry):
            path=Path(dist.locate_file(entry))
            if path.is_file():licenses.append({'path':str(entry),'sha256':hashlib.sha256(path.read_bytes()).hexdigest()})
    packages.append({'name':dist.metadata['Name'],'version':dist.version,'licenses':licenses})
os_packages=subprocess.run(['dpkg-query','-W','-f=${Package}\t${Version}\t${Architecture}\n'],capture_output=True,check=True,text=True).stdout.splitlines()
print(json.dumps({'schema':1,'python':sys.version.split()[0],'pythonPackages':packages,
 'libjpegTurbo':features.version('libjpeg_turbo'),'littlecms':features.version('littlecms2'),
 'osPackages':os_packages,'completeSbom':False,'reviewRequired':'Generate full SPDX/CycloneDX including bundled native libraries and base OS licenses against same immutable digest'},sort_keys=True))
