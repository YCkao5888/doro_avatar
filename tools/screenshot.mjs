// Takes a picture of a page with headless Edge and prints its errors and console messages. Needs only Node.js and Edge.
//   node tools/screenshot.mjs <url> <out.png> [--wait seconds] [--size 1400x900] [--soft]
// --soft: without the graphics card (SwiftShader), where the 3D renderer picks quality=low. BROWSER=<path>: another Edge or Chrome.
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { connect, sleep, until } from '../apps/desktop-pet/test/release/cdp.mjs';

const args = process.argv.slice(2), option = (name, or) => { const i = args.indexOf(name); return i < 0 ? or : args.splice(i, 2)[1]; };
const wait = +option('--wait', 8), [width, height] = option('--size', '1400x900').split('x').map(Number), soft = args.includes('--soft');
const [url, out] = args.filter(a => a !== '--soft');
if (!url || !out || !(wait >= 0) || !(width > 0) || !(height > 0)) { console.error('node tools/screenshot.mjs <url> <out.png> [--wait seconds] [--size 1400x900] [--soft]'); process.exit(2); }

const profile = mkdtempSync(path.join(tmpdir(), 'doro-shot-'));
const gpu = soft ? ['--disable-gpu', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : ['--use-angle=d3d11', '--ignore-gpu-blocklist'];
const edge = spawn(process.env.BROWSER || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', ['--headless=new', ...gpu, '--remote-debugging-port=0', `--user-data-dir=${profile}`,
  '--no-first-run', '--no-default-browser-check', '--disable-sync', '--disable-extensions', 'about:blank'], { stdio: 'ignore' });
const gone = new Promise(r => { edge.on('exit', r); edge.on('error', e => { console.error(`Browser: ${e.message}`); r(); }); });
let page;
try {
  const port = await until('browser', () => readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0], 20000);
  const tab = await until('page', async () => (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(t => t.type === 'page'), 20000);
  page = await connect(tab.webSocketDebuggerUrl);
  for (const d of ['Page', 'Runtime', 'Log']) await page.cdp(`${d}.enable`);
  await page.cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  const went = await page.cdp('Page.navigate', { url });
  if (went.result?.errorText) throw new Error(`${url}: ${went.result.errorText}`);
  await sleep(wait * 1000);
  for (const { method, params: p } of page.events) {
    if (method === 'Runtime.consoleAPICalled') console.log(`${p.type}: ${p.args.map(a => a.value ?? a.description ?? '').join(' ').slice(0, 300)}`);
    else if (method === 'Runtime.exceptionThrown') { console.log(`exception: ${(p.exceptionDetails.exception?.description || p.exceptionDetails.text).slice(0, 600)}`); process.exitCode = 1; }
    else if (method === 'Log.entryAdded' && p.entry.level === 'error') console.log(`error: ${p.entry.text} ${p.entry.url || ''}`.slice(0, 300));
  }
  writeFileSync(out, Buffer.from((await page.cdp('Page.captureScreenshot', { format: 'png' })).result.data, 'base64'));
  console.log(`saved ${out}`);
} catch (e) { console.error(e.message); process.exitCode = 1; } finally {
  page?.cdp('Browser.close');
  await Promise.race([gone, sleep(5000).then(() => edge.kill())]);
  try { rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch { console.error(`Left behind: ${profile}`); }
  process.exit();
}
