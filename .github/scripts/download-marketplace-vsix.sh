#!/usr/bin/env bash
set -Eeuo pipefail
stage="Initialize Marketplace preflight"
trap 'rc=$?; printf "::error::Marketplace preflight failed: %s (exit %s, line %s).\n" "$stage" "$rc" "$LINENO" >&2; exit "$rc"' ERR
fail() { printf '::error::%s\n' "$1" >&2; exit 1; }
stage="Validate repository and branch"
[[ "${GITHUB_REPOSITORY:-}" == pitinga/azure-pipelines-tasks-grype && "${GITHUB_REF:-}" == refs/heads/main ]] || fail "Marketplace preflight is restricted to the expected repository and main branch."
stage="Read and validate extension version"
version=$(node -p "require('./vss-extension.json').version")
[[ "$version" =~ ^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$ ]] || fail "Invalid extension version in vss-extension.json; expected stable X.Y.Z."
pkgversion=$(node -p "require('./package.json').version")
[[ "$version" == "$pkgversion" ]] || fail "Version mismatch: vss-extension.json and package.json must contain the same version."
printf 'Marketplace preflight: extension version %s\n' "$version"
asset="pitinga.azure-pipelines-tasks-grype-$version.vsix"
tag="v$version"
stage="Fetch GitHub Release metadata"
printf 'Checking immutable GitHub Release %s and VSIX %s\n' "$tag" "$asset"
gh api "repos/$GITHUB_REPOSITORY/releases/tags/$tag" > "$RUNNER_TEMP/marketplace-release.json"
stage="Fetch Git tag metadata"
gh api "repos/$GITHUB_REPOSITORY/git/ref/tags/$tag" > "$RUNNER_TEMP/marketplace-tag.json"
stage="Validate release metadata, asset digest and tag provenance"
RELEASE_ASSET="$asset" RELEASE_VERSION="$version" python3 - <<'PY'
import json,os,re
from pathlib import Path
tmp=Path(os.environ['RUNNER_TEMP'])
r=json.loads((tmp/'marketplace-release.json').read_text())
tag=json.loads((tmp/'marketplace-tag.json').read_text())
assert not r['draft'] and not r['prerelease'], "Release must be final, not draft or prerelease."
assert r['tag_name']=='v'+os.environ['RELEASE_VERSION'], "Release tag does not match extension version."
assert tag['object']['type']=='commit', "Expected a lightweight tag referencing a commit."
body=r['body']
run=re.search(r'^CI run: (\d+)$',body,re.M)
sha=re.search(r'^Source commit: ([0-9a-f]{40})$',body,re.M)
digest=re.search(r'^SHA-256: ([0-9a-f]{64})$',body,re.M)
assert run and sha and digest and tag['object']['sha']==sha[1], "Release CI run, commit or SHA-256 metadata missing or tag commit mismatched."
assets=[a for a in r['assets'] if a['name']==os.environ['RELEASE_ASSET']]
assert len(assets)==1 and assets[0]['state']=='uploaded', "Expected exactly one uploaded VSIX asset with the required name."
assert assets[0]['digest']=='sha256:'+digest[1], "Release asset digest differs from release notes SHA-256."
(tmp/'marketplace-run-id').write_text(run[1])
(tmp/'marketplace-sha').write_text(sha[1])
(tmp/'marketplace-digest').write_text(digest[1])
PY
run_id=$(cat "$RUNNER_TEMP/marketplace-run-id")
stage="Fetch approved CI run metadata"
gh api "repos/$GITHUB_REPOSITORY/actions/runs/$run_id" > "$RUNNER_TEMP/marketplace-ci.json"
stage="Validate approved CI run and source commit"
python3 - <<'PY'
import json,os
from pathlib import Path
tmp=Path(os.environ['RUNNER_TEMP'])
r=json.loads((tmp/'marketplace-ci.json').read_text())
assert r['name'] in ('Validate and Package', 'Validate and package Grype and Syft VSIX', 'Validate and package Grype + Syft VSIX'), "Unexpected CI workflow name."
assert r['status']=='completed' and r['conclusion']=='success', "Approved CI run is not completed successfully."
assert r['head_sha']==(tmp/'marketplace-sha').read_text(), "CI source commit differs from release tag commit."
assert r['head_branch']=='main' and r['head_repository']['full_name']==os.environ['GITHUB_REPOSITORY'], "CI did not run on the expected repository and main branch."
assert r['event'] in ('push','workflow_dispatch'), "PR runs cannot authorize Marketplace publication."
PY
stage="Download exact release VSIX"
mkdir -p dist
gh release download "$tag" --repo "$GITHUB_REPOSITORY" --pattern "$asset" --dir dist
stage="Verify downloaded VSIX SHA-256"
printf '%s  %s\n' "$(cat "$RUNNER_TEMP/marketplace-digest")" "dist/$asset" | sha256sum --check --strict
stage="Validate VSIX package contents"
npm run verify:vsix
stage="Validate VSIX manifest and task identities"
RELEASE_ASSET="$asset" python3 - <<'PY'
import json,os,zipfile,xml.etree.ElementTree as ET
m=json.load(open('vss-extension.json'))
assert m['public'] is True and m['publisher']=='pitinga' and m['id']=='azure-pipelines-tasks-grype', "Source manifest identity or public flag mismatch."
with zipfile.ZipFile('dist/'+os.environ['RELEASE_ASSET']) as z:
    root=ET.fromstring(z.read('extension.vsixmanifest'))
    identity=next(x for x in root.iter() if x.tag.endswith('Identity'))
    assert identity.attrib['Id']==m['id'] and identity.attrib['Publisher']==m['publisher'] and identity.attrib['Version']==m['version'], "VSIX identity, publisher or version mismatch."
    for c in m['contributions']:
        if c['type']!='ms.vss-distributed-task.task':continue
        name=c['properties']['name']
        task=json.loads(z.read(name+'/task.json'))
        current=json.load(open(name+'/task.json'))
        assert task['id']==current['id'] and task['version']==current['version'], "VSIX task ID or version mismatch."
        assert task['version']['Major']==0 and list(task['execution'])==['Node24'], "Unexpected VSIX task major or runtime."
print('Verified immutable GitHub Release VSIX and CI provenance; no rebuild.')
PY

printf 'Marketplace preflight passed: verified release %s, approved CI and VSIX integrity.\n' "$tag"
