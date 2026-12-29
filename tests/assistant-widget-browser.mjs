// The packaged website assistant in a real browser: its own static folder, a deep path, a strict CSP, and real
// mouse, touch and key events. Then the older embed demo, which must work as before.
//   node tests/assistant-widget-browser.mjs [folder for screenshots]
// The groups run at the same time, each in a browser of its own; ONLY=<group> runs one of them.
// Uses Microsoft Edge; BROWSER=<executable> picks another Chromium.
import { spawn } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { connect, sleep, until } from '../apps/desktop-pet/test/release/cdp.mjs';
import { packageAssistant } from '../tools/package-assistant.mjs';

const GROUPS = ['start', 'states', 'lifecycle', 'calm', 'pages'], only = process.env.ONLY;
if (!only) {
  const runs = await Promise.all(GROUPS.map(g => new Promise(ok => {
    const p = spawn(process.execPath, [import.meta.filename, ...process.argv.slice(2)], { env: { ...process.env, ONLY: g } });
    let out = ''; p.stdout.on('data', d => { out += d; }); p.stderr.on('data', d => { out += d; });
    p.on('exit', code => { process.stdout.write(out); ok(code); });
  })));
  const bad = GROUPS.filter((_, i) => runs[i] !== 0);
  console.log(bad.length ? `失敗：${bad.join('、')}` : '全部通過');
  process.exit(bad.length ? 1 : 0);
}
if (!GROUPS.includes(only)) throw new Error(`ONLY 要是 ${GROUPS.join('、')} 其中之一`);
const REPO = path.resolve(import.meta.dirname, '..'), shots = process.argv[2];
const tmp = mkdtempSync(path.join(tmpdir(), 'doro-widget-web-')), site = path.join(tmp, 'site'), BASE = '/deep/er/path/';
const pack = packageAssistant(path.join(tmp, 'built')), home = path.join(site, BASE);
mkdirSync(path.dirname(home), { recursive: true });
renameSync(pack.dir, home); // built somewhere else, then moved
copyFileSync(path.join(REPO, 'apps/embed/assistant-demo.html'), path.join(home, 'demo.html'));
writeFileSync(path.join(site, 'page.html'), '<!DOCTYPE html><meta charset="utf-8"><link rel="stylesheet" href="page.css"><button id="under">under</button><div id="box"></div><div id="box2"></div>');
writeFileSync(path.join(site, 'page.css'), `body{margin:0;height:2000px} div{border:9px solid red;padding:20px} button{font-size:40px;display:none} #under{display:block;position:fixed;left:300px;top:190px;width:260px;height:110px}
svg{max-width:10px} #box,#box2{border:0;padding:0;position:fixed;width:132px;height:144px} #box{left:360px;top:300px} #box2{right:0;top:0}`);

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.css': 'text/css' };
let missing = '', log = [];
const serve = (root, csp) => new Promise(ok => {
  const s = createServer((q, r) => {
    const p = decodeURIComponent(new URL(q.url, 'http://x').pathname), file = path.join(root, p); log.push(p);
    try {
      if (missing && p.endsWith(missing)) throw 0;
      if (!file.startsWith(root) || !statSync(file).isFile()) throw 0;
      r.writeHead(200, { 'content-type': `${TYPES[path.extname(file)] || 'text/plain'}; charset=utf-8`, 'cache-control': 'no-store', ...(csp && !p.endsWith('demo.html') ? { 'content-security-policy': "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'" } : {}) });
      r.end(readFileSync(file));
    } catch { r.writeHead(404); r.end(); }
  }).listen(0, '127.0.0.1', () => ok(s));
});
const web = await serve(site, true), old = await serve(REPO, false), url = s => `http://127.0.0.1:${s.address().port}`;

const profile = path.join(tmp, 'profile'), exe = process.env.BROWSER || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const child = spawn(exe, ['--headless=new', '--disable-gpu', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-sync', '--disable-extensions', '--window-size=1000,700', 'about:blank'], { stdio: 'ignore' });

// counts what a page leaves running
const SPY = `(() => {
  const live = window.__live = { listeners: new Map(), timers: new Set(), frames: new Set(), observers: new Set(), errors: [] };
  addEventListener('error', e => live.errors.push(e.message)); addEventListener('unhandledrejection', e => live.errors.push(String(e.reason)));
  const name = t => t === window ? 'window' : t === document ? 'document' : t instanceof MediaQueryList ? 'media' : null;
  const P = EventTarget.prototype, { addEventListener: on, removeEventListener: off } = P;
  P.addEventListener = function (type, fn, o) { const n = name(this ?? window); if (n && fn) { const k = n + ':' + type; live.listeners.set(k, (live.listeners.get(k) || new Set()).add(fn)); } return on.call(this ?? window, type, fn, o); };
  P.removeEventListener = function (type, fn, o) { const n = name(this ?? window); if (n) live.listeners.get(n + ':' + type)?.delete(fn); return off.call(this ?? window, type, fn, o); };
  const { setTimeout: st, clearTimeout: ct, requestAnimationFrame: rf, cancelAnimationFrame: cf } = window;
  window.setTimeout = (fn, ms, ...a) => { const id = st(() => { live.timers.delete(id); fn(...a); }, ms); live.timers.add(id); return id; };
  window.clearTimeout = id => { live.timers.delete(id); ct(id); };
  window.requestAnimationFrame = fn => { const id = rf(t => { live.frames.delete(id); fn(t); }); live.frames.add(id); return id; };
  window.cancelAnimationFrame = id => { live.frames.delete(id); cf(id); };
  const R = ResizeObserver.prototype, { observe, disconnect } = R;
  R.observe = function (...a) { live.observers.add(this); return observe.apply(this, a); }; R.disconnect = function () { live.observers.delete(this); return disconnect.call(this); };
  window.__left = () => ({ listeners: [...live.listeners].flatMap(([k, s]) => s.size ? [k + '×' + s.size] : []).join(), timers: live.timers.size, frames: live.frames.size, observers: live.observers.size });
})()`;

let failed = 0;
const check = (what, ok, detail) => { console.log(`${ok ? '通過' : '失敗'}  ${what}${ok ? '' : `：${JSON.stringify(detail)}`}`); if (!ok) failed++; };
const same = (what, got, want) => check(what, JSON.stringify(got) === JSON.stringify(want), { got, want });
let c;
try {
  const port = await until('瀏覽器', () => readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0]);
  const page = await until('分頁', async () => (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(t => t.type === 'page'));
  c = await connect(page.webSocketDebuggerUrl);
  const { cdp, ev } = c;
  for (const d of ['Page', 'Runtime', 'Network']) await cdp(`${d}.enable`);
  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: SPY });
  const open = async to => { log = []; await cdp('Page.navigate', { url: to }); await until('頁面', () => ev(`document.readyState === 'complete' && location.href === ${JSON.stringify(to)}`)); };
  const shot = async name => { if (shots) { mkdirSync(shots, { recursive: true }); writeFileSync(path.join(shots, `${name}.png`), Buffer.from((await cdp('Page.captureScreenshot', { format: 'png' })).result.data, 'base64')); } };
  const mouse = async (x, y, n = 1) => { for (const type of ['mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: n }); };
  const key = async (key, code, text, repeats = 0) => {
    const k = { key, code: key === ' ' ? 'Space' : key, windowsVirtualKeyCode: code, text };
    for (let i = 0; i <= repeats; i++) await cdp('Input.dispatchKeyEvent', { type: 'keyDown', autoRepeat: i > 0, ...k });
    await cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...k, text: undefined });
  };
  const mount = (id = 'box') => ev(`(async () => { window.hits ??= 0; window.mod = await import('${BASE}assistant-widget.js'); window.pets ??= {}; pets.${id} = await mod.mountAssistant({ container: ${id}, onActivate: () => hits++ }); })()`);
  const hits = async () => { const n = await ev('hits'); await ev('hits = 0'); return n; };
  const CLEAN = { listeners: '', timers: 0, frames: 0, observers: 0 };

  const R = `box.firstChild.shadowRoot`;
  const glimpse = () => ev(`${R}.querySelector('[data-part=face]').innerHTML.length + '|' + ${R}.querySelector('[data-part=effect]').innerHTML.length`);
  const look = async () => { for (let a = await glimpse(); ;) { await sleep(300); const b = await glimpse(); if (a === b) return a; a = b; } }; // not in the middle of a blink (0.3 s)
  const picture = () => ev(`${R}.querySelector('svg').innerHTML`);
  const moves = async () => { const a = await picture(); await sleep(400); return a !== await picture(); };
  await open(`${url(web)}/page.html`);
  await ev(`localStorage.setItem('avatar:snapshot:doro', '{"character":"doro","version":"0.4.0","palette":{"primary":"#ff0000"}}')`);
  const before = await ev('__left()');

  if (only === 'start') {
  console.log('— 套件');
  const html = await ev('document.documentElement.outerHTML');
  await ev(`import('${BASE}assistant-widget.js').then(() => 1)`);
  same('匯入沒有副作用', [await ev('__left()'), await ev('document.documentElement.outerHTML')], [before, html]);
  await mount();
  check('掛載完成時角色已畫好', await ev(`${R}.querySelectorAll('svg path').length > 10`));
  check('大小照容器，不受頁面樣式影響', await ev(`['svg', 'button'].every(s => { const r = ${R}.querySelector(s).getBoundingClientRect(); return r.width === 132 && r.height === 144; })`));
  check('不讀桌寵的個人造型', !(await ev(`${R}.querySelector('svg').innerHTML.includes('#ff0000')`)));
  const outside = log.filter(p => !p.startsWith(BASE) && !['/page.html', '/page.css', '/favicon.ico'].includes(p));
  const hosts = c.events.filter(e => e.method === 'Network.requestWillBeSent').map(e => e.params.request.url).filter(u => /^https?:/.test(u) && !u.startsWith(url(web)));
  same('只讀套件內的檔案，沒有外部連線', [outside, hosts], [[], []]);
  console.log(`      套件請求 ${log.filter(p => p.startsWith(BASE)).length} 個`);

  console.log('— 啟動');
  await mouse(426, 372); same('滑鼠點一下', await hits(), 1);
  await mouse(426, 372, 1); await mouse(426, 372, 2); same('連點兩下只算一次', await hits(), 1);
  await cdp('Emulation.setTouchEmulationEnabled', { enabled: true });
  await cdp('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 426, y: 372 }] }); await cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await sleep(500); same('觸控點一下', await hits(), 1);
  await cdp('Emulation.setTouchEmulationEnabled', { enabled: false });
  await ev('document.activeElement.blur()'); await ev(`under.focus()`); await key('Tab', 9);
  same('Tab 走得到', await ev(`[document.activeElement === box.firstChild, ${R}.activeElement?.tagName]`), [true, 'BUTTON']);
  await key('Enter', 13, '\r'); same('Enter', await hits(), 1);
  await key('Enter', 13, '\r', 5); same('按住 Enter 只算一次', await hits(), 1);
  await key(' ', 32, ' '); same('空白鍵', await hits(), 1);
  await ev(`window.back = document.activeElement; under.focus(); back.focus()`);
  same('主站可以把焦點還回來', await ev(`${R}.activeElement?.tagName`), 'BUTTON');
  await shot('focus');
  await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: 426, y: 372, button: 'left', clickCount: 1 });
  await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 200, y: 500, button: 'left' });
  await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 200, y: 500, button: 'left', clickCount: 1 });
  same('拖曳不會移動，也不算啟動', [await ev(`box.firstChild.getBoundingClientRect().left`), await hits()], [360, 0]);

  } else if (only === 'states') {
  await mount();
  console.log('— 狀態');
  const faces = {}, reach = { top: 0, left: 0, right: 0, bottom: 0 };
  for (const s of ['idle', 'thinking', 'success', 'error', 'guiding']) {
    await ev(`pets.box.setState('${s}')`); await sleep(500); await shot(`state-${s}`);
    for (let i = 0; i < 25; i++) { // how far the drawing goes beyond its container
      const o = await ev(`(() => { const b = box.getBoundingClientRect(), a = [...${R}.querySelectorAll('[data-part=root],[data-part=effect]')].map(e => e.getBoundingClientRect()).filter(r => r.width); return { top: b.top - Math.min(...a.map(r => r.top)), left: b.left - Math.min(...a.map(r => r.left)), right: Math.max(...a.map(r => r.right)) - b.right, bottom: Math.max(...a.map(r => r.bottom)) - b.bottom }; })()`);
      for (const k in o) reach[k] = Math.max(reach[k], Math.round(o[k]));
      await sleep(80);
    }
    faces[s] = await look();
  }
  check('五個狀態看起來都不同', new Set(Object.values(faces)).size === 5, faces);
  console.log(`      圖形超出 132×144 容器最多（px）：${JSON.stringify(reach)}`);
  for (const bad of ["'nope'", "'constructor'", "'__proto__'", 'null', '{}', 'undefined']) { await ev(`pets.box.setState('error'); pets.box.setState(${bad})`); await sleep(350); if (await look() !== faces.idle) check(`未知狀態 ${bad} 退回待機`, false, await look()); }
  check('未知狀態退回待機', true);

  console.log('— 提示');
  await ev(`window.under.onclick = () => window.through = (window.through || 0) + 1; pets.box.say('<img src=x onerror=alert(1)>'); pets.box.say('想問問題，<b>還是</b>看示範？')`);
  await sleep(300);
  same('純文字，新的取代舊的', await ev(`[${R}.querySelector('.say').textContent, ${R}.querySelectorAll('.say').length, ${R}.querySelectorAll('.say *').length]`), ['想問問題，<b>還是</b>看示範？', 1, 0]);
  await shot('say');
  const b = await ev(`(() => { const r = ${R}.querySelector('.say').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2, r.bottom]; })()`);
  check('提示在容器上方', b[2] <= 300, b);
  await mouse(b[0], b[1]); same('提示不擋下面的點擊', [await ev('through'), await hits()], [1, 0]);
  await ev(`pets.box.say('好')`); await sleep(2900);
  same('自動消失', await ev(`${R}.querySelector('.say').textContent + ${R}.querySelector('.say').className`), 'say');

  } else if (only === 'lifecycle') {
  await mount();
  console.log('— 多個與卸載');
  await mount('box2'); await ev(`pets.box2.say('靠近右上角時，提示要整個留在視窗裡面，放到下方')`); await sleep(300); await shot('corner');
  check('靠邊時提示留在視窗內', await ev(`(() => { const r = box2.firstChild.shadowRoot.querySelector('.say').getBoundingClientRect(); return r.left >= 0 && r.right <= document.documentElement.clientWidth && r.top >= 144; })()`));
  await ev(`pets.box2.setState('success'); pets.box2.say('x'); pets.box2.destroy(); pets.box2.destroy(); pets.box2.setState('error'); pets.box2.say('y')`);
  same('卸載後容器是空的，重複呼叫也安全', await ev('box2.childNodes.length'), 0);
  await ev(`pets.box.setState('thinking')`); check('不影響另一個', await moves());
  await mouse(426, 372); same('另一個仍可啟動', await hits(), 1);
  await ev(`box.style.display = 'none'`); await sleep(300); same('隱藏時不畫', await ev('__left().frames + __left().timers'), 0);
  await ev(`box.style.display = ''`); await sleep(300); check('再顯示時繼續', await moves());
  await ev('pets.box.destroy()'); same('全部卸載後什麼都沒留下', await ev('__left()'), before);
  for (let i = 0; i < 20; i++) { await mount(); await ev(`pets.box.setState('success'); pets.box.say('嗨'); pets.box.destroy()`); }
  same('掛載、卸載 20 次後什麼都沒留下', [await ev('__left()'), await ev('box.childNodes.length')], [before, 0]);
  await ev(`(async () => { const p = mod.mountAssistant({ container: box, onActivate() { pets.self.destroy(); window.gone = true; } }); pets.self = await p; })()`);
  await mouse(426, 372); same('在 onActivate 裡卸載', [await ev('gone'), await ev('box.childNodes.length')], [true, 0]);

  } else if (only === 'calm') {
  console.log('— 減少動態效果');
  const motion = value => cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value }] });
  await motion('reduce'); await mount(); await sleep(200);
  const still = async () => { const a = await picture(); await sleep(2600); return a === await picture() && await ev('__left().frames') === 0; };
  check('待機靜止', await still());
  const idle = await look(); await ev(`pets.box.setState('error')`); check('狀態只換表情', await look() !== idle); check('之後仍靜止', await still());
  await shot('reduced');
  await motion('no-preference'); await sleep(300); check('關閉設定後恢復動作', await moves());
  await ev('pets.box.destroy()'); same('卸載乾淨', await ev('__left()'), before);

  console.log('— 掛載失敗');
  const reject = async o => ev(`mod.mountAssistant(${o}).then(() => 'mounted', e => e.constructor.name)`);
  same('參數不對', [await reject('undefined'), await reject('{ container: null, onActivate() {} }'), await reject('{ container: box }')], ['TypeError', 'TypeError', 'TypeError']);
  for (missing of ['character.json', 'actions.basic.json']) same(`缺少 ${missing}`, [await reject('{ container: box, onActivate() {} }'), await ev('box.childNodes.length'), await ev('__left()')], ['Error', 0, before]);
  missing = ''; await mount(); check('補上後可以重新掛載', await ev(`!!${R}.querySelector('button')`)); await ev('pets.box.destroy()');
  same('整段沒有頁面錯誤', await ev('__live.errors'), []);
  const blocked = c.events.filter(e => e.method === 'Runtime.exceptionThrown' || (e.method === 'Runtime.consoleAPICalled' && e.params.type === 'error'));
  same('主控台沒有錯誤', blocked, []);

  } else if (only === 'pages') {
  console.log('— 示範頁');
  await open(`${url(web)}${BASE}demo.html`);
  await until('掛載', () => ev(`status.textContent; document.getElementById('status').textContent.startsWith('已掛載')`));
  await ev(`document.getElementById('say').click()`); await sleep(300); await shot('demo');
  const at = await ev(`(() => { const r = helper.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
  await mouse(...at); same('啟動次數', await ev(`document.getElementById('count').textContent`), '1');
  await ev(`document.getElementById('destroy').click()`); const empty = await ev('helper.childNodes.length');
  await ev(`document.getElementById('mount').click()`); await until('重新掛載', () => ev(`!!helper.firstChild?.shadowRoot.querySelector('button')`));
  await mouse(...at); same('卸載與重新掛載', [empty, await ev(`document.getElementById('count').textContent`)], [0, '2']);

  console.log('— 原有的嵌入寵物');
  await open(`${url(old)}/apps/embed/demo.html`);
  await until('自動掛載', () => ev('!!window.AvatarPet'));
  await sleep(900); same('自動掛載與招呼', await ev(`[document.querySelectorAll('.avatar-pet').length, document.querySelector('.avatar-speech').textContent]`), [1, '嗨！需要幫忙嗎？']);
  await shot('old-embed');
  await ev(`AvatarPet.brain.stop(); AvatarPet.play('idle'); window.pokes = 0; const p = AvatarPet.brain.poke; AvatarPet.brain.poke = function (...a) { pokes++; return p.apply(this, a); }`);
  const pet = () => ev(`(() => { const r = document.querySelector('.avatar-pet').getBoundingClientRect(); return [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)]; })()`);
  let [x, y] = await pet(); await mouse(x, y); same('點一下會有反應', await ev('pokes'), 1);
  await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
  for (const d of [40, 120, 200]) await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x - d, y, button: 'left', buttons: 1 });
  await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: x - 200, y, button: 'left', clickCount: 1 });
  same('可以拖曳', (await pet())[0], x - 200);
  await ev(`AvatarPet.equip('head', 'partyHat'); AvatarPet.express('love', 3000); AvatarPet.say('好')`); await sleep(200);
  same('API', await ev(`[AvatarPet.avatar.equipment.head, AvatarPet.avatar.currentExpressionId, document.querySelector('.avatar-speech').textContent]`), ['partyHat', 'love', '好']);
  const count = () => ev(`(__live.listeners.get('window:resize')?.size || 0)`), had = await count();
  await ev('AvatarPet.destroy()'); same('卸載後不留 resize 監聽', [had, await count(), await ev(`document.querySelectorAll('.avatar-pet').length`)], [1, 0, 0]);
  }
  same('沒有頁面錯誤', await ev('__live.errors'), []);
} catch (e) { check('測試中斷', false, e.message); }
if (c) { await Promise.race([c.cdp('Browser.close'), sleep(3000)]); c.close(); }
await Promise.race([new Promise(r => (child.exitCode !== null ? r() : child.on('exit', r))), sleep(5000)]);
if (child.exitCode === null) child.kill();
web.closeAllConnections(); web.close(); old.closeAllConnections(); old.close();
try { rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 }); } catch { /* still in use */ }
process.exit(failed ? 1 : 0);
