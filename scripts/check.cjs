'use strict';
const assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process');
const {readdirSync}=require('node:fs');
const path=require('node:path');
const {pets,normalize,headSettings,keys,lookup,sets,keyboards,equipment}=require('../app/model.js');
const root=path.join(__dirname,'..');
for (const dir of ['app','desktop','scripts']) {
  const folder=path.join(root,dir);
  for (const file of readdirSync(folder).filter(name=>/\.[cm]?js$/.test(name))) {
    const result=spawnSync(process.execPath,['--check',path.join(folder,file)],{stdio:'inherit'});
    assert.equal(result.status,0,file);
  }
}
assert.deepEqual(Object.keys(pets),['black','white','orange','calico','guinea']);
assert.equal(new Set(keys.map(key=>key.code)).size,keys.length);
for (const code of ['KeyQ','Space','Enter','NumpadEnter','Numpad0','ArrowLeft','ContextMenu','Home']) assert.ok(lookup(code), code);
assert.notEqual(lookup('Enter').x,lookup('NumpadEnter').x);
assert.equal(lookup('password'),undefined);
assert.equal(normalize({headScale:999}).headScale,160);
assert.equal(normalize({privacy:true}).privacy,true);
assert.equal(normalize({avatar:{id:'../../secret',name:'secret'}}).avatar,null);
assert.equal(normalize({headLocked:'false'}).headLocked,true);
assert.equal(normalize().orientation,'reverse');
assert.deepEqual(headSettings({headX:8,pet:'orange'}),{avatar:null,headScale:100,avatarOutline:4,headLocked:true,headX:8,headY:0});
assert.equal(normalize({avatarOutline:0}).avatarOutline,0);
assert.equal(normalize({avatarOutline:15}).avatarOutline,12);
assert.equal(equipment(normalize({pet:'orange'})),sets.orange);
assert.equal(equipment(normalize({pet:'orange',gear:'white'})),sets.white);
assert.equal(normalize({gear:'unrecognized'}).gear,'match');
assert.equal(normalize({pet:'white',gear:'tech',keyboardLayout:'macbook'}).keyboardLayout,'macbook');
assert.equal(equipment(normalize({pet:'guinea',gear:'tech'})),sets.tech);
assert.equal(normalize({keyboardLayout:'invalid'}).keyboardLayout,'full108');
for (const [id,count] of Object.entries({compact65:68,compact98:98,full108:108,macbook:78})) {
  const layout=keyboards[id];
  assert.equal(layout.keys.length,count,id);
  assert.equal(layout.byCode.size,count,id);
  for (const code of ['Escape','KeyQ','KeyZ','Enter','Space','ArrowUp','ArrowDown','ArrowLeft','ArrowRight']) {
    assert.ok(layout.byCode.has(code),id+' '+code);
  }
  assert.equal(layout.byCode.has('NumpadEnter'),id==='compact98'||id==='full108',id);
  for (const [index,a] of layout.keys.entries()) {
    assert.ok(a.x>=0&&a.y>=0&&a.x+a.w<layout.w&&a.y+a.h<layout.h,id+' '+a.code);
    for (const b of layout.keys.slice(index+1)) {
      assert.ok(a.x+a.w<=b.x||b.x+b.w<=a.x||a.y+a.h<=b.y||b.y+b.h<=a.y,id+' '+a.code+' / '+b.code);
    }
  }
}
assert.equal(keyboards.macbook.byCode.get('MetaLeft').label,'⌘');

async function checkInstallStats() {
  const {registerInstall}=require('../desktop/install-stats.cjs');
  let state='new', requests=0, id, failure;
  const options={read:()=>state,save:(value,nextId,problem)=>{state=value;id=nextId;failure=problem;},platform:'macos',version:'3.0.2',
    request:async(url,init)=>{
      requests++;
      assert.equal(state,'attempted');
      assert.equal(url,'https://wechat.chrison.cn/cyberpet-install.php');
      assert.equal(init.method,'POST');
      const body=JSON.parse(init.body);
      assert.deepEqual(Object.keys(body).sort(),['installationId','platform','version']);
      assert.match(body.installationId,/^[a-f0-9-]{36}$/);
      assert.equal(body.platform,'macos');
      return {status:204};
    }
  };
  await Promise.all([registerInstall(options),registerInstall(options)]);
  assert.equal(state,'sent');
  assert.equal(requests,1);
  state='skipped';
  await registerInstall(options);
  assert.equal(state,'skipped');
  assert.equal(requests,1);
  state='new';
  await registerInstall({...options,request:async()=>{throw Error('offline');}});
  await registerInstall(options);
  assert.equal(state,'failed');
  assert.equal(failure,'network');
  assert.equal(requests,1);
  const retryId=id;
  await registerInstall({...options,id,retry:true,request:async(_,init)=>{
    assert.equal(JSON.parse(init.body).installationId,retryId);
    return {status:503};
  }});
  assert.equal(failure,503);
  await registerInstall({...options,id,retry:true});
  assert.equal(id,retryId);
  assert.equal(state,'sent');
  assert.equal(failure,'');
  await registerInstall({...options,id,retry:true});
  assert.equal(requests,2);
}
function checkSounds() {
  const {waveform}=require('../app/key-audio.js');
  const reference=require('../app/mahjong-sample.js');
  const pcm=Buffer.from(reference.pcm,'base64');
  const mahjong=waveform('mahjong',reference.sampleRate);
  assert.equal(mahjong.length,pcm.length/2);
  for (let i=0;i<mahjong.length;i++) assert.equal(mahjong[i],pcm.readInt16LE(i*2)/32768);
  assert.equal(normalize().keySound,'mahjong');
  assert.equal(normalize({keyVolume:-1}).keyVolume,0);
  assert.equal(normalize({keyVolume:120}).keyVolume,100);
  assert.equal(normalize({keySound:'other'}).keySound,'mahjong');
  const samples=['mahjong','blue','mokugyo','catpaw'].map(profile=>waveform(profile,48000));
  assert.equal(new Set(samples.map(sample=>sample.length)).size,4);
  for (const sample of samples) {
    assert.ok(Math.max(...sample.map(Math.abs))>.2);
    assert.ok(Math.max(...sample.map(Math.abs))<.6);
  }
}
checkSounds();
function checkVersions() {
  const {selectUpdate}=require('../desktop/updates.cjs');
  const file='Cyberpet-3.10.0-macos-arm64.dmg';
  const release={tag_name:'v3.10.0',assets:[{name:file,browser_download_url:'https://example.invalid/not-a-release'}]};
  assert.deepEqual(selectUpdate(release,'3.0.0','darwin','arm64'),{state:'available',version:'3.10.0',direct:true,
    url:'https://github.com/ChrisonLeon/Cyberpet/releases/download/v3.10.0/'+file});
  assert.equal(selectUpdate(release,'3.10.0','darwin','arm64').state,'latest');
  assert.equal(selectUpdate(release,'4.0.0','darwin','arm64').state,'latest');
  assert.equal(selectUpdate(release,'3.0.0','darwin','x64').direct,false);
  assert.equal(selectUpdate({...release,prerelease:true},'3.0.0','darwin','arm64').state,'none');
  assert.equal(selectUpdate({...release,tag_name:'v3/../4'},'3.0.0','darwin','arm64').state,'none');
}
checkVersions();
checkInstallStats().then(()=>console.log('Cyberpet checks passed')).catch(error=>{
  console.error(error);
  process.exitCode=1;
});
