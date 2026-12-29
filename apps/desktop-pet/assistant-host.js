// Runs the assistant and its features in the main process: files, model settings, the
// window, and reminders. The pet only hears about moods (see onMood), never about to-dos.

const { BrowserWindow, Notification, clipboard, ipcMain, powerMonitor, safeStorage, screen } = require('electron');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

/** JSON file that is never half written. A damaged one is kept aside instead of being overwritten. */
function jsonFile(file) {
  return {
    load() {
      let text;
      try { text = fs.readFileSync(file, 'utf8'); } catch (e) { if (e.code === 'ENOENT') return null; throw e; }
      try { return JSON.parse(text); }
      catch { fs.renameSync(file, `${file}.broken-${Date.now()}`); return null; }
    },
    save(data) {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file + '.tmp', JSON.stringify(data, null, 2));
      fs.renameSync(file + '.tmp', file);
    },
  };
}

/**
 * @param {{root: string, origin: string, dir: string, icon: string, anchor: () => Electron.Rectangle, onMood: (mood: string, say?: string) => void}} o
 *   root: folder with the web files; dir: where the data is kept; anchor: the pet's window, to open next to it
 */
async function createAssistantHost({ root, origin, dir, icon, anchor, onMood }) {
  const load = p => import(pathToFileURL(path.join(root, p)).href);
  const [{ createAssistant }, { createClient, cleanBaseUrl }, { createTodoFeature }] = await Promise.all(
    ['packages/assistant/assistant.js', 'packages/assistant/openai-client.js', 'features/todo/feature.js'].map(load));

  let win = null;
  const tell = (ch, ...a) => { if (win && !win.isDestroyed()) win.webContents.send(`assistant:${ch}`, ...a); };

  // ---------- model settings ----------
  const settingsFile = jsonFile(path.join(dir, 'settings.json')), saved = settingsFile.load();
  const text = v => (typeof v === 'string' ? v.trim().slice(0, 500) : '');
  let config = { baseUrl: cleanBaseUrl(saved?.baseUrl) ?? '', model: text(saved?.model), key: text(saved?.key) };
  /** The key is stored encrypted for this user account. */
  const apiKey = () => { try { return config.key ? safeStorage.decryptString(Buffer.from(config.key, 'base64')) : ''; } catch { return ''; } };
  let client = createClient({ ...config, apiKey: apiKey() });

  // ---------- features: to add one, create it here ----------
  const todoFile = jsonFile(path.join(dir, 'todo.json'));
  const todo = createTodoFeature({ data: todoFile.load(), save: d => todoFile.save(d) });
  const assistant = createAssistant({ features: [todo], model: () => client });
  const state = () => ({ items: todo.store.items, canUndo: todo.store.canUndo });
  todo.store.onChange(() => tell('state', state()));

  // ---------- window ----------
  function open({ focus = true } = {}) {
    if (win) { if (win.isMinimized()) win.restore(); if (focus) win.show(); else win.showInactive(); return; }
    const a = anchor(), area = screen.getDisplayMatching(a).workArea, width = Math.min(440, area.width), height = Math.min(660, area.height);
    const left = a.x + a.width / 2 > area.x + area.width / 2; // on the roomier side of the pet
    const lim = (v, lo, hi) => Math.round(Math.max(lo, Math.min(hi, v)));
    win = new BrowserWindow({
      width, height, minWidth: 340, minHeight: 420, title: '嘟嚕的代辦', icon, show: false,
      x: lim(left ? a.x - width : a.x + a.width, area.x, area.x + area.width - width), y: lim(a.y + a.height - height, area.y, area.y + area.height - height),
      webPreferences: { preload: path.join(__dirname, 'panel-preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, webviewTag: false },
    });
    win.removeMenu();
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', e => e.preventDefault());
    win.once('ready-to-show', () => (focus ? win.show() : win.showInactive()));
    win.on('closed', () => { win = null; });
    win.loadURL(`${origin}/apps/desktop-pet/panel.html`);
  }

  // ---------- reminders ----------
  function checkReminders() {
    let due;
    try { due = todo.store.takeDue(); } catch (e) { return console.error('提醒檢查失敗', e); }
    if (!due.length) return;
    const names = due.slice(0, 5).map(i => i.title), more = due.length > 5 ? `…等 ${due.length} 件` : '';
    const line = `${due.length === 1 ? `該做「${names[0]}」囉！` : `有 ${due.length} 件事時間到了：\n${names.join('\n')}${more}`}`;
    onMood('remind', line.length > 80 ? `有 ${due.length} 件事時間到了喔！` : line);
    tell('say', `⏰ ${line}`);
    const fallback = () => { open({ focus: false }); }; // the system shows no notifications
    if (!Notification.isSupported()) return fallback();
    const n = new Notification({ title: '嘟嚕提醒你', body: names.join('\n') + more, icon });
    notes.add(n); // keep it alive, or a click after garbage collection does nothing
    n.on('click', () => open()); n.on('failed', fallback); n.on('close', () => notes.delete(n));
    n.show();
  }
  const notes = new Set();
  const timer = setInterval(checkReminders, 10000);
  powerMonitor.on('resume', checkReminders);
  setTimeout(checkReminders, 3000); // what came due while the pet was not running

  // ---------- messages from the window ----------
  const handle = (ch, fn) => ipcMain.handle(`assistant:${ch}`, (e, ...a) => {
    if (!win || e.senderFrame !== win.webContents.mainFrame || e.senderFrame.origin !== origin) throw new Error('not allowed');
    return fn(...a);
  });
  handle('state', state);
  handle('dispatch', ops => {
    const list = [ops].flat();
    try { todo.store.dispatch(list); } catch (e) { return e.message; }
    if (list.some(o => o?.type === 'done' && o.done)) onMood('cheer');
    return null;
  });
  handle('undo', () => { todo.store.undo(); });
  handle('copy', t => clipboard.writeText(String(t).slice(0, 500000)));
  handle('ask', async t => {
    onMood('think');
    const r = await assistant.ask(t);
    onMood(r.mood ?? 'calm');
    return r;
  });
  handle('settings', () => ({ baseUrl: config.baseUrl, model: config.model, hasKey: !!config.key }));
  /** The saved key is used only for the saved server, so a new address cannot receive it. */
  const keyFor = s => text(s?.apiKey) || (cleanBaseUrl(s?.baseUrl) === config.baseUrl ? apiKey() : '');
  handle('test-model', async s => {
    try { return { models: await createClient({ baseUrl: s?.baseUrl, apiKey: keyFor(s) }).models() }; }
    catch (e) { return { error: e.message }; }
  });
  handle('save-settings', s => {
    const baseUrl = text(s?.baseUrl) ? cleanBaseUrl(s.baseUrl) : '';
    if (baseUrl === null) return '位址要以 http:// 或 https:// 開頭';
    const key = keyFor(s);
    if (key && !safeStorage.isEncryptionAvailable()) return '這台電腦無法安全儲存金鑰';
    config = { baseUrl, model: text(s.model), key: key ? safeStorage.encryptString(key).toString('base64') : '' };
    settingsFile.save(config);
    client = createClient({ ...config, apiKey: key });
    return null;
  });

  return { open, dispose() { clearInterval(timer); powerMonitor.off('resume', checkReminders); } };
}

module.exports = { createAssistantHost, jsonFile };
