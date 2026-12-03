'use strict';
const os=require('node:os');
const path=require('node:path');
const ado=require('./lib/ado');
const {installTool}=require('./lib/installer');
const {probeVersion,versionBanner}=require('./lib/cli');
async function main(){try{
 const cacheRoot=process.env.AGENT_TOOLSDIRECTORY||process.env.RUNNER_TOOL_CACHE||path.join(os.homedir(),'.grype-task-tools');
 const grype=await installTool('grype',ado.input('grypeVersion','latest'),cacheRoot);
 const syft=await installTool('syft',ado.input('syftVersion','latest'),cacheRoot);
 const grypePath=path.resolve(grype.binary),syftPath=path.resolve(syft.binary);
 const grypeVersion=probeVersion(grypePath,['version'],{expected:grype.version});
 const syftVersion=probeVersion(syftPath,['version'],{expected:syft.version});
 console.log(versionBanner([['Grype Version',grypeVersion],['Grype Path',grypePath],['Syft Version',syftVersion],['Syft Path',syftPath]]));
 ado.prependPath(path.dirname(grypePath));ado.prependPath(path.dirname(syftPath));
 ado.setVariable('GRYPE_PATH',grypePath);ado.setVariable('GRYPE_VERSION',grype.version);
 ado.setVariable('SYFT_PATH',syftPath);ado.setVariable('SYFT_VERSION',syft.version);
 ado.complete(`Grype ${grype.version} and Syft ${syft.version} installed for the current job.`);
}catch(error){ado.failed(error);}}
if(require.main===module)main();
module.exports={main};
