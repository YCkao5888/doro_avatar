// The whole pet with a throw-away profile: feeds it and lets it follow through the real menu, with a made-up mouse.
//   npx electron test/play-app.js [screenshot.png]
const electron = require('electron');
const { app, BrowserWindow, Menu, screen } = electron;
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const out = process.argv.find(a => a.endsWith('.png'));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'doro-play-app-'));
app.setPath('userData', profile);
fs.writeFileSync(path.join(profile, 'pet-settings.json'), JSON.stringify({ mode: '2d', walk: false, size: 0.8 }));
let template = [];
const build = Menu.buildFromTemplate; Menu.buildFromTemplate = t => { template = t; return build.call(Menu, t); };
const wait = ms => new Promise(r => setTimeout(r, ms));
const until = async (what, fn, ms = 15000) => { for (const end = Date.now() + ms; Date.now() < end; await wait(50)) { const v = await fn(); if (v) return v; } throw new Error(`等不到：${what}`); };
const window_ = file => BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes(file));
const item = label => template.find(i => i.label === label);

app.whenReady().then(async () => {
  const A = screen.getPrimaryDisplay().workArea; let mouse = { x: A.x + A.width - 500, y: A.y + A.height - 80 };
  screen.getCursorScreenPoint = () => mouse;
  require('../main.js');
  await until('餵食選單', () => item('餵食')?.submenu.length >= 3 && window_('pet.html')?.isVisible());
  const pet = window_('pet.html'), run = js => pet.webContents.executeJavaScript(js, true);
  await wait(2500);
  // feed: the food window takes one click, the pet comes and eats
  item('餵食').submenu.find(i => i.label === '布丁').click();
  const food = await until('食物視窗', () => window_('food.html')?.isVisible() && window_('food.html'));
  await until('食物圖', () => food.webContents.executeJavaScript(`!!document.querySelector('svg path')`));
  const from = pet.getBounds().x;
  await food.webContents.executeJavaScript(`dispatchEvent(new PointerEvent('pointerdown', { button: 0 }))`);
  await until('走過去', () => Math.abs(pet.getBounds().x - from) > 40);
  mouse = { x: A.x + A.width - 500, y: A.y + 200 };
  await until('吃東西', () => run(`!!document.querySelector('[data-part=mouthItem] path')`));
  assert.ok(food.isDestroyed(), '食物視窗還在');
  if (out) fs.writeFileSync(out, (await pet.webContents.capturePage()).toPNG());
  await until('吃完', () => run(`!document.querySelector('[data-part=mouthItem] path')`));
  // follow, seen in the menu; the page stops it the way a click on the pet does
  item('跟著滑鼠走').click({ checked: true });
  await until('打勾', () => item('跟著滑鼠走').checked);
  const y = pet.getBounds().y; await until('跟著走', () => pet.getBounds().y < y - 60);
  await run('petHost.stopPlay()'); await until('取消打勾', () => !item('跟著滑鼠走').checked);
  await wait(800); assert.ok(!fs.readFileSync(path.join(profile, 'pet-settings.json'), 'utf8').includes('pudding'), '食物被存進造型');
  console.log('OK'); app.exit(0);
}).catch(e => { console.error('失敗：', e.message); app.exit(1); });
setTimeout(() => { console.error('失敗：逾時'); app.exit(1); }, 55000);
