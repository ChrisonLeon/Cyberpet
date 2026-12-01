'use strict';
const {mkdirSync,copyFileSync,existsSync} = require('node:fs');
const {spawnSync} = require('node:child_process');
const path = require('node:path');
const root = path.join(__dirname,'..');
const source = path.join(root,'desktop','native');
const output = path.join(root,'desktop','generated');
const arch = process.argv[2] ?? process.arch;
mkdirSync(output,{recursive:true});
function run(exe,args,env=process.env) {
  const result=spawnSync(exe,args,{stdio:'inherit',cwd:root,env});
  if (result.error) throw result.error;
  if (result.status!==0) process.exit(result.status??1);
}
if (process.platform==='darwin') {
  const target=arch==='arm64'?'arm64':'x86_64';
  const binary=path.join(output,'cyberpet-input.node');
  const headers=process.env.CYBERPET_NODE_HEADERS??path.resolve(path.dirname(process.execPath),'../include/node');
  if (!existsSync(path.join(headers,'node_api.h'))) throw Error('Set CYBERPET_NODE_HEADERS to the directory containing node_api.h');
  run('clang++',['-target',target+'-apple-macosx13.0','-std=c++20','-fobjc-arc','-O2','-bundle',
    '-undefined','dynamic_lookup','-I',headers,'-framework','AppKit','-framework','ApplicationServices',
    '-framework','Carbon',path.join(source,'mac.mm'),'-o',binary]);
  run('codesign',['--force','--sign','-','--identifier','io.cyberpet.input',binary]);
} else if (process.platform==='win32') {
  run('dotnet',['publish',path.join(source,'windows','Cyberpet.Input.csproj'),'-c','Release','-r','win-'+arch,
    '--self-contained','true','-p:PublishSingleFile=true','-p:EnableCompressionInSingleFile=true','-o',output]);
} else if (process.platform==='linux') {
  copyFileSync(path.join(source,'linux.py'),path.join(output,'cyberpet-input.py'));
}
