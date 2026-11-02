"""Offline, exclusive build-context preparation. Does not build, pull or deploy."""
import hashlib
import json
from pathlib import Path
import shutil
import sys
import zipfile

FILES=['Dockerfile.decoder','processor.py','runtime.py','worker.py','decoder.py','health.py','requirements.lock']
def prepare(wheel, destination):
    source=Path(__file__).resolve().parent
    pins=json.loads((source/'build-inputs.json').read_text())
    wheel=Path(wheel).resolve()
    if wheel.name!=pins['linuxWheel'] or hashlib.sha256(wheel.read_bytes()).hexdigest()!=pins['wheelSha256']:
        raise ValueError('Pinned Linux wheel rejected')
    destination=Path(destination).resolve()
    destination.mkdir(parents=True,exist_ok=False)
    for name in FILES:shutil.copyfile(source/name,destination/name)
    (destination/'wheelhouse').mkdir()
    shutil.copyfile(wheel,destination/'wheelhouse'/wheel.name)
    notices={}
    with zipfile.ZipFile(wheel) as archive:
        for name in archive.namelist():
            if '/licenses/' in name and not name.endswith('/'):
                data=archive.read(name)
                notices[name]={'sha256':hashlib.sha256(data).hexdigest(),'bytes':len(data)}
    if not notices:raise ValueError('Wheel license inventory missing')
    manifest={'schema':1,'artifactDigest':None,'linuxExecuted':False,'completeSbom':False,
      'baseImage':pins['baseImage'],'platform':pins['platform'],
      'expectedVersions':{'python':'3.12.14','pillow':'13.0.0','libjpegTurbo':'3.2.0','littlecms':'2.19'},
      'licensesInWheel':notices,'files':{}}
    for file in sorted(destination.rglob('*')):
        if file.is_file():manifest['files'][file.relative_to(destination).as_posix()]=hashlib.sha256(file.read_bytes()).hexdigest()
    (destination/'source-inventory.json').write_text(json.dumps(manifest,indent=2)+'\n')
    print('Verified offline context prepared; OCI digest, Linux execution and complete SBOM pending')
if __name__=='__main__':
    if len(sys.argv)!=3:raise SystemExit('Usage: prepare_artifact.py PINNED_LINUX_WHEEL NEW_CONTEXT_DIRECTORY')
    prepare(sys.argv[1],sys.argv[2])
