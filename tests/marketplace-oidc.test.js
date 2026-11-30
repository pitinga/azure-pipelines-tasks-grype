'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {exchange,checkTfx,publishVerified}=require('../.github/scripts/marketplace-oidc-probe.cjs');
const env={GITHUB_ACTIONS:'true',GITHUB_REF:'refs/heads/main',GITHUB_REPOSITORY:'pitinga/azure-pipelines-tasks-grype',ACTIONS_ID_TOKEN_REQUEST_URL:'https://example.test/token?existing=1',ACTIONS_ID_TOKEN_REQUEST_TOKEN:'request-secret'};
test('OIDC probe exchanges exact audience and publisher and masks both credentials',async()=>{
 const calls=[],masked=[];
 const request=async(url,opts)=>{calls.push([String(url),opts]);return {ok:true,json:async()=>calls.length===1?{value:'jwt-test'}:{credential:'session-test'}};};
 assert.equal(await exchange(env,request,v=>masked.push(v)),'session-test');
 assert.deepEqual(masked,['jwt-test','session-test']);
 assert.equal(new URL(calls[0][0]).searchParams.get('audience'),'marketplace.visualstudio.com');
 assert.equal(calls[1][1].headers.Authorization,'FederatedToken jwt-test');
 assert.deepEqual(JSON.parse(calls[1][1].body),{publisherName:'pitinga'});
});
test('OIDC rejects unexpected branch before requesting tokens',async()=>{
 await assert.rejects(exchange({...env,GITHUB_REF:'refs/heads/feature'},()=>assert.fail('network called'),()=>{}),/restricted/);
});
test('TFX probe distinguishes authentication from public anonymous reads',()=>{
 const output=JSON.stringify({extensionName:'azure-pipelines-tasks-grype',publisher:{publisherName:'pitinga'}});
 checkTfx('session',token=>({status:token==='session'?0:1,output}));
 assert.throws(()=>checkTfx('session',()=>({status:0,output})),/inconclusive/);
 assert.throws(()=>checkTfx('session',()=>({status:1,output:''})),/failed/);
});

test('Publication rejects an already present version and never calls submit',()=>{
 const output=JSON.stringify({extensionName:'azure-pipelines-tasks-grype',publisher:{publisherName:'pitinga'},versions:[{version:require('../vss-extension.json').version}]});
 const read=token=>({status:token==='session'?0:1,output});
 assert.throws(()=>publishVerified('session','test.vsix',read,()=>assert.fail('must not publish')),/already exists/);
});
test('Publication requires explicit valid confirmation from TFX',()=>{
 const output=JSON.stringify({extensionName:'azure-pipelines-tasks-grype',publisher:{publisherName:'pitinga'},versions:[{version:'0.1.3'}]});
 const read=token=>({status:token==='session'?0:1,output});
 let called=0;
 publishVerified('session','test.vsix',read,(token,pkg)=>{called++;assert.equal(token,'session');assert.equal(pkg,'test.vsix');return {status:0,output:'{"published":true}'};});
 assert.equal(called,1);
 assert.throws(()=>publishVerified('session','test.vsix',read,()=>({status:0,output:'{"published":false}'})),/not confirmed/);
});
test('TFX tool dependencies are isolated and locked to audited versions',()=>{
 const pkg=require('../.github/tools/tfx/package.json'),lock=require('../.github/tools/tfx/package-lock.json');
 assert.equal(pkg.dependencies['tfx-cli'],'0.24.2');
 for(const [name,version] of Object.entries(pkg.overrides)){
  const entries=Object.entries(lock.packages).filter(([key])=>key.endsWith('/'+name));
  assert.ok(entries.length);
  for(const [,entry] of entries)assert.equal(entry.version,version);
 }
});

test('Marketplace workflow is manual, OIDC-only, and defaults to publication',()=>{
 const fs=require('node:fs'),path=require('node:path');
 const workflow=fs.readFileSync(path.resolve(__dirname,'../.github/workflows/publish-public.yml'),'utf8');
 const script=fs.readFileSync(path.resolve(__dirname,'../.github/scripts/marketplace-oidc-probe.cjs'),'utf8');
 assert.match(workflow,/workflow_dispatch:/);
 assert.doesNotMatch(workflow,/^\s+(push|pull_request|workflow_run|schedule):/m);
 assert.match(workflow,/options: \[publish-oidc, oidc-probe\]/);
 assert.match(workflow,/default: publish-oidc/);
 assert.match(workflow,/id-token: write/);
 assert.match(workflow,/environment: marketplace-production/);
 assert.doesNotMatch(workflow,/publish-pat|legacy-pat|VS_MARKETPLACE_TOKEN|secrets\./);
 assert.doesNotMatch(script,/publish-pat|VS_MARKETPLACE_TOKEN/);
 assert.match(script,/const credential=await exchange\(\);/);
});
test('Removed legacy publication mode is rejected before authentication',()=>{
 const {spawnSync}=require('node:child_process'),path=require('node:path');
 const result=spawnSync(process.execPath,[path.resolve(__dirname,'../.github/scripts/marketplace-oidc-probe.cjs'),'publish-pat'],{encoding:'utf8',timeout:5000,env:{}});
 assert.equal(result.status,1);
 assert.match(result.stderr,/Unknown mode/);
});

test('TFX nonzero exit reports sanitized stderr before parsing stdout',()=>{
 const m=require('../vss-extension.json');
 const output=JSON.stringify({extensionName:m.id,publisher:{publisherName:m.publisher},versions:[]});
 const read=token=>({status:token==='session-test'?0:1,output});
 let calls=0;
 assert.throws(()=>publishVerified('session-test','test.vsix',read,()=>{
  calls++;return {status:1,output:'not JSON',stderr:'Error: HTTP 403 extension is locked; session-test\nAuthorization: Bearer session-test\nhttps://example.test/?token=session-test'};
 }),e=>e.message.includes('exit 1')&&e.message.includes('403')&&e.message.includes('locked')&&!e.message.includes('session-test')&&!e.message.includes('example.test'));
 assert.equal(calls,1);
 assert.throws(()=>publishVerified('session-test','test.vsix',read,()=>({status:0,output:'not JSON',stderr:''})),/not confirmed.*exit 0/);
 assert.throws(()=>publishVerified('session-test','test.vsix',read,()=>({status:0,output:'null',stderr:''})),/not confirmed.*exit 0/);
});
