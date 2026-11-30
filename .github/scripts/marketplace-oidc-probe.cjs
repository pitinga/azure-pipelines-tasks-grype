'use strict';
const {spawnSync}=require('node:child_process');
const {resolve}=require('node:path');
const fs=require('node:fs');
const {randomUUID}=require('node:crypto');
const manifest=require('../../vss-extension.json');
const AUDIENCE='marketplace.visualstudio.com';
const MARKETPLACE='https://marketplace.visualstudio.com';
const mask=value=>console.log('::add-mask::'+value);
function validToken(value){return typeof value==='string'&&value.length>0&&!/[\r\n]/.test(value);}
async function jsonRequest(url,options,operation,request=fetch){
 const response=await request(url,{...options,redirect:'error',signal:AbortSignal.timeout(30000)});
 if(!response.ok)throw new Error(operation+' failed (HTTP '+response.status+'). Response intentionally omitted.');
 try{return await response.json();}catch{throw new Error(operation+' returned invalid JSON.');}
}
async function exchange(env=process.env,request=fetch,hide=mask){
 if(env.GITHUB_ACTIONS!=='true'||env.GITHUB_REF!=='refs/heads/main'||env.GITHUB_REPOSITORY!=='pitinga/azure-pipelines-tasks-grype')throw new Error('Probe restricted to the expected repository and main branch.');
 if(!env.ACTIONS_ID_TOKEN_REQUEST_URL||!validToken(env.ACTIONS_ID_TOKEN_REQUEST_TOKEN))throw new Error('GitHub OIDC request variables missing.');
 const url=new URL(env.ACTIONS_ID_TOKEN_REQUEST_URL);
 if(url.protocol!=='https:')throw new Error('OIDC endpoint must use HTTPS.');
 url.searchParams.set('audience',AUDIENCE);
 const jwt=await jsonRequest(url,{method:'GET',headers:{Accept:'application/json',Authorization:'Bearer '+env.ACTIONS_ID_TOKEN_REQUEST_TOKEN}},'GitHub OIDC request',request);
 if(!validToken(jwt.value))throw new Error('GitHub OIDC response missing token.');
 hide(jwt.value);
 console.log('PASS: GitHub OIDC token obtained.');
 const result=await jsonRequest(MARKETPLACE+'/_apis/gallery/token?api-version=7.2-preview.1',{method:'POST',headers:{Accept:'application/json','Content-Type':'application/json',Authorization:'FederatedToken '+jwt.value,'User-Agent':'vsce'},body:JSON.stringify({publisherName:manifest.publisher})},'Marketplace token exchange',request);
 if(!validToken(result.credential))throw new Error('Marketplace response missing credential.');
 hide(result.credential);
 console.log('PASS: Marketplace temporary credential obtained.');
 return result.credential;
}
function tfxRun(args,token){
 const env={...process.env};
 delete env.ACTIONS_ID_TOKEN_REQUEST_URL;
 delete env.ACTIONS_ID_TOKEN_REQUEST_TOKEN;
 // TFX's pat auth type is a transport selector: only the ephemeral OIDC-exchanged credential is supplied.
 const cli=resolve(__dirname,'../tools/tfx/node_modules/tfx-cli/_build/tfx-cli.js');
 const result=spawnSync(process.execPath,[cli,...args,'--publisher',manifest.publisher,'--auth-type','pat','--token',token,'--no-prompt','--json','--service-url',MARKETPLACE],{shell:false,encoding:'utf8',timeout:120000,maxBuffer:4*1024*1024,env});
 if(result.error||result.status===null)throw new Error('TFX command could not execute.');
 return {status:result.status,output:result.stdout||'',stderr:result.stderr||''};
}
// Keep diagnostics bounded; never print raw TFX output, headers, URLs or credentials.
function tfxDiagnostic(r,credential){
 const secrets=[credential,process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN,process.env.GITHUB_TOKEN,process.env.GH_TOKEN].filter(validToken);
 function redact(raw){
  let s=String(raw||'').replace(/\x1b\[[0-?]*[ -/]*[@-~]/g,'');
  for(const value of secrets){
   for(const variant of [value,encodeURIComponent(value),Buffer.from(value).toString('base64'),Buffer.from(':'+value).toString('base64')]){
    if(variant)s=s.split(variant).join('[REDACTED]');
   }
  }
  return s.replace(/https?:\/\/[^\s"'<>]+/gi,'[URL]')
   .replace(/\b(?:Bearer|Basic|FederatedToken)\s+\S+/gi,'[AUTH REDACTED]')
   .replace(/\b[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g,'[JWT REDACTED]')
   .replace(/[A-Za-z0-9_+/=-]{32,}/g,'[VALUE REDACTED]');
 }
 const details=[];
 for(const [stream,raw] of [['stderr',r.stderr],['stdout',r.output]]){
  const s=redact(raw);
  for(const line of s.split(/[\r\n]+/)){
   if(!/\b(error|failed|failure|forbidden|unauthori[sz]ed|denied|locked|unpublished|permission|validation|conflict|exception|HTTP|status code)\b/i.test(line))continue;
   // Omit potentially credential-bearing records instead of attempting to parse arbitrary objects.
   if(/authorization|credential|cookie|password|secret|token|api[-_ ]?key|::|[{}]/i.test(line))continue;
   const safe=line.replace(/[\x00-\x1f\x7f-\x9f]/g,' ').trim().slice(0,400);
   if(safe&&details.length<4)details.push(stream+': '+safe);
  }
 }
 const http=[...new Set((redact(r.stderr)+'\n'+redact(r.output)).match(/\b(?:HTTP(?:\/\d(?:\.\d)?)?\s+|status(?: code)?[:= ]+|(?:error|request)\s*\()([45]\d\d)\b/gi)||[])].slice(0,4);
 return 'exit '+(Number.isInteger(r.status)?r.status:'unknown')+(http.length?'; '+http.join(', '):'')+(details.length?'; '+details.join(' | '):'; no safe error detail (stdout '+Buffer.byteLength(r.output||'')+' bytes, stderr '+Buffer.byteLength(r.stderr||'')+' bytes)');
}
function tfxShow(token){return tfxRun(['extension','show','--extension-id',manifest.id],token);}
function tfxPublish(token,pkg){return tfxRun(['extension','publish','--vsix',pkg,'--no-wait-validation'],token);}
function checkTfx(credential,read=tfxShow){
 const good=read(credential);
 if(good.status!==0)throw new Error('TFX read-only request with temporary credential failed ('+tfxDiagnostic(good,credential)+').');
 const bad=read('invalid-oidc-probe-'+randomUUID());
 if(bad.status===0)throw new Error('TFX result inconclusive: public extension is also readable with an invalid credential. Publication compatibility is not proven.');
 let result;
 try{result=JSON.parse(good.output);}catch{throw new Error('TFX did not return valid JSON.');}
 if(result.extensionName!==manifest.id||result.publisher?.publisherName!==manifest.publisher)throw new Error('TFX response does not identify the expected extension.');
 console.log('PASS: TFX read-only request accepted the temporary credential and rejected the invalid control.');
 return result;
}
function publishVerified(credential,pkg,read=tfxShow,submit=tfxPublish){
 if(!validToken(credential))throw new Error('Publication credential is missing.');
 const extension=checkTfx(credential,read);
 if(!Array.isArray(extension.versions))throw new Error('Marketplace version inventory missing; refusing to publish.');
 if(extension.versions.some(v=>v.version===manifest.version))throw new Error('Version '+manifest.version+' already exists in Marketplace; no submission attempted.');
 const r=submit(credential,pkg);
 if(r.status!==0)throw new Error('TFX publication failed ('+tfxDiagnostic(r,credential)+'); check Marketplace before retrying.');
 let result;
 try{result=JSON.parse(r.output);}catch{throw new Error('TFX publication result not confirmed ('+tfxDiagnostic(r,credential)+'); check Marketplace before retrying.');}
 if(result?.published!==true)throw new Error('TFX publication not confirmed ('+tfxDiagnostic(r,credential)+'); check Marketplace before retrying.');
 console.log('Marketplace submission accepted. Marketplace security verification is separate.');
}
async function main(){
 const mode=process.argv[2]||'oidc-probe';
 if(mode==='oidc-probe'){
  checkTfx(await exchange());
  console.log('No extension publication was attempted; write permission remains untested.');
  return;
 }
 if(mode!=='publish-oidc')throw new Error('Unknown mode.');
 if(process.env.GITHUB_ACTIONS!=='true'||process.env.GITHUB_REF!=='refs/heads/main'||process.env.GITHUB_REPOSITORY!=='pitinga/azure-pipelines-tasks-grype')throw new Error('Publication restricted to expected repository and main branch.');
 const pkg=resolve('dist',manifest.publisher+'.'+manifest.id+'-'+manifest.version+'.vsix');
 if(!fs.statSync(pkg).isFile())throw new Error('Verified release VSIX is missing.');
 const credential=await exchange();
 publishVerified(credential,pkg);
}
if(require.main===module)main().catch(e=>{console.error('Marketplace OIDC failed: '+e.message);process.exitCode=1;});
module.exports={exchange,checkTfx,publishVerified};
