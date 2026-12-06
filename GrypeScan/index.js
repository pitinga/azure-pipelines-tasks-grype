'use strict';
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const crypto=require('node:crypto');
const ado=require('./lib/ado');
const {locate,execute,probeVersion,versionBanner}=require('./lib/cli');

// Native CLI contract shared with gradle-plugin-grype. No semantic aliases.
const NATIVE=["addCpesIfNone","all","byCve","config","distro","exclude","failOn","file","from","help","ignoreStates","name","onlyFixed","onlyNotfixed","output","platform","profile","quiet","scope","showSuppressed","sortBy","template","verbose","version","vex","load","packages","vulns","broadCpeMatching","ecosystem","fixedState","limit","modifiedAfter","pkg","provider","publishedAfter","vuln","id"];
const BOOLEAN=new Set(["addCpesIfNone","all","byCve","help","onlyFixed","onlyNotfixed","quiet","showSuppressed","version","load","packages","vulns","broadCpeMatching"]);
const REPEAT=new Set(["config","distro","exclude","from","ignoreStates","output","profile","vex","fixedState","pkg","provider","vuln","id"]);
function nativeName(name){
 if(!/^[a-z][a-zA-Z0-9]*$/.test(name))throw new Error('Use camelCase Grype properties: '+name);
 return name.replace(/[A-Z]/g,c=>'-'+c.toLowerCase());
}
function list(value){
 if(value===undefined||value===null||value==='')return [];
 if(Array.isArray(value))return value;
 if(typeof value==='string'&&value.trimStart().startsWith('[')){
  const parsed=JSON.parse(value);
  if(!Array.isArray(parsed))throw new Error('Expected JSON array');
  return parsed;
 }
 return String(value).split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
}
function scalar(value){
 if(value===null||!['string','boolean','number'].includes(typeof value))throw new Error('Expected scalar Grype option value');
 return String(value);
}
function flagArgs(name,value){
 const flag=nativeName(name);
 const values=Array.isArray(value)?value:[value];
 return values.map(item=>{
  let v=scalar(item);
  if(BOOLEAN.has(name)&&!['true','false'].includes(v))throw new Error(name+' accepts true or false');
  if(name==='verbose'&&!/^\d+$/.test(v))throw new Error('verbose requires a nonnegative count');
  return '--'+flag+'='+v;
 });
}
function buildArgs(read=ado.input){
 const commandText=read('command');
 const command=Array.isArray(commandText)||String(commandText).trimStart().startsWith('[')?list(commandText).map(scalar):String(commandText||'').trim().split(/\s+/).filter(Boolean);
 if(command.some(x=>!x||x.startsWith('-')))throw new Error('command must contain subcommand names, not flags');
 const opts=new Map();
 for(const name of NATIVE){
  const v=read(name);
  if(v!==undefined&&v!==null&&v!=='')opts.set(name,REPEAT.has(name)?list(v):v);
 }
 const extra=read('options');
 if(extra){
  const obj=JSON.parse(extra);
  if(!obj||typeof obj!=='object'||Array.isArray(obj))throw new Error('options must be a JSON object');
  for(const [name,value] of Object.entries(obj)){
   nativeName(name);
   if(opts.has(name))throw new Error('Duplicate Grype option: '+name);
   if(value!==null)opts.set(name,value);
  }
 }
 const target=read('target')||'';
 const positional=list(read('arguments')).map(scalar);
 if(target)positional.push(scalar(target));
 const args=[...command,...[...opts].flatMap(([n,v])=>flagArgs(n,v))];
 if(positional.length)args.push('--',...positional);
 return {args,command,opts,target,positional};
}
function syftPlan(plan,sbomPath){
 if(plan.command.length||!plan.target||plan.positional.length!==1||String(plan.target).startsWith('sbom:')||['help','version'].some(n=>String(plan.opts.get(n))==='true'))
  throw new Error('generateSbom requires a single non-SBOM scan target');
 const catalog=new Set(['from','exclude','scope','platform','name']);
 const syftArgs=[...[...plan.opts].filter(([n])=>catalog.has(n)).flatMap(([n,v])=>flagArgs(n==='name'?'sourceName':n,v)),'--output=syft-json='+sbomPath,'--',plan.target];
 // Cataloging flags belong to Syft once Grype is given a finished SBOM.
 const grypeArgs=[...[...plan.opts].filter(([n])=>!catalog.has(n)).flatMap(([n,v])=>flagArgs(n,v)),'--','sbom:'+sbomPath];
 return {syftArgs,grypeArgs};
}
// Resolve existing symlinks, including ancestors of a report not yet created.
// Reject dangling symlinks instead of following an ambiguous destination.
function canonicalPath(filename){
 const full=path.resolve(filename);
 try{fs.lstatSync(full);return fs.realpathSync.native(full);}
 catch(error){
  if(error.code!=='ENOENT')throw error;
  try{fs.lstatSync(full);throw new Error('Dangling symlink: '+full);}
  catch(e){if(e.code!=='ENOENT')throw e;}
  const parent=path.dirname(full);
  if(parent===full)throw error;
  return path.join(canonicalPath(parent),path.basename(full));
 }
}
function sameFile(a,b){
 const x=canonicalPath(a),y=canonicalPath(b);
 const key=v=>process.platform==='win32'?v.toLowerCase():v;
 if(key(x)===key(y))return true;
 try{const s=fs.statSync(x,{bigint:true}),t=fs.statSync(y,{bigint:true});
  return s.ino!==0n&&s.dev===t.dev&&s.ino===t.ino;
 }catch(e){if(e.code==='ENOENT')return false;throw e;}
}
function localTarget(value,cwd){
 const text=String(value);
 const local=text.replace(/^(dir|file|sbom|docker-archive|oci-archive|oci-dir|singularity|zarf):/,'');
 if(local===text&&/^[a-z][a-z0-9+.-]*:/i.test(text)&&!path.isAbsolute(text))return null;
 return path.resolve(cwd,local);
}
function protectedInputs(plan,cwd){
 const files=plan.positional.map(v=>localTarget(v,cwd)).filter(Boolean);
 for(const name of ['config','vex','template'])for(const v of [].concat(plan.opts.get(name)||[])){
  const local=localTarget(v,cwd);if(local)files.push(local);
 }
 return files;
}
function prepareReportPaths(plan,cwd,extraProtected=[]){
 const outputs=[].concat(plan.opts.get('file')||[]);
 for(const output of [].concat(plan.opts.get('output')||[])){
  const i=String(output).indexOf('=');
  if(i>=0)outputs.push(String(output).slice(i+1));
 }
 const protectedPaths=[...extraProtected.map(p=>path.resolve(cwd,p)),...protectedInputs(plan,cwd)];
 const destinations=[...new Set(outputs.filter(Boolean).map(p=>path.resolve(cwd,String(p))))];
 // Check every destination before creating directories or starting either tool.
 for(const dest of destinations){
  if(protectedPaths.some(input=>sameFile(dest,input)))throw new Error('Report must not overwrite scan target, input or SBOM: '+dest);
 }
 for(const dest of destinations)fs.mkdirSync(path.dirname(dest),{recursive:true});
 return destinations;
}
function reportStamp(file){
 try{const s=fs.statSync(file,{bigint:true});return s.isFile()?[s.dev,s.ino,s.size,s.mtimeNs,s.ctimeNs].join(':'):null;}
 catch(e){if(e.code==='ENOENT')return null;throw e;}
}
function logReports(before){
 for(const [file,stamp] of before){
  const after=reportStamp(file);
  if(after!==null&&after!==stamp)console.log('Report saved: '+file);
  else console.log('##vso[task.logissue type=warning;]'+ado.escapeVso('Report not created or updated: '+file));
 }
}
function binaryVersion(executable,cwd,env){
 return probeVersion(executable,['version'],{cwd,env});
}
async function logVersionHeader(grype,syft,cwd,env){
 const fields=[['Grype Version',await binaryVersion(grype,cwd,env)],['Grype Path',grype]];
 if(syft)fields.push(['Syft Version',await binaryVersion(syft,cwd,env)],['Syft Path',syft]);
 fields.push(['Node.js Version',process.versions.node],['Azure Pipelines Agent',env.AGENT_VERSION||'unknown']);
 console.log(versionBanner(fields));
}
function managedEnvironment(plan,env=process.env){
 const directory=env.PITINGA_GRYPE_DB_DIR;
 if(!directory||env.GRYPE_DB_CACHE_DIR||env.GRYPE_CONFIG||plan.opts.has('config')||plan.opts.has('profile'))return env;
 const result={...env,GRYPE_DB_CACHE_DIR:directory};
 if(!plan.command.length&&!['help','version'].some(n=>String(plan.opts.get(n)).toLowerCase()==='true'))result.GRYPE_DB_AUTO_UPDATE ??= 'false';
 return result;
}
async function main(){try{
 const cwd=ado.validDirectory(ado.input('workingDirectory',process.env.SYSTEM_DEFAULTWORKINGDIRECTORY||process.cwd()));
 const plan=buildArgs();if(process.env.PITINGA_GRYPE_DB_DIR&&!process.env.GRYPE_PATH)throw Error('Prepared Grype cache requires GRYPE_PATH from GrypeInstaller in the same job.');
 const grype=path.resolve(locate('grype'));const env=managedEnvironment(plan);
 let sbomPath=null,removeSbom=false;
 try{
  let args=plan.args,reports=[],syft=null;
  if(ado.flag('generateSbom')){
   const requested=ado.input('sbomFile');
   sbomPath=requested?path.resolve(cwd,requested):path.join(process.env.AGENT_TEMPDIRECTORY||os.tmpdir(),'grype-syft-'+crypto.randomUUID()+'.json');
   const prepared=syftPlan(plan,sbomPath);
   if(protectedInputs(plan,cwd).some(input=>sameFile(sbomPath,input)))throw new Error('SBOM must not overwrite scan target or input');
   reports=prepareReportPaths(plan,cwd,[sbomPath]);
   if(process.env.PITINGA_GRYPE_DB_DIR&&!process.env.SYFT_PATH)throw Error('Prepared Grype cache requires SYFT_PATH when generating an SBOM.');
   syft=path.resolve(locate('syft'));
   await logVersionHeader(grype,syft,cwd,env);
   removeSbom=!requested;fs.mkdirSync(path.dirname(sbomPath),{recursive:true});
   await execute(syft,prepared.syftArgs,{cwd,env});
   if(!fs.existsSync(sbomPath)||fs.statSync(sbomPath).size===0)throw new Error('Syft did not produce a valid SBOM');
   args=prepared.grypeArgs;
  }else{
   reports=prepareReportPaths(plan,cwd);
   await logVersionHeader(grype,null,cwd,env);
  }
  const before=new Map(reports.map(file=>[file,reportStamp(file)]));
  try{await execute(grype,args,{cwd,env});}
  catch(error){if(error.exitCode===2)logReports(before);throw error;}
  logReports(before);
  ado.complete('Grype completed.');
 }finally{if(sbomPath&&removeSbom&&fs.existsSync(sbomPath))fs.rmSync(sbomPath,{force:true});}
}catch(error){ado.failed(error);}}
if(require.main===module)require('./lib/cli').runTask(main);
module.exports={NATIVE,BOOLEAN,REPEAT,nativeName,list,flagArgs,buildArgs,syftPlan,prepareReportPaths,canonicalPath,sameFile,logReports,binaryVersion,managedEnvironment,main};
