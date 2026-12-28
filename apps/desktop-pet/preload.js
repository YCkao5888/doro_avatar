const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('petHost', {
  settings: () => ipcRenderer.invoke('pet:settings'),
  saveSnapshot: snap => ipcRenderer.send('pet:save-snapshot', snap),
  setIgnoreMouse: ignore => ipcRenderer.send('pet:set-ignore', ignore),
  moveBy: (dx, dy) => ipcRenderer.send('pet:move-by', dx, dy),
  dragStart: () => ipcRenderer.send('pet:drag-start'),
  dragEnd: () => ipcRenderer.send('pet:drag-end'),
  setMenuModel: model => ipcRenderer.send('pet:menu-model', model),
  showMenu: () => ipcRenderer.send('pet:show-menu'),
  onCommand: cb => ipcRenderer.on('pet:command', (_e, cmd) => cb(cmd)),
});
