// macOS only: the card takes the keyboard but leaves the program in use in front, and Edit → Paste reaches it.
//   npx electron test/mac.js
const { app, BrowserWindow, Menu, clipboard } = require('electron');
const assert = require('assert');
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

if (process.platform !== 'darwin') { console.log('只在 macOS 上測'); app.exit(0); } else {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'doro-mac-'));
  app.commandLine.appendSwitch('use-mock-keychain');
  app.setPath('userData', profile);
  let template = [];
  const build = Menu.buildFromTemplate; Menu.buildFromTemplate = t => { if (t.some(i => i.label === '結束')) template = t; return build.call(Menu, t); };
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const until = async (what, fn, ms = 15000) => { for (const end = Date.now() + ms; Date.now() < end; await wait(100)) { const v = await fn(); if (v) return v; } throw new Error(`等不到：${what}（最前面：${front()}）`); };
  const front = () => execFileSync('sh', ['-c', 'lsappinfo info -only name "$(lsappinfo front)"'], { encoding: 'utf8' }).trim();
  app.whenReady().then(async () => {
    require('../main.js');
    const card = await until('小卡視窗', () => BrowserWindow.getAllWindows().find(w => w.webContents.getURL().endsWith('card.html') && !w.webContents.isLoading()));
    execFileSync('open', ['-a', 'TextEdit']); await until('文字編輯在最前面', () => /TextEdit/.test(front()));
    const toggle = () => template.find(i => i.label.startsWith('快速記下')).click();
    toggle(); await until('小卡拿到鍵盤', () => card.isVisible() && card.isFocused() && card.webContents.executeJavaScript('document.hasFocus()'));
    assert.match(front(), /TextEdit/, '小卡搶走了最前面的位置');
    const old = await clipboard.readText(); await clipboard.writeText('貼上測試');
    await card.webContents.executeJavaScript(`document.querySelector('#text').focus()`);
    Menu.sendActionToFirstResponder('paste:');
    await until('貼上', () => card.webContents.executeJavaScript(`document.querySelector('#text').value === '貼上測試'`)); await clipboard.writeText(old);
    assert.ok(Menu.getApplicationMenu().items.some(i => i.role === 'editmenu'), '沒有「編輯」選單');
    toggle(); await until('小卡收起', () => !card.isVisible()); await wait(300);
    assert.match(front(), /TextEdit/, '收起後沒有回到原本的程式');
    console.log('OK'); app.exit(0);
  }).catch(e => { console.error('失敗：', e.stack); app.exit(1); });
}
