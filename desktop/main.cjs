'use strict';
const {app,BrowserWindow,Menu,Tray,nativeImage,dialog,ipcMain,protocol,screen,session,shell,net,powerMonitor}=require('electron');
const fs=require('node:fs');
const fsp=require('node:fs/promises');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
const {spawn}=require('node:child_process');
const {createInterface}=require('node:readline');
const {pathToFileURL}=require('node:url');
const {pets,normalize,headSettings,mediaName,lookup,clamp,douyin}=require('../app/model.js');
const {registerInstall,statsFailure}=require('./install-stats.cjs');
const {checkUpdate}=require('./updates.cjs');
const deskTools=require('./desk-tools.cjs');
const {edgeSide,peekBounds}=require('./edge-dock.cjs');

protocol.registerSchemesAsPrivileged([{scheme:'cyberpet',privileges:{standard:true,secure:true,supportFetchAPI:true,corsEnabled:true,stream:true}}]);
app.commandLine.appendSwitch('disable-background-networking');
app.commandLine.appendSwitch('autoplay-policy','no-user-gesture-required');

const mime={png:'image/png',apng:'image/png',gif:'image/gif',webp:'image/webp',jpg:'image/jpeg',jpeg:'image/jpeg',avif:'image/avif',
  mp3:'audio/mpeg',wav:'audio/wav',ogg:'audio/ogg',m4a:'audio/mp4',aac:'audio/aac',flac:'audio/flac',opus:'audio/ogg'};
const imageFormats=Object.keys(mime).filter(ext=>mime[ext].startsWith('image/'));
const audioFormats=Object.keys(mime).filter(ext=>mime[ext].startsWith('audio/'));
const wayland=process.platform==='linux'&&(process.env.XDG_SESSION_TYPE==='wayland'||Boolean(process.env.WAYLAND_DISPLAY));
const windows=process.platform==='win32';
let panel;
let pet;
let tray;
let helper;
let macInput;
let permissions=null;
let mode=wayland?'wayland':'local';
let privacy=false;
let privacyReason='';
let lastExternalReason='';
let settings=normalize();
const heads=Object.create(null);
let enabled=!wayland;
let stats='new';
let statsId;
let statsProblem='';
let update={state:'idle'};
let inputCheck;
let saveFile;
let media;
let position;
let quitting=false;
let movingRemainder={x:0,y:0};
let petDrag;
let nativeDragStart;
let edge;
let edgeClock;
let desk=deskTools.restore();
let deskFile;
let deskTimer;
let deskRevision=0;
let deskSuspended=false;
const page=path.join(__dirname,'..','app','index.html');
const preload=path.join(__dirname,'preload.cjs');

function getState() { return {settings,mode,floating:Boolean(pet?.isVisible()),privacy,privacyReason,lastExternalReason,enabled,permissions,stats,statsProblem,installed:app.isPackaged,version:app.getVersion(),update:{...update,url:undefined},desk,deskRevision,edge:edge?.side??null}; }
function send(win,event) { if (win&&!win.isDestroyed()) win.webContents.send('event',event); }
function broadcast(event) { send(panel,event);send(pet,event); }
function status() {
  if (quitting) return;
  const floating=Boolean(pet?.isVisible());
  broadcast({type:'system',mode,floating,enabled,permissions});
  syncWindowsEdgeClock();
  syncTray(floating);
}
function syncTray(floating) {
  if (quitting||!tray||tray.isDestroyed()) return;
  const focus=desk.focus;
  const pending=!desk.quiet&&!['running','paused'].includes(focus?.status)&&Object.values(desk.reminders).some(rule=>rule.pending);
  const deskLabel=pending?'桌边工具 · 有提醒':!desk.quiet&&focus?.status==='done'?'桌边工具 · 已到点':'桌边工具';
  const trayAction=type=>()=>{
    try {updateDesk({type,id:focus?.id,minutes:25,title:focus?.title});}
    catch {openDesk();send(panel,{type:'notice',text:'桌边工具保存失败，请重试。'});}
  };
  const quickFocus=focus?.status==='running'?{label:'暂停计时',click:trayAction('pause')}:
    focus?.status==='paused'?{label:'继续计时',click:trayAction('resume')}:
    {label:'开始 25 分钟专注',click:trayAction('start')};
  tray.setContextMenu(Menu.buildFromTemplate([
    {label:'打开控制面板',click:createPanel},
    {label:floating?'隐藏桌宠':'显示桌宠',click:showPet},
    ...(edge?[{label:'桌宠归位',click:leaveEdge}]:[]),
    {label:deskLabel,submenu:[{label:'打开桌边工具',click:()=>openDesk()},quickFocus,
      {label:'桌面纪念册',click:()=>openDesk('album')},
      {label:'20 秒摸鱼',click:()=>{
        if (!pet?.isVisible()) createPanel();
        if (!launchDeskPlay()) send(panel,{type:'notice',text:'请在专注或静音结束后再摸鱼。'});
      }},
      ...(focus?[{label:'结束计时',click:trayAction('end')}]:[]),
      {label:'演示静音',type:'checkbox',checked:desk.quiet,click:item=>{
        try {updateDesk({type:'quiet',active:item.checked});}
        catch {syncTray(floating);openDesk();}
      }}]},
    {type:'separator'},
    {label:'退出 Cyberpet',click:()=>app.quit()}
  ]));
}

function openDesk(target='tools') {
  createPanel();
  const window=panel;
  const reveal=()=>send(window,{type:'openDesk',target});
  if (window.webContents.isLoading()) window.webContents.once('did-finish-load',reveal);
  else reveal();
}

function launchDeskPlay() {
  if (edge||desk.quiet||privacy||settings.privacy||
      (desk.focus?.kind==='focus'&&['running','paused'].includes(desk.focus.status))) return false;
  const window=pet?.isVisible()?pet:panel;
  if (!window||window.isDestroyed()) return false;
  const launch=()=>send(window,{type:'deskPlay'});
  if (window.webContents.isLoading()) window.webContents.once('did-finish-load',launch);
  else launch();
  return true;
}

function updateDesk(action,animate=true) {
  const now=Date.now();
  const advanced=deskTools.advance(desk,now);
  const next=deskTools.apply(advanced,action,now);
  try {
    if (next!==desk) {
      const temp=deskFile+'.tmp';
      fs.writeFileSync(temp,JSON.stringify(next),{mode:0o600});
      fs.renameSync(temp,deskFile);
      const completed=desk.focus?.status==='running'&&advanced.focus?.status==='done';
      desk=next;
      deskRevision++;
      broadcast({type:'desk',desk,deskRevision});
      if (animate&&completed&&!desk.quiet&&!privacy&&!settings.privacy) {
        send(pet?.isVisible()?pet:panel?.isVisible()?panel:null,{type:'deskCelebrate'});
      }
      syncTray(Boolean(pet?.isVisible()));
    }
  } finally {
    clearTimeout(deskTimer);
    const due=deskTools.nextDeadline(desk);
    if (Number.isFinite(due)&&!deskSuspended) {
      deskTimer=setTimeout(reconcileDesk,Math.min(30_000,Math.max(due<=now?1000:0,due-Date.now())));
    }
  }
  return {desk,deskRevision};
}

function reconcileDesk(animate=true) {
  try {updateDesk(null,animate);}
  catch (error) {console.error('Could not save desk tools:',error.message);}
}
function createTray() {
  const asset=process.platform==='darwin'?'CyberpetTemplate.png':'tray.png';
  const icon=nativeImage.createFromPath(path.join(__dirname,'..','app','assets',asset));
  if (icon.isEmpty()) return;
  if (process.platform==='darwin') icon.setTemplateImage(true);
  try {
    tray=new Tray(icon);
    tray.setToolTip('Cyberpet 桌宠');
    if (process.platform!=='darwin') tray.on('double-click',createPanel);
    syncTray(Boolean(pet?.isVisible()));
  } catch { tray=undefined; }
}
function setPrivacy(active,reason='') {
  if (privacy===active&&privacyReason===reason) return;
  privacy=active;
  privacyReason=reason;
  if (['clear','secureInput','protectedField','focusUnknown'].includes(reason)) lastExternalReason=reason;
  if (!quitting) broadcast({type:'privacy',active,reason,lastExternalReason});
}

function save() {
  const temp=saveFile+'.tmp';
  fs.writeFileSync(temp,JSON.stringify({settings,heads,globalInput:enabled,position,stats,statsId,statsProblem}),{mode:0o600});
  fs.renameSync(temp,saveFile);
}
function settingsChanged(previousScale=settings.scale) {
  heads[settings.pet]=headSettings(settings);
  save();
  if (wayland && pet && previousScale!==settings.scale) {
    const old=pet;
    const visible=old.isVisible();
    pet=null;
    old.destroy();
    if (visible) showPet();
  }
  positionPet();
  broadcast({type:'settings',settings});
}
function geometry(displayPoint=position,dragging=false) {
  const display=displayPoint?screen.getDisplayNearestPoint(displayPoint):screen.getPrimaryDisplay();
  const area=dragging?{...display.workArea,x:display.bounds.x,width:display.bounds.width}:display.workArea;
  const ratio=Math.min(settings.scale/100,area.width/540,area.height/355);
  const width=Math.round(540*ratio),height=Math.round(355*ratio);
  return {x:clamp(position?.x??area.x+area.width-width-25,area.x,area.x+area.width-width),
    y:clamp(position?.y??area.y+area.height-height-18,area.y,area.y+area.height-height),width,height};
}
function positionPet(displayPoint,dragging=false) {
  if (!pet||pet.isDestroyed()||wayland) return;
  const display=edge&&screen.getAllDisplays().find(item=>item.id===edge.displayId);
  if (edge&&!display) {leaveEdge();return;}
  const next=display?peekBounds(display,edge.anchorY,edge.side,edge.expanded):geometry(displayPoint,dragging);
  const current=pet.getBounds();
  if (['x','y','width','height'].some(key=>next[key]!==current[key])) {
    pet.setBounds(next,false);
    refreshWindowsEdge();
  }
}

function refreshWindowsEdge() {
  const dock=edge,window=pet;
  if (!windows||!dock||!window||window.isDestroyed()||!window.isVisible()||dock.refresh||quitting) return;
  dock.refresh=setImmediate(()=>{
    dock.refresh=null;
    if (quitting||edge!==dock||pet!==window||window.isDestroyed()||!window.isVisible()) return;
    window.setAlwaysOnTop(true,'pop-up-menu');
    window.moveTop();
    window.webContents.invalidate();
  });
}

function syncWindowsEdgeClock() {
  if (!windows) return;
  const visible=()=>!quitting&&edge&&pet&&!pet.isDestroyed()&&pet.isVisible();
  if (!visible()) {
    clearInterval(edgeClock);
    edgeClock=undefined;
  } else if (!edgeClock) {
    edgeClock=setInterval(()=>{
      if (!visible()) {syncWindowsEdgeClock();return;}
      send(pet,{type:'edge-frame'});
      pet.webContents.invalidate();
    },50);
  }
}

function tryEdge(display,start) {
  const bounds=pet.getBounds();
  const side=edgeSide(bounds,display.bounds);
  if (!side||!start||Math.hypot(bounds.x-start.x,bounds.y-start.y)<6) return;
  edge={side,displayId:display.id,anchorY:bounds.y+bounds.height/2,expanded:false};
  position={x:start.x,y:start.y};
  if (windows) pet.setFocusable(false);
  positionPet();
  broadcast({type:'edge',side});
  refreshWindowsEdge();
  syncWindowsEdgeClock();
  syncTray(true);
}

function leaveEdge() {
  if (!edge) return;
  edge=null;
  syncWindowsEdgeClock();
  if (windows&&pet&&!pet.isDestroyed()) {
    pet.setFocusable(true);
    pet.setSkipTaskbar(true);
    pet.setAlwaysOnTop(true,'floating');
  }
  positionPet();
  broadcast({type:'edge',side:null});
  syncTray(Boolean(pet?.isVisible()));
}

function movePetDrag(action,x,y) {
  if (!pet||pet.isDestroyed()||!pet.isVisible()||wayland||edge) return;
  if (action==='move-start') {
    const start=pet.getBounds();
    const pointer=screen.getCursorScreenPoint();
    petDrag={x:pointer.x-start.x,y:pointer.y-start.y,start};
  } else if (action==='move-cancel') {
    petDrag=undefined;
  } else if (petDrag) {
    const anchored=windows||process.platform==='darwin';
    const pointer=anchored?screen.getCursorScreenPoint():undefined;
    if (anchored) {
      position={x:pointer.x-petDrag.x,y:pointer.y-petDrag.y};
      positionPet(pointer,true);
      const bounds=pet.getBounds();
      position={x:bounds.x,y:bounds.y};
    } else if (action==='move') movePet(x,y);
    if (action==='move-end') {
      const display=pointer?screen.getDisplayNearestPoint(pointer):screen.getDisplayMatching(pet.getBounds());
      const start=petDrag.start;
      petDrag=undefined;
      tryEdge(display,start);
    }
  }
}
function movePet(dx,dy) {
  if (!pet||wayland||!Number.isFinite(dx)||!Number.isFinite(dy)||Math.abs(dx)>1200||Math.abs(dy)>1200) return;
  const {x,y}=pet.getBounds();
  const mx=dx+movingRemainder.x,my=dy+movingRemainder.y;
  position={x:x+Math.trunc(mx),y:y+Math.trunc(my)};
  movingRemainder={x:mx-Math.trunc(mx),y:my-Math.trunc(my)};
  positionPet(undefined,true);
  const bounds=pet.getBounds();
  position={x:bounds.x,y:bounds.y};
}

function createPanel() {
  if (panel&&!panel.isDestroyed()) { panel.show();panel.focus();return; }
  panel=new BrowserWindow({width:1000,height:680,minWidth:370,minHeight:480,title:'Cyberpet',
    backgroundColor:'#16151d',webPreferences:{preload,sandbox:true,contextIsolation:true}});
  panel.loadFile(page);
  panel.on('close',event=>{
    if (!quitting&&pet?.isVisible()) { event.preventDefault();panel.hide();save(); }
  });
  panel.on('closed',()=>{panel=null;});
}
function showPet() {
  if (pet?.isVisible()) {
    if (edge?.expanded) {edge.expanded=false;positionPet();}
    pet.hide();status();return;
  }
  if (pet&&!pet.isDestroyed()) {pet.showInactive();refreshWindowsEdge();status();return;}
  pet=new BrowserWindow({...geometry(),show:false,transparent:true,frame:false,resizable:false,hasShadow:false,
    alwaysOnTop:true,skipTaskbar:true,focusable:windows||wayland||mode!=='global',title:'Cyberpet 桌宠',
    webPreferences:{preload,sandbox:true,contextIsolation:true,backgroundThrottling:false}});
  if (process.platform==='darwin') pet.setVisibleOnAllWorkspaces(true,{visibleOnFullScreen:true});
  pet.loadFile(page,{query:{overlay:'1'}});
  pet.once('ready-to-show',()=>{pet?.showInactive();status();});
  const created=pet;
  created.on('hide',()=>{petDrag=undefined;nativeDragStart=undefined;syncWindowsEdgeClock();});
  if (windows) {
    created.on('blur',refreshWindowsEdge);
    created.on('will-move',event=>{
      if (edge) {event.preventDefault();return;}
      nativeDragStart??=created.getBounds();
    });
    created.on('moved',()=>{
      if (pet!==created||created.isDestroyed()||!nativeDragStart) return;
      const start=nativeDragStart;
      nativeDragStart=undefined;
      const bounds=created.getBounds();
      position={x:bounds.x,y:bounds.y};
      tryEdge(screen.getDisplayMatching(bounds),start);
    });
  }
  created.on('closed',()=>{if (pet===created) {petDrag=undefined;pet=null;leaveEdge();status();}});
}

function nativeResource(name) {
  const root=app.isPackaged?path.join(process.resourcesPath,'native'):path.join(__dirname,'generated');
  return path.join(root,name);
}
function stopHelper() {
  const running=helper;
  helper=null;
  running?.kill();
  macInput?.stop();
  permissions=null;
  lastExternalReason='';
  mode=wayland?'wayland':'local';
  if (!windows) pet?.setFocusable(true);
  setPrivacy(false);
  if (!quitting) status();
}
function sendInput(recipient,event,local=false) {
  if (event?.type==='key'&&lookup(event.code)) {
    send(recipient,{type:'key',code:event.code,local,rage:!local||event.rage!==false});
  }
  if (event?.type==='move'&&Number.isFinite(event.dx)&&Number.isFinite(event.dy)) {
    send(recipient,{type:'move',dx:clamp(event.dx,-200,200),dy:clamp(event.dy,-200,200),local});
  }
  if (event?.type==='button'&&['left','right','wheel'].includes(event.name)) {
    send(recipient,{type:'button',name:event.name,active:event.active===true,local});
  }
}
function cursorInside(win) {
  if (!win) return false;
  const {x,y}=screen.getCursorScreenPoint();
  const bounds=win.getContentBounds();
  return x>=bounds.x&&x<bounds.x+bounds.width&&y>=bounds.y&&y<bounds.y+bounds.height;
}
function inputEvent(event) {
  if (event.type==='privacy') {setPrivacy(event.active===true,event.reason??'');return;}
  if (edge||settings.privacy||desk.quiet||desk.focus?.status==='running') return;
  const focused=panel?.isFocused()?panel:pet?.isFocused()?pet:null;
  const recipient=pet?.isVisible()?pet:panel?.isVisible()?panel:null;
  if (!recipient) return;
  if (event.type==='key') {
    if (mode!=='global'||privacy||focused) return;
    sendInput(recipient,event);
  } else if (!privacy&&(mode==='global'||mode==='mouse')&&!cursorInside(focused)) {
    sendInput(recipient,event);
  }
}
function setInputMode(next) {
  mode=next;
  if (!windows) pet?.setFocusable(next!=='global');
  status();
  if (inputCheck&&next!=='starting') {
    clearTimeout(inputCheck);
    inputCheck=undefined;
    reportInputCheck();
  }
}
function reportInputCheck() {
  let message;
  if (process.platform==='win32') {
    message=permissions?.keyboard||permissions?.mouse
      ?'已启动监听器。请切到普通权限的记事本，移动鼠标并敲几个普通字母，再查看面板的接收状态。'
      :'Windows 监听组件启动失败。请查看面板中的错误码，或检查当前是否为正常登录的桌面会话。';
  } else if (mode==='global') message='已检测到全局键盘和鼠标监听。切换到其他应用可测试普通输入。';
  else if (process.platform==='darwin'&&permissions) {
    const missing=[!permissions.input?'输入监控':'',!permissions.accessibility?'辅助功能':''].filter(Boolean);
    message=missing.length
      ?'系统当前未给正在运行的 Cyberpet 生效「'+missing.join('」和「')+'」。请在系统设置中重新添加当前版本，再退出重开。'
      :'权限已生效，但系统键盘监听器尚未就绪。请退出 Cyberpet 后重开。';
  } else message='本次未能启动全局键盘监听。请检查系统权限和当前桌面会话。';
  send(panel,{type:'inputCheck',text:message});
}
async function findUpdate() {
  if (update.state==='checking') return;
  update={state:'checking'};
  send(panel,{type:'update',update});
  update=await checkUpdate(app.getVersion(),process.platform,process.arch);
  if (!quitting) send(panel,{type:'update',update:{...update,url:undefined}});
}
function startHelper() {
  if (wayland||helper) return;
  setInputMode('starting');
  setPrivacy(false);
  if (process.platform==='darwin') {
    try {
      macInput??=require(nativeResource('cyberpet-input.node'));
      macInput.start(event=>{
        if (!enabled||quitting) return;
        if (event.type==='permissions') {
          const {input,accessibility,mouse,keyboard,keyboardSource,mouseSource}=event;
          permissions={input,accessibility,mouse,keyboard,keyboardSource,mouseSource};
          setInputMode(keyboard?'global':mouse?'mouse':'denied');
        } else inputEvent(event);
      });
    } catch (error) {
      console.error('Cyberpet input module unavailable:',error.message);
      setPrivacy(false);
      setInputMode('unavailable');
    }
    return;
  }
  const linux=process.platform==='linux';
  const file=nativeResource(linux?'cyberpet-input.py':'Cyberpet.Input.exe');
  if (!fs.existsSync(file)||linux&&!process.env.DISPLAY) {
    setPrivacy(false);
    setInputMode('unavailable');
    return;
  }
  try {
    const child=spawn(linux?'/usr/bin/python3':file,linux?[file]:[String(process.pid)],{stdio:['ignore','pipe','ignore'],windowsHide:true});
    helper=child;
    let failure='unavailable';
    createInterface({input:child.stdout}).on('line',line=>{
      if (child!==helper||line.length>512) return;
      let event;
      try {event=JSON.parse(line);}catch{return;}
      if (event.type==='backend') {
        if (!linux) {
          permissions={keyboard:event.keyboard===true,mouse:event.mouse===true,
            keyboardError:event.keyboardError,mouseError:event.mouseError};
        }
        if (event.mode==='ready') setInputMode('global');
        else if (event.mode==='mouse') setInputMode('mouse');
        else if (event.mode==='denied') {failure='denied';setInputMode('denied');}
      } else if (!linux&&event.type==='inputActivity'&&permissions) {
        permissions={...permissions,keyboardSeen:event.keyboard===true,mouseSeen:event.mouse===true,
          keyboardFeedback:event.feedback};
        status();
      } else inputEvent(event);
    });
    const failed=()=>{
      if (child!==helper) return;
      helper=null;
      setPrivacy(false);
      setInputMode(failure);
    };
    child.on('error',failed);
    child.on('exit',failed);
  } catch {setPrivacy(false);setInputMode('unavailable');}
}
function requestMacPermission(action) {
  const input=action==='macInput';
  if (!macInput) return;
  const granted=input?macInput.requestInput():macInput.requestAccessibility();
  if (granted) return;
  const pane=input?'Privacy_ListenEvent':'Privacy_Accessibility';
  void shell.openExternal('x-apple.systempreferences:com.apple.preference.security?'+pane).catch(()=>{});
}

function validSender(event) {
  return [panel,pet].some(win=>win&&!win.isDestroyed()&&win.webContents===event.sender)&&
    event.senderFrame?.url.split('?')[0]===pathToFileURL(page).href;
}
function mediaPath(id) { return mediaName.test(id)?path.join(media,id):null; }
async function removeUnused(asset) {
  if (!asset?.id||settings.audio?.id===asset.id||Object.values(heads).some(head=>head.avatar?.id===asset.id)) return;
  const file=mediaPath(asset.id);
  if (file) await fsp.unlink(file).catch(()=>{});
}

function sendInstallStats(retry=false) {
  const platform={darwin:'macos',win32:'windows',linux:'linux'}[process.platform];
  void registerInstall({platform,version:app.getVersion(),id:statsId,retry,request:(url,init)=>net.fetch(url,init),
    read:()=>stats,save:(next,id,problem)=>{
      stats=next;
      statsId=id;
      statsProblem=problem;
      save();
      if (!quitting) broadcast({type:'stats',state:stats,problem:statsProblem});
    }}).catch(error=>{
      console.error('Could not save install statistics status:',error.message);
      stats='failed';
      statsProblem='local';
      if (!quitting) broadcast({type:'stats',state:stats,problem:statsProblem});
    });
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance',createPanel);
  app.on('window-all-closed',()=>app.quit());
  app.on('activate',createPanel);
  app.on('before-quit',()=>{
    quitting=true;
    syncWindowsEdgeClock();
    clearTimeout(deskTimer);
    clearTimeout(inputCheck);
    inputCheck=undefined;
    stopHelper();
    const currentTray=tray;
    tray=undefined;
    if (currentTray&&!currentTray.isDestroyed()) currentTray.destroy();
    if(saveFile) save();
  });
  app.whenReady().then(()=>{
    const data=app.getPath('userData');
    media=path.join(data,'media');
    fs.mkdirSync(media,{recursive:true,mode:0o700});
    saveFile=path.join(data,'settings.json');
    deskFile=path.join(data,'desk-tools.json');
    try {desk=deskTools.restore(JSON.parse(fs.readFileSync(deskFile,'utf8')));}
    catch (error) {if (error.code!=='ENOENT') console.error('Could not load desk tools:',error.message);}
    reconcileDesk(false);
    powerMonitor.on('suspend',()=>{deskSuspended=true;clearTimeout(deskTimer);});
    powerMonitor.on('resume',()=>{deskSuspended=false;reconcileDesk(false);});
    try {
      const previous=JSON.parse(fs.readFileSync(saveFile,'utf8'));
      settings=normalize(previous.settings);
      for (const id of Object.keys(pets)) if (previous.heads?.[id]) heads[id]=headSettings(previous.heads[id]);
      heads[settings.pet]=headSettings(settings);
      if (typeof previous.globalInput==='boolean') enabled=previous.globalInput&&!wayland;
      if (['skipped','sent','failed'].includes(previous.stats)) stats=previous.stats;
      statsId=previous.statsId;
      statsProblem=statsFailure(previous.statsProblem);
      if (previous.stats==='attempted') {stats='failed';statsProblem='interrupted';}
      if (Number.isFinite(previous.position?.x)&&Number.isFinite(previous.position?.y)) position=previous.position;
    } catch {}
    protocol.handle('cyberpet',async request=>{
      const url=new URL(request.url);
      const id=url.hostname==='local'?url.pathname.slice(1):'';
      const file=mediaPath(id);
      if (!file) return new Response(null,{status:404});
      try {
        const data=await fsp.readFile(file);
        return new Response(data,{headers:{'Content-Type':mime[path.extname(id).slice(1)],'Access-Control-Allow-Origin':'*','Cache-Control':'no-store'}});
      } catch {return new Response(null,{status:404});}
    });
    session.defaultSession.setPermissionRequestHandler((_,__,reply)=>reply(false));
    session.defaultSession.setPermissionCheckHandler(()=>false);
    app.on('web-contents-created',(_,contents)=>{
      contents.setWindowOpenHandler(()=>({action:'deny'}));
      contents.on('will-navigate',event=>event.preventDefault());
    });
    Menu.setApplicationMenu(Menu.buildFromTemplate([
      ...(process.platform==='darwin'?[{role:'appMenu'}]:[]),
      {label:'Cyberpet',submenu:[{label:'控制面板',click:createPanel},{label:'显示或隐藏桌宠',click:showPet},{role:'quit',label:'退出'}]},
      {role:'editMenu',label:'编辑'}
    ]));
    ipcMain.handle('get',event=>validSender(event)?getState():{});
    ipcMain.handle('desk',(event,action)=>validSender(event)?updateDesk(action):undefined);
    ipcMain.handle('deskPlay',event=>validSender(event)&&launchDeskPlay());
    ipcMain.handle('deskPreview',(event,kind,label)=>{
      if (!validSender(event)||event.sender!==panel?.webContents||!['water','walk','rest'].includes(kind)||
          desk.quiet||['running','paused'].includes(desk.focus?.status)||privacy||settings.privacy||
          Object.values(desk.reminders).some(rule=>rule.pending)) return false;
      send(pet?.isVisible()?pet:panel,{type:'deskPreview',kind,label:typeof label==='string'?label.trim().slice(0,32):''});
      return true;
    });
    ipcMain.on('localInput',(event,input)=>{
      if (edge||settings.privacy||desk.quiet||desk.focus?.status==='running'||!validSender(event)) return;
      const fromPanel=event.sender===panel?.webContents;
      const source=fromPanel?panel:pet;
      const recipient=fromPanel?pet:panel;
      if (source?.isFocused()&&recipient?.isVisible()) sendInput(recipient,input,true);
    });
    ipcMain.handle('patch',(event,values)=>{
      if (!validSender(event)||!values||typeof values!=='object') return;
      const previous=settings;
      const patch={...values};
      for (const kind of ['avatar','audio']) if (patch[kind]!==null) delete patch[kind];
      if (previous.headLocked) {delete patch.headX;delete patch.headY;}
      const next=normalize({...settings,...patch});
      if (next.pet!==previous.pet) {
        heads[previous.pet]=headSettings(previous);
        Object.assign(next,heads[next.pet]??headSettings());
      }
      settings=next;
      settingsChanged(previous.scale);
      void removeUnused(previous.avatar);
      void removeUnused(previous.audio);
    });
    ipcMain.handle('import',async(event,kind)=>{
      if (!validSender(event)||event.sender!==panel?.webContents||!['avatar','audio'].includes(kind)) return;
      const types=kind==='avatar'?imageFormats:audioFormats;
      const picked=await dialog.showOpenDialog(panel,{properties:['openFile'],filters:[{name:kind==='avatar'?'头像图片':'音频文件',extensions:types}]});
      if (picked.canceled) return;
      const file=picked.filePaths[0],ext=path.extname(file).slice(1).toLowerCase();
      const stat=await fsp.stat(file);
      if (!stat.isFile()||!types.includes(ext)||stat.size===0||stat.size>20*1024*1024) throw Error('Invalid media');
      const asset={id:randomUUID()+'.'+ext,name:path.basename(file)};
      await fsp.copyFile(file,mediaPath(asset.id));
      const previous=settings[kind];
      settings=normalize({...settings,[kind]:asset});
      settingsChanged();
      await removeUnused(previous);
    });
    ipcMain.on('action',(event,action,x,y)=>{
      if (!validSender(event)) return;
      if (event.sender===pet?.webContents) {
        if (['move-start','move','move-end','move-cancel'].includes(action)) movePetDrag(action,x,y);
        if (action==='edge-return') leaveEdge();
        if (action==='edge-controls'&&edge&&edge.expanded!==(x===true)) {
          edge.expanded=x===true;
          positionPet();
        }
      }
      if (action==='panel') createPanel();
      if (action==='deskPanel') openDesk(['note','reminder','album'].includes(x)?x:'tools');
      if (event.sender!==panel?.webContents) return;
      if (action==='overlay') showPet();
      if (action==='quit') app.quit();
      if (action==='douyin') void shell.openExternal(douyin).catch(()=>{});
      if (action==='global'&&!wayland) {
        if (enabled) {enabled=false;stopHelper();}
        else {enabled=true;startHelper();}
        save();
      }
      if (action==='retryGlobal'&&enabled&&!wayland) {
        clearTimeout(inputCheck);
        send(panel,{type:'inputCheck',text:'正在重新检测系统权限和全局监听。'});
        inputCheck=setTimeout(()=>{inputCheck=undefined;reportInputCheck();},1800);
        stopHelper();
        startHelper();
      }
      if (action==='showCurrentApp'&&process.platform==='darwin'&&app.isPackaged) {
        shell.showItemInFolder(path.resolve(process.resourcesPath,'../..'));
      }
      if (action==='checkUpdate') void findUpdate();
      if (action==='retryStats') sendInstallStats(true);
      if (action==='downloadUpdate'&&update.state==='available'&&update.url) {
        void shell.openExternal(update.url).catch(()=>send(panel,{type:'update',update:{state:'downloadError',version:update.version,direct:update.direct}}));
      }
      if (['macInput','macAccessibility'].includes(action)&&enabled&&process.platform==='darwin') requestMacPermission(action);
    });
    createTray();
    createPanel();
    if (enabled&&!wayland) startHelper();
    sendInstallStats();
    screen.on('display-metrics-changed',()=>positionPet());
    screen.on('display-removed',()=>positionPet());
  });
}
