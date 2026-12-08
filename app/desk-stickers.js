'use strict';
(() => {
  const stickers={
    welcome:{name:'桌角初见',hint:'收下见面贴纸',paper:'#f4c4d9',color:'#ac587c'},
    focus:{name:'专注开张',hint:'完成第一段专注',paper:'#d8ceff',color:'#7260b2'},
    break:{name:'暂停营业',hint:'完成一次五分钟休息',paper:'#d8ecc6',color:'#547a47'},
    routine:{name:'稳稳开工',hint:'累计完成五段专注',paper:'#ffe1ac',color:'#a36438'}
  };

  function draw(c,id,x,y,size) {
    const sticker=stickers[id];
    if (!sticker) return;
    const {oval,round,line,shape}=CyberArt;
    const {paper,color}=sticker;
    c.save();c.translate(x,y);c.scale(size/60,size/60);
    oval(c,0,1,26,25,'#17102078',null);
    oval(c,0,-1,25,25,'#fff4e3','#49334f',2.2);
    oval(c,0,-1,20,20,paper,color,1.4);
    if (id==='welcome') {
      oval(c,0,3,9,7,color,null);
      for (const [toeX,toeY] of [[-10,-3],[-4,-9],[4,-9],[10,-3]]) oval(c,toeX,toeY,3,4,color,null);
    } else if (id==='focus') {
      round(c,-10,-11,20,21,4,color,null);
      round(c,-6,-9,13,14,2,'#fff4ee',null);
      line(c,k=>{k.moveTo(-3,-2);k.lineTo(0,1);k.lineTo(5,-5);},color,2.3);
    } else if (id==='break') {
      oval(c,9,1,5,5,null,color,2);
      round(c,-10,-6,20,13,4,color,null);
      line(c,k=>{k.moveTo(-11,11);k.lineTo(11,11);k.moveTo(-2,-10);k.quadraticCurveTo(-6,-13,-2,-16);},color,2);
    } else {
      shape(c,k=>{
        k.moveTo(0,-14);k.lineTo(4,-4);k.lineTo(14,-4);k.lineTo(6,3);k.lineTo(9,13);
        k.lineTo(0,7);k.lineTo(-9,13);k.lineTo(-6,3);k.lineTo(-14,-4);k.lineTo(-4,-4);k.closePath();
      },color,null);
    }
    c.restore();
  }

  const api={stickers,draw};
  if (typeof module==='object'&&module.exports) module.exports=api;
  else globalThis.CyberStickers=api;
})();
