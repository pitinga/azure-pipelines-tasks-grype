'use strict';
const test=require('node:test');const assert=require('node:assert/strict');
const fs=require('node:fs');const path=require('node:path');
const {buildArgs,syftPlan,NATIVE}=require('../GrypeScan/index');
const {parseArguments}=require('../lib/cli');
const {releaseName,platformAsset,parseChecksum,authorized}=require('../lib/installer');
const root=path.resolve(__dirname,'..');
const config=(values={})=>[(name,fallback='')=>values[name]??fallback,(name,fallback=false)=>values[name]??fallback];
test('Manifest: two independent original Node24 tasks',()=>{
 const manifest=require('../vss-extension.json'),installer=require('../GrypeInstaller/task.json'),scanner=require('../GrypeScan/task.json');
 assert.equal(manifest.version,'0.1.12');assert.equal(manifest.public,true);assert.equal(manifest.id,'azure-pipelines-tasks-grype');assert.equal(manifest.publisher,'pitinga');
 assert.deepEqual(manifest.contributions.map(x=>x.properties.name),['GrypeInstaller','GrypeScan']);
 for(const t of [installer,scanner]){assert.deepEqual(Object.keys(t.execution),['Node24']);assert.equal(t.minimumAgentVersion,'4.265.1');assert.equal(t.version.Major,0);}
 assert.notEqual(installer.id,scanner.id);
 assert.equal(installer.inputs.length,3);assert.equal(installer.inputs[0].defaultValue,'latest');assert.equal(installer.inputs[1].defaultValue,'latest');
 const names=scanner.inputs.map(x=>x.name);
 assert.deepEqual(new Set(names),new Set([...NATIVE,'command','target','arguments','workingDirectory','generateSbom','sbomFile','options']));
 assert.equal(require('../package.json').engines.node,'>=24');
});
test('Release: latest and stable versions; suspicious releases rejected',()=>{
 assert.equal(releaseName('latest'),'latest');assert.equal(releaseName('0.122.1'),'tags/v0.122.1');assert.equal(releaseName('v1.57.2'),'tags/v1.57.2');
 for(const input of ['v1.2.3-beta','1.2','../latest','latest;rm -rf /','v1.1.1/foo',''])assert.throws(()=>releaseName(input));
});
test('Assets: Linux, macOS and Windows on AMD64 and ARM64',()=>{
 for(const [tool,v] of [['grype','0.122.1'],['syft','1.57.2']]){
  assert.equal(platformAsset(tool,v,'linux','x64'),`${tool}_${v}_linux_amd64.tar.gz`);
  assert.equal(platformAsset(tool,v,'linux','arm64'),`${tool}_${v}_linux_arm64.tar.gz`);
  assert.equal(platformAsset(tool,v,'darwin','arm64'),`${tool}_${v}_darwin_arm64.tar.gz`);
  assert.equal(platformAsset(tool,v,'win32','x64'),`${tool}_${v}_windows_amd64.zip`);
  assert.equal(platformAsset(tool,v,'win32','arm64'),`${tool}_${v}_windows_arm64.zip`);
 }
 assert.throws(()=>platformAsset('grype','0.122.1','freebsd','x64'));
 assert.throws(()=>platformAsset('wrong','1.0.0','linux','x64'));
});
test('Strict HTTPS URLs; checksum requires exact filename',()=>{
 for(const url of ['http://github.com/','https://github.com.evil.example/','https://evil.example','https://a.githubusercontent.com.evil.example/file','https://user:secret@github.com/x','https://github.com:8080/x'])assert.throws(()=>authorized(url));
 assert.equal(authorized('https://release-assets.githubusercontent.com/a').hostname,'release-assets.githubusercontent.com');
 assert.equal(authorized('https://api.github.com/repos/anchore/grype').hostname,'api.github.com');
 const hash='a'.repeat(64);assert.equal(parseChecksum(`${hash}  grype_0.122.1_linux_amd64.tar.gz\n`,'grype_0.122.1_linux_amd64.tar.gz'),hash);
 assert.throws(()=>parseChecksum(`${hash}  grype_0.122.1_linux_arm64.tar.gz\n`,'grype_0.122.1_linux_amd64.tar.gz'));
});
const CASES=[
  ["all","all",true],
  [
    "addCpesIfNone",
    "add-cpes-if-none",
    true
  ],
  [
    "byCve",
    "by-cve",
    true
  ],
  [
    "config",
    "config",
    [
      "first.yaml",
      "config with spaces.yaml"
    ]
  ],
  [
    "distro",
    "distro",
    "alpine:3.20"
  ],
  [
    "exclude",
    "exclude",
    [
      "./build/tmp/**",
      "./.gradle/**"
    ]
  ],
  [
    "failOn",
    "fail-on",
    "high"
  ],
  [
    "file",
    "file",
    "build/reports/grype report.json"
  ],
  [
    "from",
    "from",
    [
      "docker",
      "registry"
    ]
  ],
  [
    "help",
    "help",
    true
  ],
  [
    "ignoreStates",
    "ignore-states",
    "unknown,wont-fix"
  ],
  [
    "name",
    "name",
    "my project"
  ],
  [
    "onlyFixed",
    "only-fixed",
    true
  ],
  [
    "onlyNotfixed",
    "only-notfixed",
    false
  ],
  [
    "output",
    "output",
    [
      "table",
      "json=build/report.json"
    ]
  ],
  [
    "platform",
    "platform",
    "linux/amd64"
  ],
  [
    "profile",
    "profile",
    [
      "first",
      "second"
    ]
  ],
  [
    "quiet",
    "quiet",
    false
  ],
  [
    "scope",
    "scope",
    "all-layers"
  ],
  [
    "showSuppressed",
    "show-suppressed",
    true
  ],
  [
    "sortBy",
    "sort-by",
    "severity"
  ],
  [
    "template",
    "template",
    "template with spaces.tmpl"
  ],
  [
    "verbose",
    "verbose",
    4
  ],
  [
    "version",
    "version",
    true
  ],
  [
    "vex",
    "vex",
    [
      "one.json",
      "two.json"
    ]
  ],
  [
    "load",
    "load",
    true
  ],
  [
    "packages",
    "packages",
    true
  ],
  [
    "vulns",
    "vulns",
    false
  ],
  [
    "broadCpeMatching",
    "broad-cpe-matching",
    true
  ],
  [
    "ecosystem",
    "ecosystem",
    "maven"
  ],
  [
    "fixedState",
    "fixed-state",
    [
      "fixed",
      "unknown"
    ]
  ],
  [
    "limit",
    "limit",
    20
  ],
  [
    "modifiedAfter",
    "modified-after",
    "2026-01-01"
  ],
  [
    "pkg",
    "pkg",
    [
      "log4j",
      "openssl"
    ]
  ],
  [
    "provider",
    "provider",
    [
      "nvd",
      "github"
    ]
  ],
  [
    "publishedAfter",
    "published-after",
    "2025-01-01"
  ],
  [
    "vuln",
    "vuln",
    [
      "CVE-2021-44228",
      "CVE-2021-45046"
    ]
  ],
  [
    "id",
    "id",
    [
      "CVE-2021-44228",
      "CVE-2021-45046"
    ]
  ]
];
for(const [property,flag,value] of CASES)test('Native contract '+property+' -> --'+flag,()=>{
 const encoded=Array.isArray(value)?JSON.stringify(value):String(value);
 const expected=[].concat(value).map(v=>'--'+flag+'='+v);
 assert.deepEqual(buildArgs(...config({[property]:encoded})).args,expected);
});
test('Every declared native property has an independent fixture',()=>{
 assert.deepEqual(new Set(CASES.map(c=>c[0])),new Set(NATIVE));
 assert.equal(CASES.length,NATIVE.length);
});
test('Native defaults, explicit false and arbitrary values',()=>{
 assert.deepEqual(buildArgs(...config({target:'dir:.'})).args,['--','dir:.']);
 assert.deepEqual(buildArgs(...config({target:'registry:image:test; echo SECRET',onlyFixed:'false',output:'future-format',verbose:'4'})).args,['--only-fixed=false','--output=future-format','--verbose=4','--','registry:image:test; echo SECRET']);
 assert.deepEqual(buildArgs(...config({exclude:'a b\nc;d'})).args,['--exclude=a b','--exclude=c;d']);
});
test('Subcommands preserve native options and positional arguments',()=>{
 assert.deepEqual(buildArgs(...config({command:'db diff',arguments:'["old db","new db"]',output:'json',packages:'true'})).args,['db','diff','--output=json','--packages=true','--','old db','new db']);
 assert.deepEqual(buildArgs(...config({command:'db status',config:'my config.yaml'})).args,['db','status','--config=my config.yaml']);
 assert.deepEqual(buildArgs(...config({command:'explain',id:'CVE-2021-44228'})).args,['explain','--id=CVE-2021-44228']);
 assert.deepEqual(buildArgs(...config({version:'true'})).args,['--version=true']);
});
test('Future native flags and validation without restrictive value allowlists',()=>{
 assert.deepEqual(buildArgs(...config({options:'{"futureFlag":false,"futureList":["a","b"]}'})).args,['--future-flag=false','--future-list=a','--future-list=b']);
 for(const input of [{verbose:'-1'},{onlyFixed:'wrong'},{options:'{"fail-on":"high"}'},{output:'json',options:'{"output":"table"}'},{command:'db --help'}])assert.throws(()=>buildArgs(...config(input)));
});
test('Syft cataloging constraints reach Syft; Grype scans resulting SBOM',()=>{
 const plan=buildArgs(...config({target:'registry:alpine:latest',from:'registry',exclude:'a\nb',scope:'all-layers',platform:'linux/arm64',name:'My source',output:'json',failOn:'high'}));
 const result=syftPlan(plan,'bom.json');
 for(const arg of ['--from=registry','--exclude=a','--exclude=b','--scope=all-layers','--platform=linux/arm64','--source-name=My source','--output=syft-json=bom.json'])assert.ok(result.syftArgs.includes(arg));
 assert.deepEqual(buildArgs(...config({command:'db search',distro:'alpine:3.20\ndebian:12'})).args,['db','search','--distro=alpine:3.20','--distro=debian:12']);
 assert.deepEqual(result.grypeArgs,['--fail-on=high','--output=json','--','sbom:bom.json']);
 assert.throws(()=>syftPlan(buildArgs(...config({command:'db status'})),'bom.json'));
});
test('Quoted extra arguments are not interpreted by a shell',()=>{
 assert.deepEqual(parseArguments('--config "C:\\My Folder\\grype.yaml" --profile release'),['--config','C:\\My Folder\\grype.yaml','--profile','release']);
 assert.deepEqual(parseArguments('--foo "two words" --other'),['--foo','two words','--other']);
 assert.throws(()=>parseArguments('--foo "unfinished'));
});
function assertRequiredRunnerMatrix(workflow) {
 const suspension = /^[ \t]*# TEMPORARY: macOS suspended 2026-12-04; restore macos-latest on 2026-12-11\.[ \t]*\r?$/m;
 const expected = suspension.test(workflow)
   ? /^[ \t]*os: \[ubuntu-latest, windows-latest\][ \t]*\r?$/m
   : /^[ \t]*os: \[ubuntu-latest, windows-latest, macos-latest\][ \t]*\r?$/m;
 assert.match(workflow,expected);
}
test('Node24 pipeline matrix, modern GitHub Actions, no Node20',()=>{
 const ci=fs.readFileSync(path.join(root,'.github/workflows/validate-and-package.yml'),'utf8');
 for(const expected of ['actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1','actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce','actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9',"node-version: '24'",'windows-latest','ubuntu-latest'])assert.ok(ci.includes(expected));
 assertRequiredRunnerMatrix(ci);
 assert.ok(!ci.includes('Node20'));
});

test('Optional manual smoke checks use Node24 and real matrix downloads without Marketplace publication',()=>{
 const workflow=fs.readFileSync(path.join(root,'.github/workflows/validate-and-package.yml'),'utf8');
 assert.match(workflow,/workflow_dispatch:/);
 assertRequiredRunnerMatrix(workflow);
 assert.match(workflow,/node-version: '24'/);
 assert.match(workflow,/node tools\/smoke-real.js/);
 assert.match(workflow,/realDownloads:/);
 assert.match(workflow,/if: github.event_name == 'workflow_dispatch' && inputs.realDownloads/);
 assert.match(workflow,/GRYPE_VERSION_REQUESTED: \$\{\{ inputs.grypeVersion \}\}/);
 assert.match(workflow,/SYFT_VERSION_REQUESTED: \$\{\{ inputs.syftVersion \}\}/);
 assert.match(workflow,/SMOKE_FULL_SCAN: \$\{\{ inputs.fullScan && matrix.os == 'ubuntu-latest' \}\}/);
 assert.equal(fs.existsSync(path.join(root,'.github/workflows/smoke-real-downloads.yml')),false);
 assert.doesNotMatch(workflow,/extension publish|marketplace-production/);
});


test('MIT license included in VSIX with explicit asset and byte-level verification',()=>{
 const m=require('../vss-extension.json');
 assert.equal(m.version,'0.1.12');
 assert.equal(require('../package.json').version,m.version);
 assert.equal(m.content.license.path,'LICENSE');
 assert.ok(m.files.some(f=>f.path==='LICENSE'&&f.addressable===true));
 assert.match(fs.readFileSync(path.join(root,'LICENSE'),'utf8'),/MIT License/);
 assert.match(fs.readFileSync(path.join(root,'tools/verify-vsix.js'),'utf8'),/bytes.equals\(fs.readFileSync/);
});


test('Public 0.x.y release preserves 0.1 and task Major @0',()=>{
 const m=require('../vss-extension.json');
 assert.match(m.version,/^0\.1\.\d+$/);
 assert.equal(m.public,true);
 assert.equal(require('../package.json').version,m.version);
 for(const c of m.contributions.filter(x=>x.type==='ms.vss-distributed-task.task')){
  const task=require('../'+c.properties.name+'/task.json');
  assert.equal(task.version.Major,0);
 }
});


test('Marketplace public identity and product title',()=>{
 const manifest=require('../vss-extension.json');
 assert.equal(manifest.publisher,'pitinga');
 assert.equal(manifest.id,'azure-pipelines-tasks-grype');
 assert.equal(manifest.name,'Grype - Installer & Scanner');
 assert.equal(manifest.version,'0.1.12');
 assert.equal(manifest.public,true);
});

test('CI-approved GitHub Release is independent of Marketplace and never mutates published assets',()=>{
 const workflow=fs.readFileSync(path.join(root,'.github/workflows/github-release.yml'),'utf8');
 const release=fs.readFileSync(path.join(root,'.github/scripts/github-release.sh'),'utf8');
 const marketplace=fs.readFileSync(path.join(root,'.github/workflows/publish-public.yml'),'utf8');
 assert.match(workflow,/workflow_run:/);
 assert.match(workflow,/conclusion == 'success'/);
 assert.match(workflow,/contents: write/);
 assert.match(release,/gh run download/);
 assert.match(release,/gh release create/);
 assert.match(release,/never move existing tags/);
 assert.match(release,/LICENSE/);
 assert.doesNotMatch(release,/extension publish|VS_MARKETPLACE_TOKEN/);
 assert.doesNotMatch(marketplace,/gh release (create|upload|edit)/);
 assert.doesNotMatch(marketplace,/^\s+push:/m);
 assert.match(marketplace,/workflow_dispatch:/);
});


test('Grype release listens to the real CI workflow name',()=>{
 const ci=fs.readFileSync(path.join(root,'.github/workflows/validate-and-package.yml'),'utf8');
 const release=fs.readFileSync(path.join(root,'.github/workflows/github-release.yml'),'utf8');
 const script=fs.readFileSync(path.join(root,'.github/scripts/github-release.sh'),'utf8');
 const expected='Validate and Package';
 assert.ok(ci.includes('name: '+expected));
 assert.ok(release.includes('workflows: ['+expected+']'));
 assert.ok(script.includes(expected));
});

test('version banner is compact, aligned and verifies Grype and Syft versions',async()=>{
 const {probeVersion,versionBanner}=require('../lib/cli'),fs=require('node:fs'),path=require('node:path');
 for(const [tool,version] of [['grype','0.122.1'],['syft','1.57.2']]){
  const mock=()=>({status:0,stdout:'Application: '+tool+'\nVersion: '+version+'\nBuildDate: omitted'});
  assert.equal(await probeVersion(tool,['version'],{expected:version},mock),version);
  await assert.rejects(()=>probeVersion(tool,['version'],{expected:'9.9.9'},mock),/mismatch/);
  await assert.rejects(()=>probeVersion(tool,['version'],{expected:version},()=>({status:2})),/failed/);
 }
 const file=path.resolve('grype.exe'),lines=versionBanner([['Grype Version','0.122.1'],['Grype Path',file],['Syft Version','1.57.2'],['Syft Path',path.resolve('syft.exe')]]).split('\n');
 assert.equal(lines[0],'='.repeat(78));assert.equal(lines.at(-1),lines[0]);assert.ok(lines.slice(1,-1).every(line=>line.indexOf(':')===22));assert.ok(lines[2].endsWith(file));
 assert.ok(fs.readFileSync(path.resolve(__dirname,'../lib/installer.js'),'utf8').includes("$ProgressPreference='SilentlyContinue'"));
 assert.equal(require('../GrypeInstaller/task.json').author,'Abner Pitinga');assert.equal(require('../GrypeScan/task.json').author,'Abner Pitinga');
});

test('Workflow actions use immutable full commit pins',()=>{
 const fs=require('node:fs'),path=require('node:path'),dir=path.resolve(__dirname,'../.github/workflows');
 for(const file of fs.readdirSync(dir).filter(f=>/\.ya?ml$/.test(f))){
  const source=fs.readFileSync(path.join(dir,file),'utf8');
  for(const match of source.matchAll(/^\s*(?:-\s+)?uses:\s+(actions\/[a-z-]+)@(\S+)/gm))assert.match(match[2],/^[0-9a-f]{40}$/i,file+': '+match[1]);
 }
});
test('Regular validation runs real threshold smoke on all active OS lanes',()=>{
 const fs=require('node:fs'),path=require('node:path');const ci=fs.readFileSync(path.resolve(__dirname,'../.github/workflows/validate-and-package.yml'),'utf8');
 assert.match(ci,/SMOKE_THRESHOLD: 'true'/);assert.doesNotMatch(ci,/SMOKE_THRESHOLD:.*matrix\.os/);
});
