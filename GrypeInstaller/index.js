'use strict';
const os=require('node:os');
const path=require('node:path');
const ado=require('./lib/ado');
const {installTool}=require('./lib/installer');
const {probeVersion,versionBanner,execute}=require('./lib/cli');
async function prepareDatabase(binary,cacheRoot,run=execute,env=process.env){
 const directory=path.resolve(cacheRoot,'pitinga-scanner-cache','grype');
 const settings={...env,GRYPE_DB_CACHE_DIR:directory,GRYPE_DB_AUTO_UPDATE:'true'};
 await run(binary,['db','update'],{env:settings});
 await run(binary,['db','status'],{env:settings});
 return directory;
}
async function main(){try{
 ado.setVariable('PITINGA_GRYPE_DB_DIR','');
 const cacheRoot=process.env.AGENT_TOOLSDIRECTORY||process.env.RUNNER_TOOL_CACHE||path.join(os.homedir(),'.grype-task-tools');
 const grype=await installTool('grype',ado.input('grypeVersion','latest'),cacheRoot);
 const syft=await installTool('syft',ado.input('syftVersion','latest'),cacheRoot);
 const grypePath=path.resolve(grype.binary),syftPath=path.resolve(syft.binary);
 const grypeVersion=await probeVersion(grypePath,['version'],{expected:grype.version});
 const syftVersion=await probeVersion(syftPath,['version'],{expected:syft.version});
 console.log(versionBanner([['Grype Version',grypeVersion],['Grype Path',grypePath],['Syft Version',syftVersion],['Syft Path',syftPath]]));
 ado.prependPath(path.dirname(grypePath));ado.prependPath(path.dirname(syftPath));
 ado.setVariable('GRYPE_PATH',grypePath);ado.setVariable('GRYPE_VERSION',grype.version);
 ado.setVariable('SYFT_PATH',syftPath);ado.setVariable('SYFT_VERSION',syft.version);
 if(ado.flag('prepareDatabase',true)){
  const database=await prepareDatabase(grypePath,cacheRoot);
  console.log('Prepared agent-local Grype database cache: '+database);
  ado.setVariable('PITINGA_GRYPE_DB_DIR',database);
 }
 ado.complete(`Grype ${grype.version} and Syft ${syft.version} installed for the current job.`);
}catch(error){ado.failed(error);}}
if(require.main===module)require('./lib/cli').runTask(main);
module.exports={main,prepareDatabase};
