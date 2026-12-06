'use strict';
const test=require('node:test');const assert=require('node:assert/strict');
const fs=require('node:fs'),fsp=require('node:fs/promises'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
const {spawnSync}=require('node:child_process');
const {installTool}=require('../lib/installer');
const root=path.resolve(__dirname,'..');
test('Mock installer verifies SHA-256 and reuses cache',async()=>{
 const dir=await fsp.mkdtemp(path.join(os.tmpdir(),'grype-installer-test-'));
 const content=Buffer.from('verified mock archive');const hash=crypto.createHash('sha256').update(content).digest('hex');
 let downloads=0;const ver='0.122.1',file=`grype_${ver}_linux_amd64.tar.gz`;
 const release={tag_name:'v'+ver,prerelease:false,draft:false,assets:[{name:file,browser_download_url:'https://github.com/anchore/grype/releases/download/v'+ver+'/'+file},{name:`grype_${ver}_checksums.txt`,browser_download_url:'https://github.com/anchore/grype/releases/download/v'+ver+'/checksums'}]};
 const settings={platform:'linux',arch:'x64',resolveRelease:async()=>release,getText:async()=>`${hash}  ${file}\n`,request:async(_url,dest)=>{downloads++;await fsp.writeFile(dest,content);},extract:async(_archive,dest,tool)=>{await fsp.mkdir(dest,{recursive:true});const binary=path.join(dest,tool);await fsp.writeFile(binary,'mock');return binary;}};
 try{const a=await installTool('grype',ver,dir,settings);assert.equal(a.version,ver);assert.equal(a.cached,false);assert.equal(downloads,1);assert.ok(fs.existsSync(a.binary));
 const b=await installTool('grype',ver,dir,settings);assert.equal(b.cached,true);assert.equal(downloads,1);
 await fsp.writeFile(a.binary,'tampered');
 const repaired=await installTool('grype',ver,dir,settings);assert.equal(repaired.cached,false);assert.equal(downloads,2);assert.equal(await fsp.readFile(a.binary,'utf8'),'mock');
 await fsp.writeFile(path.join(path.dirname(a.binary),'.verified'),hash+'  '+file+'\n');
 assert.equal((await installTool('grype',ver,dir,settings)).cached,false);assert.equal(downloads,3);
 await fsp.rm(path.join(dir,'grype',ver,'linux-x64'),{recursive:true});
 await assert.rejects(()=>installTool('grype',ver,dir,{...settings,getText:async()=>`${'0'.repeat(64)}  ${file}\n`}),/SHA-256/);
 }finally{await fsp.rm(dir,{recursive:true,force:true});}
});
test('GrypeScan passes arrays without a shell and exports GRYPE_DB_AUTO_UPDATE',async()=>{
 if(process.platform==='win32')return;
 const dir=await fsp.mkdtemp(path.join(os.tmpdir(),'grype-run-test-'));
 try{
  const script=path.join(dir,'grype'),capture=path.join(dir,'args.json');
  await fsp.writeFile(script,`#!/usr/bin/env node\nif(process.argv[2]==='version'){console.log('Version: 0.122.1');process.exit(0);}require('node:fs').writeFileSync(process.env.CAPTURE_FILE,JSON.stringify({args:process.argv.slice(2),env:process.env.GRYPE_DB_AUTO_UPDATE}));\n`);await fsp.chmod(script,0o755);
  const out=spawnSync(process.execPath,[path.join(root,'GrypeScan/index.js')],{encoding:'utf8',cwd:dir,env:{...process.env,GRYPE_PATH:script,CAPTURE_FILE:capture,INPUT_WORKINGDIRECTORY:dir,INPUT_TARGET:'registry:image:test; echo SECRET',INPUT_OUTPUT:'json',INPUT_FAILON:'critical',GRYPE_DB_AUTO_UPDATE:'false'}});
  assert.equal(out.status,0,out.stdout+out.stderr);assert.match(out.stdout,/result=Succeeded/);
  const data=JSON.parse(await fsp.readFile(capture,'utf8'));
  assert.deepEqual(data.args,['--fail-on=critical','--output=json','--','registry:image:test; echo SECRET']);assert.equal(data.env,'false');
 }finally{await fsp.rm(dir,{recursive:true,force:true});}
});
test('GrypeScan preserves exit code 2 and marks Azure task failed',async()=>{
 if(process.platform==='win32')return;
 const dir=await fsp.mkdtemp(path.join(os.tmpdir(),'grype-fail-test-'));
 try{
  const script=path.join(dir,'grype');await fsp.writeFile(script,'#!/usr/bin/env node\nprocess.exit(2);\n');await fsp.chmod(script,0o755);
  const run=spawnSync(process.execPath,[path.join(root,'GrypeScan/index.js')],{encoding:'utf8',cwd:dir,env:{...process.env,GRYPE_PATH:script,INPUT_TARGET:'dir:.',INPUT_WORKINGDIRECTORY:dir,INPUT_FAILON:'high'}});
  assert.equal(run.status,1);assert.match(run.stdout,/exited with code 2/);assert.match(run.stdout,/result=Failed/);
 }finally{await fsp.rm(dir,{recursive:true,force:true});}
});
test('Optional Syft generates SBOM, passes sbom: to Grype and preserves requested file',async()=>{
 if(process.platform==='win32')return;
 const dir=await fsp.mkdtemp(path.join(os.tmpdir(),'grype-syft-e2e-'));
 try{
  const syft=path.join(dir,'syft'),grype=path.join(dir,'grype'),report=path.join(dir,'grype-argv.json'),sbom=path.join(dir,'results','bom.json');
  await fsp.writeFile(syft,`#!/usr/bin/env node\nif(process.argv[2]==='version'){console.log('Version: 1.57.2');process.exit(0);}const fs=require('node:fs'),p=require('node:path');const out=process.argv.find(x=>x.startsWith('--output=syft-json='))?.slice('--output=syft-json='.length);if(!out)process.exit(17);fs.mkdirSync(p.dirname(out),{recursive:true});fs.writeFileSync(out,'{"artifacts":[]}');\n`);
  await fsp.writeFile(grype,`#!/usr/bin/env node\nif(process.argv[2]==='version'){console.log('Version: 0.122.1');process.exit(0);}require('node:fs').writeFileSync(process.env.CAPTURE_FILE,JSON.stringify(process.argv.slice(2)));\n`);await fsp.chmod(syft,0o755);await fsp.chmod(grype,0o755);
  const run=spawnSync(process.execPath,[path.join(root,'GrypeScan/index.js')],{encoding:'utf8',cwd:dir,env:{...process.env,GRYPE_PATH:grype,SYFT_PATH:syft,CAPTURE_FILE:report,INPUT_TARGET:'dir:.',INPUT_EXCLUDE:'**/tmp/**',INPUT_SCOPE:'all-layers',INPUT_GENERATESBOM:'true',INPUT_SBOMFILE:sbom,INPUT_WORKINGDIRECTORY:dir}});
  assert.equal(run.status,0,run.stdout+run.stderr);
  const args=JSON.parse(await fsp.readFile(report,'utf8'));assert.deepEqual(args.slice(-2),['--','sbom:'+sbom]);assert.ok(fs.existsSync(sbom));
 }finally{await fsp.rm(dir,{recursive:true,force:true});}
});

test('Syft cache verifies executable hash and repairs a legacy or damaged marker',async()=>{
 const dir=await fsp.mkdtemp(path.join(os.tmpdir(),'syft-cache-'));
 try{
  const ver='1.57.2',file='syft_'+ver+'_linux_amd64.tar.gz',content=Buffer.from('archive'),hash=crypto.createHash('sha256').update(content).digest('hex');
  let downloads=0;
  const url='https://github.com/anchore/syft/releases/download/v'+ver+'/';
  const settings={platform:'linux',arch:'x64',resolveRelease:async()=>({tag_name:'v'+ver,assets:[{name:file,browser_download_url:url+file},{name:'syft_'+ver+'_checksums.txt',browser_download_url:url+'checksums'}]}),getText:async()=>hash+'  '+file,request:async(_,dest)=>{downloads++;await fsp.writeFile(dest,content);},extract:async(_,dest)=>{await fsp.mkdir(dest,{recursive:true});await fsp.writeFile(path.join(dest,'syft'),'binary');}};
  const first=await installTool('syft',ver,dir,settings);
  assert.equal((await installTool('syft',ver,dir,settings)).cached,true);
  await fsp.writeFile(path.join(path.dirname(first.binary),'.verified'),'bad');
  assert.equal((await installTool('syft',ver,dir,settings)).cached,false);
  await fsp.writeFile(first.binary,'tampered');
  assert.equal((await installTool('syft',ver,dir,settings)).cached,false);
  assert.equal(downloads,3);
 }finally{await fsp.rm(dir,{recursive:true,force:true});}
});
test('Report protection resolves canonical paths and hard links',async()=>{
 const {buildArgs,prepareReportPaths}=require('../GrypeScan/index');
 const dir=await fsp.mkdtemp(path.join(os.tmpdir(),'grype-path-'));
 try{
  const input=path.join(dir,'input.json');await fsp.writeFile(input,'original');
  const plan=(target,output)=>buildArgs(n=>({target,output}[n]||''));
  assert.throws(()=>prepareReportPaths(plan('file:input.json','json=./input.json'),dir),/must not overwrite/);
  await fsp.link(input,path.join(dir,'hard.json'));
  assert.throws(()=>prepareReportPaths(plan('file:input.json','json=hard.json'),dir),/must not overwrite/);
  if(process.platform!=='win32'){
   await fsp.symlink(input,path.join(dir,'alias.json'));
   assert.throws(()=>prepareReportPaths(plan('file:input.json','json=alias.json'),dir),/must not overwrite/);
   await fsp.symlink(dir,path.join(dir,'alias-dir'),'dir');
   assert.throws(()=>prepareReportPaths(plan('file:input.json','json=alias-dir/input.json'),dir),/must not overwrite/);
  }
  assert.deepEqual(prepareReportPaths(plan('file:input.json','json=reports/out.json'),dir),[path.join(dir,'reports','out.json')]);
  assert.equal(await fsp.readFile(input,'utf8'),'original');
 }finally{await fsp.rm(dir,{recursive:true,force:true});}
});
test('GrypeScan logs dynamic versions and reports even on threshold failure, not stale reports',async()=>{
 if(process.platform==='win32')return;
 const dir=await fsp.mkdtemp(path.join(os.tmpdir(),'grype-report-'));
 try{
  const script=path.join(dir,'grype'),report=path.join(dir,'report.json'),stale=path.join(dir,'stale.json');
  await fsp.writeFile(stale,'old');
  await fsp.writeFile(script,"#!/usr/bin/env node\nif(process.argv[2]==='version'){console.log('Version: 9.8.7');process.exit(0);}require('node:fs').writeFileSync(process.env.REPORT,'{}');process.exit(2);\n");
  await fsp.chmod(script,0o755);
  const r=spawnSync(process.execPath,[path.join(root,'GrypeScan/index.js')],{encoding:'utf8',cwd:dir,env:{...process.env,GRYPE_PATH:script,REPORT:report,INPUT_WORKINGDIRECTORY:dir,INPUT_TARGET:'dir:.',INPUT_OUTPUT:JSON.stringify(['json='+report,'sarif='+stale]),AGENT_VERSION:'4.999.1'}});
  assert.equal(r.status,1,r.stdout+r.stderr);
  assert.match(r.stdout,/Grype Version\s+: 9\.8\.7/);
  assert.ok(r.stdout.includes(script));assert.doesNotMatch(r.stdout,/Syft Version/);assert.doesNotMatch(r.stdout,/Azure Pipelines Grype Task/);
  assert.match(r.stdout,/Azure Pipelines Agent\s+: 4\.999\.1/);
  assert.ok(r.stdout.includes('Report saved: '+report));
  assert.ok(!r.stdout.includes('Report saved: '+stale));
  assert.match(r.stdout,/exited with code 2/);
 }finally{await fsp.rm(dir,{recursive:true,force:true});}
});

test('Asset size limit rejects oversized streams with an English error',async()=>{
 const {assetSizeLimiter}=require('../lib/installer');
 const {Readable,Writable}=require('node:stream'),{pipeline}=require('node:stream/promises');
 const sink=()=>new Writable({write(_chunk,_encoding,callback){callback();}});
 await pipeline(Readable.from([Buffer.alloc(2),Buffer.alloc(3)]),assetSizeLimiter(5),sink());
 await assert.rejects(pipeline(Readable.from([Buffer.alloc(3),Buffer.alloc(3)]),assetSizeLimiter(5),sink()),{message:'Asset exceeds the size limit.'});
});
