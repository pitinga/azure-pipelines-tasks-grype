'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),{spawn}=require('node:child_process'),{once}=require('node:events');
const {installTool,withInstallLock,sha256}=require('../lib/installer');
async function fixture(t){const root=await fs.mkdtemp(path.join(os.tmpdir(),'anchore-lock-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));return root;}
const worker=String.raw`const fs=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto');const {installTool}=require(process.argv[1]);const [root,tool,ver]=process.argv.slice(2);const content=Buffer.from('mock archive'),digest=crypto.createHash('sha256').update(content).digest('hex'),name=tool+'_'+ver+'_linux_amd64.tar.gz',checksum=tool+'_'+ver+'_checksums.txt',url='https://github.com/anchore/'+tool+'/releases/download/v'+ver+'/';installTool(tool,ver,root,{platform:'linux',arch:'x64',lock:{timeoutMs:10000,pollMs:20},resolveRelease:async()=>({tag_name:'v'+ver,assets:[{name,browser_download_url:url+name},{name:checksum,browser_download_url:url+checksum}]}),getText:async()=>digest+'  '+name+'\n',request:async(_,dest)=>{await fs.appendFile(path.join(root,'downloads'),tool+' '+ver+'\n');await new Promise(r=>setTimeout(r,150));await fs.writeFile(dest,content);},extract:async(_,dest)=>{await fs.mkdir(dest);await fs.writeFile(path.join(dest,tool),'mock');}}).then(x=>console.log(JSON.stringify(x))).catch(e=>{console.error(e);process.exitCode=1});`;
function processInstall(root,tool,version){
 return new Promise((resolve,reject)=>{
  const child=spawn(process.execPath,['-e',worker,require.resolve('../lib/installer'),root,tool,version],{stdio:['ignore','pipe','pipe']});let stdout='',stderr='';
  child.stdout.on('data',x=>stdout+=x);child.stderr.on('data',x=>stderr+=x);
  child.once('error',reject);child.once('close',code=>{if(code!==0)return reject(Error(stderr||stdout));try{resolve(JSON.parse(stdout.trim().split(/\r?\n/).at(-1)));}catch(e){reject(e);}});
 });
}
for(const tool of ['grype','syft'])test(tool+' four processes download once and reuse verified cache',async t=>{
 const root=await fixture(t),ver='1.2.3';
 const results=await Promise.all(Array.from({length:4},()=>processInstall(root,tool,ver)));
 assert.equal(results.filter(x=>!x.cached).length,1);assert.equal(results.filter(x=>x.cached).length,3);
 assert.equal((await fs.readFile(path.join(root,'downloads'),'utf8')).trim(),tool+' '+ver);
 assert.equal(await fs.readFile(results[0].binary,'utf8'),'mock');
 assert.ok(!(await fs.readdir(path.dirname(path.dirname(results[0].binary)))).some(x=>x.endsWith('.install-lock')||x.startsWith('.'+tool+'-install-')));
});
test('different tool/version locks do not block each other',async t=>{
 const root=await fixture(t),a=path.join(root,'grype','1','linux-x64'),b=path.join(root,'syft','1','linux-x64'),c=path.join(root,'grype','2','linux-x64');
 await withInstallLock(a,async()=>{await withInstallLock(b,()=>{}, {timeoutMs:0});await withInstallLock(c,()=>{}, {timeoutMs:0});});
});
test('lock owner metadata, exception cleanup and fail-closed timeout',async t=>{
 const root=await fixture(t),target=path.join(root,'version');
 await assert.rejects(withInstallLock(target,async()=>{
  const owner=JSON.parse(await fs.readFile(target+'.install-lock/owner.json','utf8'));assert.equal(owner.pid,process.pid);assert.ok(owner.hostname&&owner.startedAt);
  await assert.rejects(withInstallLock(target,()=>assert.fail('lock stolen'),{timeoutMs:30,pollMs:10}),/Timeout/);
  throw Error('intentional');
 }),/intentional/);
 await fs.mkdir(target+'.install-lock');
 await assert.rejects(withInstallLock(target,()=>assert.fail('orphan stolen'),{timeoutMs:30,pollMs:10}),/Timeout/);
 assert.ok((await fs.stat(target+'.install-lock')).isDirectory());
});
test('invalid lock path is rejected without removal',async t=>{
 const root=await fixture(t),target=path.join(root,'version');
 await fs.writeFile(target+'.install-lock','invalid');
 await assert.rejects(withInstallLock(target,()=>assert.fail()),/Invalid/);
 assert.equal(await fs.readFile(target+'.install-lock','utf8'),'invalid');
});

test('Windows transient mkdir EPERM retries exclusive creation, never bypasses the lock',{skip:process.platform!=='win32'},async t=>{
 const target=path.join(await fixture(t),'target'),lock=target+'.install-lock';
 const realMkdir=fs.mkdir.bind(fs);let attempts=0,entered=0;
 t.mock.method(fs,'mkdir',async(p,...args)=>{
  if(p===lock && ++attempts<=2)throw Object.assign(Error('transient delete-pending'),{code:'EPERM'});
  return realMkdir(p,...args);
 });
 await withInstallLock(target,async()=>{
  entered++;assert.equal(JSON.parse(await fs.readFile(path.join(lock,'owner.json'),'utf8')).pid,process.pid);
 },{timeoutMs:1000,pollMs:10});
 assert.equal(attempts,3);assert.equal(entered,1);
 await assert.rejects(fs.lstat(lock),{code:'ENOENT'});
});
test('Windows persistent mkdir EPERM fails closed without invoking the action',{skip:process.platform!=='win32'},async t=>{
 const target=path.join(await fixture(t),'target'),lock=target+'.install-lock';
 const realMkdir=fs.mkdir.bind(fs);
 t.mock.method(fs,'mkdir',async(p,...args)=>{
  if(p===lock)throw Object.assign(Error('permission denied'),{code:'EPERM'});
  return realMkdir(p,...args);
 });
 await assert.rejects(withInstallLock(target,()=>assert.fail('lock bypassed'),{timeoutMs:60,pollMs:10}),{code:'EPERM'});
 await assert.rejects(fs.lstat(lock),{code:'ENOENT'});
});
test('Windows EPERM on an existing owner waits and never steals the directory',{skip:process.platform!=='win32'},async t=>{
 const target=path.join(await fixture(t),'target'),lock=target+'.install-lock';
 await fs.mkdir(lock,{recursive:true});
 const owner=path.join(lock,'owner.json');await fs.writeFile(owner,'original-owner');
 const realMkdir=fs.mkdir.bind(fs);
 t.mock.method(fs,'mkdir',async(p,...args)=>{
  if(p===lock)throw Object.assign(Error('existing directory'),{code:'EPERM'});
  return realMkdir(p,...args);
 });
 await assert.rejects(withInstallLock(target,()=>assert.fail('lock stolen'),{timeoutMs:60,pollMs:10}),/waiting for installation lock/);
 assert.equal(await fs.readFile(owner,'utf8'),'original-owner');
});
test('Windows EPERM cannot disguise an invalid lock file',{skip:process.platform!=='win32'},async t=>{
 const target=path.join(await fixture(t),'target'),lock=target+'.install-lock';
 await fs.mkdir(path.dirname(target),{recursive:true});await fs.writeFile(lock,'invalid');
 const realMkdir=fs.mkdir.bind(fs);
 t.mock.method(fs,'mkdir',async(p,...args)=>{
  if(p===lock)throw Object.assign(Error('permission denied'),{code:'EPERM'});
  return realMkdir(p,...args);
 });
 await assert.rejects(withInstallLock(target,()=>assert.fail('invalid lock bypassed'),{timeoutMs:100,pollMs:10}),/Invalid/);
 assert.equal(await fs.readFile(lock,'utf8'),'invalid');
});

test('Windows ten concurrent installers reuse one verified download',{skip:process.platform!=='win32'},async t=>{
 const root=await fixture(t);
 const outcomes=await Promise.allSettled(Array.from({length:10},()=>processInstall(root,'grype','1.2.3')));
 for(const o of outcomes)assert.equal(o.status,'fulfilled',String(o.reason));
 const rows=outcomes.map(o=>o.value);
 assert.equal(rows.filter(x=>!x.cached).length,1);
 assert.equal(rows.filter(x=>x.cached).length,9);
 assert.equal((await fs.readFile(path.join(root,'downloads'),'utf8')).trim(),'grype 1.2.3');
});
test('Windows retries owned lock cleanup after transient EPERM',{skip:process.platform!=='win32'},async t=>{
 const target=path.join(await fixture(t),'target'),lock=target+'.install-lock',owner=path.join(lock,'owner.json');
 const unlink=fs.unlink.bind(fs),rmdir=fs.rmdir.bind(fs);let u=0,r=0;
 t.mock.method(fs,'unlink',async(p,...a)=>{if(p===owner&&++u<=2)throw Object.assign(Error('transient'),{code:'EPERM'});return unlink(p,...a);});
 t.mock.method(fs,'rmdir',async(p,...a)=>{if(p===lock&&++r<=2)throw Object.assign(Error('transient'),{code:'EPERM'});return rmdir(p,...a);});
 assert.equal(await withInstallLock(target,async()=>42,{pollMs:10}),42);
 assert.equal(u,3);assert.equal(r,3);await assert.rejects(fs.lstat(lock),{code:'ENOENT'});
});
test('Windows persistent cleanup denial preserves action error and leaves lock closed',{skip:process.platform!=='win32'},async t=>{
 const target=path.join(await fixture(t),'target'),lock=target+'.install-lock',rmdir=fs.rmdir.bind(fs);
 t.mock.method(fs,'rmdir',async(p,...a)=>{if(p===lock)throw Object.assign(Error('denied'),{code:'EPERM'});return rmdir(p,...a);});
 await assert.rejects(withInstallLock(target,async()=>{throw Error('original action error');},{cleanupTimeoutMs:50,pollMs:10}),/original action error; installation lock cleanup failed/);
 assert.ok((await fs.lstat(lock)).isDirectory());
 await assert.rejects(withInstallLock(target,()=>assert.fail('lock stolen'),{timeoutMs:40,pollMs:10}),/waiting for installation lock/);
});
test('cleanup never recursively removes unexpected lock contents',async t=>{
 const target=path.join(await fixture(t),'target'),lock=target+'.install-lock';
 await assert.rejects(withInstallLock(target,async()=>{await fs.writeFile(path.join(lock,'unexpected'),'retain');}),error=>['ENOTEMPTY','EEXIST'].includes(error.code));
 assert.equal(await fs.readFile(path.join(lock,'unexpected'),'utf8'),'retain');
});
