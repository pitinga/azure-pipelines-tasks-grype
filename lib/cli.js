'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {spawn}=require('node:child_process');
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
// A single asynchronous process lifecycle is shared by scans, extraction and
// bounded version capture. Never complete until the direct child has closed.
function execute(cmd,args,options={}){
 const {signal=currentSignal(),capture=false,timeoutMs,maxBuffer=1024*1024,...settings}=options;
 return new Promise((resolve,reject)=>{
  checkCancellation(signal);
  const child=spawn(cmd,args,{...settings,shell:false,stdio:capture?['ignore','pipe','pipe']:(settings.stdio||'inherit')});
  let forceTimer,timeoutTimer,launchError,terminationError,stopError;
  const stdout=[],stderr=[];let outBytes=0,errBytes=0;
  const alive=()=>child.pid!==undefined&&child.exitCode===null&&child.signalCode===null;
  const terminate=(kind)=>{
   if(!alive())return;
   try{child.kill(kind);}catch(error){terminationError=error;}
  };
  const stop=(error)=>{
   if(stopError)return;
   stopError=error;
   terminate('SIGTERM');
   forceTimer=setTimeout(()=>terminate('SIGKILL'),1000);
  };
  const abort=()=>stop(cancellationError());
  const collect=(chunk,parts,isStdout)=>{
   if(isStdout)outBytes+=chunk.length;else errBytes+=chunk.length;
   if((isStdout?outBytes:errBytes)>maxBuffer){
    const error=Error('Version probe exceeded the output limit.');error.code='ENOBUFS';stop(error);return;
   }
   parts.push(chunk);
  };
  if(capture){
   child.stdout.on('data',chunk=>collect(chunk,stdout,true));
   child.stderr.on('data',chunk=>collect(chunk,stderr,false));
  }
  signal?.addEventListener('abort',abort,{once:true});
  child.once('error',error=>{launchError=error;});
  child.once('close',(code,terminationSignal)=>{
   clearTimeout(forceTimer);clearTimeout(timeoutTimer);
   signal?.removeEventListener('abort',abort);
   const output=capture?{status:code,stdout:Buffer.concat(stdout).toString('utf8'),stderr:Buffer.concat(stderr).toString('utf8')}:undefined;
   if(signal?.aborted){
    const error=cancellationError();
    if(terminationError)error.cause=terminationError;
    return reject(error);
   }
   if(stopError)return reject(stopError);
   if(launchError)return reject(launchError);
   if(capture)return resolve(output);
   if(code===0)return resolve();
   const error=Error(`${path.basename(cmd)} exited with code ${code??'unknown'}${terminationSignal?' (signal '+terminationSignal+')':''}.`);
   error.exitCode=code;reject(error);
  });
  if(timeoutMs!==undefined)timeoutTimer=setTimeout(()=>{
   const error=Error('Version probe timed out.');error.code='ETIMEDOUT';stop(error);
  },timeoutMs);
  if(signal?.aborted)abort();
 });
}
const VERSION_TIMEOUT_MS=30000;
const VERSION_MAX_BUFFER=1024*1024;
// Capture version output, not scan output. Installers require an exact match;
// non-strict scan banners still fall back to unknown for ordinary probe failures.
async function probeVersion(executable,args,options={},launch=execute){
 const {expected,signal=currentSignal(),...settings}=options;
 checkCancellation(signal);
 let result;
 try{
  result=await launch(executable,args,{...settings,signal,capture:true,timeoutMs:VERSION_TIMEOUT_MS,maxBuffer:VERSION_MAX_BUFFER,windowsHide:true});
 }catch(error){
  if(error.code==='TASK_CANCELLED'||signal?.aborted)throw cancellationError();
  if(expected!==undefined)throw error;
  return 'unknown';
 }
 checkCancellation(signal);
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


module.exports={VERSION_TIMEOUT_MS,VERSION_MAX_BUFFER,runTask,currentSignal,checkCancellation,probeVersion,versionBanner,parseArguments,onPath,locate,execute};
