// Desktop pet: transparent, frameless, always-on-top window that hosts the
// shared web avatar. A tiny local HTTP server serves the repo so the page can
// use ES modules and fetch() exactly like in the browser.

const { app, BrowserWindow, ipcMain, Menu, Tray, screen, nativeImage, dialog } = require('electron');
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const SETTINGS_FILE = () => path.join(app.getPath('userData'), 'pet-settings.json');
const BASE_W = 220, BASE_H = 250;
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.glb': 'model/gltf-binary' };

let win, tray, settings, dragTimer, menuModel = null;

function loadSettings() {
  try { return { mode: '2d', size: 1, snapshot: null, ...JSON.parse(fs.readFileSync(SETTINGS_FILE(), 'utf8')) }; }
  catch { return { mode: '2d', size: 1, snapshot: null }; }
}
function saveSettings() { fs.mkdirSync(path.dirname(SETTINGS_FILE()), { recursive: true }); fs.writeFileSync(SETTINGS_FILE(), JSON.stringify(settings, null, 2)); }

function startServer() {
  return new Promise(resolve => {
    const srv = http.createServer((req, res) => {
      const rel = decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/^\/+/, '');
      const file = path.resolve(ROOT, rel || 'index.html');
      if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
      fs.readFile(file, (err, data) => {
        if (err) { res.writeHead(404); return res.end(); }
        res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
        res.end(data);
      });
    });
    srv.listen(0, '127.0.0.1', () => resolve(srv.address().port));
  });
}

function winSize() { return [Math.round(BASE_W * settings.size), Math.round(BASE_H * settings.size)]; }

function createWindow(port) {
  const [w, h] = winSize();
  const wa = screen.getPrimaryDisplay().workArea;
  win = new BrowserWindow({
    width: w, height: h,
    x: settings.x ?? wa.x + wa.width - w - 40, y: settings.y ?? wa.y + wa.height - h,
    transparent: true, frame: false, resizable: false, hasShadow: false,
    alwaysOnTop: true, skipTaskbar: true, focusable: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js') },
  });
  win.setAlwaysOnTop(true, 'floating');
  win.setIgnoreMouseEvents(true, { forward: true });
  win.loadURL(`http://127.0.0.1:${port}/apps/desktop-pet/pet.html`);
  win.on('moved', () => { const [x, y] = win.getPosition(); settings.x = x; settings.y = y; saveSettings(); });
}

function clampToWorkArea(x, y) {
  const [w, h] = win.getSize();
  const wa = screen.getDisplayNearestPoint({ x: x + w / 2, y: y + h / 2 }).workArea;
  return [Math.max(wa.x - w * 0.3, Math.min(wa.x + wa.width - w * 0.7, x)), Math.max(wa.y, Math.min(wa.y + wa.height - h, y))];
}

function buildMenu() {
  const send = cmd => win?.webContents.send('pet:command', cmd);
  const m = menuModel || { expressions: [], actions: [], equipment: {}, state: {} };
  const slotNames = { head: '頭部', face: '臉部', neck: '脖子', back: '背部', handR: '右手', handL: '左手' };
  return Menu.buildFromTemplate([
    { label: '說句話', click: () => send({ type: 'talk' }) },
    { label: '表情', submenu: m.expressions.map(([id, name]) => ({ label: name, click: () => send({ type: 'expression', id }) })) },
    { label: '動作', submenu: m.actions.map(([id, name]) => ({ label: name, click: () => send({ type: 'action', id }) })) },
    {
      label: '裝備', submenu: Object.entries(m.equipment).map(([slot, items]) => ({
        label: slotNames[slot] || slot,
        submenu: [{ label: '（無）', type: 'radio', checked: !m.state.equipment?.[slot], click: () => send({ type: 'equip', slot, id: null }) },
          ...items.map(([id, name]) => ({ label: name, type: 'radio', checked: m.state.equipment?.[slot] === id, click: () => send({ type: 'equip', slot, id }) }))],
      })),
    },
    { type: 'separator' },
    { label: '2D', type: 'radio', checked: settings.mode === '2d', click: () => { settings.mode = '2d'; saveSettings(); send({ type: 'mode', mode: '2d' }); } },
    { label: '3D', type: 'radio', checked: settings.mode === '3d', click: () => { settings.mode = '3d'; saveSettings(); send({ type: 'mode', mode: '3d' }); } },
    {
      label: '大小', submenu: [0.6, 0.8, 1, 1.3, 1.6, 2].map(s => ({
        label: `${Math.round(s * 100)}%`, type: 'radio', checked: settings.size === s,
        click: () => { settings.size = s; saveSettings(); const [w, h] = winSize(); win.setSize(w, h); },
      })),
    },
    { label: '會走動', type: 'checkbox', checked: settings.walk !== false, click: i => { settings.walk = i.checked; saveSettings(); send({ type: 'walk', enabled: i.checked }); } },
    { type: 'separator' },
    { label: '匯入客製設定（snapshot.json）…', click: importSnapshot },
    { label: '開發者工具', click: () => win.webContents.openDevTools({ mode: 'detach' }) },
    { label: '重新載入', click: () => win.reload() },
    { label: '結束', click: () => app.quit() },
  ]);
}

async function importSnapshot() {
  const r = await dialog.showOpenDialog({ filters: [{ name: 'JSON', extensions: ['json'] }], properties: ['openFile'] });
  if (r.canceled || !r.filePaths[0]) return;
  settings.snapshot = JSON.parse(fs.readFileSync(r.filePaths[0], 'utf8'));
  saveSettings();
  win.webContents.send('pet:command', { type: 'snapshot', snapshot: settings.snapshot });
}

function setupIPC() {
  ipcMain.handle('pet:settings', () => settings);
  ipcMain.on('pet:save-snapshot', (_e, snap) => { settings.snapshot = snap; saveSettings(); });
  ipcMain.on('pet:set-ignore', (_e, ignore) => win?.setIgnoreMouseEvents(ignore, { forward: true }));
  ipcMain.on('pet:move-by', (_e, dx, dy) => {
    const [x, y] = win.getPosition();
    const [nx, ny] = clampToWorkArea(x + dx, y + dy);
    win.setPosition(Math.round(nx), Math.round(ny));
    if (Math.round(nx) !== Math.round(x + dx)) win.webContents.send('pet:command', { type: 'edge' });
  });
  ipcMain.on('pet:drag-start', () => {
    const c = screen.getCursorScreenPoint(), [x, y] = win.getPosition();
    const off = { x: c.x - x, y: c.y - y };
    clearInterval(dragTimer);
    dragTimer = setInterval(() => {
      const p = screen.getCursorScreenPoint();
      win.setPosition(Math.round(p.x - off.x), Math.round(p.y - off.y));
    }, 16);
  });
  ipcMain.on('pet:drag-end', () => {
    clearInterval(dragTimer);
    const [x, y] = win.getPosition();
    const [nx, ny] = clampToWorkArea(x, y);
    win.setPosition(Math.round(nx), Math.round(ny));
  });
  ipcMain.on('pet:menu-model', (_e, model) => { menuModel = model; tray?.setContextMenu(buildMenu()); });
  ipcMain.on('pet:show-menu', () => buildMenu().popup({ window: win }));
}

function createTray() {
  tray = new Tray(nativeImage.createFromPath(path.join(__dirname, 'icon.png')));
  tray.setToolTip('Avatar 桌寵');
  tray.setContextMenu(buildMenu());
}

app.whenReady().then(async () => {
  settings = loadSettings();
  setupIPC();
  const port = await startServer();
  createWindow(port);
  createTray();
});
app.on('window-all-closed', () => app.quit());
