'use strict';

const threshold=3;
const clamp=(value,min,max)=>Math.min(Math.max(value,min),max);

function edgeSide(window,display) {
  const left=Math.abs(window.x-display.x);
  const right=Math.abs(display.x+display.width-window.x-window.width);
  if (Math.min(left,right)>threshold) return null;
  return left<=right?'left':'right';
}

function peekBounds(display,anchorY,side,expanded) {
  const {bounds,workArea}=display;
  const width=Math.min(bounds.width,expanded?470:260);
  const height=Math.min(workArea.height,430);
  return {x:side==='left'?bounds.x:bounds.x+bounds.width-width,
    y:clamp(Math.round(anchorY-height/2),workArea.y,workArea.y+workArea.height-height),width,height};
}

module.exports={edgeSide,peekBounds};
