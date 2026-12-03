'use strict';
(() => {
  const {pets, equipment, keyboards, keys, lookup, clamp} = CyberModel;
  const W = 540;
  const H = 355;
  const {ink,shape,oval,round,line,mix,gradient,head,body,paw}=CyberArt;
  const face = {x:239,y:130};
  const petScale = 1.12;
  const bodyPivot = 208;
  const mouseHome = {x:468,y:274};
  const randomKeys = keys.filter(key => /^Key[A-Z]$/.test(key.code));
  const jumpDuration = 650;

  function accessory(ctx,id,x,y) {
    if (id==='none') return;
    ctx.save(); ctx.translate(x,y);
    if (id==='bow') {
      for (const flip of [-1,1]) {
        ctx.save();ctx.scale(flip,1);
        shape(ctx,c=>{c.moveTo(0,0);c.quadraticCurveTo(15,-15,23,-9);c.lineTo(22,9);c.quadraticCurveTo(18,15,0,0);},'#ef7ca9',ink,2.5);
        ctx.restore();
      }
      oval(ctx,0,0,6.5,6,'#ffafcb',ink,2);
    } else {
      line(ctx,c=>{c.moveTo(-34,-4);c.quadraticCurveTo(0,13,34,-4);},ink,10);
      line(ctx,c=>{c.moveTo(-34,-4);c.quadraticCurveTo(0,13,34,-4);},'#d078a8',6);
      if (id==='bell') {
        oval(ctx,0,12,10,10,'#f8ce71',ink,2.5);
        line(ctx,c=>{c.moveTo(-7,13);c.lineTo(7,13);c.moveTo(0,15);c.lineTo(0,18);},'#ad7250',1.6);
      } else round(ctx,-6,1,12,10,2,'#f7cb9d',ink,2);
    }
    ctx.restore();
  }

  const sceneX=(x,reverse)=>reverse?W-x:x;
  const boardLeft=(board,reverse)=>reverse?sceneX(board.x+board.w,true):board.x;
  const petTurn=(mode,t)=>mode==='roll'?Math.sin(t*.012)*.22:mode==='tickle'?Math.sin(t*.026)*.065:0;

  function projectKey(board,x,y,reverse) {
    const depth=reverse?board.h-y:y;
    const across=reverse?board.w-x:x;
    const taper=14*(1-depth/board.h);
    return {x:boardLeft(board,reverse)+taper+across*(board.w-2*taper)/board.w,y:board.y+depth};
  }

  function keyPoint(board,key,reverse) {
    return projectKey(board,key.x+key.w/2,key.y+key.h/2,reverse);
  }

  function keyPath(board,key,reverse,inset,lift) {
    const {x,y,w,h}=key;
    const corners=[
      projectKey(board,x+inset,y+inset,reverse),projectKey(board,x+w-inset,y+inset,reverse),
      projectKey(board,x+w-inset,y+h-inset,reverse),projectKey(board,x+inset,y+h-inset,reverse)
    ];
    return c=>{
      const bevel=(a,b)=>({x:a.x+(b.x-a.x)*.15,y:a.y+(b.y-a.y)*.15+lift});
      const start=bevel(corners[0],corners[3]);
      c.moveTo(start.x,start.y);
      for (let i=0;i<4;i++) {
        const point=corners[i];
        const after=bevel(point,corners[(i+1)%4]);
        const before=bevel(corners[(i+1)%4],point);
        c.quadraticCurveTo(point.x,point.y+lift,after.x,after.y);
        c.lineTo(before.x,before.y);
      }
      c.closePath();
    };
  }

  function avatarSize(image) {
    const w=image.displayWidth??image.width,h=image.displayHeight??image.height;
    const fit=Math.min(147/w,134/h);
    return {w:w*fit,h:h*fit};
  }

  function avatarOutline(frame,width) {
    const {w,h}=avatarSize(frame.image);
    const resolution=2;
    const padding=Math.ceil(width+1);
    const canvas=document.createElement('canvas');
    canvas.width=Math.ceil((w+padding*2)*resolution);
    canvas.height=Math.ceil((h+padding*2)*resolution);
    const ctx=canvas.getContext('2d');
    ctx.scale(resolution,resolution);
    const samples=Math.max(12,Math.ceil(2*Math.PI*width));
    for (let i=0;i<samples;i++) {
      const angle=i*2*Math.PI/samples;
      ctx.drawImage(frame.image,padding+Math.cos(angle)*width,padding+Math.sin(angle)*width,w,h);
    }
    ctx.globalCompositeOperation='source-in';
    ctx.fillStyle=ink;
    ctx.fillRect(0,0,w+2*padding,h+2*padding);
    ctx.globalCompositeOperation='destination-out';
    ctx.drawImage(frame.image,padding,padding,w,h);
    return {canvas,width,padding};
  }

  const capColors=new Map();
  function capPalette(color) {
    if (!capColors.has(color)) capColors.set(color,{
      wall:mix(color,'#5f4750',.24),top:mix(color,'#fff7f3',.09),rim:mix(color,'#fffcf4',.62)
    });
    return capColors.get(color);
  }

  function drawKeycap(c,gear,board,key,reverse,lit,airborne=false) {
    const slim=board.caseDepth===3;
    const lift=lit?.1:slim?-.6:-1.65;
    const special=['Escape','Enter','Space','NumpadEnter'].includes(key.code);
    const plain=/^(Key|Digit|Numpad[0-9]|F[0-9])/.test(key.code);
    const colors=capPalette(lit?gear.glow:special?gear.accent:plain?gear.main:gear.mods);
    shape(c,keyPath(board,key,reverse,.08,airborne?2.6:slim?.38:.92),colors.wall,airborne?ink:null,.85);
    shape(c,keyPath(board,key,reverse,.53,lift),colors.top,colors.rim,lit?1.25:.55);
    const point=keyPoint(board,key,reverse);
    c.save();
    c.translate(point.x,point.y+lift);
    if (reverse&&!airborne) c.rotate(Math.PI);
    c.textAlign='center';c.textBaseline='middle';
    c.fillStyle=lit||special?'#4b3741':gear.legend??'#4b3741';
    const size=key.h<5?3.6:key.label.length>4?4.5:key.label.length>2?5.2:6.1;
    c.font='700 '+(airborne?size+.5:size)+'px system-ui';
    c.fillText(key.label,0,.35);
    c.restore();
  }

  class Scene {
    constructor(canvas, options) {
      this.canvas = canvas;
      this.options = options;
      this.ctx = canvas.getContext('2d');
      this.hits = new Map();
      this.jumps = [];
      this.mouse = {x:0,y:0,tx:0,ty:0,time:-Infinity,reach:0};
      this.buttons = new Map();
      this.mode = 'idle';
      this.until = 0;
      this.nextBeat = 0;
      this.manual = false;
      this.protected = false;
      this.localProtected = false;
      this.laps = 0;
      this.avatarRequest = 0;
      this.layout = {factor:1,x:0,y:0};
      this.frame = this.frame.bind(this);
      this.attach();
      requestAnimationFrame(this.frame);
    }

    get private() { return this.manual || this.protected || this.localProtected; }
    get settings() { return this.options.settings(); }
    get keyboard() { return keyboards[this.settings.keyboardLayout]??keyboards.full108; }

    privacyChanged() {
      if (!this.private) return;
      this.mouse.tx=this.mouse.x;
      this.mouse.ty=this.mouse.y;
      this.mouse.reach=0;
      this.mouse.time=-Infinity;
      this.buttons.clear();
      this.hits.clear();
      this.jumps.length = 0;
      this.mode = 'idle';
      this.until = 0;
      this.options.stopAudio();
    }

    setPrivacy(enabled, source='protected') {
      if (this[source] === enabled) return;
      this[source] = enabled;
      this.privacyChanged();
    }

    key(code,audible=true,allowRage=true) {
      if (this.private) return;
      const key = lookup(code);
      if (!key) return;
      this.strike(key,performance.now(),true,audible);
      if (allowRage&&['Enter','NumpadEnter','Space'].includes(key.code)) this.rage(audible);
    }

    strike(key,t,jump,audible=true) {
      if (audible) this.options.keyAudio(key.code);
      if (!this.keyboard.byCode.has(key.code)) return;
      this.hits.delete(key.code);
      this.hits.set(key.code,{key,t});
      if (jump) {
        this.jumps.push({code:key.code,t});
        if (this.jumps.length>22) this.jumps.shift();
      }
    }

    rage(audible=true) {
      if (this.private) return;
      const now = performance.now();
      const starting = this.mode !== 'rage' || now >= this.until;
      this.mode = 'rage';
      this.until = now + 1700;
      if (starting) {
        this.rageStart = now;
        this.nextBeat = now;
      }
      if (audible && (starting||!this.rageAudible)) this.options.playAudio();
      this.rageAudible=audible;
    }

    pet() {
      if (this.private || this.mode==='rage') return;
      this.mode = ['happy','tickle','roll'][this.laps++%3];
      this.until = performance.now() + 1350;
    }

    pointer(dx,dy) {
      if (this.private) return;
      this.mouse.tx = clamp(this.mouse.tx+dx*.18,-22,22);
      this.mouse.ty = clamp(this.mouse.ty+dy*.18,-20,20);
      this.mouse.time = performance.now();
    }

    mouseButton(name, active) {
      if (this.private || !['left','right','wheel'].includes(name)) return;
      const now=performance.now();
      this.buttons.set(name,active?now+(name==='wheel'?240:380):Math.min(this.buttons.get(name)??0,now+110));
    }

    async avatar(url) {
      const request = ++this.avatarRequest;
      this.avatarFrames?.forEach(frame=>frame.image.close?.());
      this.avatarFrames = null;
      this.outlinedFrames?.clear();
      if (!url) return;
      try {
        const response = await fetch(url);
        if (!response.ok) throw Error('avatar');
        const blob = await response.blob();
        let mime = blob.type === 'image/apng' ? 'image/png' : blob.type;
        if (typeof ImageDecoder === 'function' && await ImageDecoder.isTypeSupported(mime)) {
          const decoder = new ImageDecoder({data:await blob.arrayBuffer(),type:mime});
          const frames = [];
          try {
            await decoder.tracks.ready;
            const track = decoder.tracks.selectedTrack;
            const first = (await decoder.decode({frameIndex:0})).image;
            frames.push({image:first,ms:Math.max(20,(first.duration ?? 100000)/1000)});
            const pixelBudget = 16_000_000;
            const total = Math.min(track?.frameCount ?? 1,100,Math.max(1,Math.floor(pixelBudget/(first.displayWidth*first.displayHeight))));
            if (this.avatarRequest === request) this.avatarFrames = frames;
            for (let i=1;i<total && this.avatarRequest===request;i++) {
              const {image} = await decoder.decode({frameIndex:i});
              if (this.avatarRequest!==request) { image.close(); break; }
              frames.push({image,ms:Math.max(20,(image.duration ?? 100000)/1000)});
            }
          } finally {
            if (this.avatarRequest!==request) frames.splice(0).forEach(({image})=>image.close());
            decoder.close();
          }
          return;
        }
        const image = await createImageBitmap(blob);
        if (this.avatarRequest === request) this.avatarFrames = [{image,ms:100}];
        else image.close();
      } catch {
        if (this.avatarRequest === request && !this.avatarFrames) this.options.badAvatar();
      }
    }

    headPoint(t) {
      const settings = this.settings;
      const bob = Math.sin(t*.004)*2;
      const reverse=settings.orientation==='reverse';
      const height=pets[settings.pet].kind==='guinea'?face.y-8:face.y;
      return {x:sceneX(face.x,reverse)+settings.headX+(this.mode==='rage'?Math.sin(t*.06)*3:0),y:height+settings.headY+bob};
    }

    attach() {
      const canvas=this.canvas;
      let gesture;
      const local=event=>{
        const rect=canvas.getBoundingClientRect();
        const {x,y,factor}=this.layout;
        return {x:(event.clientX-rect.left-x)/factor,y:(event.clientY-rect.top-y)/factor};
      };
      const updateDrag=event=>{
        if (this.settings.headLocked || this.settings.pet!==gesture.pet) return;
        const dx=event.clientX-gesture.clientX,dy=event.clientY-gesture.clientY;
        if (Math.hypot(dx,dy)<4&&!gesture.dragged) return;
        gesture.dragged=true;
        const cos=Math.cos(gesture.turn),sin=Math.sin(gesture.turn);
        this.options.moveHead(gesture.headX+(dx*cos+dy*sin)/gesture.factor,gesture.headY+(dy*cos-dx*sin)/gesture.factor,false);
      };
      canvas.addEventListener('contextmenu',event=>event.preventDefault());
      canvas.addEventListener('pointerdown',event=>{
        if (event.button!==0 || gesture) return;
        const point=local(event);
        const time=performance.now();
        const head=this.headPoint(time);
        const settings=this.settings;
        const center=sceneX(face.x,settings.orientation==='reverse');
        const turn=petTurn(this.private?'privacy':this.mode,time);
        const cos=Math.cos(turn),sin=Math.sin(turn);
        const x=point.x-center,y=point.y-bodyPivot;
        const hit={x:center+x*cos+y*sin,y:bodyPivot+y*cos-x*sin};
        const scale=petScale*settings.headScale/100;
        const avatar=this.avatarFrames?.[0];
        const onHead=avatar?(()=>{
          const {w,h}=avatarSize(avatar.image);
          const padding=settings.avatarOutline*petScale+4;
          return Math.abs(hit.x-head.x)<=w*scale/2+padding &&
            Math.abs(hit.y-head.y+5*scale)<=h*scale/2+padding;
        })():Math.hypot((hit.x-head.x)/85,(hit.y-head.y+8*scale)/76)<scale;
        if (!onHead&&!this.options.overlay) return;
        gesture={id:event.pointerId,type:onHead?(settings.headLocked?'pet':'head'):'window',
          pet:settings.pet,headX:settings.headX,headY:settings.headY,factor:this.layout.factor,turn,
          clientX:event.clientX,clientY:event.clientY,screenX:event.screenX,screenY:event.screenY,
          walk:0,last:point,start:time};
        canvas.setPointerCapture(event.pointerId);
      });
      canvas.addEventListener('pointermove',event=>{
        if (event.pointerId!==gesture?.id) return;
        if (gesture.type==='window') {
          this.options.moveWindow(event.screenX-gesture.screenX,event.screenY-gesture.screenY);
          gesture.screenX=event.screenX;
          gesture.screenY=event.screenY;
        } else if (gesture.type==='head') updateDrag(event);
        else {
          const point=local(event);
          gesture.walk+=Math.hypot(point.x-gesture.last.x,point.y-gesture.last.y);
          gesture.last=point;
          if (gesture.walk>12&&performance.now()-gesture.start>110&&!gesture.petted) {
            gesture.petted=true;
            this.pet();
          }
        }
      });
      const finish=(event,canceled)=>{
        if (event.pointerId!==gesture?.id) return;
        if (gesture.type==='head'&&!canceled) updateDrag(event);
        if (gesture.dragged && !this.settings.headLocked && gesture.pet===this.settings.pet) {
          this.options.moveHead(this.settings.headX,this.settings.headY,true);
        } else if (!canceled&&gesture.type!=='window'&&!gesture.dragged&&gesture.walk<=5) {
          if (performance.now()-gesture.start>=340) this.pet();
          else this.rage();
        }
        gesture=null;
      };
      canvas.addEventListener('pointerup',event=>finish(event,false));
      canvas.addEventListener('pointercancel',event=>finish(event,true));
      canvas.addEventListener('lostpointercapture',event=>finish(event,true));
    }

    frame(t) {
      requestAnimationFrame(this.frame);
      if (document.hidden) return;
      const {canvas,ctx,settings}=this;
      const width=canvas.clientWidth,height=canvas.clientHeight,dpr=Math.min(devicePixelRatio||1,2);
      if (!width || !height) return;
      if (canvas.width!==Math.round(width*dpr)||canvas.height!==Math.round(height*dpr)) {
        canvas.width=Math.round(width*dpr);
        canvas.height=Math.round(height*dpr);
      }
      const ratio = this.options.overlay ? 1 : settings.scale/150;
      const factor = Math.min(width/W,height/H)*ratio;
      this.layout={factor,x:(width-W*factor)/2,y:(height-H*factor)/2};
      ctx.setTransform(dpr,0,0,dpr,0,0);
      ctx.clearRect(0,0,width,height);
      ctx.translate(this.layout.x,this.layout.y);
      ctx.scale(factor,factor);
      ctx.lineCap='round';
      ctx.lineJoin='round';
      if (this.mode!=='idle' && t>=this.until) {
        this.mode='idle';
      }
      if (this.mode==='rage' && t>=this.nextBeat && !this.private) {
        this.nextBeat=t+69;
        this.strike(randomKeys[Math.floor(Math.random()*randomKeys.length)],t,false,this.rageAudible);
      }
      for (const [code,hit] of this.hits) if (t-hit.t>355) this.hits.delete(code);
      this.jumps=this.jumps.filter(jump=>t-jump.t<jumpDuration);
      if (!this.private) {
        if (t-this.mouse.time>400) { this.mouse.tx*=.88; this.mouse.ty*=.88; }
        this.mouse.x+=(this.mouse.tx-this.mouse.x)*.35;
        this.mouse.y+=(this.mouse.ty-this.mouse.y)*.35;
      }
      this.draw(t, pets[settings.pet], settings.orientation==='reverse');
    }

    draw(t,p,reverse) {
      const c=this.ctx;
      const settings=this.settings;
      const mode=this.private?'privacy':this.mode;
      const board=this.keyboard;
      const headPos=this.headPoint(t);
      const center=sceneX(face.x,reverse);
      const mouse={x:sceneX(mouseHome.x,reverse)+this.mouse.x,y:mouseHome.y+this.mouse.y};
      const petMovement=petTurn(mode,t);
      const rotatePet=()=>{
        c.translate(center,bodyPivot);c.rotate(petMovement);c.translate(-center,-bodyPivot);
      };
      const guinea=p.kind==='guinea';
      const shoulderY=guinea?192:182;
      const shoulderSpan=(guinea?58:46)*petScale;
      const headScale=petScale*settings.headScale/100;
      oval(c,270,330,241,15,'#17112468',null);
      c.save();rotatePet();
      c.translate(center,bodyPivot);c.scale(petScale,petScale);c.translate(-center,-bodyPivot);
      body(c,p,settings.pet,center,reverse);
      c.restore();
      const gear=equipment(settings);
      this.drawBoard(c,gear,board,reverse);
      this.drawMouse(c,gear,mouse,reverse,t);
      const active=[...this.hits.values()].reverse();
      const leaning = t-this.mouse.time<480 || t < (this.buttons.get('left')??0) || t < (this.buttons.get('right')??0) || t < (this.buttons.get('wheel')??0);
      this.mouse.reach+=((leaning?1:0)-this.mouse.reach)*.27;
      const reach=this.mouse.reach;
      const mouseSide=reverse?0:1;
      const mouseRest=sceneX(324,reverse);
      const contacts=[];
      contacts[mouseSide]={x:mouseRest+(mouse.x-mouseRest)*reach,y:239+(mouse.y-250)*reach};
      contacts[1-mouseSide]={x:sceneX(154,reverse),y:240};
      const assigned = [false,false];
      for (const {key:hit,t:beat} of active) {
        const key=board.byCode.get(hit.code);
        if (!key) continue;
        const point = keyPoint(board,key,reverse);
        point.y-=1.5+Math.sin(Math.min((t-beat)/85,1)*Math.PI)*10;
        let side = point.x<boardLeft(board,reverse)+board.w/2 ? 0 : 1;
        if (assigned[side]) side = 1-side;
        if (assigned[side] || (side===mouseSide && leaning && mode!=='rage' && assigned[1-mouseSide])) continue;
        contacts[side] = point;
        assigned[side] = true;
      }
      if (mode==='privacy') {
        const eyeDistance=(guinea&&!this.avatarFrames?.length?38:29)*headScale;
        contacts[0]={x:headPos.x-eyeDistance,y:headPos.y-5};
        contacts[1]={x:headPos.x+eyeDistance,y:headPos.y-5};
      }
      if (mode==='happy' || mode==='tickle' || mode==='roll') {
        contacts[0]={x:headPos.x-62*headScale,y:headPos.y+28*headScale+Math.sin(t*.016)*7};
        contacts[1]={x:headPos.x+63*headScale,y:headPos.y+24*headScale-Math.sin(t*.016)*7};
      }

      c.save();rotatePet();
      c.save();c.translate(center,shoulderY);c.scale(petScale,petScale);
      accessory(c,settings.accessory,0,0);
      c.restore();
      c.save();
      c.translate(headPos.x,headPos.y);
      c.rotate(mode==='rage'?Math.sin(t*.021)*.045:petMovement*.5);
      c.scale(headScale,headScale);
      if (this.avatarFrames?.length) this.drawAvatar(c,mode,t);
      else head(c,p,mode,t,settings.pet);
      c.restore();
      contacts.forEach(({x,y},side)=>{
        const start=center+(side===0?-shoulderSpan:shoulderSpan);
        const arm=k=>{k.moveTo(start,shoulderY);k.quadraticCurveTo(start+(x-start)*.34,shoulderY+29,x,y);};
        line(c,arm,ink,23*petScale);
        line(c,arm,gradient(c,start,shoulderY,x,y,mix(p.fur,p.light,.23),p.shade),15*petScale);
      });
      contacts.forEach(({x,y},side)=>{
        c.save();c.translate(x,y);c.scale(petScale,petScale);
        paw(c,p,0,0,mode==='privacy'?(side===0?-.24:.24):0);
        c.restore();
      });
      c.restore();

      if (!this.private) this.drawJumps(c,t,gear,board,reverse);
      if (mode==='rage' && settings.message.trim()) this.label(c,settings.message,headPos.x,Math.max(5,headPos.y-83*headScale),'#fff2d8');
      if (mode==='privacy') this.label(c,'隐私模式',headPos.x,Math.max(5,headPos.y-80*headScale),'#e4d6ff');
      if (mode==='happy' || mode==='tickle' || mode==='roll') {
        c.fillStyle='#ffafcd';
        c.font='bold 24px system-ui';
        c.textAlign='center';
        c.fillText('♥',headPos.x+88,headPos.y-35+Math.sin(t*.01)*8);
      }
    }

    drawJumps(c,t,gear,board,reverse) {
      for (const {code,t:start} of this.jumps) {
        const key=board.byCode.get(code);
        const age=(t-start)/jumpDuration;
        if (!key||age<0||age>=1) continue;
        const takeoff=0.72;
        const height=age<takeoff
          ?Math.sin(Math.PI*age/takeoff)*54
          :Math.sin(Math.PI*(age-takeoff)/(1-takeoff))*8;
        const point=keyPoint(board,key,reverse);
        const direction=point.x<boardLeft(board,reverse)+board.w/2?-1:1;
        const lift=height/54;
        const scale=1+lift*.55;
        c.save();
        c.globalAlpha=Math.min(1,age/.06)*(1-age**3);
        c.translate(point.x+direction*lift*9,point.y-height);
        c.rotate(direction*lift*(.23-age*.15));
        c.scale(scale,scale+lift*.16);
        c.translate(-point.x,-point.y);
        drawKeycap(c,gear,board,key,reverse,true,true);
        c.restore();
      }
    }

    label(c,label,x,y,textColor) {
      c.font='bold 15px system-ui';
      c.textAlign='center';
      c.textBaseline='middle';
      const lines=[];
      let row='';
      for (const char of label) {
        if (row && c.measureText(row+char).width>280) { lines.push(row); row=''; }
        row+=char;
      }
      if (row) lines.push(row);
      const width = Math.max(...lines.map(value=>c.measureText(value).width))+23;
      x=clamp(x,width/2+5,W-width/2-5);
      round(c,x-width/2,y,width,12+lines.length*18,10,'#392b53',textColor,1.5);
      c.fillStyle=textColor;
      lines.forEach((value,index)=>c.fillText(value,x,y+15+index*18));
      c.textBaseline='alphabetic';
    }

    drawAvatar(c,mode,t) {
      const frames=this.avatarFrames;
      const total=frames.reduce((sum,frame)=>sum+frame.ms,0);
      let time=mode==='rage'?(t-this.rageStart)%total:0;
      const frame=frames.find(item=>{time-=item.ms;return time<0;})??frames[0];
      const {w,h}=avatarSize(frame.image);
      const x=-w/2,y=-h/2-5;
      const width=Math.round(this.settings.avatarOutline/(this.settings.headScale/100)*100)/100;
      if (width>0) {
        if (frame.outline?.width!==width) {
          if (!this.outlinedFrames) this.outlinedFrames=new Set();
          this.outlinedFrames.delete(frame);
          if (this.outlinedFrames.size>=20) {
            const oldest=this.outlinedFrames.values().next().value;
            delete oldest.outline;
            this.outlinedFrames.delete(oldest);
          }
          frame.outline=avatarOutline(frame,width);
          this.outlinedFrames.add(frame);
        }
        const {canvas,padding}=frame.outline;
        c.drawImage(canvas,x-padding,y-padding,canvas.width/2,canvas.height/2);
      }
      c.drawImage(frame.image,x,y,w,h);
    }

    drawBoard(c,gear,board,reverse) {
      const {y,w,h,caseDepth}=board;
      const x=boardLeft(board,reverse);
      const angular=gear.detail==='esports';
      const shell=(padding,offset)=>k=>{
        if (angular) {
          k.moveTo(x+24+padding,y+padding+offset);
          k.lineTo(x+w-24-padding,y+padding+offset);
          k.lineTo(x+w-4-padding,y+h+offset-padding-9);
          k.lineTo(x+w-18-padding,y+h+offset-padding);
          k.lineTo(x+18+padding,y+h+offset-padding);
          k.lineTo(x+4+padding,y+h+offset-padding-9);
          k.closePath();
          return;
        }
        k.moveTo(x+25+padding,y+padding+offset);
        k.lineTo(x+w-25-padding,y+padding+offset);
        k.quadraticCurveTo(x+w-15-padding,y+padding+offset,x+w-12-padding,y+padding+offset+10);
        k.lineTo(x+w-2-padding,y+h+offset-padding-13);
        k.quadraticCurveTo(x+w-padding,y+h+offset-padding,x+w-15-padding,y+h+offset-padding);
        k.lineTo(x+15+padding,y+h+offset-padding);
        k.quadraticCurveTo(x+padding,y+h+offset-padding,x+2+padding,y+h+offset-padding-13);
        k.lineTo(x+12+padding,y+padding+offset+10);
        k.quadraticCurveTo(x+15+padding,y+padding+offset,x+25+padding,y+padding+offset);
        k.closePath();
      };
      const edge=mix(gear.case,ink,.48);
      oval(c,x+w/2,y+h+caseDepth,w*.53,9,'#16111f40',null);
      shape(c,shell(0,caseDepth),gradient(c,x,y+h-5,x,y+h+caseDepth+3,gear.case,edge),edge,caseDepth===3?1.6:2.8);
      shape(c,shell(0,0),gradient(c,x,y,x,y+h,mix(gear.rim,'#fff1da',.21),gear.case),edge,2.3);
      shape(c,shell(4,0),gear.deck,null);
      line(c,k=>{k.moveTo(x+15,y+h-1);k.lineTo(x+w-15,y+h-1);},mix(gear.rim,'#fff7e9',.35),1.45);
      const rimY=y+h+caseDepth*.58;
      if (gear.detail==='tech'||angular) {
        for (const [start,end] of [[.07,.29],[.35,.65],[.71,.93]]) {
          line(c,k=>{k.moveTo(x+w*start,rimY);k.lineTo(x+w*end,rimY);},
            angular&&start===.35?gear.glow:gear.accent,caseDepth===3?1:1.9);
        }
      } else {
        line(c,k=>{k.moveTo(x+21,rimY);k.lineTo(x+w-21,rimY);},mix(gear.case,gear.rim,.56),1.1);
      }
      for (const key of (reverse?board.reverseKeys:board.keys)) {
        drawKeycap(c,gear,board,key,reverse,this.hits.has(key.code));
      }
      if (this.private) {
        shape(c,shell(4,0),gradient(c,x,y,x,y+h,'#6c5680','#463655'),ink,2.4);
        c.fillStyle='#efe0ff';c.textAlign='center';c.font='600 14px system-ui';
        c.fillText('键盘已遮挡',x+w/2,y+h*.56);
      }
    }

    drawMouse(c,gear,point,reverse,t) {
      const shell=k=>{
        if (gear.detail==='esports') {
          k.moveTo(-13,-37);k.lineTo(14,-37);k.lineTo(23,-27);k.lineTo(28,17);
          k.lineTo(20,28);k.lineTo(9,35);k.lineTo(-10,35);k.lineTo(-22,27);
          k.lineTo(-28,17);k.lineTo(-23,-25);k.closePath();
          return;
        }
        k.moveTo(-20,-28);k.bezierCurveTo(-16,-43,16,-43,21,-28);
        k.bezierCurveTo(25,-17,30,11,25,23);
        k.bezierCurveTo(19,39,-16,41,-24,23);
        k.bezierCurveTo(-31,10,-29,-10,-20,-28);k.closePath();
      };
      const lit=name=>t<(this.buttons.get(name)??0);
      const edge=mix(gear.case,ink,.53);
      c.save();
      c.translate(point.x,point.y);
      oval(c,4,30,27,10,'#1c16295c',null);
      c.translate(0,4);
      if (reverse) c.rotate(Math.PI);
      shape(c,shell,gear.case,edge,2.9);
      c.translate(0,reverse?4:-4);
      shape(c,shell,gradient(c,-18,-31,20,34,mix(gear.mouse,'#fff3e1',.47),gear.mouse),edge,2.6);
      for (const side of [-1,1]) {
        const pressed=lit(side<0?'left':'right');
        c.save();c.scale(side,1);
        shape(c,k=>{
          k.moveTo(3,-35);k.bezierCurveTo(14,-35,20,-28,21,-18);
          k.quadraticCurveTo(22,-10,22,-4);
          k.quadraticCurveTo(14,-2,3,-3);k.closePath();
        },gradient(c,5,-34,22,-4,pressed?'#fff7dc':gear.main,pressed?gear.glow:gear.mods),mix(gear.case,edge,.25),1.1);
        line(c,k=>{k.moveTo(7,-32);k.quadraticCurveTo(14,-32,18,-25);},pressed?'#fff8e9':mix(gear.main,'#fffefd',.54),1);
        c.restore();
      }
      round(c,-5.5,-29,11,22,5.5,gear.case,edge,1);
      round(c,-3.6,-26,7.2,15,3.6,lit('wheel')?gear.glow:gear.accent,null);
      for (const offset of [-22,-18,-14]) line(c,k=>{k.moveTo(-1.8,offset);k.lineTo(1.8,offset);},gear.main,.75);
      if (gear.detail==='tech'||gear.detail==='esports') {
        for (const side of [-1,1]) line(c,k=>{
          k.moveTo(side*22,5);k.lineTo(side*19,19);k.lineTo(side*12,26);
        },side===1&&gear.detail==='esports'?gear.glow:gear.accent,1.7);
      } else if (gear.detail==='pink'||gear.detail==='cute') {
        shape(c,k=>{
          k.moveTo(0,24);k.bezierCurveTo(-19,13,-6,6,0,15);
          k.bezierCurveTo(6,6,19,13,0,24);k.closePath();
        },mix(gear.main,gear.accent,.4),mix(gear.case,gear.main,.4),.85);
      } else {
        const spot=mix(gear.main,gear.accent,.45);
        oval(c,0,16,2.8,3.3,spot,null,0,-.13);
        oval(c,-4,20,2.2,2.2,spot,null);
        oval(c,4,20,2.2,2.2,spot,null);
      }
      c.restore();
    }

  }
  globalThis.CyberScene={Scene, icon(canvas,id) {
    canvas.width=80; canvas.height=68;
    const c=canvas.getContext('2d');
    c.translate(40,39);c.scale(.42,.42);
    c.lineCap='round';c.lineJoin='round';
    head(c,pets[id],'idle',0,id);
  }};
})();
