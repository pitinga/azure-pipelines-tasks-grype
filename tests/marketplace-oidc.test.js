'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {exchange,checkTfx}=require('../.github/scripts/marketplace-oidc-probe.cjs');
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
