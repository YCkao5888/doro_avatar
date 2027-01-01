// Following the mouse and fetching food, with the real windows and page but a made-up mouse. Nothing is shown.
//   npx electron test/play.js
const { app, BrowserWindow, ipcMain, screen } = require('electron');
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { startServer, windowRect, bodyRect, besideGap, STAGE, MARGIN, BUBBLE } = require('../lib.js');
const { createPlay } = require('../play.js');

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'doro-play-'));
app.setPath('userData', profile);
const wait = ms => new Promise(r => setTimeout(r, ms));
const until = async (what, fn, ms = 15000) => { for (const end = Date.now() + ms; Date.now() < end; await wait(30)) { const v = await fn(); if (v) return v; } throw new Error(`等不到：${what}`); };
const preload = path.join(profile, 'preload.js');
fs.writeFileSync(preload, `const { ipcRenderer } = require('electron'), no = () => {};
window.petHost = { settings: () => ipcRenderer.invoke('settings', location.search), setBody: b => ipcRenderer.send('body', b), onCommand: f => ipcRenderer.on('cmd', (_e, c) => f(c)),
  saveSnapshot: s => { window.__saved = s; }, setAsleep: no, setIgnoreMouse: no, walkBy: no, dragStart: no, dragEnd: no, setMenuModel: m => { window.__menu = m; }, openCard: no, hover: () => { window.__hovers = (window.__hovers || 0) + 1; }, showMenu: no, stopPlay: no };`);

app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
  const origin = `http://127.0.0.1:${await startServer(path.resolve(__dirname, '../../..'))}`, areas = screen.getAllDisplays().map(d => d.workArea), A = screen.getPrimaryDisplay().workArea;
  const prefs = { preload, contextIsolation: false, sandbox: false, backgroundThrottling: false };
  ipcMain.handle('settings', () => ({ mode: '2d', size: 0.6, walk: false, hobbies: false, snapshot: null, stage: STAGE, margin: MARGIN, below: BUBBLE.below }));
  const s = { x: A.x + 200, y: A.y + 200, size: 0.6, body: { left: 0.07, right: 0.93, top: 0.29, bottom: 0.96 } };
  const win = new BrowserWindow({ ...windowRect(s.x, s.y, s.size), show: false, frame: false, transparent: true, resizable: false, webPreferences: prefs });
  const run = js => win.webContents.executeJavaScript(js, true), sent = [];
  let mouse = { x: s.x, y: s.y }, held = false, food = null, measured = false;
  ipcMain.on('body', (_e, b) => { s.body = b; measured = true; });
  win.webContents.on('console-message', e => { if (e.level === 'error') sent.push({ type: 'error', text: e.message }); });
  await win.loadURL(`${origin}/apps/desktop-pet/pet.html`);
  await until('身體範圍', () => measured);
  const play = createPlay({
    pet: () => s, areas: () => areas, cursor: () => mouse, held: () => held, onChange() {}, onIdle() {},
    move: (x, y) => { s.x = Math.round(x); s.y = Math.round(y); win.setBounds(windowRect(s.x, s.y, s.size)); },
    send: c => { sent.push(c); win.webContents.send('cmd', c); },
    openThing: (id, at) => (food = { id, at, open: true, radius: 10, shown: true, move(p) { this.at = { x: p.x, y: p.y }; }, drop() { this.takes = false; }, catchable() { this.takes = true; }, turn(d) { this.deg = d; }, show(v) { this.shown = v; }, close() { this.open = false; } }),
  });
  const gap = () => besideGap(bodyRect(s), mouse);

  // following: to the mouse, also on every other display, and never on top of it
  play.follow(true);
  assert.ok(play.following);
  const spots = [{ x: A.x + A.width - 60, y: A.y + 120 }, { x: A.x + 5, y: A.y + A.height - 5 }, ...areas.filter(a => a.x !== A.x || a.y !== A.y).map(a => ({ x: a.x + a.width / 2, y: a.y + a.height / 2 })), { x: A.x + A.width / 2, y: A.y + A.height / 2 }];
  for (const p of spots) {
    mouse = p; await until('開始走', () => play.moving, 2000); await until(`走到 ${JSON.stringify(p)}`, () => !play.moving, 14000);
    assert.ok(gap() > 20 && gap() < 110, `離滑鼠 ${Math.round(gap())} px`);
    const b = win.getBounds(), w = windowRect(s.x, s.y, s.size);
    assert.ok(Math.abs(b.x - w.x) <= 2 && Math.abs(b.y - w.y) <= 2 && Math.abs(b.width - w.width) <= 2, `視窗位置 ${JSON.stringify([b, w])}`);
  }
  // small movements do not make it get up; a held pet stays
  const at = s.x; mouse = { x: mouse.x + 20, y: mouse.y }; await wait(400); assert.equal(s.x, at);
  held = true; mouse = { x: A.x + 60, y: A.y + 60 }; await wait(400); assert.equal(s.x, at); held = false;
  await until('放開後再走', () => play.moving); play.stop();
  assert.ok(!play.following && !play.moving); const stopped = s.x; await wait(300); assert.equal(s.x, stopped);

  // food: hangs on the mouse, is put down, fetched and eaten; the saved look does not change
  play.carry('pudding'); mouse = { x: A.x + A.width - 200, y: A.y + 200 }; await until('食物跟著滑鼠', () => food.at.x === mouse.x); assert.ok(play.carrying && !play.moving);
  play.drop(); mouse = { x: A.x, y: A.y }; // the mouse may go elsewhere
  await until('吃到', () => sent.some(c => c.type === 'eat' && c.id === 'pudding'), 14000); assert.equal(food.open, false);
  await until('正在吃', () => run(`!!document.querySelector('[data-part=mouthItem] path')`));
  assert.equal(await run(`__menu.foods.length >= 3 && !__menu.slots.some(s => s.slot === 'mouth')`), true);
  await until('吃完', () => run(`!document.querySelector('[data-part=mouthItem] path')`)); await wait(300);
  assert.ok(!(await run(`JSON.stringify(window.__saved ?? {})`)).includes('pudding'), '食物被存進造型');
  // thrown away, and dropped right on the pet
  play.carry('watermelon'); play.drop(false); assert.equal(food.open, false); assert.ok(!play.carrying);
  const r = bodyRect(s); mouse = { x: r.x + r.width / 2, y: r.y + r.height / 2 }; play.carry('watermelon'); play.drop();
  await until('直接餵', () => sent.at(-1).type === 'eat', 1000);

  // a ball: thrown against the edge it bounces, the pet fetches it and lays it down next to the mouse; then once more
  await until('吃完西瓜', () => run(`!document.querySelector('[data-part=mouthItem] path')`)); await wait(2500);
  mouse = { x: A.x + A.width / 2, y: A.y + A.height / 2 }; play.throwable('ball'); await wait(150); assert.equal(play.ball, 'hand');
  const fling = async (dx, dy) => { for (let i = 0; i < 8; i++) { mouse = { x: mouse.x + dx, y: mouse.y + dy }; await wait(16); } play.handle('up'); assert.equal(play.ball, 'fly'); };
  await fling(28, -14);
  let most = 0, turned = false;
  await until('叼住', () => { if (play.ball === 'fly') { assert.ok(food.at.x <= A.x + A.width - 9 && food.at.x >= A.x + 9 && food.at.y <= A.y + A.height - 9, '球跑出螢幕'); if (food.at.x < most - 5) turned = true; most = Math.max(most, food.at.x); } return play.ball === 'mouth'; }, 14000);
  assert.ok(turned && most > A.x + A.width - 60, '沒有碰到邊緣彈回'); assert.equal(food.shown, false);
  await until('嘴裡有球', () => run(`!!document.querySelector('[data-part=mouthItem] circle')`));
  await until('撿回來', () => play.ball === 'rest', 14000); assert.ok(food.shown && food.takes && gap() < 60);
  await until('放下球', () => run(`!document.querySelector('[data-part=mouthItem] circle')`));
  assert.ok(!(await run(`JSON.stringify(window.__saved ?? {})`)).includes('ball'), '球被存進造型');
  play.handle('down'); assert.equal(play.ball, 'hand'); await fling(-20, -8); assert.equal(food.takes, false);
  await until('再叼住', () => play.ball === 'mouth', 14000); play.stop(); // put away while it carries the ball
  assert.equal(play.ball, null); await until('放開', () => run(`!document.querySelector('[data-part=mouthItem] circle')`));

  // stroking the head, against resting on it
  await wait(4500);
  const c = await run(`(() => { const p = document.getElementById('pet').getBoundingClientRect(); return { x: p.x + p.width / 2, y: p.y + p.height * ${s.body.top + 0.15} }; })()`);
  // a hidden window gets real mouse events only once a second
  const mouseAt = (x, y) => run(`dispatchEvent(new MouseEvent('mousemove', { clientX: ${x}, clientY: ${y} }))`);
  for (let i = 0; i < 12; i++) { await mouseAt(Math.round(c.x + (i % 2 ? 22 : -22)), Math.round(c.y)); await wait(60); }
  assert.ok(await run(`document.querySelector('.avatar-speech.show') !== null`), '摸頭有反應');
  await wait(1000); assert.equal(await run('window.__hovers'), undefined, '摸頭時不說代辦');
  await wait(1000); // a new visit
  await mouseAt(2, 2); await wait(100);
  await mouseAt(Math.round(c.x), Math.round(c.y)); await until('停住時說代辦', () => run('window.__hovers === 1'), 3000);

  // the page of the food window draws it
  const fw = new BrowserWindow({ width: 64, height: 64, show: false, webPreferences: prefs });
  await fw.loadURL(`${origin}/apps/desktop-pet/food.html?id=driedFish`);
  await until('食物視窗', () => fw.webContents.executeJavaScript(`!!document.querySelector('svg path')`));
  assert.deepEqual(sent.filter(m => m.type === 'error'), []);
  console.log(`OK：${spots.length} 個位置、${areas.length} 個螢幕`);
  app.exit(0);
}).catch(e => { console.error('失敗：', e.message); app.exit(1); });
