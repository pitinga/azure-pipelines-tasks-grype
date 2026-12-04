'use strict';
// Governance: vss-extension.json controls the package; each task.json controls task @Major.
const fs = require('node:fs');
const path = require('node:path');
const cp = require('node:child_process');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const run = (...args) => cp.execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'vss-extension.json'), 'utf8'));
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const project = pkg.name;
const isGit = project === 'azure-pipelines-tasks-git';
const sharedPrefix = isGit ? 'src/' : project === 'pitinga-database-migration-tasks' ? 'shared/' : 'lib/';
const tasks = manifest.contributions.filter(c => c.type === 'ms.vss-distributed-task.task').map(c => c.properties.name);
const readOld = (sha, file) => {
  try { return cp.execFileSync('git', ['show', sha + ':' + file], {cwd:root,encoding:'utf8',stdio:['ignore','pipe','ignore']}); }
  catch { return null; }
};
const taskFile = name => (isGit ? 'tasks/' : '') + name + '/task.json';
const components = v => {
  if (typeof v === 'string') {
    if (!/^\d+\.\d+\.\d+$/.test(v)) throw Error('Invalid version: ' + v);
    return v.split('.').map(Number);
  }
  if (!v || !['Major','Minor','Patch'].every(k => Number.isInteger(Number(v[k])) && Number(v[k]) >= 0)) {
    throw Error('Invalid task version');
  }
  return ['Major','Minor','Patch'].map(k => Number(v[k]));
};
const compare = (a,b) => {
  const x=components(a), y=components(b);
  for(let i=0;i<3;i++) if(x[i]!==y[i]) return x[i]>y[i]?1:-1;
  return 0;
};
const taskSource = (p,name) => {
  const prefix = (isGit ? 'tasks/' : '') + name + '/';
  // Installer-only library is not packaged in GrypeScan.
  if(project==='azure-pipelines-tasks-grype' && p==='lib/installer.js') return name==='GrypeInstaller';
  return p === prefix + 'task.json' || p === prefix + 'index.js' ||
    p === prefix + 'index.cjs' || p.startsWith(prefix + 'lib/') ||
    p.startsWith(sharedPrefix);
};
const packageSource = p =>
  p === 'vss-extension.json' || p === 'LICENSE' || p === 'overview.md' ||
  p.startsWith('images/') || p.startsWith(sharedPrefix) ||
  p === 'scripts/build.js' || p === 'scripts/build.cjs' || p === 'tools/prepare.js' ||
  tasks.some(name => {
    const prefix = (isGit ? 'tasks/' : '') + name + '/';
    return p === prefix + 'task.json' || p === prefix + 'index.js' ||
      p === prefix + 'index.cjs' || p === prefix + 'icon.png' || p.startsWith(prefix + 'lib/');
  });
function incompatible(oldTask,newTask) {
  const oldInputs = Array.isArray(oldTask.inputs) ? oldTask.inputs : [];
  const next = new Map((newTask.inputs || []).map(x=>[x.name,x]));
  const removed = [];
  for(const input of oldInputs) {
    const n=next.get(input.name);
    if(!n) removed.push(input.name+' removed');
    else if(n.type!==input.type) removed.push(input.name+' changed type');
    else if(!input.required && n.required) removed.push(input.name+' became required');
    else if(input.options && n.options && Object.keys(input.options).some(k=>!Object.hasOwn(n.options,k)))
      removed.push(input.name+' lost options');
  }
  return removed;
}
function selfTest() {
  assert.equal(compare('1.2.3','1.2.2'),1);
  assert.equal(compare('1.2.2','1.2.2'),0);
  assert.equal(compare({Major:0,Minor:2,Patch:0},{Major:0,Minor:1,Patch:9}),1);
  assert.equal(compare('1.0.0','0.99.99'),1);
  assert.ok(taskSource((isGit?'tasks/':'')+tasks[0]+'/task.json',tasks[0]));
  if(project==='azure-pipelines-tasks-grype'){
    assert.ok(taskSource('lib/installer.js','GrypeInstaller'));
    assert.ok(!taskSource('lib/installer.js','GrypeScan'));
  }
  assert.ok(!packageSource('README.md'));
  assert.ok(packageSource('LICENSE'));
  assert.deepEqual(incompatible({inputs:[{name:'a',type:'string',required:false}]},{inputs:[]}),['a removed']);
  console.log('OK: 8 internal governance checks');
}
if (process.argv.includes('--self-test')) {
  selfTest();
} else {
  if (pkg.version !== manifest.version) throw Error('package.json.version must match vss-extension.json.version');
  const before = process.env.VERSION_BASE_SHA || '';
  let base = /^[0-9a-f]{40}$/i.test(before) && !/^0{40}$/.test(before) ? before : '';
  if (!base) {
    try { base=run('rev-parse','HEAD^'); } catch { console.log('Initial commit, no historical baseline.'); process.exit(0); }
  }
  try { run('cat-file','-e',base+'^{commit}'); }
  catch { throw Error('Comparison commit not found: '+base+'. Check checkout fetch-depth: 0.'); }
  const changes = run('diff','--no-renames','--name-only',base,'HEAD').split('\n').filter(Boolean);
  const oldManifestText = readOld(base,'vss-extension.json');
  if (!oldManifestText) { console.log('Manifest did not exist in baseline commit.'); process.exit(0); }
  const oldManifest=JSON.parse(oldManifestText);
  if (oldManifest.publisher!==manifest.publisher || oldManifest.id!==manifest.id)
    throw Error('Published identity (publisher/id) changed. Review manually.');
  let errorCount=0;
  const fail = message => { console.error('::error::'+message); errorCount++; };
  const currentNames = new Set(tasks);
  const previousNames = new Set(oldManifest.contributions.filter(c=>c.type==='ms.vss-distributed-task.task').map(c=>c.properties.name));
  for(const name of previousNames) if(!currentNames.has(name)) fail('Task removed from manifest without review: '+name);
  for(const name of tasks) {
    const current = JSON.parse(fs.readFileSync(path.join(root,taskFile(name)),'utf8'));
    const oldText = readOld(base,taskFile(name));
    if (!oldText) continue; // New task: extension version update is required below.
    const old=JSON.parse(oldText);
    if (old.id !== current.id || old.name !== current.name)
      fail(name+': Task GUID or name changed. Preserve identity.');
    const bump=compare(current.version,old.version);
    const changed=changes.some(p=>taskSource(p,name));
    if(bump<0) fail(name+': Internal version downgrade is not allowed.');
    if(changed && bump<=0) fail(name+': Code or task.json changed without incrementing version.Major/Minor/Patch.');
    // Explicitly approved one-time pre-stable native CLI migration; future breaking changes still require a Major bump.
    const approvedNativeMigration = project === 'azure-pipelines-tasks-grype' && name === 'GrypeScan' && oldManifest.version === '0.1.3' && manifest.version === '0.1.4' && compare(old.version,'0.1.0') === 0 && compare(current.version,'0.1.1') === 0;
    if(incompatible(old,current).length && !approvedNativeMigration && components(current.version)[0] <= components(old.version)[0])
      fail(name+': Breaking input change requires a new Major (@N): '+incompatible(old,current).join(', '));
    if(bump>0) console.log(name+': '+components(old.version).join('.')+' => '+components(current.version).join('.'));
  }
  const oldPackageText=readOld(base,'package.json');
  if(oldPackageText && JSON.parse(oldPackageText).version !== oldManifest.version) fail('Version mismatch in baseline commit.');
  const packageChanged=changes.some(packageSource);
  const extBump=compare(manifest.version,oldManifest.version);
  const [oldMajor,oldMinor,oldPatch]=components(oldManifest.version);
  const [newMajor,newMinor,newPatch]=components(manifest.version);
  if(oldMajor===0){
    if(newMajor!==0||newMinor!==oldMinor)fail('While the extension is at 0.X.Y, preserve 0.X and increment only Y.');
    if(newPatch!==oldPatch && newPatch!==oldPatch+1)fail('Allowed public increment: patch +1 only.');
  }
  if(extBump<0) fail('Extension version downgrade is not allowed.');
  if(packageChanged && extBump<=0)
    fail('VSIX contents changed without updating vss-extension.json.version and package.json.version.');
  if(errorCount) process.exit(1);
  console.log('OK: version governance; baseline '+base.slice(0,12)+'; '+changes.length+' changed files; VSIX '+oldManifest.version+' => '+manifest.version);
}
