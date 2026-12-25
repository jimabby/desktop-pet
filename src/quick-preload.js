'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('quick', {
  listen: cb => ipcRenderer.on('quick:view', (_event, view) => cb(view)),
  choose: (action, key, id) => ipcRenderer.invoke('quick:choose', action, key, id)
});
