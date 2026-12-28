const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('petHost', {
  settings: () => ipcRenderer.invoke('pet:settings'),
  saveSnapshot: snap => ipcRenderer.send('pet:save-snapshot', snap),
  setIgnoreMouse: ignore => ipcRenderer.send('pet:set-ignore', ignore),
  walkBy: dx => ipcRenderer.send('pet:walk-by', dx),
  dragStart: () => ipcRenderer.send('pet:drag-start'),
  dragEnd: () => ipcRenderer.send('pet:drag-end'),
  setMenuModel: model => ipcRenderer.send('pet:menu-model', model),
  showMenu: () => ipcRenderer.send('pet:show-menu'),
  onCommand: cb => { ipcRenderer.on('pet:command', (_e, cmd) => cb(cmd)); },
});
