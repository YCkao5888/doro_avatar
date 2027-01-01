const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('petHost', {
  settings: () => ipcRenderer.invoke('pet:settings'),
  saveSnapshot: snap => ipcRenderer.send('pet:save-snapshot', snap),
  setBody: box => ipcRenderer.send('pet:body', box),
  setIgnoreMouse: ignore => ipcRenderer.send('pet:set-ignore', ignore),
  setAsleep: asleep => ipcRenderer.send('pet:asleep', asleep),
  walkBy: (dx, reach) => ipcRenderer.send('pet:walk-by', dx, reach),
  dragStart: () => ipcRenderer.send('pet:drag-start'),
  dragEnd: () => ipcRenderer.send('pet:drag-end'),
  setMenuModel: model => ipcRenderer.send('pet:menu-model', model),
  openCard: () => ipcRenderer.send('pet:open-card'),
  hover: () => ipcRenderer.send('pet:hover'),
  stopPlay: () => ipcRenderer.send('pet:stop-play'),
  dropFood: ok => ipcRenderer.send('pet:drop-food', ok),
  ball: what => ipcRenderer.send('pet:ball', what),
  showMenu: () => ipcRenderer.send('pet:show-menu'),
  onCommand: cb => { ipcRenderer.on('pet:command', (_e, cmd) => cb(cmd)); },
});
