'use strict';
(() => {
  const ink = '#302838';
  const {bodyOutline}=CyberModel;
  const isHappy = mode => ['happy','tickle','roll'].includes(mode);

  function shape(ctx,path,fill,stroke=ink,width=3) {
    ctx.beginPath();
    path(ctx);
    if (fill) { ctx.fillStyle=fill;ctx.fill(); }
    if (stroke) { ctx.strokeStyle=stroke;ctx.lineWidth=width;ctx.stroke(); }
  }
  function oval(ctx,x,y,rx,ry,fill,stroke=ink,width=3,angle=0) {
    shape(ctx,c=>c.ellipse(x,y,rx,ry,angle,0,Math.PI*2),fill,stroke,width);
  }
  function round(ctx,x,y,w,h,r,fill,stroke=null,width=2) {
    shape(ctx,c=>{
      if (typeof c.roundRect==='function') {
        c.roundRect(x,y,w,h,r);
        return;
      }
      // Older Android WebViews lack roundRect. Keep drawing with the same corner radius.
      const radius=Math.min(r,w/2,h/2);
      const right=x+w,bottom=y+h;
      c.moveTo(x+radius,y);
      c.arcTo(right,y,right,bottom,radius);
      c.arcTo(right,bottom,x,bottom,radius);
      c.arcTo(x,bottom,x,y,radius);
      c.arcTo(x,y,right,y,radius);
      c.closePath();
    },fill,stroke,width);
  }
  function line(ctx,path,color=ink,width=2) { shape(ctx,path,null,color,width); }

  function mix(a,b,ratio) {
    const from=parseInt(a.slice(1),16),to=parseInt(b.slice(1),16);
    const rgb=[16,8,0].map(shift=>{
      const x=(from>>shift)&255,y=(to>>shift)&255;
      return Math.round(x+(y-x)*ratio).toString(16).padStart(2,'0');
    });
    return '#'+rgb.join('');
  }
  function gradient(ctx,x1,y1,x2,y2,top,bottom) {
    const result=ctx.createLinearGradient(x1,y1,x2,y2);
    result.addColorStop(0,top);
    result.addColorStop(1,bottom);
    return result;
  }
  function coat(ctx,top,bottom,p) {
    const fill=ctx.createLinearGradient(-24,top,20,bottom);
    fill.addColorStop(0,mix(p.fur,p.light,.58));
    fill.addColorStop(.47,p.fur);
    fill.addColorStop(1,p.shade);
    return fill;
  }

  function catSilhouette(c) {
    c.moveTo(-63,-17);
    c.bezierCurveTo(-69,-32,-68,-59,-62,-68);
    c.bezierCurveTo(-59,-73,-42,-61,-33,-48);
    c.bezierCurveTo(-23,-52,-12,-53,-7,-52);
    c.lineTo(-2,-55);c.lineTo(3,-52);c.lineTo(10,-54);c.lineTo(12,-51);
    c.quadraticCurveTo(24,-52,34,-47);
    c.bezierCurveTo(44,-59,60,-72,63,-66);
    c.bezierCurveTo(69,-56,70,-32,64,-17);
    c.bezierCurveTo(77,-3,79,12,69,25);
    c.bezierCurveTo(55,47,22,48,0,48);
    c.bezierCurveTo(-24,48,-57,46,-70,26);
    c.bezierCurveTo(-79,13,-77,-4,-63,-17);
    c.closePath();
  }

  function catMarkings(c,p,id) {
    c.save();c.beginPath();catSilhouette(c);c.clip();
    if (id==='calico') {
      shape(c,k=>{
        k.moveTo(-76,-75);k.lineTo(-13,-76);k.bezierCurveTo(-25,-64,-16,-34,-36,-15);
        k.quadraticCurveTo(-54,2,-73,-11);k.closePath();
      },gradient(c,-42,-64,-38,0,'#64505a','#3c333d'),null);
      shape(c,k=>{
        k.moveTo(72,-72);k.lineTo(32,-68);k.bezierCurveTo(24,-53,26,-35,44,-16);
        k.quadraticCurveTo(66,3,77,-7);k.closePath();
      },gradient(c,45,-66,58,0,'#f7b66e','#dc844b'),null);
    }
    if (id==='orange') {
      const marking=mix(p.shade,'#9b492b',.2);
      for (const x of [-22,0,22]) shape(c,k=>{
        k.moveTo(x-4,-54);k.quadraticCurveTo(x*.8+6,-45,x*.72,-29);
        k.quadraticCurveTo(x*.8-6,-37,x-4,-54);k.closePath();
      },marking,null);
      for (const s of [-1,1]) {
        line(c,k=>{k.moveTo(s*68,0);k.quadraticCurveTo(s*58,1,s*52,5);},marking,3.5);
        line(c,k=>{k.moveTo(s*72,10);k.quadraticCurveTo(s*62,11,s*56,15);},marking,3);
      }
    }
    if (id!=='black') {
      const muzzle=c.createRadialGradient(0,26,4,0,23,47);
      muzzle.addColorStop(0,mix(p.light,'#ffffff',.56));
      muzzle.addColorStop(1,'#fff5e300');
      oval(c,0,24,49,25,muzzle,null);
    }
    c.restore();
  }

  function catEye(c,x,mode,p,blink) {
    const side=Math.sign(x);
    if (isHappy(mode)||blink) {
      line(c,k=>{k.moveTo(x-10,-1);k.quadraticCurveTo(x,-19,x+10,-1);},ink,3.5);
      return;
    }
    const angry=mode==='rage';
    const outline=k=>{
      k.moveTo(x-12,-2+(angry&&side<0?-6:0));
      k.bezierCurveTo(x-12,-22,x+13,-23,x+13,-3+(angry&&side>0?-5:0));
      k.bezierCurveTo(x+13,15,x-11,16,x-12,-2+(angry&&side<0?-6:0));
      k.closePath();
    };
    shape(c,outline,gradient(c,x,-15,x,11,mix(p.eyes,'#a55726',.22),mix(p.eyes,'#fff2b2',.39)),ink,2.5);
    oval(c,x+1,-3,angry?3.4:5.1,10,'#20191e',null);
    oval(c,x-2,-8,2.1,3.4,'#fff9ef',null,0,.25);
    oval(c,x+4,1,1,1.5,'#fff9ef9a',null);
    if (angry) line(c,k=>{k.moveTo(x-13,-19+side*4);k.lineTo(x+13,-19-side*4);},ink,4);
  }

  function catHead(c,p,mode,t,id) {
    shape(c,catSilhouette,coat(c,-69,51,p),null);
    catMarkings(c,p,id);
    for (const side of [-1,1]) {
      c.save();c.scale(side,1);
      shape(c,k=>{
        k.moveTo(40,-46);k.quadraticCurveTo(51,-57,61,-63);
        k.quadraticCurveTo(64,-53,61,-31);k.quadraticCurveTo(53,-39,40,-46);
      },gradient(c,53,-63,55,-32,p.ear,mix(p.ear,p.shade,.44)),ink,1.6);
      line(c,k=>{k.moveTo(50,-45);k.quadraticCurveTo(55,-45,59,-41);},mix(p.ear,'#ffffff',.23),1.25);
      c.restore();
    }
    shape(c,catSilhouette,null,ink,bodyOutline);
    const blink=mode==='idle'&&t%4700>4520;
    for (const x of [-29,29]) catEye(c,x,mode,p,blink);
    const nose=id==='black'?'#292329':'#b96b73';
    shape(c,k=>{
      k.moveTo(-5,12);k.quadraticCurveTo(0,9,5,12);
      k.quadraticCurveTo(4,16,0,17);k.quadraticCurveTo(-4,16,-5,12);k.closePath();
    },nose,ink,1.1);
    if (mode==='rage'||isHappy(mode)) {
      const opening=mode==='rage'?12+Math.sin(t*.021)*3.5:7.5;
      oval(c,0,23,mode==='rage'?13.5:10,opening,'#523039',ink,2.3);
      oval(c,1,23+opening*.48,opening*.59,opening*.31,'#e4919c',null);
    } else {
      line(c,k=>{k.moveTo(0,17);k.lineTo(0,20);k.quadraticCurveTo(-6,28,-12,21);k.moveTo(0,20);k.quadraticCurveTo(7,28,13,21);},ink,1.8);
    }
    const whisker=id==='black'?'#1b171e':'#79626b';
    for (const side of [-1,1]) {
      for (let i=0;i<3;i++) line(c,k=>{
        k.moveTo(side*(48+i),17+i*4);
        k.quadraticCurveTo(side*69,7+i*10,side*(81-i*4),9+i*13);
      },whisker,1.1);
    }
  }

  function guineaSilhouette(c) {
    c.moveTo(0,-54);
    c.bezierCurveTo(35,-55,63,-38,71,-12);
    c.bezierCurveTo(80,9,70,43,48,52);
    c.bezierCurveTo(24,64,-25,64,-48,52);
    c.bezierCurveTo(-72,43,-80,9,-71,-12);
    c.bezierCurveTo(-64,-38,-35,-54,0,-54);
    c.closePath();
  }

  function guineaHead(c,p,mode,t) {
    const fur=coat(c,-64,68,p);
    shape(c,guineaSilhouette,fur,null);
    c.save();c.beginPath();guineaSilhouette(c);c.clip();
    for (const side of [-1,1]) {
      c.save();c.scale(side,1);
      const tan=gradient(c,39,-48,58,31,'#d6a06f','#f4d6af');
      shape(c,k=>{
        k.moveTo(6,-59);k.bezierCurveTo(25,-39,24,-17,38,-4);
        k.bezierCurveTo(53,9,53,21,70,27);k.lineTo(91,-46);k.closePath();
      },tan,null);
      for (let i=0;i<7;i++) line(c,k=>{
        const x=20+i*6;
        k.moveTo(x,-34+i*2);k.quadraticCurveTo(x+3,-24+i*2,x+9,-18+i*2);
      },'#fff1d36b',1.2);
      c.restore();
    }
    const muzzle=c.createRadialGradient(0,35,4,0,28,49);
    muzzle.addColorStop(0,'#fff8e9');muzzle.addColorStop(1,'#fff5e900');
    oval(c,0,34,60,31,muzzle,null);
    c.restore();
    shape(c,guineaSilhouette,null,ink,bodyOutline);
    for (const side of [-1,1]) {
      c.save();c.scale(side,1);
      shape(c,k=>{
        k.moveTo(49,-29);k.quadraticCurveTo(68,-43,79,-30);
        k.bezierCurveTo(85,-21,80,-9,71,-6);
        k.quadraticCurveTo(61,-4,63,-16);k.quadraticCurveTo(59,-23,49,-29);
      },gradient(c,65,-34,67,-7,p.ear,'#c68173'),ink,2.3);
      line(c,k=>{k.moveTo(65,-27);k.quadraticCurveTo(74,-28,74,-16);},'#a76d66',1.4);
      c.restore();
    }
    shape(c,k=>{
      k.moveTo(-14,-48);k.bezierCurveTo(-4,-58,-7,-69,-25,-76);
      k.bezierCurveTo(-33,-78,-37,-76,-41,-72);
      k.bezierCurveTo(-35,-88,-8,-87,3,-72);
      k.quadraticCurveTo(12,-62,11,-50);
    },gradient(c,-20,-83,4,-48,'#eac094','#c58e65'),ink,2.5);
    line(c,k=>{k.moveTo(2,-62);k.lineTo(8,-64);},'#d1bab7',3);

    for (const side of [-1,1]) {
      const x=side*38;
      if (isHappy(mode)||(mode==='idle'&&t%5000>4820)) {
        line(c,k=>{k.moveTo(x-7,-5);k.quadraticCurveTo(x,-16,x+7,-5);},'#59423d',2.5);
      } else {
        oval(c,x,-6,7.3,9.6,'#38292a',ink,1.6,side*.18);
        oval(c,x-2,-9,2.2,3,'#fcf3df',null,0,side*.18);
        if (mode==='rage') line(c,k=>{k.moveTo(x-8,-19+side*3);k.lineTo(x+8,-19-side*3);},'#58413e',2.8);
      }
      for (let i=0;i<4;i++) line(c,k=>{
        k.moveTo(side*(19+i*2),17+i*4);
        k.quadraticCurveTo(side*47,12+i*6,side*(73+i*2),13+i*10);
      },'#fff8e5c7',.95);
    }
    shape(c,k=>{
      k.moveTo(-11,12);k.quadraticCurveTo(-7,5,0,9);
      k.quadraticCurveTo(7,5,11,12);k.quadraticCurveTo(5,13,2,21);
      k.quadraticCurveTo(0,24,-2,21);k.quadraticCurveTo(-6,14,-11,12);k.closePath();
    },gradient(c,0,8,0,24,'#e5a09b','#ba756f'),'#b67c6d',1.3);
    if (mode==='rage'||isHappy(mode)) {
      oval(c,0,32,mode==='rage'?9:6,mode==='rage'?9+Math.sin(t*.023)*2:5,'#64383b','#583d38',1.8);
      if (mode==='rage') round(c,-3.7,27,7.4,4.5,1.3,'#fff2db');
    } else line(c,k=>{k.moveTo(0,22);k.lineTo(0,29);k.quadraticCurveTo(-5,33,-9,30);k.moveTo(0,29);k.quadraticCurveTo(5,33,9,30);},'#9b6c63',1.6);
  }

  function head(c,p,mode,t,id) {
    if (p.kind==='guinea') guineaHead(c,p,mode,t);
    else catHead(c,p,mode,t,id);
  }

  function body(c,p,id,x,reverse) {
    c.save();c.translate(x,207);
    if (reverse) c.scale(-1,1);
    const guinea=p.kind==='guinea';
    if (!guinea) {
      const tail=k=>{k.moveTo(53,24);k.bezierCurveTo(99,26,113,4,107,-21);k.bezierCurveTo(105,-32,105,-42,119,-45);};
      line(c,tail,ink,24);line(c,tail,coat(c,-48,35,p),17);
      if (id==='orange'||id==='calico') line(c,k=>{k.moveTo(106,-23);k.bezierCurveTo(103,-34,109,-44,119,-45);},id==='calico'?'#51424b':p.shade,15);
    }
    const torso=k=>{
      k.moveTo(0,-51);
      k.bezierCurveTo(guinea?49:38,-51,guinea?79:62,-24,guinea?85:65,6);
      k.bezierCurveTo(guinea?95:75,42,49,55,0,55);
      k.bezierCurveTo(-49,55,guinea?-95:-75,42,guinea?-85:-65,6);
      k.bezierCurveTo(guinea?-79:-62,-24,guinea?-49:-38,-51,0,-51);
      k.closePath();
    };
    shape(c,torso,coat(c,-52,58,p),ink,bodyOutline);
    const chest=c.createRadialGradient(0,-10,3,0,16,64);
    chest.addColorStop(0,mix(p.light,'#ffffff',guinea?.41:.12));chest.addColorStop(1,p.fur+'00');
    oval(c,0,10,guinea?62:46,37,chest,null);
    if (guinea) {
      for (const side of [-1,1]) {
        line(c,k=>{k.moveTo(side*48,-7);k.quadraticCurveTo(side*54,1,side*52,9);},'#eacba7',2);
        line(c,k=>{k.moveTo(side*55,-4);k.quadraticCurveTo(side*61,4,side*59,12);},'#f8e3c6',1.5);
      }
    }
    c.restore();
  }

  function paw(c,p,x,y,angle=0) {
    c.save();c.translate(x,y);c.rotate(angle);
    if (p.kind==='guinea') {
      oval(c,0,0,15,10,gradient(c,0,-8,0,11,'#f5d5be','#d89a8e'),ink,2.8);
      for (const n of [-7,0,7]) {
        line(c,k=>{k.moveTo(n,2);k.quadraticCurveTo(n+1,6,n,9);},'#a46c68',1.3);
        oval(c,n,10,1.5,2.3,'#fff2de',null);
      }
    } else {
      oval(c,0,0,20,12,gradient(c,-2,-10,3,12,mix(p.fur,p.light,.46),p.shade),ink,3.5);
      for (const n of [-8,0,8]) line(c,k=>{k.moveTo(n,4);k.quadraticCurveTo(n+1,6,n,10);},mix(p.shade,ink,.61),1.45);
    }
    c.restore();
  }

  globalThis.CyberArt={ink,shape,oval,round,line,mix,gradient,head,body,paw};
})();
