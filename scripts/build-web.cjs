'use strict';
const {cpSync,mkdirSync}=require('node:fs');
const path=require('node:path');

const source=path.join(__dirname,'..','app');
const output=path.join(__dirname,'..','dist','web');
const files=[
  'index.html','style.css','model.js','art.js','scene.js','mahjong-sample.js','key-audio.js','ui.js',
  'assets/wechat-pay.jpg','assets/alipay.jpg'
];
mkdirSync(path.join(output,'assets'),{recursive:true});
for (const file of files) cpSync(path.join(source,file),path.join(output,file));
console.log(output);
