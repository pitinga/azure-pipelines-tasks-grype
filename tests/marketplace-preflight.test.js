'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{spawnSync}=require('node:child_process');
const script=path.resolve(__dirname,'../.github/scripts/download-marketplace-vsix.sh');
test('Marketplace preflight accepts stable version changes and reports failed stages',{skip:process.platform!=='linux'},t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'marketplace-preflight-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const gh=path.join(dir,'gh');fs.writeFileSync(gh,'#!/bin/sh\nexit 42\n',{mode:0o755});
 const env={...process.env,GITHUB_REPOSITORY:'pitinga/azure-pipelines-tasks-grype',GITHUB_REF:'refs/heads/main',RUNNER_TEMP:dir,PATH:dir+path.delimiter+process.env.PATH};
 const run=(v,p=v,extra={})=>{
  fs.writeFileSync(path.join(dir,'vss-extension.json'),JSON.stringify({version:v}));fs.writeFileSync(path.join(dir,'package.json'),JSON.stringify({version:p}));
  return spawnSync('bash',[script],{cwd:dir,env:{...env,...extra},encoding:'utf8'});
 };
 for(const v of ['0.1.8','1.3.0','2.0.0','12.34.56']){
  const r=run(v);assert.equal(r.status,42,r.stderr);assert.ok(r.stdout.includes('extension version '+v));assert.match(r.stderr,/::error::Marketplace preflight failed: Fetch GitHub Release metadata/);
 }
 for(const v of ['1.3','1.3.0-rc.1','01.3.0','../1.3.0']){
  const r=run(v);assert.equal(r.status,1);assert.match(r.stderr,/Invalid extension version/);assert.doesNotMatch(r.stdout,/Checking immutable/);
 }
 const mismatch=run('1.3.0','1.2.6');assert.equal(mismatch.status,1);assert.match(mismatch.stderr,/Version mismatch/);
 const branch=run('1.3.0','1.3.0',{GITHUB_REF:'refs/heads/feature'});assert.equal(branch.status,1);assert.match(branch.stderr,/restricted to the expected repository and main branch/);
});
