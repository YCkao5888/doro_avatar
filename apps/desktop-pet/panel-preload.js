const { contextBridge, ipcRenderer } = require('electron');

const call = name => (...a) => ipcRenderer.invoke(`assistant:${name}`, ...a);
contextBridge.exposeInMainWorld('assistantHost', {
  state: call('state'), dispatch: call('dispatch'), undo: call('undo'), ask: call('ask'), copy: call('copy'),
  settings: call('settings'), saveSettings: call('save-settings'), testModel: call('test-model'),
  putNote: call('put-note'), removeNote: call('remove-note'), restoreNote: call('restore-note'),
  openPanel: call('open-panel'), closeCard: call('close-card'), shrink: call('shrink'), about: call('about'), focus: call('focus'), testCalendar: call('test-calendar'), cardHeight: call('card-height'),
  onCardShown: cb => { ipcRenderer.on('assistant:card-shown', (_e, o) => cb(o)); },
  onState: cb => { ipcRenderer.on('assistant:state', (_e, s) => cb(s)); },
  onSay: cb => { ipcRenderer.on('assistant:say', (_e, t) => cb(t)); },
});
