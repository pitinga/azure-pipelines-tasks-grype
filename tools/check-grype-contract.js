'use strict';
const {spawnSync}=require('node:child_process');
const {NATIVE,nativeName}=require('../GrypeScan/index');
const COMMANDS=['','config','config locations','db','db check','db delete','db diff','db import','db list','db providers','db search','db search vuln','db status','db update','explain','version','completion','help'];
const HIDDEN=[['config','load','false'],['config locations','all','true'],['explain','id','CVE-2021-44228']];
function verify(executable,run=(args)=>spawnSync(executable,args,{shell:false,encoding:'utf8',timeout:30000,maxBuffer:8*1024*1024,windowsHide:true})){
 const actual=new Set(),tokens=s=>s?s.split(' '):[];
 const output=r=>String(r.stdout||'')+'\n'+String(r.stderr||'');
 for(const command of COMMANDS){
  const r=run([...tokens(command),'--help']);
  if(r.status!==0)throw new Error('Help failed for '+command+': '+output(r));
  const help=output(r).replace(/\x1b\[[0-?]*[ -/]*[@-~]/g,'');
  for(const line of help.split(/\r?\n/)){
   const match=line.match(/^\s*(?:-[A-Za-z0-9],\s*)?--([a-z][a-z0-9-]*)(?:\s|=|$)/);
   if(match)actual.add(match[1]);
  }
 }
 for(const [command,flag,value] of HIDDEN){
  const invalid=run([...tokens(command),'--grype-contract-invalid-option=1','--help']);
  if(invalid.status===0||!/unknown flag|unknown option|unrecognized option/i.test(output(invalid)))throw new Error('Parser negative control failed for '+command);
  const positive=run([...tokens(command),'--'+flag+'='+value,'--help']);
  if(positive.status!==0)throw new Error('Parser rejected '+flag+': '+output(positive));
  actual.add(flag);
 }
 const expected=new Set(NATIVE.map(nativeName));
 const missing=[...expected].filter(x=>!actual.has(x)),unexpected=[...actual].filter(x=>!expected.has(x));
 if(missing.length||unexpected.length)throw new Error('CLI contract drift: missing in CLI: '+missing.join(', ')+'; missing in task: '+unexpected.join(', '));
 console.log('PASS: '+expected.size+' native flags match real Grype help/parser.');
 return expected.size;
}
if(require.main===module){try{if(!process.argv[2])throw new Error('Usage: node tools/check-grype-contract.js <grype executable>');verify(process.argv[2]);}catch(e){console.error(e.message);process.exitCode=1;}}
module.exports={verify,COMMANDS,HIDDEN};
