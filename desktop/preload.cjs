'use strict';
const {contextBridge, ipcRenderer} = require('electron');
contextBridge.exposeInMainWorld('cyberpet', {
  platform:process.platform,
  get:()=>ipcRenderer.invoke('get'),
  patch:values=>ipcRenderer.invoke('patch',values),
  asset:id=>'cyberpet://local/'+encodeURIComponent(id),
  importMedia:kind=>ipcRenderer.invoke('import',kind),
  localInput:event=>ipcRenderer.send('localInput',event),
  action:(name,x,y)=>ipcRenderer.send('action',name,x,y),
  listen:callback=>ipcRenderer.on('event',(_,value)=>callback(value))
});
