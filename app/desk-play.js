'use strict';
globalThis.createDeskPlay=(host,scene,overlay,onStart,report)=>{
  const $=id=>document.getElementById(id);
  const card=$('desk-play');
  const pass=$('play-pass');
  const clock=$('play-clock');
  const status=$('play-status');
  const close=$('play-close');
  let round;
  let ticker;
  let desk;
  let floating=false;
  const allowed=()=>!scene.private&&!scene.edge&&!desk?.quiet&&!(desk?.focus?.kind==='focus'&&['running','paused'].includes(desk.focus.status));

  async function request() {
    if (scene.edge) {report('请让桌宠归位后再摸鱼。');return;}
    try {
      if (!await host.deskPlay()) report('请在专注或静音结束后再摸鱼。');
      else report('');
    } catch {report('没能开始，请再试一次。');}
  }

  function stop() {
    clearInterval(ticker);
    round=null;
    scene.setPlay(null);
    card.hidden=true;
  }

  function check() {
    if (!allowed()||(overlay?!floating:floating)) stop();
  }

  function tick() {
    const now=performance.now();
    const seconds=Math.max(0,Math.ceil((round.endsAt-now)/1000));
    clock.textContent=`${seconds} 秒`;
    if (seconds===0) {
      clearInterval(ticker);
      scene.setPlay(null);
      round.finished=true;
      pass.setAttribute('aria-disabled','false');
      pass.textContent='再玩一局';
      close.textContent='回桌';
      status.textContent=`推回 ${round.passes} 次`;
      return;
    }
    const waiting=now<round.readyAt;
    if (pass.getAttribute('aria-disabled')!==String(waiting)) {
      pass.setAttribute('aria-disabled',String(waiting));
      status.textContent=waiting?'桌宠接球中':`已推 ${round.passes} 次`;
    }
  }

  function start() {
    if (!allowed()||(overlay?!floating:floating)) return;
    if (round&&!round.finished) return;
    onStart();
    round={endsAt:performance.now()+20_000,passes:0,lastPass:-Infinity,readyAt:0};
    card.hidden=false;
    pass.textContent='推回纸团';
    pass.removeAttribute('aria-disabled');
    close.textContent='退出';
    scene.setPlay(round);
    tick();
    ticker=setInterval(tick,100);
    if (!overlay) pass.focus({preventScroll:true});
  }

  function throwPaper() {
    if (!round) return;
    if (round.finished) {void request();return;}
    const now=performance.now();
    if (now>=round.endsAt||now<round.readyAt) return;
    round.lastPass=now;
    round.readyAt=now+720;
    round.passes++;
    tick();
  }

  $('play-start').hidden=overlay;
  $('play-start').addEventListener('click',request);
  close.addEventListener('click',()=>{stop();if (overlay) $('desk-toggle').focus();else $('play-start').focus();});
  pass.addEventListener('click',throwPaper);
  $('pet').addEventListener('click',event=>{if (round&&!round.finished&&scene.hitPaper(event.clientX,event.clientY)) throwPaper();});
  document.addEventListener('visibilitychange',()=>{if (document.hidden) stop();});
  document.addEventListener('keydown',event=>{
    if (card.hidden||event.key!=='Escape') return;
    event.preventDefault();
    close.click();
  });
  return {start,request,check,setDesk:value=>{desk=value;check();},setFloating:value=>{floating=value;check();}};
};
