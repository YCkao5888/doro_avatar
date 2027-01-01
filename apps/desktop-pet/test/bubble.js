// Speech bubbles must never be cut off: long texts, every size, 2D and 3D, with a hat, at the screen edges.
//   npx electron test/bubble.js [folder for screenshots]
const { app, BrowserWindow, ipcMain, screen } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { startServer, windowRect, clampToDisplays, STAGE, MARGIN, BUBBLE } = require('../lib.js');

const shots = process.argv.slice(2).find(a => !a.startsWith('-') && !a.endsWith('.js'));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'doro-bubble-'));
app.setPath('userData', profile);
const wait = ms => new Promise(r => setTimeout(r, ms));
// the longest text the assistant says: next meeting, heading, three long titles with a time, how many more
const TEXT = '接下來 14:30 和設計部討論新版首頁的會議\n今天要顧 5 件：\n・整理上一季的教育訓練與活動…（逾期）\n・準備下週一要用的簡報和講稿…（今天 15:00）\n・跟廠商確認樣品的顏色和尺寸…（明天 09:30）\n…還有 12 件';
const preload = path.join(profile, 'preload.js');
fs.writeFileSync(preload, `const { ipcRenderer } = require('electron'), no = () => {};
window.petHost = { settings: () => ipcRenderer.invoke('settings', location.search), setBody: b => { window.__body = b; }, onCommand: f => { window.__cmd = f; },
  saveSnapshot: no, setAsleep: no, setIgnoreMouse: no, walkBy: no, dragStart: no, dragEnd: no, setMenuModel: no, openCard: no, hover: no, showMenu: no };`);

app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
  const origin = `http://127.0.0.1:${await startServer(path.resolve(__dirname, '../../..'))}`, area = screen.getPrimaryDisplay().workArea;
  let bad = 0, cases = 0;
  ipcMain.handle('settings', (_e, q) => ({ mode: new URLSearchParams(q).get('mode'), size: 1, walk: false, hobbies: false, snapshot: null, stage: STAGE, margin: MARGIN, below: BUBBLE.below }));
  const one = async mode => {
    const win = new BrowserWindow({ ...windowRect(300, 300, 1), show: false, frame: false, transparent: true, resizable: false, webPreferences: { preload, contextIsolation: false, sandbox: false, offscreen: true, backgroundThrottling: false } });
    const run = js => win.webContents.executeJavaScript(js, true);
    await win.loadURL(`${origin}/apps/desktop-pet/pet.html?mode=${mode}`);
    const body = async () => { for (let i = 0; i < 60; i++) { const b = await run('window.__body'); if (b) return b; await wait(150); } throw new Error('等不到身體範圍'); };
    for (const hat of [null, 'partyHat']) {
      if (hat) { await body(); await run(`__body = null, __cmd({ type: 'equip', slot: 'head', id: '${hat}' })`); }
      const b = await body();
      for (const size of [0.6, 0.8, 1, 1.3, 1.6, 2]) {
        for (const [where, x, y] of [['中間', area.x + area.width / 2, area.y + area.height], ['左邊', -9999, area.y + area.height], ['右邊', 99999, area.y + area.height], ['上面', area.x + area.width / 2, -9999]]) {
          const to = windowRect(...clampToDisplays(x, y, size, b, [area]), size);
          win.setBounds({ ...to, x: area.x, y: area.y }); // only the size: the place is made up below, so other displays do not matter
          // an offscreen window does not know its place or the screen: tell it
          await run(`for (const [k, v] of [['screenX', ${to.x}], ['screenY', ${to.y}]]) Object.defineProperty(window, k, { configurable: true, value: v });
            for (const [k, v] of Object.entries(${JSON.stringify({ availLeft: area.x, availTop: area.y, availWidth: area.width, availHeight: area.height })})) Object.defineProperty(screen, k, { configurable: true, value: v }); __cmd({ type: 'size', size: ${size} })`);; await wait(120);
          for (const mood of !hat && [0.6, 1, 2].includes(size) ? ['tell', 'noted'] : ['tell']) {
          cases++;
          await run(`__cmd({ type: 'mood', mood: '${mood}', say: ${JSON.stringify(TEXT)} })`); await wait(450);
          const r = await run(`(() => { const e = document.querySelector('.avatar-speech'), r = e.getBoundingClientRect(), p = document.getElementById('pet').getBoundingClientRect();
            return { l: r.left, t: r.top, r: innerWidth - r.right, b: innerHeight - r.bottom, sb: ${area.y + area.height} - screenY - r.bottom, sl: screenX + r.left - ${area.x}, st: screenY + r.top - ${area.y}, sr: ${area.x + area.width} - screenX - r.right, iw: innerWidth,
              gap: e.classList.contains('below') ? r.top - p.y - __body.bottom * p.height : p.y + __body.top * p.height - r.bottom, desk: document.querySelector('[data-part=propFront]')?.childNodes.length, w: p.width, h: innerHeight - p.bottom - ${BUBBLE.below} }; })()`);
          const out = Math.min(r.l, r.t, r.r, r.b, r.sb, r.sl, r.st, r.sr), name = `${mode} ${hat ? '帽子' : '空手'} ${size * 100}% ${where}${mood === 'noted' ? ' 寫字' : ''}`;
          const ok = out >= 0 && Math.abs(r.iw - to.width) <= 2 && Math.abs(r.w - STAGE.width * size) < 1.5 && Math.abs(r.h) < 1.5 && r.gap > -6 && (mode === '3d' || !!r.desk === (mood === 'noted'));
          if (!ok) { bad++; console.log('失敗', name, JSON.stringify(r, (_k, v) => (typeof v === 'number' ? Math.round(v) : v))); }
          if (shots && mood === 'tell' && !hat && (size === 0.6 || size === 1)) {
            fs.mkdirSync(shots, { recursive: true });
            const img = await new Promise(done => { win.webContents.once('paint', (_e, _d, i) => done(i)); win.webContents.invalidate(); });
            fs.writeFileSync(path.join(shots, `${mode}-${size * 100}-${['中間', '左邊', '右邊', '上面'].indexOf(where)}.png`), img.toPNG());
          }
          }
        }
      }
    }
    win.destroy();
  };
  await Promise.all(['2d', '3d'].map(one));
  console.log(bad ? `失敗 ${bad} 種` : `OK：${cases} 種情況的泡泡都完整`);
  app.exit(bad ? 1 : 0);
}).catch(e => { console.error('失敗：', e); app.exit(1); });
