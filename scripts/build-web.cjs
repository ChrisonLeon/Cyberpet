'use strict';
const {cpSync,mkdirSync,rmSync}=require('node:fs');
const path=require('node:path');

const source=path.join(__dirname,'..','app');
const output=path.join(__dirname,'..','dist','web');
const files=[
  'index.html','style.css','model.js','art.js','desk-stickers.js','scene.js','mahjong-sample.js','key-audio.js','desk-play.js','desk-tools-ui.js','ui.js',
  'assets/wechat-pay.jpg','assets/alipay.jpg'
];
mkdirSync(path.join(output,'assets'),{recursive:true});
for (const file of files) cpSync(path.join(source,file),path.join(output,file));

// Remove the PHP deployment copies made by earlier web builds.
for (const file of ['server/cyberpet-install.php','server/README.md']) {
  rmSync(path.join(output,file),{force:true});
}
console.log(output);
