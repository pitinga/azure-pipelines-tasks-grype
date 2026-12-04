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
