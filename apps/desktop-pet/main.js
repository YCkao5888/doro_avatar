// Desktop pet: transparent, frameless, always-on-top window that hosts the
// shared web avatar. A tiny server on 127.0.0.1 serves the web files so the page
// can use ES modules and fetch() exactly like in the browser.

const { app, BrowserWindow, ipcMain, Menu, Tray, screen, nativeImage, dialog, session } = require('electron');
const fs = require('fs');
const path = require('path');
const { startServer, clampToDisplays, cleanSnapshot, cleanSettings } = require('./lib.js');

const MAC = process.platform === 'darwin', WIN = process.platform === 'win32';
// Packaged: electron-builder copies the web files to resources/web (see package.json).
const ROOT = app.isPackaged ? path.join(process.resourcesPath, 'web') : path.resolve(__dirname, '..', '..');
const SETTINGS_FILE = () => path.join(app.getPath('userData'), 'pet-settings.json');
const BASE_W = 220, BASE_H = 250;

let win, tray, settings, origin, dragTimer, saveTimer, menuModel = null;

// ---------- settings ----------
function loadSettings() {
  try { return cleanSettings(JSON.parse(fs.readFileSync(SETTINGS_FILE(), 'utf8'))); }
  catch { return cleanSettings({}); }
}
function saveNow() {
  clearTimeout(saveTimer); saveTimer = null;
  const file = SETTINGS_FILE();
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file + '.tmp', JSON.stringify(settings, null, 2));
    fs.renameSync(file + '.tmp', file);
  } catch (e) { console.error('設定儲存失敗', e); }
}
function save() { saveTimer ??= setTimeout(saveNow, 500); } // walking changes the position every frame

// ---------- window ----------
const winSize = () => [Math.round(BASE_W * settings.size), Math.round(BASE_H * settings.size)];
const clamp = (x, y) => clampToDisplays(x, y, ...winSize(), screen.getAllDisplays().map(d => d.workArea));

/** The only place that moves the window. Sets the size too: position alone makes it grow on scaled Windows displays. */
function moveTo(x, y) {
  const [width, height] = winSize();
  settings.x = Math.round(x); settings.y = Math.round(y);
  win.setBounds({ x: settings.x, y: settings.y, width, height });
  save();
}
const keepVisible = () => { if (win && !dragTimer) moveTo(...clamp(settings.x, settings.y)); };

function createWindow() {
  const [width, height] = winSize();
  if (settings.x === null || settings.y === null) {
    const wa = screen.getPrimaryDisplay().workArea;
    settings.x = wa.x + wa.width - width - 40; settings.y = wa.y + wa.height - height;
  }
  [settings.x, settings.y] = clamp(settings.x, settings.y);
  win = new BrowserWindow({
    width, height, x: settings.x, y: settings.y, title: 'Doro Pet',
    show: false, transparent: true, frame: false, resizable: false, maximizable: false, minimizable: false,
    fullscreenable: false, hasShadow: false, alwaysOnTop: true, skipTaskbar: true,
    acceptFirstMouse: true,
    ...(MAC ? { type: 'panel' } : {}), // a panel can float over full-screen apps and does not take focus
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, sandbox: true, nodeIntegration: false, webviewTag: false, devTools: !app.isPackaged,
    },
  });
  win.setAlwaysOnTop(true, 'floating');
  // The app is already an accessory app (no Dock icon), so macOS need not change its type here.
  if (MAC) win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
  win.setIgnoreMouseEvents(true, { forward: true });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', e => e.preventDefault());
  win.once('ready-to-show', () => win.showInactive());
  win.on('show', refreshMenu);
  win.on('hide', refreshMenu);
  win.on('closed', () => { stopDrag(); win = null; });
  win.loadURL(`${origin}/apps/desktop-pet/pet.html`);
}

function showPet() { if (win) { keepVisible(); win.showInactive(); } }
const toggleVisible = () => (win?.isVisible() ? win.hide() : showPet());

function setSize(size) {
  const [w0, h0] = winSize();
  settings.size = size;
  const [w, h] = winSize();
  moveTo(...clamp(settings.x + (w0 - w) / 2, settings.y + h0 - h)); // keep the feet in place
  send({ type: 'size', size });
}

// ---------- launch at login (off by default, never changed unless the user clicks it) ----------
const loginItem = () => ({
  // the portable build runs from a temporary folder; register the .exe the user started
  ...(WIN ? { path: process.env.PORTABLE_EXECUTABLE_FILE || process.execPath, name: 'DoroPet' } : {}),
});
const opensAtLogin = () => app.isPackaged && app.getLoginItemSettings(loginItem()).openAtLogin;
function setOpenAtLogin(on) {
  app.setLoginItemSettings({ ...loginItem(), openAtLogin: on });
  refreshMenu();
}

// ---------- menu ----------
const send = cmd => win?.webContents.send('pet:command', cmd);

function buildMenu() {
  const m = menuModel || { expressions: [], actions: [], themes: [], slots: [], state: {} };
  const radios = (items, current, cmd) => items.map(([id, name]) => ({ label: name, type: 'radio', checked: id === current, click: () => send(cmd(id)) }));
  const mode = m.state.mode || settings.mode;
  const setMode = v => { settings.mode = v; save(); send({ type: 'mode', mode: v }); };
  return Menu.buildFromTemplate([
    { label: win?.isVisible() ? '隱藏嘟嚕' : '顯示嘟嚕', click: toggleVisible },
    { label: '說句話', click: () => send({ type: 'talk' }) },
    { type: 'separator' },
    { label: '表情', submenu: radios(m.expressions, m.state.expression, id => ({ type: 'expression', id })) },
    { label: '動作', submenu: m.actions.map(([id, name]) => ({ label: name, click: () => send({ type: 'action', id }) })) },
    {
      label: '裝備', submenu: m.slots.map(({ slot, label, items }) => ({
        label, submenu: radios([[null, '（無）'], ...items], m.state.equipment?.[slot] ?? null, id => ({ type: 'equip', slot, id })),
      })),
    },
    { label: '配色', submenu: radios(m.state.theme ? m.themes : [[null, '（自訂）'], ...m.themes], m.state.theme ?? null, id => ({ type: 'theme', id })) },
    { type: 'separator' },
    { label: '2D', type: 'radio', checked: mode === '2d', click: () => setMode('2d') },
    { label: '3D', type: 'radio', checked: mode === '3d', click: () => setMode('3d') },
    { type: 'separator' },
    {
      label: '大小', submenu: [0.6, 0.8, 1, 1.3, 1.6, 2].map(s => ({
        label: `${Math.round(s * 100)}%`, type: 'radio', checked: settings.size === s, click: () => setSize(s),
      })),
    },
    { label: '會走動', type: 'checkbox', checked: settings.walk, click: i => { settings.walk = i.checked; save(); send({ type: 'walk', enabled: i.checked }); } },
    {
      label: `滑鼠完全穿透（只能從${MAC ? '選單列' : '系統匣'}操作）`, type: 'checkbox', checked: settings.passThrough,
      click: i => { settings.passThrough = i.checked; save(); if (i.checked) stopDrag(); win?.setIgnoreMouseEvents(true, { forward: true }); refreshMenu(); },
    },
    { label: '登入時自動啟動', type: 'checkbox', checked: opensAtLogin(), enabled: app.isPackaged, click: i => setOpenAtLogin(i.checked) },
    { type: 'separator' },
    { label: '匯入客製設定（snapshot.json）…', click: importSnapshot },
    ...(app.isPackaged ? [] : [{ label: '開發者工具', click: () => win?.webContents.openDevTools({ mode: 'detach' }) }]),
    { label: '重新載入', click: () => win?.webContents.reload() },
    { label: '結束', click: () => app.quit() },
  ]);
}
function refreshMenu() { tray?.setContextMenu(buildMenu()); }

async function importSnapshot() {
  const r = await dialog.showOpenDialog({ filters: [{ name: 'JSON', extensions: ['json'] }], properties: ['openFile'] });
  if (r.canceled || !r.filePaths[0]) return;
  let snapshot = null;
  try { snapshot = cleanSnapshot(JSON.parse(fs.readFileSync(r.filePaths[0], 'utf8').replace(/^\uFEFF/, ''))); } catch { /* reported below */ }
  if (!snapshot) return dialog.showErrorBox('無法匯入', '這不是有效的 snapshot.json。請從角色工作室匯出後再試一次。');
  settings.snapshot = snapshot;
  save();
  send({ type: 'snapshot', snapshot });
}

function createTray() {
  // macOS uses the "Template" image (black + alpha), which the system tints for light and dark menu bars
  tray = new Tray(nativeImage.createFromPath(path.join(__dirname, 'icons', MAC ? 'trayTemplate.png' : 'tray.png')));
  tray.setToolTip('嘟嚕 Doro 桌寵');
  if (WIN) tray.on('click', toggleVisible); // on macOS a click opens the menu
  refreshMenu();
}

// ---------- messages from the page ----------
function stopDrag() { clearInterval(dragTimer); dragTimer = null; }

function setupIPC() {
  const trusted = e => !!win && e.senderFrame === win.webContents.mainFrame && e.senderFrame.origin === origin;
  const on = (ch, fn) => ipcMain.on(ch, (e, ...a) => { if (trusted(e)) fn(...a); });
  ipcMain.handle('pet:settings', e => (trusted(e) ? { mode: settings.mode, size: settings.size, walk: settings.walk, snapshot: settings.snapshot } : null));
  on('pet:save-snapshot', snap => { const s = cleanSnapshot(snap); if (s) { settings.snapshot = s; save(); } });
  on('pet:set-ignore', ignore => win.setIgnoreMouseEvents(settings.passThrough || !!ignore, { forward: true }));
  on('pet:walk-by', dx => {
    if (dragTimer || !Number.isFinite(dx) || Math.abs(dx) > 200) return;
    const x = settings.x + dx, to = clamp(x, settings.y);
    moveTo(...to);
    if (to[0] !== Math.round(x)) send({ type: 'edge', dir: Math.sign(dx) });
  });
  on('pet:drag-start', () => {
    if (settings.passThrough) return;
    const c = screen.getCursorScreenPoint(), dx = settings.x - c.x, dy = settings.y - c.y;
    stopDrag();
    dragTimer = setInterval(() => { const p = screen.getCursorScreenPoint(); moveTo(p.x + dx, p.y + dy); }, 16);
  });
  on('pet:drag-end', () => { stopDrag(); keepVisible(); });
  on('pet:menu-model', model => { menuModel = model; refreshMenu(); });
  on('pet:show-menu', () => buildMenu().popup({ window: win }));
}

// ---------- start ----------
if (!app.requestSingleInstanceLock()) app.quit();
else {
  if (MAC) app.setActivationPolicy('accessory'); // no Dock icon (packaged builds also set LSUIElement)
  app.on('second-instance', showPet);
  app.on('activate', showPet); // macOS: opening the app again
  app.on('before-quit', () => { if (saveTimer) saveNow(); });
  app.on('window-all-closed', () => app.quit());
  app.whenReady().then(async () => {
    Menu.setApplicationMenu(null);
    session.defaultSession.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
    session.defaultSession.setPermissionCheckHandler(() => false);
    settings = loadSettings();
    origin = `http://127.0.0.1:${await startServer(ROOT)}`;
    setupIPC();
    createWindow();
    createTray();
    for (const ev of ['display-added', 'display-removed', 'display-metrics-changed']) screen.on(ev, keepVisible);
  }).catch(e => { dialog.showErrorBox('嘟嚕無法啟動', String(e?.message || e)); app.exit(1); });
}
