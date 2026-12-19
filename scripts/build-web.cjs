'use strict';
const {cpSync,existsSync,mkdirSync,readFileSync,rmSync,writeFileSync}=require('node:fs');
const path=require('node:path');

const source=path.join(__dirname,'..','app');
const website=path.join(__dirname,'..','website');
const output=path.join(__dirname,'..','dist','web');
const files=[
  'style.css','model.js','art.js','desk-stickers.js','scene.js','mahjong-sample.js','key-audio.js','desk-play.js','desk-tools-ui.js','ui.js',
  'assets/wechat-pay.jpg','assets/alipay.jpg','assets/baixiaochun.png','assets/baixiaochun.mp3','assets/purr.wav'
];
function formatDemo(html) {
  return html
    .replace('<title>Cyberpet</title>','<title>在线试玩 · Cyberpet</title>\n<link rel="stylesheet" href="demo-nav.css">')
    .replace('<body>','<body>\n<a class="web-home" href="./">← 返回 Cyberpet 官网</a>');
}

function buildWeb() {
  mkdirSync(path.join(output,'assets'),{recursive:true});
  for (const file of files) cpSync(path.join(source,file),path.join(output,file));
  const entry=path.join(source,'index.html');
  if (existsSync(website)) {
    cpSync(website,output,{recursive:true});
    writeFileSync(path.join(output,'demo.html'),formatDemo(readFileSync(entry,'utf8')));
  } else {
    cpSync(entry,path.join(output,'index.html'));
  }
  // Remove the PHP deployment copies made by earlier web builds.
  for (const file of ['server/cyberpet-install.php','server/README.md']) {
    rmSync(path.join(output,file),{force:true});
  }
  console.log(output);
}

module.exports={webFiles:files,formatDemo};
if (require.main===module) buildWeb();
