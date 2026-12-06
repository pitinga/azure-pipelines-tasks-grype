'use strict';
// Manual CI smoke test: run actual, SHA256-verified downloads of both Anchore
// binaries, then check a real Syft->Grype SBOM scan (when enabled).
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const { spawn } = require('node:child_process');
const assert = require('node:assert/strict');
const { installTool } = require('../lib/installer');
const { execute } = require('../lib/cli');
const { verify } = require('./check-grype-contract');

async function main() {
  if (Number(process.versions.node.split('.')[0]) !== 24) {
    throw new Error('Smoke test requires Node 24.');
  }
  const directory = await fsp.mkdtemp(path.join(os.tmpdir(), 'grype-syft-real-'));
  try {
    const versions = {
      grype: process.env.GRYPE_VERSION_REQUESTED || 'latest',
      syft: process.env.SYFT_VERSION_REQUESTED || 'latest',
    };
    const binaries = {};
    for (const tool of ['grype', 'syft']) {
      // Resolve once, then install the exact same release in two independent Node processes.
      const resolved=await require('../lib/installer').resolveRelease(tool,versions[tool]);
      const pinned=resolved.tag_name.slice(1);
      const worker=()=>new Promise((resolve,reject)=>{
        const child=spawn(process.execPath,[__filename,'--install-worker',tool,pinned,directory],{stdio:['ignore','pipe','pipe']});
        let out='',err='';
        child.stdout.on('data',b=>out+=b);child.stderr.on('data',b=>err+=b);
        child.once('error',reject);
        child.once('close',code=>{
          console.log(out);if(err)console.error(err);
          if(code!==0)return reject(Error('Install worker failed: '+code));
          try{resolve(JSON.parse(out.split(/\r?\n/).find(x=>x.startsWith('INSTALL_RESULT ')).slice(15)));}catch(e){reject(e);}
        });
      });
      const results=await Promise.allSettled([worker(),worker()]);
      if(results.some(x=>x.status==='rejected'))throw results.find(x=>x.status==='rejected').reason;
      const installs=results.map(x=>x.value);
      assert.equal(installs.filter(x=>!x.cached).length,1);
      assert.equal(installs.filter(x=>x.cached).length,1);
      assert.equal(installs[0].binary,installs[1].binary);
      const found=installs[0];
      console.log('PASS: '+tool+' concurrent install: one download and one verified cache reuse.');
      binaries[tool] = found.binary;
      await execute(found.binary, ['version']);
      console.log(`PASS: ${tool} ${found.version} ${process.platform}/${process.arch} (checksum verified).`);
    }

    verify(binaries.grype);

    if (process.env.SMOKE_THRESHOLD === 'true') {
      const fixture=path.join(directory,'threshold-fixture'),clean=path.join(directory,'clean-fixture'),db=path.join(directory,'threshold-db');
      await fsp.mkdir(fixture);await fsp.mkdir(clean);
      await fsp.writeFile(path.join(clean,'README.txt'),'No packages.');
      const jar=path.join(fixture,'log4j-core-2.14.1.jar');
      await execute(process.platform==='win32'?'curl.exe':'curl',['-fLsS','--retry','3','https://repo.maven.apache.org/maven2/org/apache/logging/log4j/log4j-core/2.14.1/log4j-core-2.14.1.jar','-o',jar]);
      const env={...process.env,GRYPE_DB_CACHE_DIR:db,GRYPE_DB_AUTO_UPDATE:'true',GRYPE_CHECK_FOR_APP_UPDATE:'false'};
      await execute(binaries.grype,['db','update'],{env});
      await execute(binaries.grype,['db','status'],{env});
      env.GRYPE_DB_AUTO_UPDATE='false';
      const nativeReport=path.join(directory,'native-threshold.json');
      await assert.rejects(execute(binaries.grype,['dir:'+fixture,'--fail-on','critical','--output','json','--file',nativeReport],{env}),{exitCode:2});
      assert.ok(JSON.parse(await fsp.readFile(nativeReport,'utf8')).matches.some(m=>m.artifact.name.includes('log4j-core')));
      const runTask=(target,report)=>new Promise((resolve,reject)=>{
        const child=spawn(process.execPath,[path.resolve(__dirname,'../GrypeScan/index.js')],{cwd:fixture,env:{...env,GRYPE_PATH:binaries.grype,INPUT_TARGET:'dir:'+target,INPUT_FAILON:'critical',INPUT_OUTPUT:'json',INPUT_FILE:report,INPUT_WORKINGDIRECTORY:fixture},stdio:['ignore','pipe','pipe']});
        let output='';child.stdout.on('data',b=>output+=b);child.stderr.on('data',b=>output+=b);child.once('error',reject);child.once('close',code=>resolve({code,output}));
      });
      const report=path.join(directory,'task-threshold.json'),failed=await runTask(fixture,report);
      assert.equal(failed.code,1,failed.output);assert.match(failed.output,/exited with code 2/);assert.match(failed.output,/task.complete result=Failed/);assert.match(failed.output,/Report saved:/);
      assert.ok(JSON.parse(await fsp.readFile(report,'utf8')).matches.some(m=>m.artifact.name.includes('log4j-core')));
      const cleanReport=path.join(directory,'clean-threshold.json'),passed=await runTask(clean,cleanReport);
      assert.equal(passed.code,0,passed.output);assert.match(passed.output,/task.complete result=Succeeded/);assert.equal((JSON.parse(await fsp.readFile(cleanReport,'utf8')).matches||[]).length,0);
      console.log('PASS: real Grype critical threshold, task failure, report preservation, and clean success.');
    }

    if (process.env.SMOKE_FULL_SCAN === 'true') {
      const project = path.resolve(__dirname, '..');
      const sbom = path.join(directory, 'project-sbom.json');
      const report = path.join(directory, 'grype-results.json');
      await execute(binaries.syft, [`dir:${project}`, '-o', `syft-json=${sbom}`]);
      if (!fs.existsSync(sbom) || fs.statSync(sbom).size < 2) {
        throw new Error('Syft did not produce a valid SBOM in smoke test.');
      }
      await execute(binaries.grype, ['--output', 'json', '--file', report, '--', `sbom:${sbom}`]);
      const parsed = JSON.parse(await fsp.readFile(report, 'utf8'));
      if (!Array.isArray(parsed.matches)) throw new Error('Grype did not produce JSON with matches.');
      console.log(`PASS: Syft->Grype with real database (${parsed.matches.length} matches).`);
    }
  } finally {
    // Windows can retain a transient executable handle after the process exits.
    // Retry only the documented transient filesystem errors; persistent failures still fail CI.
    await fsp.rm(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 250 });
  }
}

if (require.main === module) (process.argv[2]==='--install-worker'
  ? installTool(process.argv[3],process.argv[4],process.argv[5]).then(x=>console.log('INSTALL_RESULT '+JSON.stringify(x)))
  : main()).catch(error => {
  console.error(`Smoke test error: ${error.message}`);
  process.exitCode = 1;
});
module.exports = { main };
