'use strict';
const assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const {once}=require('node:events');
const {mkdirSync,mkdtempSync,openSync,closeSync,readSync,writeFileSync,rmSync}=require('node:fs');
const {tmpdir}=require('node:os');
const path=require('node:path');
const {setTimeout:delay}=require('node:timers/promises');

const windows=process.platform==='win32';
const executable=path.resolve(process.argv[2]??'');
assert.equal(process.arch,'arm64','Run this check on an ARM64 runner');
assert.ok(windows||process.platform==='linux');

function machine(file) {
  const fd=openSync(file,'r');
  try {
    const header=Buffer.alloc(64);
    assert.equal(readSync(fd,header,0,header.length,0),header.length,file);
    if (header.toString('ascii',0,4)==='\x7fELF') {
      assert.equal(header[4],2,'The ELF target must be 64-bit');
      assert.equal(header[5],1,'The ELF target must be little endian');
      return header.readUInt16LE(18);
    }
    assert.equal(header.toString('ascii',0,2),'MZ',file);
    const pe=Buffer.alloc(6);
    assert.equal(readSync(fd,pe,0,pe.length,header.readUInt32LE(60)),pe.length,file);
    assert.equal(pe.readUInt32LE(),0x4550,file);
    return pe.readUInt16LE(4);
  } finally {
    closeSync(fd);
  }
}
assert.equal(machine(executable),windows?0xaa64:183,'Application binary must be ARM64');
if (windows) {
  const helper=path.join(path.dirname(executable),'resources','native','Cyberpet.Input.exe');
  assert.equal(machine(helper),0xaa64,'Input helper must also be ARM64');
}

const profile=mkdtempSync(path.join(tmpdir(),'cyberpet-arm64-'));
for (const name of ['Cyberpet','cyberpet']) {
  const folder=path.join(profile,name);
  mkdirSync(folder,{recursive:true});
  writeFileSync(path.join(folder,'settings.json'),JSON.stringify({stats:'skipped',globalInput:true}));
}
const env={...process.env,[windows?'APPDATA':'XDG_CONFIG_HOME']:profile};
const app=spawn(executable,['--remote-debugging-port=0','--enable-logging=stderr','--disable-gpu','--mute-audio'],
  {env,stdio:['ignore','pipe','pipe']});
let log='',address,launchError;
app.on('error',error=>{launchError=error;});
for (const stream of [app.stdout,app.stderr]) stream.on('data',chunk=>{
  log=(log+chunk).slice(-6000);
  address??=/DevTools listening on ws:\/\/(127\.0\.0\.1:\d+)/.exec(log)?.[1];
});
const sockets=[];

async function waitFor(check,message) {
  for (let attempt=0;attempt<120;attempt++) {
    if (launchError) throw launchError;
    if (app.exitCode!==null) throw Error('Cyberpet exited before verification: '+app.exitCode);
    const result=await check();
    if (result) return result;
    await delay(100);
  }
  throw Error(message);
}

async function attach(overlay=false) {
  const target=await waitFor(async()=>{
    const response=await fetch('http://'+address+'/json/list',{signal:AbortSignal.timeout(3000)});
    const pages=await response.json();
    return pages.find(({url})=>overlay?url.endsWith('/app/index.html?overlay=1'):url.endsWith('/app/index.html'));
  },overlay?'No overlay window':'No control panel');
  const socket=new WebSocket(target.webSocketDebuggerUrl);
  sockets.push(socket);
  await once(socket,'open');
  const pending=new Map();
  let sequence=0;
  socket.onmessage=event=>{
    const {id,result,error}=JSON.parse(event.data);
    const call=pending.get(id);
    if (!call) return;
    pending.delete(id);
    if (error) call.reject(Error(error.message));
    else call.resolve(result);
  };
  return async expression=>{
    const id=++sequence;
    const response=await new Promise((resolve,reject)=>{
      pending.set(id,{resolve,reject});
      socket.send(JSON.stringify({id,method:'Runtime.evaluate',params:{expression,returnByValue:true,awaitPromise:true}}));
    });
    if (response.exceptionDetails) throw Error(response.exceptionDetails.exception?.description??response.exceptionDetails.text);
    return response.result.value;
  };
}

async function main() {
  await waitFor(()=>address,'No DevTools listener');
  const panel=await attach();
  await waitFor(()=>panel('document.querySelector("#panel")?.hidden===false'),'Control panel did not initialize');
  assert.equal(await panel('cyberpet.get().then(state=>state.stats)'),'skipped');
  await waitFor(()=>panel('cyberpet.get().then(({mode,permissions})=>mode==="global" && (cyberpet.platform==="linux" || permissions?.keyboard && permissions?.mouse))'),
    'Global keyboard and mouse helper did not start');
  await panel(`(() => {
    window.smoke={avatars:[],audio:[]};
    const avatar=CyberScene.Scene.prototype.avatar;
    CyberScene.Scene.prototype.avatar=async function(url) {
      await avatar.call(this,url);
      smoke.avatars.push(this.avatarFrames?.length??0);
    };
    const play=HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play=function(){
      if(this instanceof HTMLAudioElement) smoke.audio.push(this);
      return play.call(this);
    };
    document.getElementById("character-preset").click();
  })()`);
  await waitFor(()=>panel('smoke.avatars.some(frames=>frames>1) && cyberpet.get().then(state=>state.settings.characterPreset==="baixiaochun")'),
    'Built-in animated avatar did not load or the preset did not persist');
  await panel('document.getElementById("rage").click()');
  await waitFor(()=>panel('smoke.audio.some(audio=>audio.src.endsWith("baixiaochun.mp3") && audio.currentTime>.05)'),
    'Built-in voice did not play');
  await panel('document.getElementById("character-preset").click()');
  await waitFor(()=>panel('cyberpet.get().then(state=>state.settings.characterPreset==="")'),'Preset did not restore');
  await delay(1700);
  await panel('document.getElementById("petting").click()');
  await waitFor(()=>panel('smoke.audio.some(audio=>audio.src.endsWith("purr.wav") && audio.currentTime>.05)'),'Purr did not play');
  await panel('document.getElementById("privacy").click()');
  await waitFor(()=>panel('cyberpet.get().then(state=>state.settings.privacy===true && smoke.audio.at(-1).paused)'),
    'Privacy did not pause purring');
  await panel('document.getElementById("petting").click()');
  assert.equal(await panel('smoke.audio.filter(audio=>audio.src.endsWith("purr.wav")).length'),1);
  await panel('document.getElementById("overlay").click()');
  const overlay=await attach(true);
  await waitFor(()=>overlay('document.querySelector("#pet")?.width>0 && document.documentElement.classList.contains("overlay")'),
    'Desktop overlay did not initialize');
  await waitFor(()=>panel('cyberpet.get().then(state=>state.floating)'),'Desktop overlay is not visible');
  console.log('Verified installed ARM64 binaries, native input readiness, rendered avatar, voice, purr, privacy and overlay.');
}

main().catch(error=>{
  console.error(error);
  console.error(log);
  process.exitCode=1;
}).finally(async()=>{
  for (const socket of sockets) socket.close();
  if (app.pid&&app.exitCode===null&&app.signalCode===null) {
    const closed=once(app,'exit');
    app.kill();
    await closed;
  }
  rmSync(profile,{recursive:true,force:true,maxRetries:3});
});
