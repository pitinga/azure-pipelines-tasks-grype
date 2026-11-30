'use strict';
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const crypto=require('node:crypto');
const ado=require('./lib/ado');
const {locate,execute}=require('./lib/cli');

// Native CLI contract shared with gradle-plugin-grype. No semantic aliases.
const NATIVE=["addCpesIfNone","byCve","config","distro","exclude","failOn","file","from","help","ignoreStates","name","onlyFixed","onlyNotfixed","output","platform","profile","quiet","scope","showSuppressed","sortBy","template","verbose","version","vex","load","packages","vulns","broadCpeMatching","ecosystem","fixedState","limit","modifiedAfter","pkg","provider","publishedAfter","vuln","id"];
const BOOLEAN=new Set(["addCpesIfNone","byCve","help","onlyFixed","onlyNotfixed","quiet","showSuppressed","version","load","packages","vulns","broadCpeMatching"]);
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
function prepareReportPaths(plan,cwd,extraProtected=[]){
 const outputs=[];
 if(plan.opts.has('file'))outputs.push(...[].concat(plan.opts.get('file')));
 for(const output of [].concat(plan.opts.get('output')||[])){
  const i=String(output).indexOf('=');
  if(i>=0)outputs.push(String(output).slice(i+1));
 }
 const resolve=p=>path.resolve(cwd,String(p));
 const protectedPaths=extraProtected.map(resolve);
 if(plan.target){
  const local=String(plan.target).replace(/^(dir|file|sbom|docker-archive|oci-archive|oci-dir|singularity):/,'');
  protectedPaths.push(resolve(local));
 }
 for(const output of outputs.filter(Boolean)){
  const dest=resolve(output);
  if(protectedPaths.includes(dest))throw new Error('Report must not overwrite scan target or SBOM');
  fs.mkdirSync(path.dirname(dest),{recursive:true});
 }
}
async function main(){try{
 const cwd=ado.validDirectory(ado.input('workingDirectory',process.env.SYSTEM_DEFAULTWORKINGDIRECTORY||process.cwd()));
 const plan=buildArgs();const grype=locate('grype');const env=process.env;
 let sbomPath=null,removeSbom=false;
 try{
  let args=plan.args;
  if(ado.flag('generateSbom')){
   const requested=ado.input('sbomFile');
   sbomPath=requested?path.resolve(cwd,requested):path.join(process.env.AGENT_TEMPDIRECTORY||os.tmpdir(),'grype-syft-'+crypto.randomUUID()+'.json');
   const prepared=syftPlan(plan,sbomPath);
   const local=String(plan.target).replace(/^(dir|file|docker-archive|oci-archive|oci-dir|singularity):/,'');
   if(path.resolve(cwd,local)===sbomPath)throw new Error('SBOM must not overwrite scan target');
   prepareReportPaths(plan,cwd,[sbomPath]);
   const syft=locate('syft');
   removeSbom=!requested;fs.mkdirSync(path.dirname(sbomPath),{recursive:true});
   await execute(syft,prepared.syftArgs,{cwd,env});
   if(!fs.existsSync(sbomPath)||fs.statSync(sbomPath).size===0)throw new Error('Syft did not produce a valid SBOM');
   args=prepared.grypeArgs;
  }else prepareReportPaths(plan,cwd);
  await execute(grype,args,{cwd,env});
  ado.complete('Grype concluído.');
 }finally{if(sbomPath&&removeSbom&&fs.existsSync(sbomPath))fs.rmSync(sbomPath,{force:true});}
}catch(error){ado.failed(error);}}
if(require.main===module)main();
module.exports={NATIVE,BOOLEAN,REPEAT,nativeName,list,flagArgs,buildArgs,syftPlan,prepareReportPaths,main};
