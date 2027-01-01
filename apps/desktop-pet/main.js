// Desktop pet: transparent, frameless, always-on-top window that hosts the
// shared web avatar. A tiny server on 127.0.0.1 serves the web files so the page
// can use ES modules and fetch() exactly like in the browser.

const { app, BrowserWindow, ipcMain, Menu, Tray, screen, nativeImage, dialog, session } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { startServer, clampToDisplays, walkStep, cleanSnapshot, cleanSettings, cleanBody, cleanOldUnpacks, isLoginItemOn, windowRect, STAGE, MARGIN, BUBBLE } = require('./lib.js');
const { createPlay } = require('./play.js');
const { createAssistantHost } = require('./assistant-host.js');

const MAC = process.platform === 'darwin', WIN = process.platform === 'win32';
// Packaged: electron-builder copies the web files to resources/web (see package.json).
const ROOT = app.isPackaged ? path.join(process.resourcesPath, 'web') : path.resolve(__dirname, '..', '..');
const SETTINGS_FILE = () => path.join(app.getPath('userData'), 'pet-settings.json');

let assistant = null;
let win, tray, settings, origin, dragTimer, saveTimer, menuModel = null;
let play = null, foodWin = null, focusing = false;
let gazeTimer = null, gazeAt = null, asleep = false;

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
// settings.x / y: top left corner of the stage the character stands in (see lib.js)
const clamp = (x, y) => clampToDisplays(x, y, settings.size, settings.body, screen.getAllDisplays().map(d => d.workArea));

/** The only place that moves the window. Sets the size too: position alone makes it grow on scaled Windows displays. */
function moveTo(x, y) {
  settings.x = Math.round(x); settings.y = Math.round(y);
  win.setBounds(windowRect(settings.x, settings.y, settings.size));
  save();
}
const keepVisible = () => { if (win && !dragTimer && !play?.moving) moveTo(...clamp(settings.x, settings.y)); };

function createWindow() {
  if (settings.x === null || settings.y === null) {
    const wa = screen.getPrimaryDisplay().workArea;
    settings.x = Math.round(wa.x + wa.width - STAGE.width * settings.size - 40); settings.y = wa.y + wa.height;
  }
  [settings.x, settings.y] = clamp(settings.x, settings.y);
  win = new BrowserWindow({
    ...windowRect(settings.x, settings.y, settings.size), title: 'Doro Pet',
    show: false, transparent: true, frame: false, resizable: false, maximizable: false, minimizable: false,
    fullscreenable: false, hasShadow: false, alwaysOnTop: true, skipTaskbar: true,
    acceptFirstMouse: true,
    // a panel can float over full-screen apps and does not take focus; the second option
    // lets the empty margins reach past the menu bar and the screen edges
    ...(MAC ? { type: 'panel', enableLargerThanScreen: true } : {}),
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
  for (const [ev, on] of [['show', true], ['hide', false]]) win.on(ev, () => { if (!on) play.stop(); refreshMenu(); send({ type: 'visible', on }); updateGaze(); });
  win.on('closed', () => { win = null; play.stop(); stopDrag(); }); // stopDrag also ends the gaze timer
  win.loadURL(`${origin}/apps/desktop-pet/pet.html`);
}

function showPet() { if (win) { keepVisible(); win.showInactive(); } }
const toggleVisible = () => (win?.isVisible() ? win.hide() : showPet());

function setSize(size) {
  const less = settings.size - size;
  settings.size = size;
  moveTo(...clamp(settings.x + STAGE.width * less / 2, settings.y + STAGE.height * less)); // keep the feet in place
  send({ type: 'size', size });
}

// ---------- playing: follow the mouse, food ----------
/** A small window with food or a toy at the mouse. It takes the click that puts it down, and none after that until it is catchable. */
function openThing(id, at) {
  const size = Math.round(64 * Math.max(0.8, settings.size)), box = p => ({ x: Math.round(p.x - size / 2), y: Math.round(p.y - size / 2), width: size, height: size });
  const w = foodWin = new BrowserWindow({
    ...box(at), title: '嘟嚕的東西', show: false, transparent: true, frame: false, resizable: false, maximizable: false, minimizable: false, fullscreenable: false,
    hasShadow: false, alwaysOnTop: true, skipTaskbar: true, focusable: false, acceptFirstMouse: true, ...(MAC ? { type: 'panel' } : {}),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, webviewTag: false },
  });
  w.setAlwaysOnTop(true, 'pop-up-menu');
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  w.webContents.on('will-navigate', e => e.preventDefault());
  w.once('ready-to-show', () => w.showInactive());
  w.on('closed', () => { if (foodWin === w) foodWin = null; });
  w.loadURL(`${origin}/apps/desktop-pet/food.html?id=${encodeURIComponent(id)}`);
  const live = fn => (...a) => { if (!w.isDestroyed()) fn(...a); };
  return {
    radius: Math.round(size * 12 / 64), turn: live(deg => w.webContents.send('pet:command', { type: 'turn', deg })), show: live(on => (on ? w.showInactive() : w.hide())),
    catchable: live(() => { w.setIgnoreMouseEvents(false); w.setAlwaysOnTop(true, 'pop-up-menu'); }),
    move: live(p => w.setBounds(box(p))), drop: live(() => { w.setIgnoreMouseEvents(true); w.setAlwaysOnTop(true, 'floating'); win?.moveTop(); }), close: live(() => w.destroy()),
  };
}
function createPlaying() {
  return createPlay({
    pet: () => settings, move: moveTo, areas: () => screen.getAllDisplays().map(d => d.workArea), cursor: () => screen.getCursorScreenPoint(), send, openThing,
    held: () => !!dragTimer || !!assistant?.cardOpen(), onChange: () => refreshMenu(), onIdle: keepVisible,
  });
}

// ---------- looking at the mouse ----------
/** Only while it matters: nothing is polled when hidden, asleep, dragged or switched off. The position is not stored. */
function updateGaze() {
  const on = !!win && settings.gaze && win.isVisible() && !asleep && !dragTimer;
  if (on === !!gazeTimer) return;
  clearInterval(gazeTimer); gazeTimer = null; gazeAt = null;
  if (!on) return send({ type: 'look', at: null });
  gazeTimer = setInterval(() => {
    const c = screen.getCursorScreenPoint();
    if (gazeAt && c.x === gazeAt.x && c.y === gazeAt.y) return;
    gazeAt = c;
    // both are in device-independent pixels, which are the page's CSS pixels, whatever each display's scale
    const b = win.getBounds();
    send({ type: 'look', at: [c.x - b.x, c.y - b.y] });
  }, 180);
}

// ---------- launch at login (off by default, never changed unless the user clicks it) ----------
const LOGIN_NAME = 'DoroPet'; // also used by build/installer.nsh
const loginItem = () => ({
  // the portable build runs from a temporary folder; register the .exe the user started
  ...(WIN ? { path: process.env.PORTABLE_EXECUTABLE_FILE || process.execPath, name: LOGIN_NAME } : {}),
});
const opensAtLogin = () => app.isPackaged && isLoginItemOn(app.getLoginItemSettings(loginItem()), WIN ? LOGIN_NAME : null);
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
    { label: `快速記下／看代辦${assistant?.hotkey() ? `（${assistant.hotkey()}）` : ''}`, enabled: !!assistant, click: () => assistant.toggleCard() },
    { label: '今天的回顧', enabled: !!assistant, click: () => assistant.showReview() },
    { label: '整理代辦與設定…', enabled: !!assistant, click: () => assistant.open() },
    { label: '餵食', submenu: (m.foods || []).map(([id, name]) => ({ label: name, click: () => play.carry(id) })) },
    { label: '丟球', enabled: !!m.toys?.length, click: () => play.throwable(m.toys[0][0]) },
    { label: '跟著滑鼠走', type: 'checkbox', checked: play.following, enabled: !focusing, click: i => play.follow(i.checked) },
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
    { label: '自己找事做', toolTip: '平常偶爾騎車、打字、寫字', type: 'checkbox', checked: settings.hobbies, click: i => { settings.hobbies = i.checked; save(); send({ type: 'hobbies', enabled: i.checked }); } },
    { label: '看著滑鼠', type: 'checkbox', checked: settings.gaze, click: i => { settings.gaze = i.checked; save(); updateGaze(); } },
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
function stopDrag() { clearInterval(dragTimer); dragTimer = null; updateGaze(); }

function setupIPC() {
  const trusted = e => !!win && e.senderFrame === win.webContents.mainFrame && e.senderFrame.origin === origin;
  const on = (ch, fn) => ipcMain.on(ch, (e, ...a) => { if (trusted(e)) fn(...a); });
  ipcMain.handle('pet:settings', e => (trusted(e) ? { mode: settings.mode, size: settings.size, walk: settings.walk, hobbies: settings.hobbies, snapshot: settings.snapshot, stage: STAGE, margin: MARGIN, below: BUBBLE.below } : null));
  on('pet:save-snapshot', snap => { const s = cleanSnapshot(snap); if (s) { settings.snapshot = s; save(); } });
  on('pet:body', raw => {
    const body = cleanBody(raw);
    settings.y += Math.round((settings.body.bottom - body.bottom) * STAGE.height * settings.size); // 2D and 3D stand at different heights
    settings.body = body;
    if (!dragTimer) moveTo(...clamp(settings.x, settings.y));
  });
  on('pet:set-ignore', ignore => win.setIgnoreMouseEvents(settings.passThrough || !!ignore, { forward: true }));
  on('pet:walk-by', (dx, reach) => {
    if (dragTimer || play.moving || !Number.isFinite(dx) || Math.abs(dx) > 200) return;
    const to = walkStep(settings.x, settings.y, dx, settings.size, settings.body, reach, screen.getAllDisplays().map(d => d.workArea));
    moveTo(to.x, to.y);
    if (to.edge) send({ type: 'edge', dir: Math.sign(dx) });
  });
  on('pet:stop-play', () => play.stop());
  const fromThing = (ch, fn) => ipcMain.on(ch, (e, a) => { if (foodWin && e.senderFrame === foodWin.webContents.mainFrame && e.senderFrame.origin === origin) fn(a); });
  fromThing('pet:drop-food', ok => play.drop(ok === true));
  fromThing('pet:ball', what => play.handle(what));
  on('pet:drag-start', () => {
    if (settings.passThrough) return;
    if (play.following) play.follow(false);
    const c = screen.getCursorScreenPoint(), dx = settings.x - c.x, dy = settings.y - c.y;
    stopDrag();
    dragTimer = setInterval(() => { const p = screen.getCursorScreenPoint(); moveTo(p.x + dx, p.y + dy); }, 16);
    updateGaze();
  });
  on('pet:drag-end', () => { stopDrag(); keepVisible(); });
  on('pet:asleep', v => { asleep = v === true; updateGaze(); });
  on('pet:menu-model', model => { menuModel = model; refreshMenu(); assistant?.refresh(); });
  on('pet:open-card', () => assistant?.toggleCard());
  on('pet:hover', () => assistant?.glance());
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
    // macOS takes copy, paste and undo in text fields from the Edit menu, which is only seen while a window of ours is active
    Menu.setApplicationMenu(MAC ? Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }]) : null);
    if (WIN) app.setAppUserModelId('local.avatar.doropet'); // same as build.appId; notifications need it
    session.defaultSession.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
    session.defaultSession.setPermissionCheckHandler(() => false);
    settings = loadSettings();
    origin = `http://127.0.0.1:${await startServer(ROOT)}`;
    play = createPlaying();
    setupIPC();
    createWindow();
    createTray();
    try {
      assistant = await createAssistantHost({
        root: ROOT, origin, dir: path.join(app.getPath('userData'), 'assistant'), icon: path.join(__dirname, 'icons', 'tray@2x.png'),
        anchor: () => ({ x: settings.x, y: settings.y, width: Math.round(STAGE.width * settings.size), height: Math.round(STAGE.height * settings.size) }),
        onBadge: (text, calm) => send({ type: 'badge', text, calm }), onQuiet: on => { if (on !== focusing) { focusing = on; if (on && play.following) play.follow(false); refreshMenu(); } send({ type: 'quiet', on }); }, onMood: (mood, say) => send({ type: 'mood', mood, say }),
      });
      refreshMenu();
    } catch (e) { dialog.showErrorBox('代辦功能無法啟動', String(e?.message || e)); } // the pet itself still works
    for (const ev of ['display-added', 'display-removed', 'display-metrics-changed']) screen.on(ev, keepVisible);
    if (WIN && process.env.PORTABLE_EXECUTABLE_FILE) { // later, so it does not slow down the start
      setTimeout(() => cleanOldUnpacks({ tmp: os.tmpdir(), exec: process.execPath, fs: require('original-fs').promises }), 15000);
    }
  }).catch(e => { dialog.showErrorBox('嘟嚕無法啟動', String(e?.message || e)); app.exit(1); });
}
