'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),path=require('node:path');
const {prepareDatabase}=require('../GrypeInstaller/index');
const {managedEnvironment,buildArgs}=require('../GrypeScan/index');
const root=path.resolve('agent-a','_tool'),dir=path.join(root,'pitinga-scanner-cache','grype');
const plan=(opts={})=>buildArgs((key,fallback)=>opts[key]??fallback??'');
test('prepare native Grype DB and validate status with the agent cache',async()=>{
 const calls=[];const env={GRYPE_DB_AUTO_UPDATE:'false',GRYPE_DB_UPDATE_URL:'https://example.invalid/db'};
 assert.equal(await prepareDatabase('grype',root,async(...a)=>calls.push(a),env),dir);
 assert.deepEqual(calls.map(c=>c[1]),[['db','update'],['db','status']]);
 for(const [bin,args,settings] of calls){assert.equal(bin,'grype');assert.equal(settings.env.GRYPE_DB_CACHE_DIR,dir);assert.equal(settings.env.GRYPE_DB_AUTO_UPDATE,'true');assert.equal(settings.env.GRYPE_DB_UPDATE_URL,env.GRYPE_DB_UPDATE_URL);}
 assert.equal(env.GRYPE_DB_AUTO_UPDATE,'false');
 await assert.rejects(()=>prepareDatabase('grype',root,async()=>{throw Error('update failed');}),/update failed/);
 assert.notEqual(await prepareDatabase('grype',path.resolve('agent-b','_tool'),async()=>{}),dir);
});
test('managed cache defaults, explicit configuration, maintenance and standalone mode',()=>{
 const env={PITINGA_GRYPE_DB_DIR:dir};const normal=managedEnvironment(plan(),env);
 assert.equal(normal.GRYPE_DB_CACHE_DIR,dir);assert.equal(normal.GRYPE_DB_AUTO_UPDATE,'false');assert.equal(env.GRYPE_DB_CACHE_DIR,undefined);
 assert.equal(managedEnvironment(plan(),{...env,GRYPE_DB_AUTO_UPDATE:'true'}).GRYPE_DB_AUTO_UPDATE,'true');
 assert.equal(managedEnvironment(plan({config:'custom.yaml'}),env),env);
 assert.equal(managedEnvironment(plan({profile:'custom'}),env),env);
 assert.equal(managedEnvironment(plan({command:'db update'}),env).GRYPE_DB_AUTO_UPDATE,undefined);
 const explicit={...env,GRYPE_DB_CACHE_DIR:'custom'};assert.equal(managedEnvironment(plan(),explicit),explicit);
 const standalone={PATH:'test'};assert.equal(managedEnvironment(plan(),standalone),standalone);
});
