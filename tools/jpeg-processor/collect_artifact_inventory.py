"""Operator-only local collection against immutable image under the F7 restrictive profile."""
import json
from pathlib import Path
import sys
from container_probe import run
if len(sys.argv)!=3:raise SystemExit('Usage: collect_artifact_inventory.py IMMUTABLE_IMAGE NEW_OUTPUT_JSON')
result=run(sys.argv[1],Path(__file__).with_name('artifact_inventory.py').read_text())
if result.returncode:raise SystemExit('Artifact inventory rejected')
value=json.loads(result.stdout)
with Path(sys.argv[2]).open('x',encoding='utf-8') as output:
    json.dump(value,output,indent=2)
print('Runtime inventory collected; complete SBOM and independent license review remain pending')
