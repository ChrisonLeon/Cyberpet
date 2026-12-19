'use strict';
const assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process');
const {readdirSync,readFileSync}=require('node:fs');
const path=require('node:path');
const {runInNewContext}=require('node:vm');
const model=require('../app/model.js');
const {pets,normalize,headSettings,keys,lookup,sets,keyboards,equipment}=model;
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
assert.equal(normalize().characterPreset,'');
assert.equal(normalize({characterPreset:'baixiaochun'}).characterPreset,'baixiaochun');
assert.equal(normalize({characterPreset:'__proto__'}).characterPreset,'');
assert.equal(normalize({characterPreset:'../../avatar'}).characterPreset,'');
assert.equal(normalize().purr,true);
assert.equal(normalize({purr:false}).purr,false);
for (const asset of Object.values(model.characterPresets.baixiaochun)) {
  assert.ok(readFileSync(path.join(root,'app',asset.url)).length>0,asset.url);
}
assert.equal(normalize().edgeClimb,'system');
assert.equal(normalize({edgeClimb:'on'}).edgeClimb,'on');
assert.equal(normalize({edgeClimb:'invalid'}).edgeClimb,'system');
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
  assert.equal(selectUpdate(release,'3.10.0-beta.1','darwin','arm64').state,'available');
  assert.equal(selectUpdate(release,'3.11.0-beta.1','darwin','arm64').state,'latest');
  assert.equal(selectUpdate(release,'4.0.0','darwin','arm64').state,'latest');
  assert.equal(selectUpdate(release,'3.0.0','darwin','x64').direct,false);
  assert.equal(selectUpdate({...release,prerelease:true},'3.0.0','darwin','arm64').state,'none');
  assert.equal(selectUpdate({...release,tag_name:'v3/../4'},'3.0.0','darwin','arm64').state,'none');
}
checkVersions();

function checkDeskTools() {
  const {restore,advance,apply,nextDeadline}=require('../desktop/desk-tools.cjs');
  const now=1_800_000_000_000;
  const initial=restore({});
  const started=apply(initial,{type:'start',minutes:25,title:'  完成日期列  '},now);
  const id=started.focus.id;
  assert.equal(started.focus.title,'完成日期列');
  assert.equal(advance(started,now+60_000),started);
  const paused=apply(started,{type:'pause',id},now+60_000);
  assert.equal(paused.focus.remaining,24*60_000);
  assert.equal(nextDeadline(paused),Infinity);
  const recovered=restore(JSON.parse(JSON.stringify(paused)));
  const resumed=apply(recovered,{type:'resume',id},now+200_000);
  const done=advance(resumed,resumed.focus.endsAt+1);
  assert.equal(done.focus.status,'done');
  assert.equal(done.album.focusCount,1);
  assert.equal(done.album.unlocked.focus,resumed.focus.endsAt);
  assert.equal(advance(restore(done),now+5_000_000).focus.id,id);
  assert.equal(advance(done,now+5_000_000),done);
  const migrated=restore({focus:done.focus,note:'便签'});
  assert.equal(migrated.album.focusCount,1);
  assert.equal(migrated.note,'便签');
  const rest=apply(done,{type:'start',id,kind:'break',minutes:99},now+5_000_000);
  assert.equal(rest.focus.minutes,5);
  const rested=advance(rest,rest.focus.endsAt);
  assert.equal(rested.album.unlocked.break,rest.focus.endsAt);
  assert.equal(rested.album.focusCount,1);
  let streak=rested;
  for (let lap=0;lap<4;lap++) {
    streak=apply(streak,{type:'start',id:streak.focus.id,minutes:1},now+6_000_000+lap*60_000);
    streak=advance(streak,streak.focus.endsAt);
  }
  assert.equal(streak.album.focusCount,5);
  assert.ok(streak.album.unlocked.routine);
  const welcome=apply(initial,{type:'claimWelcome'},now);
  assert.equal(welcome.album.equipped,'welcome');
  assert.equal(restore(welcome).album.equipped,'welcome');
  assert.equal(apply(welcome,{type:'claimWelcome'},now+100),welcome);
  assert.equal(apply(welcome,{type:'wearSticker',id:'focus'},now),welcome);
  assert.equal(apply(welcome,{type:'wearSticker',id:''},now).album.equipped,'');
  assert.equal(apply(rest,{type:'end',id},now),rest);
  assert.equal(apply(initial,{type:'start',id,minutes:10},now),initial);

  const noted=apply(initial,{type:'note',expected:'',value:'回来补日期列'},now);
  assert.equal(restore(noted).note,'回来补日期列');
  assert.equal(apply(noted,{type:'note',expected:'',value:'旧窗口'},now),noted);
  let state=apply(noted,{type:'schedule',id:'water',label:'倒杯水',minutes:10,repeat:true},now);
  let dueAt=nextDeadline(state);
  state=advance(state,dueAt+86_400_000);
  assert.equal(nextDeadline(state),Infinity);
  assert.equal(advance(state,dueAt+172_800_000),state);
  const snoozed=apply(state,{type:'snooze',id:'water',dueAt},dueAt+100);
  assert.equal(snoozed.reminders.water.pending,false);
  assert.equal(apply(snoozed,{type:'ack',id:'water',dueAt},dueAt+200),snoozed);
  dueAt=nextDeadline(snoozed);
  state=apply(advance(restore(snoozed),dueAt),{type:'ack',id:'water',dueAt},dueAt);
  assert.equal(nextDeadline(state),dueAt+600_000);
  state=apply(state,{type:'remove',id:'water',dueAt:nextDeadline(state)},dueAt);
  assert.deepEqual(state.reminders,{});
  state=apply(state,{type:'schedule',id:'rest',minutes:1},dueAt);
  dueAt=nextDeadline(state);
  assert.deepEqual(apply(advance(state,dueAt),{type:'ack',id:'rest',dueAt},dueAt).reminders,{});
}
checkDeskTools();

function checkPlayInput() {
  const context={CyberModel:model,CyberArt:{},requestAnimationFrame:()=>{},performance,
    window:{addEventListener:()=>{}}};
  runInNewContext(readFileSync(path.join(root,'app','scene.js'),'utf8'),context);
  const canvas={getContext:()=>({}),addEventListener:()=>{}};
  let played=0,purrs=0;
  const scene=new context.CyberScene.Scene(canvas,{settings:normalize,keyAudio:()=>played++,stopAudio:()=>{},playPurr:()=>purrs++});
  const input=()=>{
    scene.pointer(30,20);
    scene.mouseButton('left',true);
    scene.mouseButton('right',true);
    scene.mouseButton('wheel',true);
    scene.key('KeyA');
  };
  input();
  assert.ok(scene.mouse.tx>0);
  assert.equal(scene.buttons.size,3);
  assert.equal(played,1);
  scene.mouse.x=scene.mouse.tx;
  scene.mouse.y=scene.mouse.ty;
  scene.setPlay({});
  input();
  scene.pet();
  assert.equal(purrs,0);
  assert.equal(scene.mouse.x,0);
  assert.equal(scene.mouse.y,0);
  assert.equal(scene.mouse.tx,0);
  assert.equal(scene.mouse.ty,0);
  assert.equal(scene.mouse.time,-Infinity);
  assert.equal(scene.buttons.size,0);
  assert.equal(scene.hits.size,0);
  assert.equal(played,1);
  scene.setPlay(null);
  input();
  assert.ok(scene.mouse.tx>0);
  assert.equal(scene.buttons.size,3);
  assert.equal(scene.hits.size,1);
  assert.equal(played,2);
  scene.setEdge('right');
  input();
  scene.pet();
  assert.equal(purrs,0);
  assert.equal(scene.mouse.time,-Infinity);
  assert.equal(scene.buttons.size,0);
  assert.equal(scene.hits.size,0);
  assert.equal(played,2);
  scene.setEdge(null);
  input();
  assert.equal(scene.buttons.size,3);
  scene.pet();
  assert.equal(purrs,1);
  scene.setPrivacy(true);
  scene.pet();
  assert.equal(purrs,1);
  scene.setPrivacy(false);
  assert.equal(played,3);
}
checkPlayInput();

function checkEdgeDock() {
  const {edgeSide,peekBounds}=require('../desktop/edge-dock.cjs');
  const display={bounds:{x:-1440,y:0,width:1440,height:900},workArea:{x:-1380,y:28,width:1380,height:828}};
  const window={x:-1437,y:50,width:400,height:280};
  assert.equal(edgeSide(window,display.bounds),'left');
  assert.equal(edgeSide({...window,x:-1436},display.bounds),null);
  assert.equal(edgeSide({...window,x:-403},display.bounds),'right');
  assert.equal(edgeSide({...window,x:-404},display.bounds),null);
  assert.deepEqual(peekBounds(display,60,'left',false),{x:-1440,y:28,width:260,height:430});
  assert.deepEqual(peekBounds(display,850,'right',true),{x:-470,y:426,width:470,height:430});
  assert.equal(peekBounds(display,350,'right',false).y,peekBounds(display,350,'right',true).y);

  const noop=()=>{};
  const context={CyberModel:model,CyberArt:{oval:noop,round:noop,paw:noop}};
  runInNewContext(readFileSync(path.join(root,'app','scene.js'),'utf8'),context);
  const {drawPeek}=context.CyberScene.Scene.prototype;
  const scene={settings:normalize(),edge:'right',edgeSince:0,drawFace:noop};
  function drawAt(time,width=260,height=430) {
    const origins=[];
    const scales=[];
    drawPeek.call(scene,{save:noop,restore:noop,rotate:noop,translate:(x,y)=>origins.push({x,y}),
      scale:(zoom)=>scales.push(zoom)},width,height,time);
    return {...origins[0],zoom:scales[0]};
  }
  const start=drawAt(0);
  const upper=drawAt(8000);
  const lower=drawAt(19500);
  assert.equal(start.zoom,2);
  assert.equal(upper.x,260);
  assert.ok(start.y-upper.y>=24&&start.y-upper.y<=28);
  assert.ok(lower.y-start.y>=24&&lower.y-start.y<=28);
  assert.ok(upper.y-112>58&&lower.y+144<380);
  assert.equal(drawAt(8000,470).y,upper.y);
  assert.equal(drawAt(8000,260,215).zoom,1);
  scene.reducedMotion={matches:true};
  assert.deepEqual(drawAt(8000),start);
  assert.deepEqual(drawAt(19500),start);
  scene.settings=normalize({edgeClimb:'on'});
  assert.deepEqual(drawAt(8000),upper);
  assert.deepEqual(drawAt(19500),lower);
  scene.reducedMotion={matches:false};
  scene.settings=normalize({edgeClimb:'off'});
  assert.deepEqual(drawAt(8000),start);

  context.document={hidden:true};
  context.devicePixelRatio=1;
  context.requestAnimationFrame=noop;
  let painted=0;
  const overlay={...scene,options:{overlay:true,edgeFrameClock:()=>true},
    canvas:{clientWidth:260,clientHeight:430},ctx:{setTransform:noop,clearRect:noop},drawPeek:()=>painted++};
  const {frame,paint}=context.CyberScene.Scene.prototype;
  overlay.paint=paint;
  frame.call(overlay,8000);
  assert.equal(painted,0);
  paint.call(overlay,8000);
  assert.equal(painted,1);
  overlay.options.edgeFrameClock=()=>false;
  paint.call(overlay,8000);
  assert.equal(painted,1);
}
checkEdgeDock();
checkInstallStats().then(()=>console.log('Cyberpet checks passed')).catch(error=>{
  console.error(error);
  process.exitCode=1;
});
