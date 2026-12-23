const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('cheapgeist', {
  call: (method, ...args) => ipcRenderer.invoke('api', method, args).then((r) => { if (r.error) throw new Error(r.error); return r.value; }),
  on: (fn) => { const h = (_, chat, e) => fn(chat, e); ipcRenderer.on('ev', h); return () => ipcRenderer.removeListener('ev', h); },
  platform: process.platform,
});
