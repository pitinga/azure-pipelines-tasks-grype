'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {spawn,spawnSync}=require('node:child_process');
function parseArguments(line) {
  const result=[];let token='',quote=null,started=false;
  for(let i=0;i<line.length;i++) {
    const c=line[i];
    if(!quote && /\s/.test(c)){if(started){result.push(token);token='';started=false;}continue;}
    if(c==='"'||c==="'") {if(quote===c){quote=null;continue;} if(!quote){quote=c;started=true;continue;}}
    if(c==='\\' && quote!=="'" && i+1<line.length && (line[i+1]==='"'||(!quote&&/\s/.test(line[i+1])))) {token+=line[++i];started=true;continue;}
    token+=c;started=true;
  }
  if(quote)throw new Error('Unclosed quotation marks in additionalArguments.');
  if(started)result.push(token);
  return result;
}
function onPath(binary,env=process.env,platform=process.platform){const names=platform==='win32'?[binary+'.exe',binary]:[binary];for(const dir of (env.PATH||env.Path||'').split(path.delimiter)){if(!dir)continue;for(const name of names){const candidate=path.join(dir,name);if(fs.existsSync(candidate)&&fs.statSync(candidate).isFile())return candidate;}}return null;}
function locate(binary,env=process.env){const key=binary.toUpperCase()+'_PATH';const explicit=env[key];if(explicit){if(!fs.existsSync(explicit))throw new Error(`${key} does not exist: ${explicit}`);return explicit;}const found=onPath(binary,env);if(found)return found;throw new Error(`${binary} not found. Run GrypeInstaller@0 first in the same job.`);}
// Scope cancellation to the task invocation, without changing standalone library callers.
const {AsyncLocalStorage}=require('node:async_hooks');
const taskScope=new AsyncLocalStorage();
function currentSignal(){return taskScope.getStore();}
function cancellationError(){const error=Error('Task cancellation requested.');error.code='TASK_CANCELLED';return error;}
function checkCancellation(signal=currentSignal()){if(signal?.aborted)throw cancellationError();}
async function runTask(action){
 const controller=new AbortController();
 const signals=['SIGINT','SIGTERM',...(process.platform==='win32'?['SIGBREAK']:[])];
 const cancel=()=>controller.abort(cancellationError());
 for(const signal of signals)process.on(signal,cancel);
 try{return await taskScope.run(controller.signal,action);}
 finally{for(const signal of signals)process.removeListener(signal,cancel);}
}
function execute(cmd,args,options={}){
 const {signal=currentSignal(),...settings}=options;
 return new Promise((resolve,reject)=>{
  checkCancellation(signal);
  const child=spawn(cmd,args,{...settings,shell:false,stdio:settings.stdio||'inherit'});
  let timer,launchError,terminationError;
  const alive=()=>child.pid!==undefined&&child.exitCode===null&&child.signalCode===null;
  const terminate=(kind)=>{
   if(!alive())return;
   try{child.kill(kind);}catch(error){terminationError=error;}
  };
  const abort=()=>{
   // Wait for close before returning, so task cleanup cannot race an active child.
   terminate('SIGTERM');
   timer=setTimeout(()=>terminate('SIGKILL'),1000);
  };
  signal?.addEventListener('abort',abort,{once:true});
  child.once('error',error=>{launchError=error;});
  child.once('close',(code,terminationSignal)=>{
   clearTimeout(timer);
   signal?.removeEventListener('abort',abort);
   if(signal?.aborted){
    const error=cancellationError();
    if(terminationError)error.cause=terminationError;
    return reject(error);
   }
   if(launchError)return reject(launchError);
   if(code===0)return resolve();
   const error=Error(`${path.basename(cmd)} exited with code ${code??'unknown'}${terminationSignal?' (signal '+terminationSignal+')':''}.`);
   error.exitCode=code;reject(error);
  });
  if(signal?.aborted)abort();
 });
}

// Capture version output, not the scan output. Installers require an exact match.
function probeVersion(executable, args, options={}, launch=spawnSync) {
  checkCancellation();
  const {expected,...settings}=options;
  const result=launch(executable,args,{...settings,encoding:'utf8',timeout:30000,maxBuffer:1024*1024,shell:false,windowsHide:true,stdio:['ignore','pipe','pipe']});
  const version=result.status===0?String(result.stdout||'').match(/^\s*Version:\s*v?(\d+\.\d+\.\d+(?:[-+][A-Za-z0-9.-]+)?)\s*$/mi)?.[1]:undefined;
  if(expected!==undefined){
    if(result.stderr)process.stderr.write(result.stderr);
    if(result.error)throw result.error;
    if(result.status!==0)throw Error(path.basename(executable)+' version check failed (exit '+result.status+').');
    if(version!==expected)throw Error(path.basename(executable)+' version mismatch: expected '+expected+', found '+(version||'unknown')+'.');
  }
  return version||'unknown';
}
function versionBanner(fields) {
  const divider='='.repeat(78);
  const safe=value=>String(value).replace(/[\x00-\x1f\x7f]/g,c=>JSON.stringify(c).slice(1,-1));
  return [divider,...fields.map(([label,value])=>label.padEnd(21)+' : '+safe(value)),divider].join('\n');
}


module.exports={runTask,currentSignal,checkCancellation,probeVersion,versionBanner,parseArguments,onPath,locate,execute};
