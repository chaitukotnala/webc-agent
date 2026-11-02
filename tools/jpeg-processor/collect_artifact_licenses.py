  """Collect installed license notices from the exact confined image; no host mounts/network."""
import json
from pathlib import Path
import sys
from container_probe import run
if len(sys.argv)!=3:raise SystemExit('Usage: collect_artifact_licenses.py IMMUTABLE_IMAGE NEW_JSON')
code="""import hashlib,importlib.metadata,json
from pathlib import Path
paths=set(Path('/usr/share/doc').glob('*/copyright'))
paths.update(Path('/usr/local/lib/python3.12').glob('LICENSE*'))
for dist in importlib.metadata.distributions():
 for entry in dist.files or []:
  if '/licenses/' in str(entry) and not str(entry).endswith(('.py','.pyc')):paths.add(Path(dist.locate_file(entry)))
notices=[]
for path in sorted(paths):
 if path.is_file():
  data=path.read_bytes();notices.append({'path':str(path),'sha256':hashlib.sha256(data).hexdigest(),'text':data.decode('utf-8',errors='replace')})
print(json.dumps({'schema':1,'notices':notices,'independentLicenseReviewAccepted':False}))
"""
result=run(sys.argv[1],code)
if result.returncode:raise SystemExit('License inventory rejected')
value=json.loads(result.stdout)
with Path(sys.argv[2]).open('x',encoding='utf-8') as stream:json.dump(value,stream,indent=2)
print('Collected installed license notice files: '+str(len(value['notices'])))
