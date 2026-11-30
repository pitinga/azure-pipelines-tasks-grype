#!/usr/bin/env bash
set -euo pipefail
[[ "$GITHUB_REPOSITORY" == pitinga/azure-pipelines-tasks-grype && "$GITHUB_REF" == refs/heads/main ]]
version=$(node -p "require('./vss-extension.json').version")
[[ "$version" =~ ^0\.1\.[0-9]+$ ]]
[[ "$version" == "$(node -p "require('./package.json').version")" ]]
asset="pitinga.azure-pipelines-tasks-grype-$version.vsix"
tag="v$version"
gh api "repos/$GITHUB_REPOSITORY/releases/tags/$tag" > "$RUNNER_TEMP/marketplace-release.json"
gh api "repos/$GITHUB_REPOSITORY/git/ref/tags/$tag" > "$RUNNER_TEMP/marketplace-tag.json"
RELEASE_ASSET="$asset" RELEASE_VERSION="$version" python3 - <<'PY'
import json,os,re
from pathlib import Path
tmp=Path(os.environ['RUNNER_TEMP'])
r=json.loads((tmp/'marketplace-release.json').read_text())
tag=json.loads((tmp/'marketplace-tag.json').read_text())
assert not r['draft'] and not r['prerelease']
assert r['tag_name']=='v'+os.environ['RELEASE_VERSION']
assert tag['object']['type']=='commit'
body=r['body']
run=re.search(r'^CI run: (\d+)$',body,re.M)
sha=re.search(r'^Source commit: ([0-9a-f]{40})$',body,re.M)
digest=re.search(r'^SHA-256: ([0-9a-f]{64})$',body,re.M)
assert run and sha and digest and tag['object']['sha']==sha[1]
assets=[a for a in r['assets'] if a['name']==os.environ['RELEASE_ASSET']]
assert len(assets)==1 and assets[0]['state']=='uploaded'
assert assets[0]['digest']=='sha256:'+digest[1]
(tmp/'marketplace-run-id').write_text(run[1])
(tmp/'marketplace-sha').write_text(sha[1])
(tmp/'marketplace-digest').write_text(digest[1])
PY
run_id=$(cat "$RUNNER_TEMP/marketplace-run-id")
gh api "repos/$GITHUB_REPOSITORY/actions/runs/$run_id" > "$RUNNER_TEMP/marketplace-ci.json"
python3 - <<'PY'
import json,os
from pathlib import Path
tmp=Path(os.environ['RUNNER_TEMP'])
r=json.loads((tmp/'marketplace-ci.json').read_text())
assert r['name']=='Validate and package Grype and Syft VSIX'
assert r['status']=='completed' and r['conclusion']=='success'
assert r['head_sha']==(tmp/'marketplace-sha').read_text()
assert r['head_branch']=='main' and r['head_repository']['full_name']==os.environ['GITHUB_REPOSITORY']
assert r['event'] in ('push','workflow_dispatch')
PY
mkdir -p dist
gh release download "$tag" --repo "$GITHUB_REPOSITORY" --pattern "$asset" --dir dist
printf '%s  %s\n' "$(cat "$RUNNER_TEMP/marketplace-digest")" "dist/$asset" | sha256sum --check --strict
npm run verify:vsix
RELEASE_ASSET="$asset" python3 - <<'PY'
import json,os,zipfile,xml.etree.ElementTree as ET
m=json.load(open('vss-extension.json'))
assert m['public'] is True and m['publisher']=='pitinga' and m['id']=='azure-pipelines-tasks-grype'
with zipfile.ZipFile('dist/'+os.environ['RELEASE_ASSET']) as z:
    root=ET.fromstring(z.read('extension.vsixmanifest'))
    identity=next(x for x in root.iter() if x.tag.endswith('Identity'))
    assert identity.attrib['Id']==m['id'] and identity.attrib['Publisher']==m['publisher'] and identity.attrib['Version']==m['version']
    for c in m['contributions']:
        if c['type']!='ms.vss-distributed-task.task':continue
        name=c['properties']['name']
        task=json.loads(z.read(name+'/task.json'))
        current=json.load(open(name+'/task.json'))
        assert task['id']==current['id'] and task['version']==current['version']
        assert task['version']['Major']==0 and list(task['execution'])==['Node24']
print('Verified immutable GitHub Release VSIX and CI provenance; no rebuild.')
PY
