'use strict';
const assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process');
const {readdirSync}=require('node:fs');
const path=require('node:path');
const {pets,normalize,headSettings,keys,lookup,sets,equipment}=require('../app/model.js');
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

async function checkInstallStats() {
  const {registerInstall}=require('../desktop/install-stats.cjs');
  let state='new', requests=0;
  const options={read:()=>state,save:value=>{state=value;},platform:'macos',version:'3.0.0',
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
  assert.equal(requests,1);
}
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
