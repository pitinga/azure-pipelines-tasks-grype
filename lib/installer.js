'use strict';
const https=require('node:https');
const fs=require('node:fs');
const fsp=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
const crypto=require('node:crypto');
const {execute,currentSignal,checkCancellation}=require('./cli');
const {Transform}=require('node:stream');
const {pipeline}=require('node:stream/promises');
const {setTimeout:delay}=require('node:timers/promises');
const {performance}=require('node:perf_hooks');
const MAX_REDIRECTS=8;
const MAX_ASSET=512*1024*1024;
const MAX_METADATA=5*1024*1024;
function releaseName(version){const val=String(version||'').trim();if(val==='latest')return 'latest';const clean=val.replace(/^v/i,'');if(!/^\d+\.\d+\.\d+$/.test(clean))throw new Error('Version must be latest or stable X.Y.Z.');return 'tags/v'+clean;}
function platformAsset(tool,version,platform=process.platform,arch=process.arch){if(!['grype','syft'].includes(tool))throw new Error('Unsupported tool: '+tool);const osName={linux:'linux',darwin:'darwin',win32:'windows'}[platform];const cpu={x64:'amd64',arm64:'arm64'}[arch];if(!osName||!cpu)throw new Error(`Unsupported OS/architecture: ${platform}/${arch}`);return `${tool}_${String(version).replace(/^v/,'')}_${osName}_${cpu}.${platform==='win32'?'zip':'tar.gz'}`;}
function authorized(uri){const u=new URL(uri);const host=u.hostname.toLowerCase();if(u.protocol!=='https:'||u.username||u.password||u.port||!(host==='github.com'||host==='api.github.com'||host==='githubusercontent.com'||host.endsWith('.githubusercontent.com')))throw new Error('Download redirected to unauthorized host: '+host);return u;}
async function request(url,destination=null,maxBytes=MAX_METADATA,redirects=0){if(redirects>MAX_REDIRECTS)throw new Error('Too many GitHub redirects.');const u=authorized(url);const headers={'User-Agent':'pitinga-azure-pipelines-tasks-grype/0.1.0','Accept':'application/vnd.github+json'};if(u.hostname==='api.github.com'&&process.env.GITHUB_TOKEN)headers.Authorization=`Bearer ${process.env.GITHUB_TOKEN}`;
 const res=await new Promise((resolve,reject)=>{const req=https.get(u,{headers,timeout:120000,signal:currentSignal()},resolve);req.on('timeout',()=>req.destroy(new Error('GitHub download timed out.')));req.once('error',reject);});
 if([301,302,303,307,308].includes(res.statusCode)){const location=res.headers.location;res.resume();if(!location)throw new Error('Redirect missing Location.');return request(new URL(location,u).href,destination,maxBytes,redirects+1);}
 if(res.statusCode!==200){res.resume();throw new Error(`GitHub returned HTTP ${res.statusCode} for ${u.hostname}.`);}
 let bytes=0;
 if(!destination){const chunks=[];for await(const chunk of res){bytes+=chunk.length;if(bytes>maxBytes)throw new Error('Metadata exceeds size limit.');chunks.push(chunk);}return Buffer.concat(chunks);}
 const limiter=assetSizeLimiter(maxBytes);
 await pipeline(res,limiter,fs.createWriteStream(destination,{flags:'wx'}),{signal:currentSignal()});
 return destination;
}
function assetSizeLimiter(maxBytes){
 let bytes=0;
 return new Transform({transform(chunk,encoding,cb){
  bytes+=chunk.length;
  cb(bytes>maxBytes?Error('Asset exceeds the size limit.'):null,chunk);
 }});
}
async function getText(url){return (await request(url)).toString('utf8');}
function parseChecksum(body,filename){for(const line of body.split(/\r?\n/)){const m=line.match(/^([A-Fa-f0-9]{64})\s+\*?(.+)$/);if(m&&m[2].trim()===filename)return m[1].toLowerCase();}throw new Error('SHA-256 not found for '+filename);}
async function sha256(file){const h=crypto.createHash('sha256');for await(const chunk of fs.createReadStream(file))h.update(chunk);return h.digest('hex');}
async function extract(archive,destination,tool,platform=process.platform){
 if(!['grype','syft'].includes(tool))throw Error('Unsupported tool: '+tool);
 await fsp.mkdir(destination,{recursive:true});
 const executable=tool+(platform==='win32'?'.exe':'');
 if(platform==='win32'){
  const quote=s=>s.replace(/'/g,"''");
  const ps=[
   "$ErrorActionPreference='Stop'",
   "$ProgressPreference='SilentlyContinue'",
   "Add-Type -AssemblyName System.IO.Compression.FileSystem",
   "$zip=[System.IO.Compression.ZipFile]::OpenRead('"+quote(archive)+"')",
   "try {",
   " $entries=@($zip.Entries | Where-Object { $_.FullName -ceq '"+executable+"' })",
   " if ($entries.Count -ne 1) { throw 'Expected exactly one root executable entry' }",
   " $destination=[System.IO.Path]::Combine('"+quote(destination)+"','"+executable+"')",
   " $source=$entries[0].Open()",
   " try {",
   "  $file=[System.IO.File]::Open($destination,[System.IO.FileMode]::CreateNew,[System.IO.FileAccess]::Write,[System.IO.FileShare]::None)",
   "  try { $source.CopyTo($file) } finally { $file.Dispose() }",
   " } finally { $source.Dispose() }",
   "} finally { $zip.Dispose() }"
  ].join('\n');
  const powershell=path.join(process.env.SystemRoot||'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
  await execute(powershell,['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(ps,'utf16le').toString('base64')]);
 }else await execute('tar',['-xzf',archive,'-C',destination,'--',executable]);
 const result=path.join(destination,executable);
 const entry=await fsp.lstat(result);
 if(!entry.isFile()||entry.nlink!==1)throw Error('Extracted executable is not an independent regular file: '+executable);
 if(platform!=='win32')await fsp.chmod(result,0o755);
 return result;
}
async function resolveRelease(tool,version){const url=`https://api.github.com/repos/anchore/${tool}/releases/${releaseName(version)}`;const data=JSON.parse(await getText(url));const tag=data.tag_name||'';if(!/^v\d+\.\d+\.\d+$/.test(tag)||data.prerelease||data.draft)throw new Error(`${tool} release is unstable or invalid.`);return data;}
const LOCK_BUDGETS=Object.freeze({contentionMs:15*60*1000,permissionMs:2000,cleanupMs:2000,pollMs:500});
// Retry only transient Windows cleanup errors on paths owned by this process.
async function releaseOwnedPath(operation,filename,settings){
 const start=performance.now();
 const budget=settings.cleanupTimeoutMs??LOCK_BUDGETS.cleanupMs;
 for(;;){
  try{await operation(filename);return;}
  catch(error){
   if(error.code==='ENOENT')return;
   const remaining=budget-(performance.now()-start);
   if(process.platform!=='win32'||!['EPERM','EACCES','EBUSY'].includes(error.code)||remaining<=0)throw error;
   await delay(Math.min(settings.pollMs??LOCK_BUDGETS.pollMs,remaining));
  }
 }
}
async function withInstallLock(targetDir, action, settings = {}) {
  const timeoutMs = settings.timeoutMs ?? LOCK_BUDGETS.contentionMs;
  const pollMs = settings.pollMs ?? LOCK_BUDGETS.pollMs;
  if (!Number.isFinite(timeoutMs) || timeoutMs < 0 || !Number.isFinite(pollMs) || pollMs <= 0) {
    throw new Error('Invalid installation lock timeout or poll interval.');
  }
  const signal=currentSignal();
  checkCancellation(signal);
  const lock = targetDir + '.install-lock';
  await fsp.mkdir(path.dirname(targetDir), {recursive:true});
  const start = performance.now();
  let waiting = false;
  let deniedSince;
  for (;;) {
    checkCancellation(signal);
    try {
      await fsp.mkdir(lock, {mode:0o700});
      break;
    } catch (error) {
      // Windows can report EPERM while another process removes a directory.
      // A successful exclusive mkdir is still the ONLY way to acquire the lock.
      let denied = process.platform === 'win32' && error.code === 'EPERM';
      if (!denied && error.code !== 'EEXIST') throw error;
      let entry;
      let permissionError = error;
      try { entry = await fsp.lstat(lock); }
      catch (e) {
        if (e.code === 'ENOENT') entry = null;
        else if (process.platform === 'win32' && e.code === 'EPERM') {
          entry = null; denied = true; permissionError = e;
        } else throw e;
      }
      // If the directory cannot be observed, retry briefly for delete-pending
      // races, but propagate persistent permission failures instead of masking
      // them as ordinary lock contention. Never remove or steal a lock.
      if (!entry && denied) {
        const now = performance.now();
        deniedSince ??= now;
        const retry = Math.min(timeoutMs - (now - start), LOCK_BUDGETS.permissionMs - (now - deniedSince));
        if (retry <= 0) throw permissionError;
        await delay(Math.min(pollMs, retry),undefined,{signal});
        continue;
      }
      deniedSince = undefined;
      if (entry && (!entry.isDirectory() || entry.isSymbolicLink())) throw new Error('Invalid Grype/Syft installation lock: ' + lock);
      if (!waiting) {
        console.log('Waiting for Grype/Syft installation lock: ' + lock);
        waiting = true;
      }
      const remaining = timeoutMs - (performance.now() - start);
      if (remaining <= 0) {
        throw new Error('Timeout waiting for installation lock: ' + lock +
          '. Check owner.json and remove the lock manually only if no installation is active.');
      }
      await delay(Math.min(pollMs, remaining),undefined,{signal});
    }
  }
  const owner = path.join(lock,'owner.json');
  let primary;
  try {
    await fsp.writeFile(owner, JSON.stringify({pid:process.pid,hostname:os.hostname(),startedAt:new Date().toISOString()})+'\n', {flag:'wx',mode:0o600});
    checkCancellation(signal);
    return await action();
  } catch(error) { primary=error; throw error; } finally {
    // Only the acquiring process reaches this cleanup. Do not remove recursively:
    // unexpected files indicate an invalid lock requiring operator inspection.
    try {
      await releaseOwnedPath(fsp.unlink,owner,settings);
      await releaseOwnedPath(fsp.rmdir,lock,settings);
    } catch(error) {
      if(primary)throw new Error(primary.message+'; installation lock cleanup failed: '+error.message,{cause:primary});
      throw error;
    }
  }
}
async function verifiedCache(targetDir,binary,marker){
 try{
  const [dirInfo,binInfo,markInfo]=await Promise.all([fsp.lstat(targetDir),fsp.lstat(binary),fsp.lstat(marker)]);
  if(!dirInfo.isDirectory()||!binInfo.isFile()||binInfo.nlink!==1||!markInfo.isFile()||markInfo.nlink!==1)return false;
  if(process.platform!=='win32'&&(binInfo.mode&0o111)===0)return false;
  const recorded=(await fsp.readFile(marker,'utf8')).trim();
  return /^[a-f0-9]{64}$/.test(recorded)&&await sha256(binary)===recorded;
 }catch(error){if(['ENOENT','ENOTDIR'].includes(error.code))return false;throw error;}
}
async function installTool(tool,version,cacheRoot,settings={}){
 if(!['grype','syft'].includes(tool))throw Error('Unsupported tool: '+tool);
 const platform=settings.platform||process.platform,arch=settings.arch||process.arch;
 const requested=releaseName(version);
 const release=await (settings.resolveRelease||resolveRelease)(tool,version);
 if(!/^v\d+\.\d+\.\d+$/.test(release.tag_name||'')||release.prerelease||release.draft)throw Error('Release rejected: not stable.');
 if(requested!=='latest'&&requested!=='tags/'+release.tag_name)throw Error('Returned release does not match the requested version.');
 const actual=release.tag_name.slice(1),filename=platformAsset(tool,actual,platform,arch),checksumName=tool+'_'+actual+'_checksums.txt';
 const asset=release.assets?.find(a=>a.name===filename),checksum=release.assets?.find(a=>a.name===checksumName);
 if(!asset||!checksum)throw Error('Official asset unavailable for '+platform+'/'+arch+': '+filename+' or '+checksumName+'.');
 authorized(asset.browser_download_url);authorized(checksum.browser_download_url);
 const targetDir=path.join(path.resolve(cacheRoot),tool,actual,platform+'-'+arch),binary=path.join(targetDir,tool+(platform==='win32'?'.exe':'')),marker=path.join(targetDir,'.verified');
 return withInstallLock(targetDir,async()=>{
  // Recheck inside lock: another job may have completed the installation.
  if(await verifiedCache(targetDir,binary,marker)){
   console.log('Reusing '+tool+' '+actual+' from agent cache (SHA-256 verified).');
   return {tool,version:actual,binary,cached:true};
  }
  // Stage on the same filesystem; never fall back to a non-atomic copy.
  const temporary=await fsp.mkdtemp(path.join(path.dirname(targetDir),'.'+tool+'-install-'));
  try{
   const checksumText=await (settings.getText||getText)(checksum.browser_download_url),expected=parseChecksum(checksumText,filename);
   const archive=path.join(temporary,filename);await (settings.request||request)(asset.browser_download_url,archive,MAX_ASSET);
   if(await sha256(archive)!==expected)throw Error('SHA-256 verification failed for '+filename);
   console.log(tool+' '+actual+': SHA-256 verified ('+platform+'/'+arch+').');
   const stage=path.join(temporary,'stage');await (settings.extract||extract)(archive,stage,tool,platform);
   const stagedBinary=path.join(stage,path.basename(binary)),info=await fsp.lstat(stagedBinary);
   if(!info.isFile()||info.nlink!==1)throw Error('Extracted executable is not an independent regular file.');
   if(process.platform!=='win32')await fsp.chmod(stagedBinary,0o755);
   await fsp.writeFile(path.join(stage,'.verified'),(await sha256(stagedBinary))+'\n',{flag:'wx',mode:0o600});
   await fsp.rm(targetDir,{recursive:true,force:true});
   checkCancellation();await fsp.rename(stage,targetDir);
   return {tool,version:actual,binary,cached:false};
  }finally{await fsp.rm(temporary,{recursive:true,force:true});}
 },settings.lock);
}
module.exports={LOCK_BUDGETS,assetSizeLimiter,releaseName,platformAsset,authorized,parseChecksum,resolveRelease,installTool,sha256,withInstallLock,verifiedCache,extract};
