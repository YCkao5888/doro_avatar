// Starts a pet build in 3D with a throw-away profile and checks that it really renders.
//   node test/smoke.mjs                         development version
//   node test/smoke.mjs <executable> [out.png]  packaged version
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const [exe, out] = process.argv.slice(2);
const cmd = exe || createRequire(import.meta.url)('electron');
const profile = mkdtempSync(path.join(tmpdir(), 'doro-smoke-'));
const port = 9400 + Math.floor(Math.random() * 400);
writeFileSync(path.join(profile, 'pet-settings.json'), JSON.stringify({ mode: '3d', walk: false }));

const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const child = spawn(cmd, [...(exe ? [] : [path.resolve(import.meta.dirname, '..')]), ...(process.platform === 'darwin' ? ['--use-mock-keychain'] : []), `--user-data-dir=${profile}`, `--remote-debugging-port=${port}`], { env, stdio: 'inherit' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(what, fn, ms = 60000) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(300)) { const v = await fn().catch(() => null); if (v) return v; }
  throw new Error(`等不到：${what}`);
}

let ws, code = 0;
try {
  const page = await until('角色頁面', async () => (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(t => t.type === 'page' && t.url.includes('pet.html')));
  ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
  let id = 0; const waiting = new Map();
  ws.onmessage = e => { const m = JSON.parse(e.data); waiting.get(m.id)?.(m); waiting.delete(m.id); };
  const cdp = (method, params = {}) => new Promise(r => { waiting.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
  const evaluate = async expression => (await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result.result.value;

  await until('3D 畫面', () => evaluate(`!!document.querySelector('#pet canvas')`));
  await sleep(4000);
  const info = await evaluate(`(async () => {
    const src = document.querySelector('#pet canvas'), c = document.createElement('canvas'); c.width = src.width; c.height = src.height;
    const g = c.getContext('2d'); g.drawImage(src, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height).data; let drawn = 0;
    for (let i = 3; i < d.length; i += 4) if (d[i] > 200) drawn++;
    return { drawn: drawn / (d.length / 4), corner: d[3], node: typeof require,
      external: performance.getEntriesByType('resource').map(e => e.name).filter(u => !u.startsWith(location.origin) && !u.startsWith('data:')) };
  })()`);
  console.log(info);
  if (!(info.drawn > 0.1)) throw new Error('3D 沒有畫出角色');
  if (info.corner !== 0) throw new Error('背景不是透明的');
  if (info.external.length) throw new Error('使用了外部網路資源');
  if (info.node !== 'undefined') throw new Error('頁面可以使用 Node');
  if (out) { mkdirSync(path.dirname(out), { recursive: true }); writeFileSync(out, Buffer.from((await cdp('Page.captureScreenshot', { format: 'png' })).result.data, 'base64')); }
  console.log('OK');
  await Promise.race([cdp('Browser.close'), sleep(5000)]);
} catch (e) { console.error('失敗：', e.message); code = 1; }
await Promise.race([new Promise(r => (child.exitCode !== null ? r() : child.on('exit', r))), sleep(10000)]);
if (child.exitCode === null) child.kill();
try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 }); } catch { /* still in use */ }
process.exit(code);
