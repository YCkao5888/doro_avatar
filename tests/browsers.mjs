// Other browsers than Edge and Chrome for the website suites, driven through the few DevTools calls the suites use.
//   Firefox: the real one, over WebDriver BiDi, nothing to install. WebKit (the engine of Safari, not Safari itself): needs playwright-core.
// Both return what connect() in cdp.mjs returns: { cdp, ev, events, close }.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { until } from '../apps/desktop-pet/test/release/cdp.mjs';

const VIEW = { width: 970, height: 605 }; // what Edge has with --window-size=1000,700
const KEYS = { Tab: '\uE004', Enter: '\uE007', Escape: '\uE00C' };
const sheet = run => { // the DevTools names -> what this browser does
  const events = [];
  const cdp = async (method, params = {}) => { const f = run[method]; if (!f) throw new Error(`${method} 沒有對應的做法`); return { result: await f(params, events) ?? {} }; };
  return { cdp, ev: run.ev, events, close: run.close, child: run.child };
};
const reduced = p => p.features.some(f => f.name === 'prefers-reduced-motion' && f.value === 'reduce');

export async function firefox(exe, profile) {
  mkdirSync(profile, { recursive: true });
  writeFileSync(path.join(profile, 'user.js'), ['browser.shell.checkDefaultBrowser', 'datareporting.policy.dataSubmissionEnabled', 'app.update.auto', 'browser.aboutwelcome.enabled', 'app.normandy.enabled', 'toolkit.telemetry.enabled'].map(k => `user_pref("${k}", false);\n`).join('') + 'user_pref("ui.prefersReducedMotion", 0);\nuser_pref("focusmanager.testmode", true);\n');
  const child = spawn(exe, ['--headless', '--no-remote', '--profile', profile, '--remote-debugging-port', '0', 'about:blank'], { stdio: 'ignore', env: { ...process.env, MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: '1' } });
  const { ws_host: host, ws_port: port } = await until('Firefox', () => JSON.parse(readFileSync(path.join(profile, 'WebDriverBiDiServer.json'), 'utf8')));
  const ws = new WebSocket(`ws://${host}:${port}/session`); await new Promise((a, b) => { ws.onopen = a; ws.onerror = () => b(new Error('連不上 Firefox')); });
  let id = 0, events; const waiting = new Map();
  const on = { 'log.entryAdded': p => p.type === 'javascript' ? ['Runtime.exceptionThrown', { text: p.text }] : p.type === 'console' ? ['Runtime.consoleAPICalled', { type: p.level, text: p.text }] : null, 'network.beforeRequestSent': p => ['Network.requestWillBeSent', { request: { url: p.request.url } }] };
  ws.onmessage = m => { const d = JSON.parse(m.data); if (d.type === 'event') { const e = on[d.method]?.(d.params); if (e) events?.push({ method: e[0], params: e[1] }); return; } waiting.get(d.id)?.(d); waiting.delete(d.id); };
  const bidi = (method, params = {}) => new Promise((ok, no) => { waiting.set(++id, d => (d.type === 'error' ? no(new Error(`${method}：${d.message}`)) : ok(d.result))); ws.send(JSON.stringify({ id, method, params })); });
  await bidi('session.new', { capabilities: {} });
  await bidi('session.subscribe', { events: Object.keys(on) });
  const context = (await bidi('browsingContext.getTree')).contexts[0].context, chrome = (await bidi('browsingContext.getTree', { 'moz:scope': 'chrome' })).contexts[0].context;
  const plain = v => v.type === 'array' ? v.value.map(plain) : v.type === 'object' ? Object.fromEntries(v.value.map(([k, x]) => [k, plain(x)])) : v.type === 'number' && typeof v.value === 'string' ? Number(v.value) : v.type === 'null' ? null : v.value;
  const evaluate = async (expression, where) => { const r = await bidi('script.evaluate', { expression, target: { context: where }, awaitPromise: true, resultOwnership: 'none' }); if (r.type === 'exception') throw new Error(r.exceptionDetails.text); return plain(r.result); };
  await bidi('browsingContext.activate', { context });
  await evaluate(`window.focus(); gBrowser.selectedBrowser.focus()`, chrome); // keys reach a button only in a window that has the focus
  await bidi('browsingContext.setViewport', { context, viewport: VIEW });
  const act = actions => bidi('input.performActions', { context, actions });
  const pointer = (pointerType, actions) => act([{ type: 'pointer', id: pointerType, parameters: { pointerType }, actions }]);
  const move = ({ x, y }) => ({ type: 'pointerMove', x: Math.round(x), y: Math.round(y) }), button = p => ({ right: 2, middle: 1 }[p.button] ?? 0);
  const run = {
    child, ev: e => evaluate(e, context), close: () => ws.close(),
    'Page.enable': () => {}, 'Runtime.enable': () => {}, 'Network.enable': () => {}, 'Emulation.setTouchEmulationEnabled': () => {}, 'Browser.close': () => bidi('browser.close'),
    'Page.addScriptToEvaluateOnNewDocument': p => bidi('script.addPreloadScript', { functionDeclaration: `() => { ${p.source} }` }),
    'Page.navigate': p => bidi('browsingContext.navigate', { context, url: p.url, wait: 'none' }),
    'Emulation.setDeviceMetricsOverride': p => bidi('browsingContext.setViewport', { context, viewport: { width: p.width, height: p.height } }),
    'Page.captureScreenshot': () => bidi('browsingContext.captureScreenshot', { context }),
    'Emulation.setEmulatedMedia': p => evaluate(`Services.prefs.setIntPref('ui.prefersReducedMotion', ${+reduced(p)})`, chrome),
    'Input.dispatchMouseEvent': p => pointer('mouse', [move(p), ...(p.type === 'mousePressed' ? [{ type: 'pointerDown', button: button(p) }] : p.type === 'mouseReleased' ? [{ type: 'pointerUp', button: button(p) }] : [])]),
    'Input.dispatchTouchEvent': p => pointer('touch', p.type === 'touchEnd' ? [{ type: 'pointerUp', button: 0 }] : [move(p.touchPoints[0]), ...(p.type === 'touchStart' ? [{ type: 'pointerDown', button: 0 }] : [])]),
    'Input.dispatchKeyEvent': p => act([{ type: 'key', id: 'keys', actions: [{ type: p.type, value: KEYS[p.key] ?? p.key }] }]),
  };
  const api = sheet(run); events = api.events;
  const down = { type: 'pointerDown', button: 0 }, up = { type: 'pointerUp', button: 0 };
  api.double = (x, y) => pointer('mouse', [move({ x, y }), down, up, down, up]); // two clicks belong together only when sent together
  const pause = { type: 'pause', duration: 16 };
  api.drag = (...p) => pointer('mouse', [move({ x: p[0][0], y: p[0][1] }), down, pause, ...p.slice(1).flatMap(([x, y]) => [move({ x, y }), pause]), up]); // one by one they can be 200 ms apart: not a throw any more
  return api;
}

/** playwright: folder with node_modules/playwright-core; its browsers are found through PLAYWRIGHT_BROWSERS_PATH. options: e.g. a phone. */
export async function webkit(playwright, options = {}) {
  const { webkit: kit } = createRequire(path.resolve(playwright, 'x.js'))('playwright-core');
  const browser = await kit.launch(), context = await browser.newContext({ viewport: VIEW, hasTouch: true, ...options }), page = await context.newPage();
  let events, touch = null, calls = Promise.resolve();
  // not reported as console errors by the others: files a test leaves out, and the style Playwright adds for a screenshot
  page.on('pageerror', e => events.push({ method: 'Runtime.exceptionThrown', params: { text: String(e) } }));
  page.on('console', m => /^Failed to load resource|^Refused to apply a stylesheet/.test(m.text()) || events.push({ method: 'Runtime.consoleAPICalled', params: { type: m.type(), text: m.text() } }));
  page.on('request', r => events.push({ method: 'Network.requestWillBeSent', params: { request: { url: r.url() } } }));
  const none = () => {};
  const run = {
    page, child: null, ev: e => page.evaluate(e), close: none,
    'Page.enable': none, 'Runtime.enable': none, 'Network.enable': none, 'Emulation.setTouchEmulationEnabled': none, 'Browser.close': () => browser.close(),
    'Page.addScriptToEvaluateOnNewDocument': p => page.addInitScript(p.source),
    'Page.navigate': p => { page.goto(p.url).catch(none); },
    'Emulation.setDeviceMetricsOverride': p => page.setViewportSize({ width: p.width, height: p.height }),
    'Page.captureScreenshot': async () => ({ data: (await page.screenshot()).toString('base64') }),
    'Emulation.setEmulatedMedia': p => page.emulateMedia({ reducedMotion: reduced(p) ? 'reduce' : 'no-preference' }),
    'Input.dispatchMouseEvent': async p => { await page.mouse.move(p.x, p.y); const o = { button: p.button, clickCount: p.clickCount }; if (p.type === 'mousePressed') await page.mouse.down(o); else if (p.type === 'mouseReleased') await page.mouse.up(o); },
    // only a tap is a real touch here; a moving finger is made of pointer events
    'Input.dispatchTouchEvent': p => (calls = calls.then(async () => {
      if (p.type === 'touchStart') { touch = { at: p.touchPoints[0], moved: false }; return; }
      const send = (type, { x, y }) => page.evaluate(([type, x, y]) => { const deep = r => { const e = r.elementFromPoint(x, y); return e?.shadowRoot && e.shadowRoot !== r ? deep(e.shadowRoot) ?? e : e; }; window.__finger = type === 'pointerdown' ? deep(document) : window.__finger; window.__finger.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, screenX: x, screenY: y, pointerId: 77, pointerType: 'touch', isPrimary: true, button: type === 'pointermove' ? -1 : 0, buttons: type === 'pointerup' ? 0 : 1, bubbles: true, cancelable: true, composed: true })); }, [type, x, y]);
      if (p.type === 'touchMove') { if (!touch.moved) { touch.moved = true; await send('pointerdown', touch.at); } touch.at = p.touchPoints[0]; await send('pointermove', touch.at); return; }
      if (touch.moved) await send('pointerup', touch.at); else await page.touchscreen.tap(touch.at.x, touch.at.y);
    })),
    'Input.dispatchKeyEvent': p => (p.type === 'keyDown' ? page.keyboard.down(p.key) : page.keyboard.up(p.key)),
  };
  const api = sheet(run); events = api.events; return api;
}
