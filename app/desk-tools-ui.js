'use strict';
globalThis.createDeskTools=(host,scene,overlay,{selectControl,selectDesk,startPlay,commit})=>{
  const $=id=>document.getElementById(id);
  const panel=$('desk-panel');
  const popover=$('desk-popover');
  const toggle=$('desk-toggle');
  const root=overlay?popover:$('desk-panel-controls');
  root.append($('desk-controls').content.cloneNode(true));
  const part=role=>root.querySelector(`[data-role="${role}"]`);
  const climbControls=part('edgeMotion');
  const climbButtons=[...climbControls.querySelectorAll('[data-climb]')];
  const feedback=message=>{(overlay?part('notice'):$('desk-panel-notice')).textContent=message;};
  const noteInput=$('desk-note-value');
  const reminderId=$('desk-reminder-id');
  const reminderLabel=$('desk-reminder-label');
  const reminderMinutes=$('desk-reminder-minutes');
  const reminderRepeat=$('desk-reminder-repeat');
  const alert=$('desk-alert');
  const prompt={water:'该喝水啦！',walk:'起来走走吧！',rest:'休息一下吧！'};
  const template={water:'喝水',walk:'起来走走',rest:'休息一下'};
  let state;
  let revision=-1;
  let ticker;
  let readNote=false;
  let noteBase='';
  let pendingOpen;
  let floating=false;
  let demo;
  let demoTimer;
  let shownAlert;
  const deferring=()=>['running','paused'].includes(state.focus?.status);

  const button=(label,run,style='')=>{
    const control=document.createElement('button');
    control.type='button';
    control.className=style;
    control.textContent=label;
    control.addEventListener('click',run);
    return control;
  };

  async function dispatch(action) {
    feedback('');
    try {
      const response=await host.desk(action);
      if (!response?.desk) throw Error('desk');
      receive(response);
      return response.desk;
    } catch {
      feedback('桌边工具保存失败，请重试。');
    }
  }

  function setPopover(open) {
    popover.hidden=!open;
    toggle.setAttribute('aria-expanded',String(open));
    if (!open) {readNote=false;part('note').hidden=true;}
    if (overlay&&scene.edge) host.action('edge-controls',open);
  }

  function show(target) {
    if (overlay) return;
    if (!state||$('panel').hidden) {pendingOpen=target;return;}
    selectControl('desk');
    selectDesk(target,target!=='note'||state.quiet);
    if (target==='note'&&!state.quiet) noteInput.focus();
  }

  function start(minutes,title,kind='focus') {
    return dispatch({type:'start',id:state.focus?.id,kind,minutes,title});
  }

  function updateClock() {
    const focus=state.focus;
    const running=focus?.status==='running';
    const ms=running?Math.min(focus.minutes*60_000,focus.endsAt-Date.now()):focus?.remaining;
    const seconds=Math.max(0,Math.ceil(ms/1000));
    const time=running||focus?.status==='paused'?
      `${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,'0')}`:'';
    if (part('clock').textContent!==time) part('clock').textContent=time;
    const pending=!state.quiet&&!scene.private&&!deferring()&&Object.values(state.reminders).some(rule=>rule.pending);
    const done=!state.quiet&&focus?.status==='done';
    const side=overlay&&scene.edge;
    const sample=side&&demo&&!scene.private&&!state.quiet;
    const badge=pending?(side?'提醒':'有提醒'):sample?'试演':done?'到点':time||(!side&&state.note&&!state.quiet?'便签':'桌边');
    if (toggle.textContent!==badge) toggle.textContent=badge;
    toggle.setAttribute('aria-label',`桌边工具 · ${badge}`);
    toggle.dataset.alert=String(Boolean(pending||sample||done));
  }

  function renderFocus() {
    const focus=state.focus;
    const status=focus?.status;
    const isBreak=focus?.kind==='break';
    const label={running:isBreak?'休息中':'一起专注',paused:'已暂停',done:isBreak?'休息结束':'专注到点'};
    part('status').textContent=state.quiet&&status==='done'?'一起专注':label[status]??'一起专注';
    part('task').textContent=state.quiet||overlay?'':focus?.title??'';
    part('task').hidden=!part('task').textContent;
    const actions=part('actions');
    actions.replaceChildren();
    if (!focus) {
      for (const minutes of [15,25,50]) actions.append(button(`${minutes} 分钟`,()=>start(minutes),'quiet'));
      actions.append(button(overlay?'自定义…':'自定义',()=>{
        if (overlay) {host.action('deskPanel');return;}
        if (actions.querySelector('form')) return;
        const form=document.createElement('form');
        const minutes=document.createElement('input');
        const title=document.createElement('input');
        const label=(name,input)=>{
          const element=document.createElement('label');
          element.className='field';
          element.append(name,input);
          return element;
        };
        form.className='desk-custom';
        Object.assign(minutes,{type:'number',min:1,max:180,value:25,required:true});
        Object.assign(title,{type:'text',maxLength:80});
        const submit=document.createElement('button');
        submit.type='submit';
        submit.className='primary';
        submit.textContent='开始专注';
        form.append(label('专注分钟数',minutes));
        if (!state.quiet) form.append(label('这段时间要做什么（选填）',title));
        form.append(submit);
        form.addEventListener('submit',event=>{event.preventDefault();void start(minutes.valueAsNumber,title.value);});
        actions.append(form);
        minutes.focus();
      }));
    } else if (status==='done') {
      if (!isBreak) actions.append(button('休息 5 分钟',()=>start(5,'','break'),'primary'));
      actions.append(button('再来一段',()=>start(isBreak?25:focus.minutes,focus.title)),
        button('收工',()=>dispatch({type:'end',id:focus.id}),'quiet'));
    } else {
      const running=status==='running';
      actions.append(button(running?'暂停':'继续',()=>dispatch({type:running?'pause':'resume',id:focus.id})),
        button('结束',()=>dispatch({type:'end',id:focus.id}),'quiet'));
    }
  }

  function renderReminders() {
    const pending=part('reminders');
    const rules=$('desk-rules');
    pending.replaceChildren();
    rules.replaceChildren();
    if (state.quiet) return;
    for (const [id,rule] of Object.entries(state.reminders)) {
      const showPending=rule.pending&&!deferring();
      const row=document.createElement('div');
      const controls=document.createElement('div');
      row.className='desk-reminder-row';
      controls.className='system-buttons';
      const action=(label,type)=>button(label,()=>dispatch({type,id,dueAt:rule.dueAt}),'quiet');
      if (showPending) {
        row.append(rule.label);
        controls.append(action('知道了','ack'),action('10 分钟后','snooze'));
      } else {
        if (overlay) continue;
        row.append(`${rule.label} · ${rule.pending?'计时结束后提示':new Date(rule.dueAt).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'})}`);
      }
      controls.append(action('关闭这条','remove'));
      row.append(controls);
      (overlay?pending:rules).append(row);
    }
  }

  function refreshAlert() {
    if (!state) return;
    const side=overlay&&scene.edge;
    $('edge-note').hidden=!side||!state.note||state.quiet||scene.private;
    $('edge-album').hidden=!side||!state.album.equipped||state.quiet||scene.private;
    climbControls.hidden=!side;
    for (const button of climbButtons) button.setAttribute('aria-pressed',String(button.dataset.climb===scene.settings.edgeClimb));
    part('edgeMotionPaused').hidden=!(scene.settings.edgeClimb==='system'&&scene.reducedMotion?.matches);
    const game=part('menu').querySelector('[data-game]');
    if (game) game.hidden=Boolean(side);
    if (side&&scene.private) {readNote=false;part('note').hidden=true;}
    updateClock();
    const permitted=!state.quiet&&!deferring()&&!scene.private&&(overlay?floating:!floating);
    const pending=permitted?Object.entries(state.reminders).filter(([,rule])=>rule.pending)
      .sort(([,first],[,second])=>first.dueAt-second.dueAt)[0]:null;
    const reminder=pending?{kind:pending[0],...pending[1]}:permitted?demo:null;
    const key=reminder&&(pending?`${reminder.kind}:${reminder.dueAt}`:reminder.key);
    const alertKey=key&&`${key}:${side||'desk'}`;
    scene.setReminder(reminder?.kind,key);
    alert.hidden=!reminder||Boolean(side);
    const sidePreview=part('sidePreview');
    sidePreview.hidden=!(side&&reminder&&!pending);
    if (shownAlert===alertKey) return;
    shownAlert=alertKey;
    if (!reminder) return;
    const {kind,label,dueAt}=reminder;
    alert.dataset.kind=kind;
    const message=label&&label!==template[kind]?label:prompt[kind];
    $('desk-alert-text').textContent=message;
    const actions=$('desk-alert-actions');
    if (pending) {
      actions.replaceChildren(button('知道了',()=>dispatch({type:'ack',id:kind,dueAt})),
        button('10 分钟后',()=>dispatch({type:'snooze',id:kind,dueAt}),'quiet'));
    } else {
      actions.replaceChildren(button('结束试演',endPreview,'quiet'));
      sidePreview.replaceChildren(document.createTextNode(message),button('结束试演',endPreview,'quiet'));
    }
  }

  function endPreview() {
    clearTimeout(demoTimer);
    demo=undefined;
    refreshAlert();
  }

  function preview(kind,label) {
    clearTimeout(demoTimer);
    demo={kind,label,key:`preview:${performance.now()}`};
    refreshAlert();
    demoTimer=setTimeout(endPreview,8000);
  }

  function renderAlbum() {
    const {unlocked,equipped,focusCount}=state.album;
    const {stickers,draw}=CyberStickers;
    const grid=$('album-grid');
    const focused=grid.contains(document.activeElement)?document.activeElement.dataset.sticker:undefined;
    const cards=[];
    for (const [id,sticker] of Object.entries(stickers)) {
      const ready=Boolean(unlocked[id]);
      const card=document.createElement('article');
      card.className='album-sticker';
      card.dataset.locked=String(!ready);
      const icon=document.createElement('canvas');
      icon.width=120;
      icon.height=120;
      icon.setAttribute('aria-hidden','true');
      draw(icon.getContext('2d'),id,60,60,120);
      const name=document.createElement('strong');
      name.textContent=sticker.name;
      card.append(icon,name);
      if (ready||id==='welcome') {
        const action=ready?{type:'wearSticker',id:equipped===id?'':id}:{type:'claimWelcome'};
        const label=ready?(equipped===id?'收回桌角贴纸':'摆在桌角'):'收下贴纸';
        const control=button(label,()=>dispatch(action),ready?'':'primary');
        control.dataset.sticker=id;
        control.setAttribute('aria-label',`${sticker.name} · ${label}`);
        card.append(control);
      } else {
        const hint=document.createElement('p');
        hint.className='hint';
        hint.textContent=id==='routine'?`${sticker.hint}（${focusCount}/5）`:sticker.hint;
        card.append(hint);
      }
      cards.push(card);
    }
    $('album-count').textContent=`${Object.keys(unlocked).length} / ${Object.keys(stickers).length} 已收集`;
    grid.replaceChildren(...cards);
    if (focused) grid.querySelector(`[data-sticker="${focused}"]`)?.focus({preventScroll:true});
  }

  function render(previous) {
    $(overlay?'desk-overlay':'desk-panel').hidden=false;
    const quiet=state.quiet;
    scene.sticker=quiet?'':state.album.equipped;
    scene.setQuiet(quiet||state.focus?.status==='running',!quiet&&state.focus?.status==='running'&&state.focus.kind==='focus');
    if (state.quiet||deferring()) endPreview();
    else refreshAlert();
    if (!previous||previous.focus?.id!==state.focus?.id||previous.focus?.status!==state.focus?.status||previous.quiet!==quiet) renderFocus();
    renderReminders();
    const menu=part('menu');
    menu.replaceChildren();
    if (overlay&&!quiet) {
      menu.append(button(state.note?'读便签':'记下下一步',()=>{
        if (!state.note) {host.action('deskPanel','note');return;}
        readNote=!readNote;
        part('note').hidden=!readNote;
      },'quiet'));
      if (state.note) menu.append(button('编辑便签',()=>host.action('deskPanel','note'),'quiet'));
      const game=button('20 秒摸鱼',startPlay,'quiet');
      game.dataset.game='';
      game.hidden=Boolean(scene.edge);
      menu.append(button('设置提醒',()=>host.action('deskPanel','reminder'),'quiet'),
        button('纪念册',()=>host.action('deskPanel','album'),'quiet'),game);
    }
    const silence=button('演示静音',()=>dispatch({type:'quiet',active:!state.quiet}),quiet?'primary':'quiet');
    silence.setAttribute('aria-pressed',String(quiet));
    menu.append(silence);
    if (quiet) readNote=false;
    part('note').textContent=quiet?'':state.note;
    part('note').hidden=!readNote||!state.note;
    $('desk-note').hidden=quiet;
    $('desk-reminder').hidden=quiet;
    $('desk-quiet-note').hidden=!quiet;
    if (noteInput.value===noteBase) {
      noteBase=state.note;
      noteInput.value=noteBase;
    }
    $('desk-note-clear').disabled=!state.note;
    if (!overlay&&(!previous?.album||state.album.equipped!==previous.album.equipped||
        Object.keys(state.album.unlocked).length!==Object.keys(previous.album.unlocked).length||
        state.album.focusCount!==previous.album.focusCount)) renderAlbum();
    clearInterval(ticker);
    updateClock();
    if (state.focus?.status==='running') ticker=setInterval(updateClock,250);
  }

  function receive(event) {
    if (!event.desk||event.deskRevision<=revision) return;
    const previous=state;
    state=event.desk;
    revision=event.deskRevision;
    render(previous);
  }

  async function saveNote(value) {
    const result=await dispatch({type:'note',expected:noteBase,value});
    if (!result) return;
    const changed=result.note!==value.trim();
    noteBase=result.note;
    if (changed) {
      feedback('另一窗口已更新便签。再次保存可用当前草稿覆盖。');
      return;
    }
    noteInput.value=result.note;
    feedback(value.trim()?'便签已保存。':'便签已清除。');
  }

  function loadReminder() {
    const rule=state.reminders[reminderId.value];
    reminderLabel.value=rule?.label??reminderId.selectedOptions[0].textContent;
    reminderMinutes.value=rule?.minutes??30;
    reminderRepeat.checked=rule?.repeat??false;
  }

  toggle.addEventListener('click',()=>setPopover(popover.hidden));
  for (const button of climbButtons) button.addEventListener('click',()=>commit({edgeClimb:button.dataset.climb}));
  if (overlay) {
    $('edge-note').addEventListener('click',()=>{
      if (state.quiet||scene.private||!state.note) return;
      setPopover(true);
      readNote=true;
      part('note').hidden=false;
      popover.scrollTop=0;
    });
    $('edge-album').addEventListener('click',()=>host.action('deskPanel','album'));
    document.addEventListener('visibilitychange',()=>{if (document.hidden) setPopover(false);});
    document.addEventListener('pointerdown',event=>{
      if (!popover.hidden&&!$('desk-overlay').contains(event.target)) setPopover(false);
    });
    document.addEventListener('keydown',event=>{
      if (event.key==='Escape'&&!popover.hidden) {setPopover(false);toggle.focus();}
    });
  }
  $('desk-note').addEventListener('submit',event=>{event.preventDefault();void saveNote(noteInput.value);});
  $('desk-note-clear').addEventListener('click',()=>saveNote(''));
  reminderId.addEventListener('change',loadReminder);
  $('desk-reminder-preview').addEventListener('click',async()=>{
    try {
      if (await host.deskPreview(reminderId.value,reminderLabel.value)) feedback('');
      else feedback('请在专注、隐私模式或当前提醒结束后试看。');
    } catch {feedback('无法试看，请重试。');}
  });
  $('desk-reminder').addEventListener('submit',async event=>{
    event.preventDefault();
    if (await dispatch({type:'schedule',id:reminderId.value,label:reminderLabel.value,minutes:reminderMinutes.valueAsNumber,repeat:reminderRepeat.checked})) {
      feedback('提醒已设置。');
    }
  });

  return {receive,show,preview,feedback,closePopover:()=>setPopover(false),refreshAlert,setFloating:value=>{floating=value;refreshAlert();},
    ready:()=>{if (state) loadReminder();if (pendingOpen) show(pendingOpen);pendingOpen=undefined;}};
};
