'use strict';
(() => {
  const {pets,sets,keyboards,equipment,characterPresets,defaults,normalize,lookup,headSettings}=CyberModel;
  const $=id=>document.getElementById(id);
  const overlay=new URLSearchParams(location.search).has('overlay');
  const android=globalThis.CyberAndroid;
  const desktop=globalThis.cyberpet;
  function previewState() {
    try { return JSON.parse(localStorage.getItem('cyberpet'))??{}; }
    catch { return {}; }
  }
  function savePreview(change) {
    const saved=previewState();
    const previous=normalize(saved);
    const heads={...saved.heads,[previous.pet]:headSettings(previous)};
    const next=normalize({...previous,...change});
    if (next.pet!==previous.pet) Object.assign(next,headSettings(heads[next.pet]));
    heads[next.pet]=headSettings(next);
    localStorage.setItem('cyberpet',JSON.stringify({...next,heads}));
    return next;
  }
  const host=desktop??(android?{
    platform:'android',
    get:()=>JSON.parse(android.getSettings()),
    patch:value=>android.patchSettings(JSON.stringify(value)),
    asset:id=>'/media/'+id,
    importMedia:kind=>android.pickMedia(kind),
    action:(name,x=0,y=0)=>android.action(name,x,y),
    listen:callback=>{ globalThis.receiveCyberpet=(event)=>callback(event); }
  }:{
    platform:'preview',
    get:()=>({settings:previewState()}),
    patch:savePreview,
    asset:()=>null,
    importMedia:()=>{note('请在 Cyberpet 原生应用中导入文件。');},
    action:()=>{},listen:()=>{}
  });
  const previewOnly=host.platform==='preview';
  const windowsOverlay=overlay&&host.platform==='win32';
  let config=normalize(defaults);
  let mode='local';
  let enabled=false;
  let permissions;
  let stats='new';
  let statsProblem='';
  let version='';
  let installed=false;
  let update={state:'idle'};
  let floating=false;
  let externalPrivacy=false;
  let privacyReason='';
  let lastExternalReason='';
  let context;
  let keyboardSound;
  let voice;
  let purrSound;
  let activeVoice;
  let previewElement;
  let audioUnlock=false;
  const control=target=>target instanceof Element && target.closest('input, textarea, select, button, a[href], [contenteditable]');
  const sensitive=target=>target instanceof Element && Boolean(target.closest('input[type="password"]'));
  let lastPoint;
  document.documentElement.classList.toggle('overlay',overlay);
  $('overlay-grip').hidden=!windowsOverlay;
  $('pet').tabIndex=0;

  function setupTabs(tablist,onSelect) {
    const tabs=[...tablist.querySelectorAll('[role=tab]')];
    function select(name,focus=false) {
      const selected=tabs.find(tab=>tab.dataset.tab===name&&!tab.hidden);
      if (!selected) return;
      for (const tab of tabs) {
        const active=tab===selected;
        tab.setAttribute('aria-selected',String(active));
        tab.tabIndex=active?0:-1;
        $(tab.getAttribute('aria-controls')).hidden=!active;
      }
      if (focus) selected.focus();
      onSelect?.(name);
    }
    for (const tab of tabs) tab.addEventListener('click',()=>select(tab.dataset.tab));
    tablist.addEventListener('keydown',event=>{
      const visible=tabs.filter(tab=>!tab.hidden);
      const index=visible.indexOf(event.target);
      if (index===-1||!['ArrowLeft','ArrowRight','Home','End'].includes(event.key)) return;
      event.preventDefault();
      const next=event.key==='Home'?0:event.key==='End'?visible.length-1:
        (index+(event.key==='ArrowLeft'?-1:1)+visible.length)%visible.length;
      select(visible[next].dataset.tab,true);
    });
    return select;
  }

  $('tab-desk').hidden=!desktop?.desk;
  const selectControl=setupTabs($('control-tabs'),()=>{document.querySelector('.control-pages').scrollTop=0;});
  const selectDesk=setupTabs($('desk-tabs'));

  function updatePrivacy() {
    const focused=document.hasFocus();
    scene.setPrivacy(config.privacy,'manual');
    scene.setPrivacy(focused&&sensitive(document.activeElement),'localProtected');
    scene.setPrivacy(externalPrivacy && (overlay || !focused),'protected');
    desk?.refreshAlert();
    play?.check();
    keyboardSound?.setVolume(config.muted||scene.private?0:config.keyVolume);
  }

  const scene=new CyberScene.Scene($('pet'),{
    settings:()=>config,overlay,
    edgeFrameClock:()=>windowsOverlay&&floating,
    playAudio,stopAudio,keyAudio,playPurr,
    badAvatar:()=>note('无法读取该头像，请选择其他图片。'),
    moveHead:(x,y,save)=>{
      config=normalize({...config,headX:x,headY:y});
      if (save) commit({headX:config.headX,headY:config.headY});
    },
    moveWindow:(dx,dy)=>host.action('move',dx,dy),
    startWindowMove:overlay&&desktop?()=>host.action('move-start'):null,
    endWindowMove:overlay&&desktop?canceled=>host.action(canceled?'move-cancel':'move-end'):null
  });
  const desk=desktop?.desk?createDeskTools(host,scene,overlay,{selectControl,selectDesk,startPlay:()=>play.request(),commit}):null;
  const play=desktop?.deskPlay?createDeskPlay(host,scene,overlay,()=>desk?.closePopover(),message=>{
    if (overlay) desk?.feedback(message);
    else note(message);
  }):null;

  function setEdge(side) {
    scene.setEdge(side);
    if (overlay) {
      if (side) document.documentElement.dataset.edge=side;
      else delete document.documentElement.dataset.edge;
      $('edge-return').hidden=!side;
      desk?.closePopover();
    }
    desk?.refreshAlert();
    play?.check();
    lastPoint=null;
  }
  $('edge-return').addEventListener('click',()=>host.action('edge-return'));
  scene.reducedMotion?.addEventListener?.('change',()=>desk?.refreshAlert());

  function stopAudio() {
    stopPurr();
    if (activeVoice) {
      activeVoice.pause();
      activeVoice.currentTime=0;
      activeVoice=null;
    }
    previewElement?.stop?.();
    previewElement=null;
  }

  function stopPurr() {
    if (!purrSound || purrSound.paused) return;
    purrSound.pause();
    purrSound.currentTime=0;
  }

  function playPurr() {
    if (!config.purr||config.muted||scene.inputSuppressed||scene.reminder||activeVoice) return;
    if (!purrSound) {
      purrSound=new Audio('assets/purr.wav');
      purrSound.volume=.65;
    }
    if (!purrSound.paused) return;
    purrSound.currentTime=0;
    void purrSound.play().catch(()=>{});
  }

  function unlockAudio() {
    audioUnlock=true;
    if (!context) {
      context=new AudioContext();
      keyboardSound=new CyberKeyAudio.KeyboardSound(context);
    }
    if (context.state==='suspended') void context.resume().catch(()=>{});
  }

  function keyAudio(code) {
    if (config.muted||scene.inputSuppressed||config.keyVolume===0) return;
    if (!context) unlockAudio();
    keyboardSound.play(config.keySound,config.keyVolume,code);
  }

  function playAudio() {
    if (config.muted) return;
    stopPurr();
    if (voice) {
      if (activeVoice===voice) return;
      const playing=voice;
      activeVoice=playing;
      playing.currentTime=0;
      playing.play().catch(error=>{
        if (activeVoice!==playing) return;
        activeVoice=null;
        if (error.name!=='AbortError') note('无法开始播放配音，请检查格式或先点击桌宠窗口。');
      });
      return;
    }
    stopAudio();
    if (!context && !audioUnlock && !desktop && !android) return;
    if (!context) unlockAudio();
    const start=context.currentTime+.018;
    const guinea=config.pet==='guinea';
    const nodes=[];
    for (let i=0;i<(guinea?3:2);i++) {
      const time=start+i*(guinea?.14:.32);
      const note=context.createOscillator();
      const formant=context.createOscillator();
      const formantGain=context.createGain();
      const gain=context.createGain();
      note.type='triangle';
      formant.type='sine';
      const high=guinea?940:620, low=guinea?620:275;
      const length=guinea?.13:.29;
      note.frequency.setValueAtTime(high*.78,time);
      note.frequency.exponentialRampToValueAtTime(high,time+.055);
      note.frequency.exponentialRampToValueAtTime(low,time+length);
      formant.frequency.setValueAtTime(high*2.3,time);
      formant.frequency.exponentialRampToValueAtTime(low*2.5,time+length);
      formantGain.gain.value=.14;
      gain.gain.setValueAtTime(.001,time);
      gain.gain.exponentialRampToValueAtTime(.16,time+.035);
      gain.gain.exponentialRampToValueAtTime(.001,time+length);
      note.connect(gain);
      formant.connect(formantGain).connect(gain);
      gain.connect(context.destination);
      for (const oscillator of [note,formant]) {
        oscillator.start(time);
        oscillator.stop(time+length+.01);
        nodes.push(oscillator);
      }
    }
    previewElement={stop:()=>nodes.forEach(node=>{try{node.stop();}catch{}})};
  }

  function note(message='') { $('notice').textContent=message; }

  function selectedMedia(settings, kind) {
    const preset=characterPresets[settings.characterPreset];
    if (preset) return preset[kind];
    const asset=settings[kind];
    return asset&&{name:asset.name,url:host.asset(asset.id)};
  }

  function drawControls() {
    const p=pets[config.pet];
    $('pet-name').textContent=p.name;
    $('theme').textContent=equipment(config).name;
    for (const control of $('animals').children) control.setAttribute('aria-pressed',String(control.dataset.pet===config.pet));
    for (const id of ['scale','headScale','avatarOutline','gear','keyboardLayout','orientation','accessory','message','keySound','keyVolume']) {
      if ($(id).value!==String(config[id])) $(id).value=config[id];
    }
    for (const id of ['headLocked','privacy','muted','purr']) $(id).checked=config[id];
    for (const id of ['scale','headScale','keyVolume']) $(id+'-out').value=config[id]+'%';
    $('preview-key-sound').disabled=config.muted||config.privacy||config.keyVolume===0;
    const usingPreset=Boolean(config.characterPreset);
    $('character-preset').textContent=usingPreset?'恢复自定义搭配':'一键换成白小纯';
    $('character-preset-hint').textContent=usingPreset?'当前使用白小纯头像和配音。恢复后可以继续编辑原来的搭配。':'白小纯头像和「能别放屁吗」配音。';
    for (const kind of ['audio','avatar']) {
      const media=selectedMedia(config,kind);
      $(kind+'-name').textContent=media?.name??(kind==='avatar'?'默认头像':'未选择 · 使用默认叫声');
      $(kind).disabled=previewOnly||usingPreset;
      $(kind+'-clear').disabled=!media||usingPreset;
    }
    $('avatar-outline-row').hidden=!selectedMedia(config,'avatar');
    $('avatarOutline-out').value=config.avatarOutline===0?'无':config.avatarOutline+' px';
    $('head-reset').disabled=config.headLocked||(config.headX===0&&config.headY===0);
    $('scene-hint').textContent=config.headLocked?'轻点脑袋触发暴走，长按或来回抚摸会让它开心。':'拖动脑袋调整位置，轻点触发暴走，原地长按可抚摸。';
  }

  function drawSystem() {
    const mac=host.platform==='darwin';
    const win=host.platform==='win32';
    const needInput=mac&&enabled&&permissions&&!permissions.input&&!permissions.keyboard;
    const needAccess=mac&&enabled&&permissions&&!permissions.accessibility;
    const messages={
      global:['全局联动已开启','键鼠可在其他应用中联动。'],
      mouse:['全局鼠标已开启','游标、鼠标按键和滚轮可在其他应用中联动。'],
      starting:['正在检测全局联动','正在检查系统权限与监听器。'],
      denied:win?['全局监听启动失败','请查看监听诊断或重新检测。']:['全局联动待授权','请检查系统权限后重新检测。'],
      unavailable:['全局联动不可用','请检查系统会话和监听组件，详见项目说明。'],
      wayland:['Wayland · 窗口内联动','将焦点移到桌宠窗口或预览区域，便可使用键鼠联动。悬浮层级由桌面环境决定。'],
      android:['Android · 触摸联动','允许悬浮后可在其他应用上显示。辅助功能可联动外接键盘，Cyberpet 输入法可联动软键盘。'],
      androidGlobal:['Android · 外接键盘联动','Cyberpet 输入法启用并选中后，可联动软键盘。外接鼠标在桌宠区域内联动。'],
      local:['当前仅窗口内联动',previewOnly?'在此区域体验键鼠互动。':'开启系统键鼠联动后，可以在其他应用中触发动画。']
    };
    const [title,hint]=messages[mode]??messages.local;
    const paused=mode==='global'&&(externalPrivacy||privacyReason==='secureInput');
    $('privacy-hint').textContent=mac
      ?'识别到密码框时自动捂眼。系统安全输入期间按键由 macOS 保护。'
      :'识别到密码框时自动捂眼，并暂停键盘、声音和鼠标反馈。';
    $('status-text').textContent=paused?'全局键盘暂缓反馈':title;
    $('status').dataset.live=String(['global','androidGlobal','mouse'].includes(mode));
    const missing=[needInput?'输入监控':'',needAccess?'辅助功能':''].filter(Boolean);
    const moveHint=win?' 可拖动桌宠空白处，也可拖右下角齿轮旁的把手。':'';
    $('platform-hint').textContent=missing.length?
      hint+' 键盘需要在系统设置中授予 Cyberpet「'+missing.join('」和「')+'」。授权后可重新检测或退出重开。':hint+moveHint;
    const diagnostic=$('input-diagnostic');
    const focusMessages={clear:'最近的外部焦点可显示按键',secureInput:'macOS 安全输入已接管键盘',
      protectedField:'最近的外部焦点是密码字段',focusUnknown:'最近的外部焦点未标记类型，按键继续联动'};
    const source=permissions?.keyboardSource;
    diagnostic.hidden=!(mac||win)||!enabled||!permissions;
    if (win&&permissions) {
      const feedback={exact:'已收到并转发外部按键',protected:'密码输入，已暂停按键反馈'};
      const keyboard=permissions.keyboard
        ?feedback[permissions.keyboardFeedback]??(permissions.keyboardSeen?'已收到外部按键，等待有效焦点':'监听已启动，等待外部按键')
        :`启动失败（Windows 错误码 ${permissions.keyboardError??'未知'}）`;
      const mouse=permissions.mouse
        ?permissions.mouseSeen?'已收到鼠标事件':'监听已启动，等待鼠标事件'
        :`启动失败（Windows 错误码 ${permissions.mouseError??'未知'}）`;
      diagnostic.textContent='键盘：'+keyboard+'。鼠标：'+mouse;
    } else {
      diagnostic.textContent=source==='both'?'键盘通道：系统事件与辅助功能事件':source==='quartz'?'键盘通道：系统事件':source==='appkit'?'键盘通道：辅助功能事件':'键盘通道：等待系统授权或重检';
    }
    if (focusMessages[lastExternalReason]) diagnostic.textContent+='。'+focusMessages[lastExternalReason]+'。';
    $('overlay').textContent=floating?'隐藏桌宠':'显示桌宠';
    $('overlay').hidden=previewOnly;
    $('quit').hidden=previewOnly;
    $('global-access').hidden=previewOnly||mode==='wayland';
    $('global-access').textContent=host.platform==='android'?'外接键盘与密码框识别':enabled?'关闭系统键鼠联动':'开启系统键鼠联动';
    $('mac-input').hidden=!needInput;
    $('mac-accessibility').hidden=!needAccess;
    $('find-installed-app').hidden=!installed||!(needAccess||needInput);
    $('retry-global').hidden=!desktop||!enabled||mode==='wayland';
    $('ime-settings').hidden=$('ime-picker').hidden=host.platform!=='android';
  }

  function drawUpdate() {
    $('updates').hidden=previewOnly;
    const messages={
      checking:'正在查看 GitHub 上的最新版本…',
      latest:'当前版本已是最新版本。',
      none:'GitHub 暂无可公开读取的正式版本。',
      error:'检查更新失败，请稍后重试。',
      available:'发现新版 '+(update.version??'')+'。确认后将打开浏览器下载或查看发布页。',
      downloadError:'无法打开浏览器，可重新检查更新后再试。'
    };
    $('update-version').textContent=version?'当前版本 '+version:'';
    $('check-update').disabled=previewOnly||update.state==='checking';
    $('download-update').hidden=update.state!=='available';
    $('download-update').textContent=update.direct?'确认下载新版':'查看发布页';
    $('update-result').hidden=!messages[update.state];
    $('update-result').textContent=messages[update.state]??'';
  }

  function drawStats() {
    const labels={
      attempted:'一次性安装统计已发起。',
      sent:'一次性安装统计已完成。',
      skipped:'已跳过安装统计。',
      failed:'本次安装统计发送失败。'
    };
    $('stats-notice').hidden=previewOnly;
    const problems={timeout:'连接超时',network:'无法连接统计服务器',interrupted:'上次请求中断',local:'无法保存本机统计状态',
      401:'接口要求认证（HTTP 401）',403:'服务器拒绝请求（HTTP 403）',404:'找不到统计接口（HTTP 404）',
      503:'统计服务暂不可用（HTTP 503）',200:'统计接口返回了非预期响应（HTTP 200）'};
    const detail=problems[statsProblem]??(Number.isInteger(statsProblem)?'服务器返回 HTTP '+statsProblem:'');
    const label=stats==='failed'&&detail?labels.failed+' '+detail+'。':labels[stats];
    $('stats-result').hidden=!label;
    $('stats-result').textContent=label??'';
    $('retry-stats').hidden=previewOnly||stats!=='failed';
  }

  function apply(settings) {
    const previous=config;
    config=normalize(settings);
    if (scene.edge&&previous.edgeClimb!=='on'&&config.edgeClimb==='on') scene.restartEdgeClimb(true);
    const avatar=selectedMedia(config,'avatar')?.url;
    if (avatar!==selectedMedia(previous,'avatar')?.url) void scene.avatar(avatar??null);
    const audioUrl=selectedMedia(config,'audio')?.url;
    if (audioUrl!==selectedMedia(previous,'audio')?.url) {
      stopAudio();
      voice=audioUrl?new Audio(audioUrl):null;
      if (voice) {
        const audio=voice;
        audio.preload='metadata';
        audio.addEventListener('ended',()=>{if (activeVoice===audio) activeVoice=null;});
        audio.addEventListener('error',()=>{
          if (activeVoice===audio) activeVoice=null;
          if (voice===audio) note('无法播放该音频，请选择其他音频文件。');
        },{once:true});
      }
    }
    if (config.muted) stopAudio();
    else if (!config.purr) stopPurr();
    updatePrivacy();
    drawControls();
  }

  function commit(change) {
    if (previewOnly) {
      try { apply(host.patch(change)); }
      catch { apply({...config,...change});note('浏览器无法保存设置。'); }
      return;
    }
    apply({...config,...change});
    Promise.resolve(host.patch(change)).catch(()=>note('保存失败，请重试。'));
  }

  function onEvent(event) {
    if (!event || typeof event!=='object') return;
    switch (event.type) {
      case 'settings': apply(event.settings); break;
      case 'desk': desk?.receive(event);play?.setDesk(event.desk);break;
      case 'openDesk': desk?.show(event.target);break;
      case 'deskCelebrate': scene.celebrate();break;
      case 'deskPreview': desk?.preview(event.kind,event.label);break;
      case 'deskPlay': play?.start();break;
      case 'edge': setEdge(event.side);break;
      case 'edge-frame': if (windowsOverlay&&floating&&scene.edge) scene.paint(performance.now());break;
      case 'system': mode=event.mode;floating=event.floating;enabled=Boolean(event.enabled);permissions=event.permissions;desk?.setFloating(floating);play?.setFloating(floating);drawSystem();break;
      case 'stats': stats=event.state;statsProblem=event.problem??'';drawStats();break;
      case 'update': update=event.update;drawUpdate();break;
      case 'inputCheck': $('input-check-result').hidden=false;$('input-check-result').textContent=event.text;break;
      case 'privacy': externalPrivacy=event.active;privacyReason=event.reason??'';lastExternalReason=event.lastExternalReason??'';updatePrivacy();drawSystem();break;
      case 'key':
        if (event.local) scene.key(event.code,false,event.rage!==false);
        else if (!externalPrivacy && (overlay || !document.hasFocus())) scene.key(event.code);
        break;
      case 'move':
        if (event.local||!lastPoint) scene.pointer(event.dx,event.dy);
        break;
      case 'button':
        if (event.local||!lastPoint) scene.mouseButton(event.name,event.active);
        break;
      case 'notice': note(event.text);break;
    }
  }

  for (const [id,p] of Object.entries(pets)) {
    const button=document.createElement('button');
    button.type='button';
    button.className='animal';
    button.dataset.pet=id;
    const icon=document.createElement('canvas');
    icon.setAttribute('aria-hidden','true');
    CyberScene.icon(icon,id);
    button.append(icon,document.createTextNode(p.name));
    button.addEventListener('click',()=>commit({pet:id}));
    $('animals').append(button);
  }
  const themed=document.createElement('optgroup');
  themed.label='动物配色';
  const standalone=document.createElement('optgroup');
  standalone.label='独立套装';
  for (const [id,style] of Object.entries(sets)) {
    const animal=Object.hasOwn(pets,id);
    const option=new Option(animal?style.name+' · '+pets[id].name:style.name,id);
    (animal?themed:standalone).append(option);
  }
  $('gear').append(themed,standalone);
  for (const [id,layout] of Object.entries(keyboards)) $('keyboardLayout').append(new Option(layout.name,id));
  for (const id of ['scale','headScale','avatarOutline','keyVolume']) {
    $(id).addEventListener('input',()=>apply({...config,[id]:Number($(id).value)}));
    $(id).addEventListener('change',()=>commit({[id]:Number($(id).value)}));
  }
  for (const id of ['gear','keyboardLayout','orientation','accessory','message','keySound']) $(id).addEventListener('change',()=>commit({[id]:$(id).value}));
  for (const id of ['headLocked','privacy','muted','purr']) $(id).addEventListener('change',()=>commit({[id]:$(id).checked}));
  $('character-preset').addEventListener('click',()=>commit({characterPreset:config.characterPreset?'':'baixiaochun'}));
  for (const id of ['avatar','audio']) {
    $(id).addEventListener('click',async()=>{
      try { await host.importMedia(id); }
      catch { note('无法导入文件，请使用受支持的格式。'); }
    });
    $(id+'-clear').addEventListener('click',()=>commit({[id]:null}));
  }
  $('head-reset').addEventListener('click',()=>commit({headX:0,headY:0}));
  $('preview-key-sound').addEventListener('click',()=>keyAudio('KeyA'));
  $('rage').addEventListener('click',()=>scene.rage());
  $('petting').addEventListener('click',()=>scene.pet());
  for (const [id,action] of Object.entries({overlay:'overlay','pet-menu':'panel',quit:'quit','global-access':'global','mac-input':'macInput',
    'mac-accessibility':'macAccessibility','find-installed-app':'showCurrentApp','retry-global':'retryGlobal','ime-settings':'imeSettings','ime-picker':'imePicker',
    'check-update':'checkUpdate','download-update':'downloadUpdate','retry-stats':'retryStats'})) {
    $(id).addEventListener('click',()=>host.action(action));
  }

  $('douyin').addEventListener('click',event=>{
    if (previewOnly) return;
    event.preventDefault();
    host.action('douyin');
  });
  const qrDialog=$('qr-dialog');
  for (const button of document.querySelectorAll('[data-qr]')) button.addEventListener('click',()=>{
    const title=button.dataset.qr==='wechat'?'微信收款码':'支付宝收款码';
    $('qr-title').textContent=title;
    $('qr-image').alt=title;
    $('qr-image').src=button.querySelector('img').src;
    qrDialog.showModal();
  });
  $('qr-close').addEventListener('click',()=>qrDialog.close());
  qrDialog.addEventListener('click',event=>{if (event.target===qrDialog) qrDialog.close();});

  window.addEventListener('focus',updatePrivacy);
  window.addEventListener('blur',()=>{lastPoint=null;setTimeout(updatePrivacy,0);});
  document.addEventListener('focusin',updatePrivacy);
  document.addEventListener('focusout',()=>setTimeout(updatePrivacy,0));
  document.addEventListener('pointerdown',unlockAudio,{once:true,passive:true});
  document.addEventListener('keydown',event=>{
    if (event.defaultPrevented||event.repeat||event.metaKey||event.ctrlKey||event.altKey||
        scene.inputSuppressed||sensitive(event.target)||!lookup(event.code)) return;
    const rage=!event.isComposing&&!control(event.target)&&!qrDialog.open;
    if (rage&&['Space','ArrowDown','ArrowUp'].includes(event.code)&&event.target===$('pet')) event.preventDefault();
    scene.key(event.code,true,rage);
    host.localInput?.({type:'key',code:event.code,rage});
  });

  document.addEventListener('pointermove',event=>{
    if (scene.inputSuppressed) {lastPoint=null;return;}
    const point={x:event.clientX,y:event.clientY};
    if (lastPoint) {
      const dx=point.x-lastPoint.x,dy=point.y-lastPoint.y;
      scene.pointer(dx,dy);
      host.localInput?.({type:'move',dx,dy});
    }
    lastPoint=point;
  },{passive:true});
  document.documentElement.addEventListener('pointerleave',()=>{lastPoint=null;});
  document.addEventListener('pointercancel',()=>{lastPoint=null;});
  document.addEventListener('visibilitychange',()=>{
    lastPoint=null;
    if (document.hidden) stopPurr();
  });
  function localMouseButton(name,active) {
    if (scene.inputSuppressed) return;
    scene.mouseButton(name,active);
    host.localInput?.({type:'button',name,active});
  }
  for (const [name,active] of [['pointerdown',true],['pointerup',false]]) {
    document.addEventListener(name,event=>{
      if (event.button===0||event.button===2) localMouseButton(event.button===0?'left':'right',active);
    },{passive:true});
  }
  document.addEventListener('wheel',()=>localMouseButton('wheel',true),{passive:true});

  host.listen(onEvent);
  Promise.resolve(host.get()).then(state=>{
    mode=state.mode??mode;
    enabled=Boolean(state.enabled);
    permissions=state.permissions;
    stats=state.stats??stats;
    statsProblem=state.statsProblem??'';
    version=state.version??version;
    installed=state.installed===true;
    update=state.update??update;
    floating=Boolean(state.floating);
    externalPrivacy=Boolean(state.privacy);
    privacyReason=state.privacyReason??'';
    lastExternalReason=state.lastExternalReason??'';
    apply(state.settings??defaults);
    drawSystem();
    drawStats();
    drawUpdate();
    $('panel').hidden=false;
    setEdge(state.edge??null);
    desk?.setFloating(floating);
    desk?.receive(state);
    play?.setFloating(floating);
    play?.setDesk(state.desk);
    desk?.ready();
  }).catch(()=>{drawControls();drawSystem();$('panel').hidden=false;note('无法读取已保存的设置。');});
})();
