'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const {spawn}=require('node:child_process'),{once}=require('node:events');
const {setTimeout:delay}=require('node:timers/promises');
const {execute,runTask,currentSignal}=require('../lib/cli');
async function ready(file){
 for(let i=0;i<200;i++){try{return Number(await fs.readFile(file,'utf8'));}catch(e){if(e.code!=='ENOENT')throw e;}await delay(25);}
 throw Error('Child did not start');
}
const worker="const fs=require('node:fs');process.on('SIGTERM',()=>{});process.on('SIGINT',()=>{});fs.writeFileSync(process.argv[1],String(process.pid));setInterval(()=>{},100);";
test('AbortSignal terminates a live native child before rejecting; no next child starts',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'cancel-native-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));
 const file=path.join(dir,'pid'),controller=new AbortController();
 const done=execute(process.execPath,['-e',worker,file],{signal:controller.signal,stdio:'ignore'});
 const rejection=assert.rejects(done,{code:'TASK_CANCELLED'});
 const pid=await ready(file);controller.abort();await rejection;
 assert.throws(()=>process.kill(pid,0),{code:'ESRCH'});
 await assert.rejects(execute(process.execPath,['-e','process.exit(0)'],{signal:controller.signal}),{code:'TASK_CANCELLED'});
});
test('task signal scope cleans up handlers on success',async()=>{
 const before=process.listenerCount('SIGINT');
 await runTask(async()=>{assert.ok(currentSignal());await execute(process.execPath,['-e','process.exit(0)'],{stdio:'ignore'});});
 assert.equal(process.listenerCount('SIGINT'),before);assert.equal(currentSignal(),undefined);
});
for(const signal of ['SIGINT','SIGTERM'])test('Task '+signal+' cancels active child and does not launch another',{skip:process.platform==='win32'},async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'task-cancel-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));
 const file=path.join(dir,'pid'),next=path.join(dir,'next');
 const script="const {runTask,execute}=require(process.argv[1]);runTask(async()=>{await execute(process.execPath,['-e',process.argv[2],process.argv[3]],{stdio:'ignore'});require('node:fs').writeFileSync(process.argv[4],'unexpected')}).catch(e=>{console.error(e.code);process.exitCode=1;});";
 const child=spawn(process.execPath,['-e',script,require.resolve('../lib/cli'),worker,file,next],{stdio:['ignore','ignore','pipe']});
 let out='';child.stderr.on('data',b=>out+=b);
 const exited=once(child,'close');
 const pid=await ready(file);child.kill(signal);
 assert.deepEqual(await exited,[1,null]);assert.match(out,/TASK_CANCELLED/);
 assert.throws(()=>process.kill(pid,0),{code:'ESRCH'});await assert.rejects(fs.stat(next),{code:'ENOENT'});
});

test('Version probe preserves exact version and unknown fallback',async()=>{
 const {probeVersion,VERSION_TIMEOUT_MS,VERSION_MAX_BUFFER}=require('../lib/cli');
 assert.equal(VERSION_TIMEOUT_MS,30000);assert.equal(VERSION_MAX_BUFFER,1024*1024);
 assert.equal(await probeVersion(process.execPath,['-e','console.log("Version: 1.2.3")'],{expected:'1.2.3'}),'1.2.3');
 await assert.rejects(probeVersion(process.execPath,['-e','console.log("Version: 1.2.3")'],{expected:'1.2.4'}),/mismatch/);
 assert.equal(await probeVersion(process.execPath,['-e','process.exit(2)']),'unknown');
 await assert.rejects(probeVersion(process.execPath,['-e','process.exit(2)'],{expected:'1.2.3'}),/failed/);
 await assert.rejects(probeVersion(process.execPath,['-e','process.stdout.write("x".repeat(1024*1024+1))'],{expected:'1.2.3'}),{code:'ENOBUFS'});
});
test('Cancellation during version probe stops direct child even for non-strict banner',async t=>{
 const {probeVersion}=require('../lib/cli');
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'cancel-version-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));
 const file=path.join(dir,'pid'),controller=new AbortController();
 const done=probeVersion(process.execPath,['-e',worker,file],{signal:controller.signal});
 const rejection=assert.rejects(done,{code:'TASK_CANCELLED'});
 const pid=await ready(file);controller.abort();await rejection;
 assert.throws(()=>process.kill(pid,0),{code:'ESRCH'});
});
test('Capture timeout terminates an unresponsive version child before rejection',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'timeout-version-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));
 const file=path.join(dir,'pid');
 const done=execute(process.execPath,['-e',worker,file],{capture:true,timeoutMs:1500});
 const rejected=assert.rejects(done,{code:'ETIMEDOUT'});
 const pid=await ready(file);await rejected;assert.throws(()=>process.kill(pid,0),{code:'ESRCH'});
});
test('Production installation lock budgets remain distinct',()=>{
 const {LOCK_BUDGETS}=require('../lib/installer');
 assert.deepEqual(LOCK_BUDGETS,{contentionMs:900000,permissionMs:2000,cleanupMs:2000,pollMs:500});
 assert.ok(Object.isFrozen(LOCK_BUDGETS));
});
test('Packaged CLI and installer mirrors match canonical sources',async()=>{
 const root=path.resolve(__dirname,'..');
 for(const task of ['GrypeInstaller','GrypeScan'])for(const file of ['ado.js','cli.js',...(task==='GrypeInstaller'?['installer.js']:[])]){
  assert.deepEqual(await fs.readFile(path.join(root,task,'lib',file)),await fs.readFile(path.join(root,'lib',file)));
 }
});
