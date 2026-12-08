'use strict';
const {randomUUID}=require('node:crypto');
const {stickers}=require('../app/desk-stickers.js');

const minute=60_000;
const templates={water:'喝水',walk:'起来走走',rest:'休息一下'};
const text=(value,max)=>typeof value==='string'?value.trim().slice(0,max):'';
const positive=value=>Number.isSafeInteger(value)&&value>0;
const duration=(value,max)=>positive(value)&&value<=max;

function restore(source={}) {
  const focus=source?.focus;
  const validFocus=focus&&typeof focus.id==='string'&&['focus','break'].includes(focus.kind)&&duration(focus.minutes,180)&&(
    (['running','done'].includes(focus.status)&&positive(focus.endsAt))||
    (focus.status==='paused'&&positive(focus.remaining)&&focus.remaining<=focus.minutes*minute));
  const reminders={};
  for (const id of Object.keys(templates)) {
    const rule=source?.reminders?.[id];
    if (!rule||!positive(rule.dueAt)||!duration(rule.minutes,1440)) continue;
    reminders[id]={label:text(rule.label,32)||templates[id],minutes:rule.minutes,repeat:rule.repeat===true,
      dueAt:rule.dueAt,pending:rule.pending===true};
  }
  const saved=source?.album;
  const unlocked={};
  for (const id of Object.keys(stickers)) if (positive(saved?.unlocked?.[id])) unlocked[id]=saved.unlocked[id];
  const album={focusCount:positive(saved?.focusCount)?saved.focusCount:0,unlocked,
    equipped:typeof saved?.equipped==='string'&&Object.hasOwn(unlocked,saved.equipped)?saved.equipped:''};
  if (!saved&&validFocus&&focus.status==='done') recordSession(album,focus);
  return {focus:validFocus?{...focus,title:text(focus.title,80)}:null,
    note:text(source?.note,240),quiet:source?.quiet===true,reminders,album};
}

function recordSession(album,focus) {
  if (focus.kind==='break') {
    album.unlocked.break??=focus.endsAt;
    return;
  }
  album.focusCount++;
  album.unlocked.focus??=focus.endsAt;
  if (album.focusCount>=5) album.unlocked.routine??=focus.endsAt;
}

function advance(state,now) {
  let next=state;
  if (state.focus?.status==='running'&&state.focus.endsAt<=now) {
    const album={...state.album,unlocked:{...state.album.unlocked}};
    recordSession(album,state.focus);
    next={...state,focus:{...state.focus,status:'done'},album};
  }
  for (const [id,rule] of Object.entries(state.reminders)) {
    if (!rule.pending&&rule.dueAt<=now) {
      next={...next,reminders:{...next.reminders,[id]:{...rule,pending:true}}};
    }
  }
  return next;
}

function apply(state,action,now) {
  if (!action||typeof action!=='object') return state;
  const {id,type}=action;
  const focus=state.focus;
  switch (type) {
    case 'start': {
      if (focus&&focus.status!=='done') return state;
      if (focus?.id!==id) return state;
      const kind=action.kind==='break'&&focus?.status==='done'?'break':'focus';
      const minutes=kind==='break'?5:action.minutes;
      if (!duration(minutes,180)) return state;
      return {...state,focus:{id:randomUUID(),kind,status:'running',minutes,endsAt:now+minutes*minute,
        title:kind==='focus'?text(action.title,80):''}};
    }
    case 'pause':
      if (focus?.id!==id||focus?.status!=='running') return state;
      return {...state,focus:{...focus,status:'paused',remaining:Math.min(focus.minutes*minute,focus.endsAt-now)}};
    case 'resume':
      if (focus?.id!==id||focus?.status!=='paused') return state;
      return {...state,focus:{...focus,status:'running',endsAt:now+focus.remaining}};
    case 'end':
      return focus&&focus.id===id?{...state,focus:null}:state;
    case 'note':
      return typeof action.value==='string'&&action.expected===state.note?{...state,note:text(action.value,240)}:state;
    case 'quiet':
      return {...state,quiet:action.active===true};
    case 'claimWelcome':
      if (state.album.unlocked.welcome) return state;
      return {...state,album:{...state.album,equipped:state.album.equipped||'welcome',
        unlocked:{...state.album.unlocked,welcome:now}}};
    case 'wearSticker':
      if (typeof id!=='string'||(id&&!Object.hasOwn(state.album.unlocked,id))) return state;
      return {...state,album:{...state.album,equipped:id}};
    case 'schedule':
      if (typeof id!=='string'||!Object.hasOwn(templates,id)||!duration(action.minutes,1440)) return state;
      return {...state,reminders:{...state.reminders,[id]:{label:text(action.label,32)||templates[id],
        minutes:action.minutes,repeat:action.repeat===true,dueAt:now+action.minutes*minute,pending:false}}};
    case 'snooze':
    case 'ack':
    case 'remove': {
      const rule=Object.hasOwn(state.reminders,id)?state.reminders[id]:null;
      if (!rule||rule.dueAt!==action.dueAt||(!rule.pending&&type!=='remove')) return state;
      const reminders={...state.reminders};
      if (type==='remove'||(type==='ack'&&!rule.repeat)) delete reminders[id];
      else reminders[id]={...rule,dueAt:now+(type==='snooze'?10:rule.minutes)*minute,pending:false};
      return {...state,reminders};
    }
    default:
      return state;
  }
}

function nextDeadline({focus,reminders}) {
  return Math.min(focus?.status==='running'?focus.endsAt:Infinity,
    ...Object.values(reminders).filter(rule=>!rule.pending).map(rule=>rule.dueAt));
}

module.exports={restore,advance,apply,nextDeadline};
