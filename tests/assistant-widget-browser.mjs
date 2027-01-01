// The packaged website assistant in a real browser: its own static folder, a deep path, a strict CSP, and real
// mouse, touch and key events. Then the older embed demo, which must work as before.
//   node tests/assistant-widget-browser.mjs [folder for screenshots]
// The groups run side by side, each in a browser of its own: two at a time, or JOBS=<number>. ONLY=<group> runs one of them.
// Uses Microsoft Edge; BROWSER=<executable> picks another Chromium, or Firefox (any path ending in firefox.exe or firefox).
// BROWSER=webkit:<folder with playwright-core> runs the engine of Safari (see browsers.mjs).
import { spawn } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { connect, sleep, until } from '../apps/desktop-pet/test/release/cdp.mjs';
import { firefox, webkit } from './browsers.mjs';
import { packageAssistant } from '../tools/package-assistant.mjs';

const GROUPS = ['start', 'states', 'near', 'look', 'play', 'lifecycle', 'walk', 'moved', 'point', 'calm', 'pages', 'phone'], only = process.env.ONLY;
if (!only) {
  const runs = {}, queue = [...GROUPS], jobs = Number(process.env.JOBS) || 2;
  const run = g => new Promise(ok => {
    const p = spawn(process.execPath, [import.meta.filename, ...process.argv.slice(2)], { env: { ...process.env, ONLY: g } });
    let out = ''; p.stdout.on('data', d => { out += d; }); p.stderr.on('data', d => { out += d; });
    p.on('exit', code => { process.stdout.write(out); runs[g] = code; ok(); });
  });
  await Promise.all(Array.from({ length: jobs }, async () => { while (queue.length) await run(queue.shift()); }));
  const bad = GROUPS.filter(g => runs[g] !== 0);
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
let missing = '', dress = null, log = []; // dress: what the character wears from the start
const serve = (root, csp) => new Promise(ok => {
  const s = createServer((q, r) => {
    const p = decodeURIComponent(new URL(q.url, 'http://x').pathname), file = path.join(root, p); log.push(p);
    try {
      if (missing && p.endsWith(missing)) throw 0;
      if (!file.startsWith(root) || !statSync(file).isFile()) throw 0;
      r.writeHead(200, { 'content-type': `${TYPES[path.extname(file)] || 'text/plain'}; charset=utf-8`, 'cache-control': 'no-store', ...(csp && !p.endsWith('demo.html') ? { 'content-security-policy': "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'" } : {}) });
      if (dress && p.endsWith('/character.json')) { const d = JSON.parse(readFileSync(file, 'utf8')); Object.assign(d.defaults.equipment, dress); r.end(JSON.stringify(d)); return; }
      r.end(readFileSync(file));
    } catch { r.writeHead(404); r.end(); }
  }).listen(0, '127.0.0.1', () => ok(s));
});
const web = await serve(site, true), old = await serve(REPO, false), url = s => `http://127.0.0.1:${s.address().port}`;

const profile = path.join(tmp, 'profile'), exe = process.env.BROWSER || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const other = exe.startsWith('webkit:') ? () => webkit(exe.slice(7)) : /firefox(\.exe)?$/i.test(exe) ? () => firefox(exe, profile) : null;
let child = other ? null : spawn(exe, ['--headless=new', '--disable-gpu', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-sync', '--disable-extensions', '--window-size=1000,700', 'about:blank'], { stdio: 'ignore' });

setTimeout(() => { console.log(`失敗  ${only} 超過 180 秒沒有做完`); child?.kill(); process.exit(1); }, 180000).unref(); // e.g. a goTo() that never answers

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
  if (other) { c = await other(); child = c.child; } else {
    const port = await until('瀏覽器', () => readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0]);
    const page = await until('分頁', async () => (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(t => t.type === 'page'));
    c = await connect(page.webSocketDebuggerUrl);
  }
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
  const mount = (id = 'box', more = '') => ev(`(async () => { window.hits ??= 0; window.mod = await import('${BASE}assistant-widget.js'); window.pets ??= {}; pets.${id} = await mod.mountAssistant({ container: ${id}, onActivate: () => hits++, ${more} }); })()`);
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
  if (c.double) await c.double(426, 372); else { await mouse(426, 372, 1); await mouse(426, 372, 2); } same('連點兩下只算一次', await hits(), 1);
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
  // the page lets the user drag the container: the pointer stays on the character, so the browser sends a click at the end
  await ev(`window.clicks = 0; box.addEventListener('click', () => clicks++); box.style.touchAction = 'none'; window.grip = null;
    box.addEventListener('pointerdown', e => { grip = { dx: box.offsetLeft - e.clientX, dy: box.offsetTop - e.clientY }; if (window.capture) box.setPointerCapture(e.pointerId); });
    addEventListener('pointermove', e => { if (grip && window.pull !== false) { box.style.left = e.clientX + grip.dx + 'px'; box.style.top = e.clientY + grip.dy + 'px'; } }); addEventListener('pointerup', () => { grip = null; }); 1`);
  const path = async (kind, ...steps) => {
    const send = kind === 'touch' ? (i, x, y) => cdp('Input.dispatchTouchEvent', { type: i === 0 ? 'touchStart' : i < 0 ? 'touchEnd' : 'touchMove', touchPoints: i < 0 ? [] : [{ x, y }] })
      : (i, x, y) => cdp('Input.dispatchMouseEvent', { type: i === 0 ? 'mousePressed' : i < 0 ? 'mouseReleased' : 'mouseMoved', x, y, button: 'left', buttons: i < 0 ? 0 : 1, clickCount: 1 });
    let i = 0; for (const [x, y] of steps) await send(i++, x, y);
    await send(-1, ...steps.at(-1)); await sleep(400);
    const n = [await ev('clicks'), await hits(), await ev('[box.offsetLeft, box.offsetTop]')]; await ev(`clicks = 0; box.style.left = box.style.top = ''`); return n;
  };
  same('拖移容器後放開：瀏覽器有送出點擊，但不算啟動', await path('mouse', [426, 372], [450, 380], [500, 400]), [1, 0, [434, 328]]);
  same('拖出去又拖回原處也不算', await path('mouse', [426, 372], [500, 400], [426, 372]), [1, 0, [360, 300]]);
  same('手抖 4 px 以內仍算點擊', (await path('mouse', [426, 372], [429, 374]))[1], 1);
  await ev('window.capture = true'); same('網站自己接管指標時也一樣', (await path('mouse', [426, 372], [500, 400])).slice(1), [0, [434, 328]]); console.log(`      按下就接管指標時，普通點擊啟動 ${(await path('mouse', [426, 372]))[1]} 次`); await ev('window.capture = false');
  await mouse(426, 372); same('拖完之後點一下照常', await hits(), 1); await sleep(600);
  await path('mouse', [426, 372], [500, 400]); await ev(`${R}.querySelector('button').focus()`); await key('Enter', 13, '\r'); same('拖完之後按鍵盤照常', await hits(), 1);
  await cdp('Emulation.setTouchEmulationEnabled', { enabled: true });
  same('觸控拖移不算啟動', (await path('touch', [426, 372], [450, 380], [500, 400])).slice(1), [0, [434, 328]]);
  await sleep(600); // right after a drag the browser itself sends no click for a tap
  same('觸控點一下照常', (await path('touch', [426, 372]))[1], 1);
  await cdp('Emulation.setTouchEmulationEnabled', { enabled: false });
  await ev('pets.box.destroy()'); same('卸載後不留指標監聽', (await ev('__left()')).listeners.includes('window:pointer'), true); // the two above belong to this page
  same('　只剩頁面自己的', await ev(`['pointermove', 'pointerup', 'pointercancel'].map(t => __live.listeners.get('window:' + t)?.size || 0)`), [1, 1, 0]);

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
  const top = await ev(`${R}.querySelector('[data-part=body]').getBoundingClientRect().top`);
  check('提示貼近頭頂', top - b[2] > 5 && top - b[2] < 13, [b, top]);
  await mouse(b[0] - 60, 290); same('提示不擋下面的點擊', [await ev('through'), await hits()], [1, 0]);
  await ev(`pets.box.say('好')`); await sleep(2900);
  same('自動消失', await ev(`${R}.querySelector('.say').textContent + ${R}.querySelector('.say').className`), 'say');

  } else if (only === 'near') {
  console.log('— 提示的位置');
  // measured apart from the widget: the box around the drawn body and hat (exact while it stands upright)
  const gap = () => ev(`(() => { const q = n => ${R}.querySelector('[data-part=' + n + ']').getBoundingClientRect(), say = ${R}.querySelector('.say').getBoundingClientRect(), hat = q('headItem'), top = Math.min(q('body').top, hat.height ? hat.top : Infinity), feet = q('feet').bottom, tail = say.left + parseFloat(${R}.querySelector('.say').style.getPropertyValue('--tail')), head = q('body');
    return { gap: Math.round(${R}.querySelector('.say').classList.contains('below') ? say.top - feet : top - say.bottom), tail: Math.round(tail - (head.left + head.width / 2)) }; })()`);
  const good = (g, k = 1) => g.gap >= 8 * k - 3 && g.gap <= 8 * k + 5 && Math.abs(g.tail) <= 8; // k: how much larger than 132×144
  const text = '想問問題，還是看示範？';
  for (const [name, wear, css] of [['沒有帽子', {}, ''], ['皇冠', { head: 'crown' }, ''], ['派對帽', { head: 'partyHat' }, ''], ['小容器', {}, 'width:88px;height:96px'], ['大容器戴帽子', { head: 'partyHat' }, 'width:240px;height:262px'], ['寬容器', {}, 'width:240px;height:144px'], ['高容器', {}, 'width:132px;height:240px']]) {
    dress = wear; await ev(`box.style.cssText = '${css}'`); await mount(); await ev(`pets.box.say('${text}')`); const all = []; await sleep(300); await shot(`near-${name}`); // 0.2 s: it pops up
    await ev(`pets.box.say('${text}')`); await sleep(300); // a slow screenshot must not outlast it
    for (let i = 0; i < 5; i++) { all.push(await gap()); await sleep(90); }
    await ev(`box.style.top = '0px'; pets.box.say('${text}')`); await sleep(400); all.push(await gap()); await shot(`near-below-${name}`);
    const k = await ev('Math.max(0.8, Math.min(box.offsetWidth / 132, box.offsetHeight / 144))'); check(`${name}：上方與下方都離約 8 px（依大小放大），尾巴對著頭`, all.every(g => good(g, k)), all); await ev('pets.box.destroy()');
  }
  dress = null; await ev(`box.style.cssText = ''`); await mount('box', 'walk: true');
  for (const s of ['idle', 'thinking', 'success', 'error', 'guiding']) { // follows the head, and is never on it
    await ev(`pets.box.setState('${s}'); pets.box.say('${text}')`); const all = []; await sleep(200); for (let i = 0; i < 14; i++) { await sleep(90); all.push((await gap()).gap); if (i === 6) await shot(`near-${s}`); }
    check(`${s} 時跟著頭，不壓到`, all.every(g => g >= 3 && g <= 30), all); // success jumps
  }
  await ev(`pets.box.setState('idle'); window.goal = document.createElement('i'); goal.style.cssText = 'position:fixed;left:850px;top:450px;width:60px;height:30px;background:#bcd'; document.body.append(goal); window.trip = pets.box.goTo(goal); pets.box.say('${text}'); 1`);
  const way = []; for (let i = 0; i < 8; i++) { await sleep(90); way.push((await gap()).gap); if (i === 4) await shot('near-way'); }
  check('走路時也貼著', way.every(g => g >= 3 && g <= 20), way);
  await ev('trip'); await ev(`pets.box.say('${text}')`); await sleep(1300); const there = await gap(); await shot('near-point'); check('指東西時也貼著', there.gap >= 4 && there.gap <= 14, there);
  await sleep(3200); await ev('pets.box.goTo(null)'); same('提示消失後不再計算位置', await ev(`${R}.querySelector('.say').textContent`), '');

  } else if (only === 'look') {
  console.log('— 縮放');
  await ev(`window.goal = document.body.appendChild(document.createElement('i')); goal.style.cssText = 'position:fixed;left:700px;top:120px;width:80px;height:30px;background:#bcd'; under.style.display = 'none';
    window.sizes = () => { const q = s => ${R}.querySelector(s), say = getComputedStyle(q('.say')), mark = q('.mark').getBoundingClientRect(), g = goal.getBoundingClientRect(), body = q('[data-part=body]').getBoundingClientRect(), s = q('.say').getBoundingClientRect();
      return { body: body.width, font: parseFloat(say.fontSize), line: parseFloat(say.borderTopWidth), say: q('.say').offsetWidth, frame: g.left - mark.left, thick: parseFloat(getComputedStyle(q('.mark')).borderTopWidth), gap: q('.say').classList.contains('below') ? s.top - q('[data-part=feet]').getBoundingClientRect().bottom : body.top - s.bottom }; };
    window.resize = k => { box.style.width = 132 * k + 'px'; box.style.height = 144 * k + 'px'; }; 1`);
  await mount('box', 'walk: true, mark: true'); await ev('pets.box.goTo(goal)'); await ev(`pets.box.say('想問問題，還是看示範？')`); await sleep(1500);
  const base = await ev('sizes()'), near = (a, b, by = 0.08) => Math.abs(a / b - 1) < by;
  for (const k of [2, 1.5, 0.8, 1]) { // while mounted, beside its target and talking
    await ev(`resize(${k}); pets.box.say('想問問題，還是看示範？')`); await sleep(500); const now = await ev('sizes()'); await shot(`scale-${k}`);
    check(`容器 ${k} 倍：角色、說話框、標示框一起縮放`, ['body', 'font', 'say', 'frame'].every(p => near(now[p], base[p] * k)) && Math.abs(now.thick - 3 * k) < 1 && Math.abs(now.gap - 8 * k) < 5 * Math.max(1, k), { base, now });
  }
  await ev(`resize(0.5); pets.box.say('想問問題，還是看示範？')`); await sleep(500); { const now = await ev('sizes()'); await shot('scale-0.5'); check('很小的容器：角色照縮，字不小於 12 px', near(now.body, base.body / 2) && now.font === 12, now); }
  await ev(`resize(1.5)`); same('在新的大小回到原位', [await ev('pets.box.goTo(null)'), await ev(`(r => [r.left, r.top, r.width, r.height])(box.firstChild.getBoundingClientRect())`)], [true, [360, 300, 198, 216]]);
  await ev('resize(1); pets.box.destroy()');

  console.log('— 換裝與配色');
  await mount('box', 'walk: true, mark: true'); const plain = await picture();
  const all = await ev('pets.box.options()');
  same('可選的部位', all.equip.map(p => p.part), ['head', 'face', 'neck', 'back', 'handR', 'handL']);
  check('每一項都有代號和名稱，裝備裡沒有食物和玩具', all.equip.every(p => p.name && p.current === null && p.items.length && p.items.every(i => i.id && i.name)) && !/"(pudding|ball)"/.test(JSON.stringify(all.equip)), all);
  same('配色', [all.palettes.map(p => p.id), all.palettes.every(p => p.name && /^#[0-9A-F]{6}$/i.test(p.color)), all.palette], [['milk', 'sky', 'peach'], true, 'milk']);
  const still = async () => ev(`(() => { const c = ${R}.querySelector('svg').cloneNode(true); c.querySelectorAll('[data-part=face],[data-part=effect]').forEach(e => e.remove()); return c.innerHTML.replace(/transform="[^"]*"/g, ''); })()`); // clothes and colors, without motion
  const bare = await still(), size = () => ev(`${R}.querySelector('[data-part=body]').getBoundingClientRect().width`), height = await size();
  for (const { part, items } of all.equip) for (const { id } of items) {
    const ok = await ev(`pets.box.setEquip('${part}', '${id}')`), worn = await still(); await ev(`pets.box.say('想問問題，還是看示範？')`); await sleep(250); await shot(`wear-${part}-${id}`);
    const top = await ev(`(() => { const q = [...${R}.querySelectorAll('[data-part=body],[data-part=headItem],[data-part=handRItem],[data-part=handLItem]')].map(e => e.getBoundingClientRect()).filter(r => r.height); return Math.min(...q.map(r => r.top)) - ${R}.querySelector('.say').getBoundingClientRect().bottom; })()`);
    const tall = await size(), off = await ev(`pets.box.setEquip('${part}', null)`);
    if (!ok || !off || worn === bare || await still() !== bare || top < 2 || top > 20 || Math.abs(tall / height - 1) > 0.12) check(`${part} ${id}`, false, { ok, off, changed: worn !== bare, top, tall, height });
  }
  check('每件裝備都穿得上、脫得下，身體不縮小，說話框在它上方', true);
  for (const id of ['umbrella', 'sign', 'flag', 'club']) for (const [where, x, y] of [['左右', 700, 300], ['右邊緣', 890, 300], ['左上角', 5, 5]]) { // what the hands hold never covers what it points at
    await ev(`pets.box.setEquip('handR', '${id}'); pets.box.setEquip('handL', '${id}'); goal.style.left = '${x}px'; goal.style.top = '${y}px'`); const ok = await ev('pets.box.goTo(goal)'); await sleep(700); await shot(`hold-${id}-${x}`);
    const hits = await ev(`(() => { const g = goal.getBoundingClientRect(); return [...${R}.querySelectorAll('[data-part=handRItem] *,[data-part=handLItem] *,[data-part=body]')].filter(e => { const r = e.getBoundingClientRect(); return r.width && r.left < g.right - 1 && r.right > g.left + 1 && r.top < g.bottom - 1 && r.bottom > g.top + 1; }).length; })()`);
    if (!ok || hits) check(`拿著 ${id} 時不蓋住目標（${where}）`, false, { ok, hits });
  }
  for (const [x, left] of [[5, true], [700, false]]) for (const [part, id] of [['handR', 'sign'], ['handL', 'flag'], ['neck', 'nameBadge']]) {
    await ev(`for (const p of ['handR', 'handL', 'neck']) pets.box.setEquip(p, null); pets.box.setEquip('${part}', '${id}'); goal.style.left = '${x}px'`); await ev('pets.box.goTo(goal)'); await sleep(200);
    const got = await ev(`[${R}.querySelector('text[data-fit]').getCTM().a > 0, ${R}.querySelector('[data-part=body]').getCTM().a < 0]`); if (!got[0] || got[1] !== left) check(`${id} 的字左右沒有顛倒（面向${left ? '左' : '右'}）`, false, got);
  }
  check('面向左邊時，看板、旗子、名牌的字不會顛倒', true); await ev(`pets.box.setEquip('neck', null)`);
  check('兩手拿著東西帶路也不蓋住目標', true); await ev(`goal.style.left = '700px'; goal.style.top = '120px'; pets.box.setEquip('handR', null); pets.box.setEquip('handL', null); pets.box.goTo(null)`);
  await ev(`pets.box.setEquip('head', 'crown'); pets.box.setEquip('handR', 'umbrella'); pets.box.setPalette('sky')`);
  const now = await ev('pets.box.options()'); same('查得到目前的選擇', [now.equip.filter(p => p.current).map(p => [p.part, p.current]), now.palette], [[['head', 'crown'], ['handR', 'umbrella']], 'sky']);
  check('配色換了', (await still()).includes('#7CCBF3'));
  const dressed = await still();
  const bads = ["setEquip('head', 'nope')", "setEquip('head', 'sunglasses')", "setEquip('hat', 'crown')", "setEquip('mouth', 'pudding')", "setEquip('constructor', null)", "setEquip('head', 'constructor')", "setEquip('head', undefined)", "setEquip('head', ['crown'])", 'setEquip()', "setPalette('nope')", "setPalette('__proto__')", 'setPalette({ primary: "red" })', 'setPalette()'];
  same('不認得的選項回傳 false，造型不變', [(await ev(`[${bads.map(b => `pets.box.${b}`).join()}]`)).some(Boolean), await still() === dressed], [false, true]);
  await ev(`(o => { o.equip[0].items.length = 0; o.palettes[0].id = 'x'; o.equip[0].current = 'x'; })(pets.box.options())`); same('改動查到的清單不影響牠', await ev('pets.box.options()'), now);
  for (const s of ['idle', 'thinking', 'success', 'error', 'guiding']) { await ev(`pets.box.setState('${s}')`); await sleep(120); } check('換狀態不會脫掉', (await still()).includes('#7CCBF3') && (await ev('pets.box.options()')).equip[0].current === 'crown');
  await ev('pets.box.setState("idle")'); same('穿著裝備也能帶路', await ev('pets.box.goTo(goal)'), true); await ev(`pets.box.say('按這裡')`); await sleep(400); await shot('wear-way'); await ev('pets.box.goTo(null)');
  await ev(`box.style.display = 'none'`); await sleep(200); await ev(`pets.box.setEquip('head', 'strawHat'); pets.box.setPalette('peach')`); await ev(`box.style.display = ''`); await sleep(300);
  check('隱藏時換的，出現時已換好', (await still()).includes('#FF9F7A') && (await ev(`${R}.querySelector('[data-part=headItem]').getBoundingClientRect().width`)) > 20);
  await ev(`pets.box.setEquip('head', null); pets.box.setEquip('handR', null); pets.box.setPalette(null)`); check('可以全部換回原樣', await still() === bare && (await ev('pets.box.options()')).palette === 'milk');
  await mount('box2'); await ev(`pets.box2.setPalette('sky'); pets.box2.setEquip('head', 'crown')`); check('不影響另一個', await still() === bare); await ev('pets.box2.destroy()');
  same('不留下任何儲存', await ev(`Object.keys(localStorage).join()`), 'avatar:snapshot:doro');
  await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] }); await sleep(100);
  await ev(`pets.box.setEquip('head', 'crown')`); check('減少動態效果時也馬上換好', (await still()) !== bare && !(await moves()));
  await ev('pets.box.destroy()'); same('卸載後呼叫沒有作用', [await ev(`[pets.box.setEquip('head', 'crown'), pets.box.setPalette('sky')]`), await ev('__left()')], [[false, false], before]);

  } else if (only === 'play') {
  console.log('— 餵食');
  await ev(`window.bodyAt = () => { const r = ${R}.querySelector('[data-part=body]').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
    window.thing = () => { const t = ${R}.querySelector('.thing'), r = t.getBoundingClientRect(); return getComputedStyle(t).display === 'none' ? null : [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)]; };
    window.mouth = () => ${R}.querySelector('[data-part=mouthItem] g g, [data-part=mouthItem] path, [data-part=mouthItem] circle') !== null; window.home = () => { const r = box.firstChild.getBoundingClientRect(); return [r.left, r.top]; };
    window.away = 0; addEventListener('click', () => away++); under.onclick = () => window.through = (window.through || 0) + 1; under.style.cssText = 'left:600px;top:100px;width:200px;height:80px'; 1`);
  const hover = (x, y) => cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y }), go = (id, more = '') => ev(`window.done = 'open'; pets.box.play(${JSON.stringify(id)}${more}).then(v => { done = v; }); 1`);
  const over = () => until('結束', async () => await ev('done') !== 'open', 25000).then(() => ev('done')), back = () => until('回家', () => ev(`box.firstChild.style.length === 0`), 9000), say = () => ev(`${R}.querySelector('.say').textContent`);
  await mount('box', 'walk: true');
  same('可以玩的項目', (await ev('pets.box.options()')).play, [{ id: 'pudding', name: '布丁', kind: 'food' }, { id: 'driedFish', name: '小魚乾', kind: 'food' }, { id: 'watermelon', name: '西瓜', kind: 'food' }, { id: 'ball', name: '小皮球', kind: 'toy' }]);
  await go('pudding'); await sleep(80); check('食物先出現在牠旁邊', (await ev('thing()')) !== null, await ev('thing()'));
  await hover(700, 140); await sleep(80); same('跟著滑鼠', await ev('thing()'), [700, 140]); await shot('play-hand');
  await mouse(700, 140); same('放下時不會點到頁面的按鈕', [await ev('window.through || 0'), await hits()], [0, 0]);
  await sleep(150); same('留在放下的地方', await ev('thing()'), [700, 140]); check('走過去', (await ev('home()'))[0] > 360, await ev('home()'));
  await until('開始吃', () => ev('mouth()'), 6000); await sleep(400); await shot('play-eat'); const near = await ev('bodyAt()'); check('在食物旁邊吃，食物到了嘴裡', Math.abs(near[0] - 700) < 90 && await ev('thing()') === null, near);
  same('吃完回傳 true', await over(), true); check('說了喜歡吃', (await say()).length > 1, await say()); await back(); same('走回原位，嘴裡沒有東西', [await ev('home()'), await ev('mouth()')], [[360, 300], false]);
  await mouse(700, 140); same('結束後頁面照常可以點', await ev('through'), 1); await ev(`pets.box.say('')`);

  await go('watermelon'); await hover(200, 200); await key('Escape', 27); same('Esc 收起', [await over(), await ev('thing()')], [false, null]);
  await go('watermelon'); await hover(200, 200); await sleep(50); await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: 200, y: 200, button: 'right', clickCount: 1 }); await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 200, y: 200, button: 'right', clickCount: 1 }); same('滑鼠右鍵收起', await over(), false);
  await go('driedFish'); same('play(null) 收起', [await ev('pets.box.play(null)'), await over(), await ev('pets.box.play(null)')], [true, false, false]);
  await go('driedFish'); await go('pudding'); await sleep(50); const [bx, by] = await ev('bodyAt()'); await mouse(bx, by); await until('開始吃', () => ev('mouth()'), 2000); same('直接放在牠身上就吃，不算點牠', await hits(), 0);
  await sleep(300); await ev('pets.box.play(null)'); await sleep(80); same('吃到一半收起', [await over(), await ev('mouth()')], [false, false]); await back();
  await go('pudding', ', { direct: true }'); await until('開始吃', () => ev('mouth()'), 2000); same('不用滑鼠也能餵：在原地吃', [await ev('home()'), await over()], [[360, 300], true]); await back();
  await ev(`pets.box.setState('thinking')`); await go('pudding', ', { direct: true }'); await over(); await back(); await sleep(200); check('玩完恢復原本的狀態', await ev(`${R}.querySelector('[data-part=effect]').innerHTML.length > 0`)); await ev(`pets.box.setState('idle')`);

  console.log('— 丟球');
  const drag = c.drag ?? (async (...p) => { let i = 0; for (const [x, y] of p) { await cdp('Input.dispatchMouseEvent', { type: i++ ? 'mouseMoved' : 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 }); await sleep(16); } await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: p.at(-1)[0], y: p.at(-1)[1], button: 'left', clickCount: 1 }); });
  await go('ball'); await hover(300, 400); await drag([300, 400], [330, 380], [380, 350], [440, 320]);
  const way = []; for (let i = 0; i < 5; i++) { await sleep(60); way.push(await ev('thing()')); } await shot('play-fly'); check('球往甩的方向飛', way.at(-1)?.[0] > way[0]?.[0] && way[0][0] > 440, way);
  await until('叼住', () => ev('mouth()'), 12000); await shot('play-mouth'); await until('放下', () => ev('thing() !== null'), 12000); await sleep(100); await shot('play-rest');
  { const t = await ev('thing()'), b = await ev('bodyAt()'); check('撿回滑鼠旁，球放在腳邊', Math.abs(b[0] - 440) < 130 && Math.abs(t[0] - b[0]) < 90 && !(await ev('mouth()')), { t, b });
    await drag(t, [t[0] - 30, t[1] - 20], [t[0] - 80, t[1] - 50]); await until('再飛出去', () => ev(`(thing()?.[0] ?? 999) < ${t[0] - 80}`), 3000); check('抓起來可以再丟', (await ev('thing()'))?.[0] < t[0] - 80, [t, await ev('thing()')]); same('　不算點牠', await hits(), 0); }
  // thrown this near, it is taken and put down again before the mouth is ever drawn: wait until the ball lies ready at its feet
  await until('再撿回來', () => ev(`thing() !== null && ${R}.querySelector('.thing').style.pointerEvents === 'auto'`), 12000); await ev('pets.box.play(null)'); await sleep(80); same('撿回來過，收起時回傳 true', [await over(), await ev('mouth()'), await ev('thing()')], [true, false, null]); await back();
  await go('ball'); await hover(500, 300); await drag([500, 300], [500, 300]); { let low = 0; for (let i = 0; i < 40 && low <= 500; i++) { await sleep(25); low = Math.max(low, (await ev('thing()'))?.[1] ?? 0); } check('不甩就掉到底', low > 500, low); }
  await ev(`window.goal = document.body.appendChild(document.createElement('i')); goal.style.cssText = 'position:fixed;left:100px;top:100px;width:80px;height:30px'; 1`);
  same('帶路時自動收起', [await ev('pets.box.goTo(goal)'), await over(), await ev('thing()')], [true, false, null]); await go('pudding'); await sleep(50); await ev('pets.box.setWalk(false)'); same('關閉走動時收起並回原位', await over(), false); await back();
  same('不能走動時不能丟球', await ev(`pets.box.play('ball')`), false);
  await go('pudding'); await hover(700, 500); await mouse(700, 500); same('不能走動時，放在別處就收起', await over(), false); await go('pudding'); await sleep(50); await mouse(...await ev('bodyAt()')); same('　放在牠身上會吃', [await over(), await ev('home()')], [true, [360, 300]]); await back();
  same('不認得的項目', await ev(`Promise.all([pets.box.play('nope'), pets.box.play('crown'), pets.box.play('constructor'), pets.box.play(), pets.box.play('ball', { direct: true })])`), [false, false, false, false, false]);

  console.log('— 觸控、減少動態效果、卸載');
  await ev('pets.box.setWalk(true)'); await cdp('Emulation.setTouchEmulationEnabled', { enabled: true }); const touch = (type, x, y) => cdp('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  await go('pudding'); await sleep(80); await ev('through = 0'); await touch('touchStart', 640, 120); await touch('touchMove', 680, 130); await touch('touchMove', 700, 140); await sleep(50); same('手指拖著食物', await ev('thing()'), [700, 140]); await touch('touchEnd'); await sleep(400);
  same('放開後不會點到下面的按鈕', await ev('through'), 0); await until('開始吃', () => ev('mouth()'), 6000); same('　會走過去吃', await over(), true); await back(); await cdp('Emulation.setTouchEmulationEnabled', { enabled: false });
  await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] }); await sleep(100);
  await go('pudding'); await hover(700, 140); await mouse(700, 140); await sleep(150); same('減少動態效果：直接到食物旁吃', [await ev('mouth()'), Math.abs((await ev('bodyAt()'))[0] - 700) < 90], [true, true]); await shot('play-calm'); same('　吃得完，也回得來', await over(), true); await back();
  await go('ball'); await hover(200, 300); await drag([200, 300], [300, 280], [420, 260]); await sleep(300); same('　球不飛，直接撿回來', [(await ev('thing()')) !== null, await ev('mouth()'), Math.abs((await ev('bodyAt()'))[0] - 420) < 130], [true, false, true]); await ev('pets.box.play(null)'); same('　', await over(), true); await back();
  await cdp('Emulation.setEmulatedMedia', { features: [] }); await sleep(100);
  await go('ball'); await hover(200, 300); await ev(`box.style.display = 'none'`); same('隱藏時收起', await over(), false); await ev(`box.style.display = ''`); await sleep(200); check('　再出現時照常', await moves());
  const mine = await ev('__left()'); for (const [id, wait] of [['pudding', 60], ['ball', 60]]) { await go(id); await hover(300, 200); await sleep(wait); await ev('pets.box.destroy()'); same(`玩 ${id} 時卸載`, [await over(), await ev('box.childNodes.length'), (({ listeners, ...r }) => [listeners.replace('window:click×1', ''), r])(await ev('__left()'))], [false, 0, ['', { timers: 0, frames: 0, observers: 0 }]]); await mount('box', 'walk: true'); }
  await go('pudding', ', { direct: true }'); await until('開始吃', () => ev('mouth()'), 2000); await ev('pets.box.destroy()'); await sleep(50); same('吃到一半卸載', (await ev('__left()')).timers, 0);

  console.log('— 深色');
  const colors = () => ev(`(c => [c.backgroundColor, c.color, getComputedStyle(${R}.querySelector('.say'), '::after').backgroundColor, ${R}.querySelector('[data-part=shadow]').getAttribute('fill')])(getComputedStyle(${R}.querySelector('.say')))`);
  await ev(`document.body.style.background = '#1b232b'`); await mount('box', `theme: 'dark'`); await ev(`pets.box.say('想問問題，還是看示範？')`); await sleep(300); const dark = await colors(); await shot('dark');
  same('一開始就是深色，尾巴同色', [dark[0], dark[2], dark[3]], ['rgb(36, 48, 60)', 'rgb(36, 48, 60)', '#05070A']); await ev(`pets.box.setTheme('light')`); await sleep(100); const light = await colors(); same('可以切回淺色', [light[0], light[2], light[3]], ['rgb(255, 255, 255)', 'rgb(255, 255, 255)', '#1d2a33']);
  await ev(`pets.box.setTheme('nope')`); same('不認得的當作淺色', await colors(), light); await ev('pets.box.destroy()'); await mount(); await ev(`pets.box.say('x')`); await sleep(80); same('不指定就是淺色', await colors(), light);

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

  } else if (only === 'walk') {
  console.log('— 走動指引');
  // elements to point at, placed by hand in the window (about 980×600)
  await ev(`window.put = (id, x, y, w, h) => { let e = document.getElementById(id); if (!e) { e = document.createElement('i'); e.id = id; document.body.append(e); } Object.assign(e.style, { position: 'fixed', display: 'block', background: '#bcd', left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px' }); return e; };
    window.at = e => { const r = e.getBoundingClientRect(); return { l: Math.round(r.left), t: Math.round(r.top), r: Math.round(r.right), b: Math.round(r.bottom) }; };
    window.apart = (a, b) => a.r <= b.l || b.r <= a.l || a.b <= b.t || b.b <= a.t;
    window.inside = a => a.l >= 0 && a.t >= 0 && a.r <= document.documentElement.clientWidth && a.b <= document.documentElement.clientHeight; under.style.display = 'none'; 1`);
  const H = 'box.firstChild', at = () => ev(`at(${H})`), home = { l: 360, t: 300, r: 492, b: 444 };
  const good = id => ev(`(() => { const pet = at(${H}), say = at(${R}.querySelector('.say')), goal = at(${id}); return { beside: apart(pet, goal), inside: inside(pet), bubble: apart(say, goal) && inside(say) }; })()`), fine = { beside: true, inside: true, bubble: true };
  const action = () => ev(`${R}.querySelector('[data-part=root]').getAttribute('transform')`);
  await mount(); await ev(`put('a', 700, 100, 120, 40)`);
  same('沒有開啟時固定在原位', [await ev('pets.box.goTo(a)'), await at()], [false, home]);
  await ev('pets.box.destroy()'); await mount('box', 'walk: true');
  await sleep(1200); same('平常不會自己走動', [await at(), await ev(`${H}.style.length`)], [home, 0]);
  await ev(`window.path = []; window.trip = pets.box.goTo(a); 1`);
  for (let i = 0; i < 4; i++) { await sleep(120); await ev(`path.push(at(${H}).l)`); }
  const way = await ev('path'); check('一步步走過去', way.every((x, i) => x > (way[i - 1] ?? 360)), way);
  const p = await at(); await mouse((p.l + p.r) / 2, (p.t + p.b) / 2); same('走動中也能點', await hits(), 1);
  same('走到了', await ev('trip'), true);
  await ev(`pets.box.say('在這裡選日期，選好之後再按下面的按鈕')`); await sleep(500); await shot('walk-right');
  same('站在旁邊，不蓋住目標', await good('a'), fine);
  check('面向目標', (await action()).includes('scale(') === true && ((await at()).l > 700) === /scale\(-/.test(await action()), [await at(), await action()]);
  for (const [name, ...r] of [['右邊緣', 850, 300, 120, 40], ['左邊緣', 5, 300, 120, 40], ['左上角', 0, 0, 90, 30], ['右下角', 880, 560, 90, 30], ['整排寬的欄位', 10, 200, 940, 40], ['底部整排', 10, 540, 940, 40], ['高的區塊', 300, 20, 200, 540]]) {
    await ev(`put('a', ${r})`); const ok = await ev('pets.box.goTo(a)'); await ev(`pets.box.say('在這裡選日期，選好之後再按下面的按鈕')`); await sleep(250); await shot('walk-' + r.join('-'));
    same(`目標在${name}`, [ok, await good('a')], [true, fine]);
  }
  await ev(`put('a', 500, 200, 120, 40)`); await ev('pets.box.goTo(a)');
  const p1 = await at(); await ev(`put('a', 480, 260, 120, 40)`); await sleep(120); const p2 = await at();
  same('目標移動時跟著', [p2.l - p1.l, p2.t - p1.t], [-20, 60]);
  await ev(`a.style.position = 'absolute'; a.style.top = '260px'; scrollTo(0, 90)`); await sleep(150); same('捲動時跟著', (await at()).t, p2.t - 90); await ev('scrollTo(0, 0)');
  await ev(`put('a', 100, 100, 80, 30); put('b', 800, 400, 80, 30); window.first = pets.box.goTo(a); 1`); await sleep(200);
  same('改走新目標', [await ev('pets.box.goTo(b)'), await ev('first'), await good('b').then(g => g.beside)], [true, false, true]);
  await ev('b.remove()'); await until('回家', async () => (await at()).l === 360, 6000); same('目標消失時走回原位', await at(), home);
  await ev(`put('a', 700, 100, 120, 40)`); same('走回原位', [await ev('pets.box.goTo(a)'), await ev('pets.box.goTo(null)'), await at()], [true, true, home]);
  await sleep(300); same('回來後恢復待機，不再計算位置', [await ev(`${R}.querySelector('[data-part=effect]').innerHTML`), await ev(`${H}.style.length`), /scale\(-/.test(await action())], ['', 0, false]);
  same('不合用的目標', [await ev('pets.box.goTo(undefined)'), await ev(`pets.box.goTo('#a')`), await at()], [false, false, home]);
  await ev(`put('a', 700, 3000, 120, 40)`); same('目標在畫面外', [await ev('pets.box.goTo(a)'), await at()], [false, home]);
  await ev(`put('a', 0, 0, 980, 620)`); same('目標占滿畫面時不去蓋住', [await ev('pets.box.goTo(a)'), await at()], [false, home]);
  await ev(`put('a', 700, 3000, 120, 40); setTimeout(() => put('a', 700, 100, 120, 40), 400); 1`); same('等頁面捲動好', await ev('pets.box.goTo(a)'), true);
  await ev(`pets.box.setState('thinking'); 1`); await sleep(400); check('到了之後仍可換狀態', await ev(`${R}.querySelector('[data-part=effect]').innerHTML.length > 0`));
  await ev('pets.box.setWalk(false)'); await until('回家', async () => (await at()).l === 360, 6000);
  same('執行中關閉走動', [await at(), await ev('pets.box.goTo(a)')], [home, false]);
  await ev('pets.box.setWalk(true)'); await ev('pets.box.goTo(a)'); await ev(`box.style.display = 'none'`); await sleep(300);
  same('容器隱藏時停下來', await ev('__left().frames + __left().timers'), 0);
  await ev(`box.style.display = ''`); await sleep(200); same('再顯示時在原位', await at(), home);
  await ev(`window.trip = pets.box.goTo(a); pets.box.say('x'); 1`); await sleep(200); await ev('pets.box.destroy()');
  same('走到一半卸載', [await ev('trip'), await ev('pets.box.goTo(a)'), await ev('box.childNodes.length'), await ev('__left()')], [false, false, 0, before]);
  await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await mount('box', 'walk: true'); const t0 = Date.now(), there = await ev('pets.box.goTo(a)');
  same('減少動態效果時直接出現', [there, Date.now() - t0 < 400, (await good('a')).beside], [true, true, true]); await shot('walk-reduced');
  await ev('pets.box.goTo(null)'); same('直接回來', await at(), home); await ev('pets.box.destroy()');
  } else if (only === 'moved') {
  console.log('— 容器移動與換位置');
  await ev(`window.at = e => { const r = e.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top)]; };
    window.goal = document.body.appendChild(document.createElement('i')); goal.style.cssText = 'position:fixed;left:800px;top:120px;width:80px;height:30px;background:#bcd'; under.style.display = 'none';
    window.beside = e => { const p = box.firstChild.getBoundingClientRect(), g = e.getBoundingClientRect(); return Math.min(Math.abs(p.left - g.right), Math.abs(g.left - p.right)) < 14; };
    window.place = (x, y) => { box.style.left = x + 'px'; box.style.top = y + 'px'; }; window.framed = e => { const m = ${R}.querySelector('.mark'), r = m.getBoundingClientRect(), g = e.getBoundingClientRect(); return getComputedStyle(m).display !== 'none' && Math.round(g.left - r.left) === 5 && Math.round(r.bottom - g.bottom) === 5; };
    window.near = () => { const say = ${R}.querySelector('.say'), s = say.getBoundingClientRect(), b = ${R}.querySelector('[data-part=body]').getBoundingClientRect(), f = ${R}.querySelector('[data-part=feet]').getBoundingClientRect(); const d = say.classList.contains('below') ? s.top - f.bottom : b.top - s.bottom; return d > 3 && d < 14 && document.elementsFromPoint(0, 0) && s.width > 50; }; 1`);
  const pet = () => ev('at(box.firstChild)');
  await mount('box', 'walk: true, mark: true');
  await ev(`pets.box.say('跟著容器走'); place(200, 380)`); same('在原位時馬上跟著容器', [await pet(), await ev('at(box)')], [[200, 380], [200, 380]]); await sleep(100); same('　說話框也是', await ev('near()'), true);
  await mouse(266, 452); same('　新的位置可以點', await hits(), 1);
  await ev('window.trip = pets.box.goTo(goal); 1'); await sleep(350);
  const jump = await ev(`new Promise(ok => { const a = at(box.firstChild); place(20, 60); requestAnimationFrame(() => requestAnimationFrame(() => ok([a, at(box.firstChild)]))); })`);
  check('走到一半時移動容器，牠不會跳走', Math.hypot(jump[1][0] - jump[0][0], jump[1][1] - jump[0][1]) < 60, jump);
  same('　仍然走到目標', [await ev('trip'), await ev('beside(goal)'), await ev('framed(goal)')], [true, true, true]);
  const stay = await pet(); await ev('place(300, 400)'); await sleep(80); same('站在目標旁時移動容器，牠留在原地', await pet(), stay);
  await ev('window.trip = pets.box.goTo(null); 1'); await sleep(200); await ev('place(120, 330)');
  same('回家途中移動容器，回到新的位置', [await ev('trip'), await pet(), await ev('box.firstChild.style.length')], [true, [120, 330], 0]);

  await ev(`window.dlg = document.body.appendChild(document.createElement('dialog')); dlg.style.cssText = 'width:560px;height:300px;padding:0;border:0'; dlg.innerHTML = '<input id="field"><p id="text">some words in here</p>'; field.style.cssText = 'position:absolute;left:400px;top:60px;width:90px;height:28px'; 1`);
  same('搬進對話框後立刻 goTo()', await ev(`dlg.showModal(), dlg.append(box), pets.box.goTo(field)`), true);
  await ev(`pets.box.say('填這一格')`); await sleep(300); await shot('dialog');
  same('　站在旁邊、有框、說話框貼著', [await ev('beside(field)'), await ev('framed(field)'), await ev('near()')], [true, true, true]);
  same('　真的在最上層', await ev(`(() => { const r = box.firstChild.getBoundingClientRect(); return document.elementFromPoint(r.left + 66, r.top + 90) === box.firstChild; })()`), true);
  { const [x, y] = await pet(); await mouse(x + 66, y + 90); same('　可以點', await hits(), 1); }
  same('關閉後搬回來，goTo(null) 回到原位', [await ev(`dlg.close(), document.body.append(box), pets.box.goTo(null)`), await pet()], [true, [120, 330]]);
  await ev(`pets.box.say('')`);
  await ev('dlg.append(box)'); await sleep(200); same('在關著的對話框裡時不能帶路，也不畫', [await ev('pets.box.goTo(goal)'), (await ev('__left()')).frames + (await ev('__left()')).timers], [false, 0]);
  same('搬回來後立刻可以帶路', [await ev('document.body.append(box), pets.box.goTo(goal)'), await ev('beside(goal)')], [true, true]);
  await ev('dlg.append(box)'); await sleep(200); await ev('document.body.append(box)'); await sleep(200); same('對話框關著時回到原位', await pet(), [120, 330]); check('　之後照常動', await moves());
  same('先搬再開啟也可以', await ev(`dlg.append(box), dlg.showModal(), pets.box.goTo(field)`), true); await ev(`dlg.close(), document.body.append(box), pets.box.goTo(null)`);
  await ev('pets.box.destroy()'); same('卸載乾淨', [await ev('box.childNodes.length'), await ev('__left()')], [0, before]);

  } else if (only === 'point') {
  console.log('— 跑步與指東西');
  await ev(`window.put = (id, x, y, w, h) => { let e = document.getElementById(id); if (!e) { e = document.createElement('i'); e.id = id; document.body.append(e); } Object.assign(e.style, { position: 'fixed', display: 'block', background: '#bcd', left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px' }); return e; }; under.style.display = 'none';
    document.body.insertAdjacentHTML('beforeend', '<p id="text">first line of it\\nsecond line here\\nthird line\\nfourth line</p>');
    text.style.cssText = 'position:fixed;margin:0;left:60px;top:120px;width:300px;font:16px/28px sans-serif;white-space:pre';
    window.line = n => { const t = text.firstChild, s = t.data.split('\\n'), a = s.slice(0, n).join(' ').length + (n ? 1 : 0), r = document.createRange(); r.setStart(t, a); r.setEnd(t, a + s[n].length); return r; };
    // from the shoulder through the hand: how far it passes from the middle of the nearest part of the target, in degrees
    window.miss = goal => { const root = ${R}, arm = root.querySelector('[data-part=armR]').getScreenCTM(), hand = root.querySelector('[data-part=handRAnchor]').getScreenCTM(), g = goal.getBoundingClientRect(), dir = root.querySelector('[data-part=root]').getScreenCTM().a < 0 ? -1 : 1;
      const near = (v, a, b) => { const i = Math.min(16, (b - a) / 2); return Math.max(a + i, Math.min(b - i, v)); }, x = near(arm.e + dir * 24, g.left, g.right), y = near(arm.f, g.top, g.bottom);
      const d = (Math.atan2(hand.f - arm.f, hand.e - arm.e) - Math.atan2(y - arm.f, x - arm.e)) * 180 / Math.PI; return Math.round(Math.abs((d + 540) % 360 - 180)); };
    window.ring = goal => { const m = ${R}.querySelector('.mark'), r = m.getBoundingClientRect(), g = goal.getBoundingClientRect(); return getComputedStyle(m).display === 'none' ? null : [g.left - r.left, g.top - r.top, r.right - g.right, r.bottom - g.bottom].map(Math.round); }; 1`);
  await mount('box', 'walk: true, mark: true');
  const lift = async (n = 30) => { let top = 0; for (let i = 0; i < n; i++) { await sleep(20); top = Math.max(top, await ev(`0 - ${R}.querySelector('[data-part=root]').getAttribute('transform').split(/[,)]/)[1]`)); } return top; };
  await ev(`put('a', 560, 330, 60, 30); window.trip = pets.box.goTo(a); 1`); const slow = await lift(); await ev('trip'); await ev('pets.box.goTo(null)');
  await ev(`put('a', 900, 10, 60, 30); window.trip = pets.box.goTo(a); 1`); const early = await lift(10); same('路上沒有標示框', await ev('ring(a)'), null); await shot('run'); const quick = Math.max(early, await lift(20)); await ev('trip'); // the frame first: the run takes about 1.2 s
  check('近的用走，遠的用跑', slow > 0 && slow < 4 && quick > 5, { slow, quick });
  for (const [name, ...r] of [['左上的按鈕', 20, 20, 60, 30], ['右邊的按鈕', 880, 300, 80, 30], ['中間的按鈕', 500, 200, 80, 30], ['底部的按鈕', 500, 560, 80, 30], ['整排寬、在上方', 10, 60, 960, 30], ['整排寬、在下方', 10, 540, 960, 30]]) {
    await ev(`put('a', ${r})`); await ev('pets.box.goTo(a)'); await sleep(1500); await shot(`point-${r.join('-')}`);
    const off = await ev('miss(a)'); check(`手對準${name}`, off <= (r[2] > 900 ? 35 : 12), off); // straight up is held off the face
    same('　標示框圍住它', await ev('ring(a)'), [5, 5, 5, 5]);
  }
  await ev(`put('a', 500, 200, 80, 30)`); await ev('pets.box.goTo(a)'); await ev(`put('a', 480, 260, 80, 30)`); await sleep(1200); check('目標移動後仍對準', await ev('miss(a)') <= 12, await ev('miss(a)')); same('　標示框跟著', await ev('ring(a)'), [5, 5, 5, 5]);
  await mouse(520, 275); same('標示框不擋點擊', await ev(`document.elementFromPoint(520, 275).id`), 'a');
  await ev(`a.style.display = 'none'`);
  for (const n of [0, 1, 3]) { const ok = await ev(`pets.box.goTo(window.row = line(${n}))`); await sleep(1300); await shot(`line-${n}`); same(`指第 ${n + 1} 行`, [ok, await ev('ring(row)'), await ev('miss(row)') <= 12], [true, [5, 5, 5, 5], true]); }
  await ev('text.textContent = ""'); await until('回家', () => ev(`box.firstChild.style.length === 0`), 6000); same('那行字消失時走回原位，標示框收起', await ev('ring(box)'), null);
  await ev(`put('a', 500, 200, 80, 30)`); await ev('pets.box.goTo(a)'); await ev('pets.box.destroy()'); same('卸載乾淨', [await ev('box.childNodes.length'), await ev('__left()')], [0, before]);
  await mount('box', 'walk: true'); await ev('pets.box.goTo(a)'); await sleep(200); same('沒有要求時不畫標示框', await ev('ring(a)'), null); await ev('pets.box.destroy()');
  await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await mount('box', 'walk: true, mark: true'); await ev('pets.box.goTo(a)'); await sleep(100); await shot('point-reduced');
  same('減少動態效果時仍然指著', [await ev('miss(a)') <= 12, await ev('ring(a)'), await moves()], [true, [5, 5, 5, 5], false]); await ev('pets.box.destroy()');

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
  const blocked = c.events.filter(e => e.method === 'Runtime.exceptionThrown' || (e.method === 'Runtime.consoleAPICalled' && e.params.type === 'error')).filter(e => !e.params.text?.includes('/favicon.ico')); // Firefox reports the icon it looks for by itself
  same('主控台沒有錯誤', blocked, []);

  } else if (only === 'pages') {
  console.log('— 示範頁');
  await open(`${url(web)}${BASE}demo.html`);
  await until('掛載', () => ev(`status.textContent; document.getElementById('status').textContent.startsWith('已掛載')`));
  await ev(`document.getElementById('say').click()`); await sleep(300); await shot('demo');
  await ev(`window.choose = (i, v) => { const s = document.querySelectorAll('#wear select')[i]; s.value = v; s.dispatchEvent(new Event('change')); }; choose(0, 'crown'); choose(6, 'sky'); document.getElementById('size').value = 1.5; document.getElementById('size').dispatchEvent(new Event('input')); 1`); await sleep(300); await shot('demo-look');
  same('示範頁的大小、裝備與配色選單', await ev(`(r => [document.querySelectorAll('#wear select').length, r.innerHTML.includes('#7CCBF3'), r.querySelector('[data-part=headItem]').getBoundingClientRect().width > 40, r.querySelector('svg').clientWidth])(document.getElementById('helper').firstChild.shadowRoot)`), [7, true, true, 198]);
  await ev(`choose(0, ''); choose(6, 'milk'); document.getElementById('size').value = 1; document.getElementById('size').dispatchEvent(new Event('input')); 1`);
  const at = await ev(`(() => { const r = helper.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
  await mouse(...at); same('啟動次數', await ev(`document.getElementById('count').textContent`), '1');
  await ev(`document.getElementById('tour').click()`); await until('教學走到日期', () => ev(`helper.firstChild.shadowRoot.querySelector('.say').textContent === '先在這裡選日期'`), 8000); await sleep(200); await shot('demo-tour');
  await until('教學走到送出', () => ev(`helper.firstChild.shadowRoot.querySelector('.say').textContent === '再按這裡送出'`), 8000); await until('教學結束', () => ev(`!helper.firstChild.style.length`), 9000); check('示範教學走完並回原位', true);
  const say = () => ev(`helper.firstChild.shadowRoot.querySelector('.say').textContent`), framed = goal => ev(`(() => { const m = helper.firstChild.shadowRoot.querySelector('.mark').getBoundingClientRect(), g = ${goal}.getBoundingClientRect(); return Math.round(g.top - m.top); })()`);
  await ev(`document.getElementById('press').click()`); await until('按這個按鈕', async () => await say() === '按這個按鈕', 8000); await sleep(600); same('指按鈕', await framed(`document.getElementById('preview')`), 5); await shot('demo-press');
  await ev(`document.getElementById('read').click()`); await until('看這一行', async () => await say() === '現在看這一行', 8000); await sleep(600);
  const row = await ev(`(() => { const m = helper.firstChild.shadowRoot.querySelector('.mark').getBoundingClientRect(), g = document.getElementById('lines').getBoundingClientRect(); return [m.height < 45, Math.abs(m.top + m.height / 2 - g.top - g.height / 2) < 3]; })()`); same('指文字的第二行', row, [true, true]); await shot('demo-read');
  await ev('document.getElementById("home").click()'); await until('回原位', () => ev(`!helper.firstChild.style.length`), 8000);
  const part = q => `helper.firstChild.shadowRoot.querySelector('${q}')`;
  await ev(`document.getElementById('dark').click(); document.querySelector('[data-play=pudding]').click()`); await sleep(300);
  same('示範頁的深色與餵食', await ev(`[${part('.say')}.dataset.theme, document.body.className, ${part('.thing')}.style.display]`), ['dark', 'dark', 'block']); await shot('demo-play');
  await ev(`document.querySelector('[data-play=null]').click(); document.getElementById('dark').click()`); await sleep(100);
  same('示範頁的收起', await ev(`[${part('.say')}.dataset.theme, ${part('.thing')}.style.display]`), ['light', 'none']); await until('收起後回原位', () => ev(`!helper.firstChild.style.length`), 8000);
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
  if (only === 'phone') { // the page for real phones, done here by a made-up finger
    console.log('— 手機檢查頁');
    const size = (width, height) => cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: true });
    const touch = async (...p) => { for (const [i, [x, y]] of p.entries()) { await cdp('Input.dispatchTouchEvent', { type: i ? 'touchMove' : 'touchStart', touchPoints: [{ x, y }] }); await sleep(20); } await cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); };
    const step = t => until(t, () => ev(`document.getElementById('title').textContent.startsWith('${t}')`), 25000), press = v => ev(`document.querySelector('#buttons [data-value=${v}]').click()`);
    for (const [w, h] of [[360, 640], [320, 568]]) {
      await cdp('Emulation.setTouchEmulationEnabled', { enabled: true }); await size(w, h); await open(`${url(old)}/apps/embed/phone-check.html?${w}`);
      await step('1.'); await sleep(200); await touch([w - 78, h - 70]);
      await step('2.'); await sleep(200); await touch([w - 78, h - 70], [w - 78, h - 120], [w - 78, h - 190], [w - 78, h - 260]); await sleep(300);
      if (await ev('scrollY') < 60) await ev('scrollTo(0, 200)'); // where a made-up finger does not scroll
      await step('3. 看'); await shot(`phone-${w}`); await press('yes');
      await step('4.'); await press('go'); await sleep(400); await touch([150, h - 200], [120, h - 160], [90, h - 90]);
      await step('5.'); await press('go'); await sleep(400); await touch([w - 120, h - 200], [w - 160, h - 215], [w - 210, h - 240]); await sleep(300); await shot(`phone-${w}-ball`);
      await step('6.'); await size(h, w); await until('做完', () => ev('window.checkDone === true'), 10000); await shot(`phone-${w}-wide`);
      const lines = (await ev(`document.getElementById('report').value`)).split('\n').slice(3); same(`${w}×${h} 全部通過`, lines.filter(l => !l.startsWith('PASS')), []); check(`　檢查了 ${lines.length} 項`, lines.length >= 17, lines);
    }
  }
  same('沒有頁面錯誤', await ev('__live.errors'), []);
} catch (e) { check('測試中斷', false, e.message); }
if (c) { await Promise.race([c.cdp('Browser.close'), sleep(3000)]); c.close(); }
if (child) await Promise.race([new Promise(r => (child.exitCode !== null ? r() : child.on('exit', r))), sleep(5000)]);
if (child?.exitCode === null) child.kill();
web.closeAllConnections(); web.close(); old.closeAllConnections(); old.close();
try { rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 }); } catch { /* still in use */ }
process.exit(failed ? 1 : 0);
