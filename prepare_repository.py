"""Set HACS manifest repository metadata before publishing (does not access network)."""
from pathlib import Path
import json
import re
import sys
if len(sys.argv) not in (2,3) or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9-]{0,38}",sys.argv[1]):
    raise SystemExit("Usage: python prepare_repository.py GITHUB_USERNAME [repository-name]")
owner=sys.argv[1]
repo=sys.argv[2] if len(sys.argv)==3 else "climate-manager"
if not re.fullmatch(r"[A-Za-z0-9_.-]+",repo):
    raise SystemExit("Invalid repository name")
root=Path(__file__).resolve().parent
p=root/"custom_components/climate_manager/manifest.json"
m=json.loads(p.read_text())
url=f"https://github.com/{owner}/{repo}"
m.update(documentation=url,issue_tracker=url+"/issues",codeowners=["@"+owner])
p.write_text(json.dumps(m,indent=2)+"\n")
print("Repository metadata configured for",url)
print("No files uploaded. Review changes before publishing.")
