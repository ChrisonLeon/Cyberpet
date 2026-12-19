'use strict';

const assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const {createHash}=require('node:crypto');
const {createReadStream}=require('node:fs');
const {mkdir,mkdtemp,readFile,rename,rm,stat,writeFile}=require('node:fs/promises');
const {homedir,tmpdir}=require('node:os');
const path=require('node:path');
const {createInterface}=require('node:readline');
const version=process.env.CYBERPET_RELEASE_VERSION||require('../package.json').version;
assert.match(version,/^\d+\.\d+\.\d+$/);

const cli=process.env.CYBERPET_QUARK_CLI||path.join(homedir(),'.codex','skills','quarkclouddrive','scripts','quark-drive.cjs');
const groups={
  'windows-x64':[`Cyberpet-${version}-windows-x64.exe`],
  'windows-arm64':[`Cyberpet-${version}-windows-arm64.exe`],
  'mac-x64':[`Cyberpet-${version}-macos-x64.dmg`],
  'mac-arm64':[`Cyberpet-${version}-macos-arm64.dmg`],
  'linux-amd64':[`cyberpet_${version}_amd64.deb`,`Cyberpet-${version}-linux-x64.tar.gz`],
  'linux-arm64':[`cyberpet_${version}_arm64.deb`],
  android:[`Cyberpet-${version}-android-debug.apk`],
  web:[`Cyberpet-${version}-web.zip`]
};
const sharePattern=/^https:\/\/pan\.quark\.cn\/s\/[a-zA-Z0-9]+\/?$/;

async function fileHash(file) {
  const hash=createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

async function checkPublicLink(url) {
  assert.match(url,sharePattern);
  const response=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(15000)});
  if (response.body) await response.body.cancel();
  assert.ok(response.ok&&response.headers.get('content-type')?.includes('text/html'),`Cannot open Quark share: ${url}`);
}

async function quark(args,onFile=async()=>{}) {
  const proc=spawn(process.execPath,[cli,...args],{stdio:['ignore','pipe','inherit']});
  const completed=new Promise(resolve=>{
    proc.once('error',resolve);
    proc.once('close',resolve);
  });
  let result;
  const lines=createInterface({input:proc.stdout});
  for await (const line of lines) {
    if (!line.startsWith('{')) continue;
    const item=JSON.parse(line);
    if (item.type==='list'&&item.code===0) await onFile(item.data);
    if (item.type==='result') result=item;
  }
  const exit=await completed;
  if (result?.notice?.text) console.error(result.notice.text);
  if (exit!==0||result?.code!==0) {
    const error=new Error(result?.msg||`Quark command failed (${exit}): ${args[0]}`);
    error.quarkCode=result?.code;
    throw error;
  }
  return result.data;
}

async function readPackages(dist,requireAll) {
  const checksums=await readFile(path.join(dist,'SHA256SUMS.txt'),'utf8');
  const hashes=new Map();
  for (const line of checksums.trim().split(/\r?\n/)) {
    const [,hash,filename]=/^([a-f0-9]{64})  ([\w.-]+)$/.exec(line)||[];
    assert.ok(filename&&!hashes.has(filename),'Invalid or duplicate SHA256SUMS.txt entry');
    hashes.set(filename,hash);
  }
  const selected=Object.entries(groups).filter(([,files])=>requireAll||files.some(name=>hashes.has(name)));
  assert.ok(selected.length,'No matching release packages in SHA256SUMS.txt');
  const names=selected.flatMap(([,files])=>files);
  const sizes={};
  for (const name of names) {
    const file=path.join(dist,name);
    assert.ok(hashes.has(name),`Missing package in SHA256SUMS.txt: ${name}`);
    assert.equal(await fileHash(file),hashes.get(name),`${name} failed checksum verification`);
    sizes[name]=(await stat(file)).size;
  }
  return {checksums,hashes,selected,names,sizes};
}

async function uploadAndShare(dist,{checksums,hashes,selected,names,sizes},verifyDownload) {
  const stateFile=path.join(dist,`.quark-${version}.json`);
  const releaseHash=createHash('sha256').update(checksums).digest('hex');
  let state;
  try { state=JSON.parse(await readFile(stateFile,'utf8')); }
  catch (error) { if (error.code!=='ENOENT') throw error; }
  const save=async()=>{
    await writeFile(stateFile+'.tmp',JSON.stringify(state,null,2)+'\n',{mode:0o600});
    await rename(stateFile+'.tmp',stateFile);
  };
  if (!state) {
    const folder=await quark(['create-folder','--dir-path',`Cyberpet Releases/${version}-${releaseHash.slice(0,12)}`]);
    assert.ok(folder.fid,'Quark did not return a release folder');
    state={releaseHash,folder:folder.fid,files:{},links:{}};
    await save();
  }
  assert.equal(state.releaseHash,releaseHash,'The release changed after uploading started');
  const pending=names.filter(name=>!state.files[name]);
  if (pending.length) {
    await quark(['upload',...pending.map(name=>path.join(dist,name)),'--parent-fid',state.folder],async item=>{
      assert.ok(pending.includes(item.fileName)&&item.fileId&&Number(item.fileSize)===sizes[item.fileName]);
      state.files[item.fileName]=item.fileId;
      await save();
      console.error(`Uploaded ${item.fileName}`);
    });
  }

  const links={};
  for (const [id,files] of selected) {
    for (const name of files) assert.ok(state.files[name],`Missing Quark upload for ${name}`);
    if (!state.links[id]) {
      const share=await quark(['share',...files.map(name=>state.files[name]),'--title',`Cyberpet ${version} ${id}`,'--url-type','1','--expired-type','1']);
      assert.match(share.share_url,sharePattern);
      state.links[id]=share.share_url;
      await save();
    }
    const detail=await quark(['share-detail','--url',state.links[id]]);
    assert.deepEqual(detail.files.map(file=>file.filename).sort(),[...files].sort());
    for (const {filename,fid,size} of detail.files) {
      assert.equal(fid,state.files[filename],`Quark share points to a different file: ${filename}`);
      assert.equal(Number(size),sizes[filename],`Quark share contains an unexpected file size: ${filename}`);
    }
    links[id]=state.links[id];
  }

  if (verifyDownload) {
    await Promise.all(Object.values(links).map(checkPublicLink));
    const download=await mkdtemp(path.join(tmpdir(),'cyberpet-quark-verify-'));
    let sizeLimit=Infinity;
    let metadataOnly=0;
    try {
      for (const name of names) {
        if (sizes[name]>sizeLimit) {
          metadataOnly++;
          console.log(`Verified Quark share metadata for ${name} (above the Quark download limit)`);
          continue;
        }
        const copy=path.join(download,name);
        try {
          await quark(['download','--fid',state.files[name],'--output-dir',download]);
        } catch (error) {
          const limit=Number(/download file size limit\[(\d+)\]/i.exec(error.message)?.[1]);
          if (error.quarkCode!==23018||!Number.isSafeInteger(limit)||limit<1||sizes[name]<=limit) throw error;
          sizeLimit=limit;
          metadataOnly++;
          console.log(`Verified Quark share metadata for ${name} (above the Quark download limit)`);
          continue;
        }
        assert.equal(await fileHash(copy),hashes.get(name),`Quark copy failed checksum verification: ${name}`);
        await rm(copy);
        console.log(`Verified Quark file ${name}`);
      }
    } finally {
      await rm(download,{recursive:true,force:true});
    }
    if (metadataOnly) console.log(`Verified ${metadataOnly} large files by Quark file identity, name and size.`);
  }

  const manifest={version,links};
  await writeFile(path.join(dist,'quark-downloads.json'),JSON.stringify(manifest,null,2)+'\n');
  console.log(`Verified ${selected.length} Quark links in ${path.join(dist,'quark-downloads.json')}`);
  return manifest;
}

async function publishQuark(dist,{requireAll=false,verifyDownload=false}={}) {
  const packages=await readPackages(dist,requireAll);
  const lock=path.join(dist,`.quark-${version}.lock`);
  await mkdir(lock);
  try {
    return await uploadAndShare(dist,packages,verifyDownload);
  } finally {
    await rm(lock,{recursive:true,force:true});
  }
}

module.exports={groups,publishQuark,sharePattern,version};

if (require.main===module) {
  publishQuark(path.resolve(process.argv[2]||'dist')).catch(error=>{
    console.error(error.message);
    process.exitCode=1;
  });
}
