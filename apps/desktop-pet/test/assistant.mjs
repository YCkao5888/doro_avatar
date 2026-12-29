// Starts the pet with a throw-away profile and uses the to-do window like a person would.
//   node test/assistant.mjs                          with a stand-in for the model
//   node test/assistant.mjs [exe] [http://.../v1] [folder for screenshots]
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import assert from 'node:assert';
import { createRequire } from 'node:module';

const args = process.argv.slice(2), real = args.find(a => a.startsWith('http')), exe = args.find(a => /\.exe$|MacOS/.test(a)), shots = args.find(a => a !== real && a !== exe);
const profile = mkdtempSync(path.join(tmpdir(), 'doro-assistant-')), port = 9800 + Math.floor(Math.random() * 190);
const answer = { commands: [{ tool: 'todo.add', title: '給王經理報價', project: '業務', due: '明天下午三點', priority: 'high' }, { tool: 'todo.add', title: '換首頁的圖', project: '官網' }, { tool: 'todo.add', title: '買貓砂', project: '個人' }] };
const fake = createServer((q, r) => { q.resume(); r.end(JSON.stringify(q.url.endsWith('/models') ? { data: [{ id: 'stand-in' }] } : { choices: [{ message: { content: JSON.stringify(answer) } }] })); });
await new Promise(r => fake.listen(0, '127.0.0.1', r));
const baseUrl = real ?? `http://127.0.0.1:${fake.address().port}/v1`;

writeFileSync(path.join(profile, 'pet-settings.json'), JSON.stringify({ mode: '2d', walk: false }));
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const child = spawn(exe ?? createRequire(import.meta.url)('electron'), [...(exe ? [] : [path.resolve(import.meta.dirname, '..')]), `--user-data-dir=${profile}`, `--remote-debugging-port=${port}`], { env, stdio: 'inherit' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(what, fn, ms = 20000) {
  let last;
  for (const end = Date.now() + ms; Date.now() < end; await sleep(150)) { const v = await fn().catch(e => { last = e; }); if (v) return v; }
  throw new Error(`等不到：${what} ${last?.message ?? ''}`);
}
async function attach(file) {
  const page = await until(file, async () => (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(t => t.type === 'page' && t.url.endsWith(file)));
  const ws = new WebSocket(page.webSocketDebuggerUrl), waiting = new Map(), errors = [];
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
  let id = 0;
  ws.onmessage = e => {
    const m = JSON.parse(e.data); waiting.get(m.id)?.(m); waiting.delete(m.id);
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description);
    if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') errors.push(m.params.entry.text);
  };
  const cdp = (method, params = {}) => new Promise(r => { waiting.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
  await cdp('Runtime.enable'); await cdp('Log.enable');
  return {
    cdp, errors,
    run: async expression => { const r = (await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true })).result; if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description); return r.result.value; },
    type: text => cdp('Input.insertText', { text }),
    key: async (key, code) => { for (const type of ['keyDown', 'keyUp']) await cdp('Input.dispatchKeyEvent', { type, key, windowsVirtualKeyCode: code, ...(type === 'keyDown' && key === 'Enter' && { text: '\r' }) }); },
    shot: async name => { if (shots) { mkdirSync(shots, { recursive: true }); writeFileSync(path.join(shots, name), Buffer.from((await cdp('Page.captureScreenshot', { format: 'png' })).result.data, 'base64')); } },
  };
}

let code = 0;
try {
  const pet = await attach('pet.html');
  await until('嘟嚕', () => pet.run(`!!document.querySelector('svg.avatar-2d')`));
  const open = async () => { await until('代辦視窗', async () => { await pet.run('petHost.openPanel()'); return (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).some(t => t.url.endsWith('panel.html')); }); return attach('panel.html'); };
  let p = await open();
  const file = () => JSON.parse(readFileSync(path.join(profile, 'assistant', 'todo.json'), 'utf8')).items;
  const $ = s => `document.querySelector(${JSON.stringify(s)})`;

  // first start: asks for the model
  await until('模型設定', () => p.run(`!${$('#settings')}.hidden`));
  await p.run(`${$('#baseUrl')}.value = ${JSON.stringify(baseUrl)}; ${$('#apiKey')}.value = 'secret-key'; ${$('#test')}.click()`);
  await until('連線成功', () => p.run(`${$('#tested')}.textContent.includes('連線成功')`));
  await p.run(`${$('#settings')}.requestSubmit()`);
  await until('設定已儲存', () => p.run(`${$('#settings')}.hidden`));
  assert.ok(!readFileSync(path.join(profile, 'assistant', 'settings.json'), 'utf8').includes('secret-key'), '金鑰沒有加密');

  // talk
  await p.run(`${$('#text')}.focus()`);
  await p.type('明天下午三點要給王經理報價，這個很重要，還有官網首頁的圖要換，另外要買貓砂'); await p.key('Enter', 13);
  await until('三件代辦', () => p.run(`document.querySelectorAll('.todo-row').length === 3 && !${$('#send')}.disabled`), 40000);
  await until('嘟嚕的回覆', () => p.run(`${$('.msg.pet')}.textContent.includes('記下 3 件')`));
  await p.shot('list.png');

  // rename by clicking the title, then tick, then undo
  await p.run(`[...document.querySelectorAll('.todo-title')].find(t => t.textContent.includes('貓砂')).click()`);
  await p.key('End', 35); await p.type('兩包'); await p.key('Enter', 13);
  await until('改名', async () => file().some(i => i.title.endsWith('兩包')));
  await p.run(`[...document.querySelectorAll('.todo-row')].find(r => r.textContent.includes('兩包')).querySelector('[type=checkbox]').click()`);
  await until('勾選', async () => file().some(i => i.title.endsWith('兩包') && i.done));
  await p.run(`${$('#undo')}.click()`);
  await until('復原', async () => file().every(i => !i.done));

  // reminder through the form, for this very minute
  await p.run(`[...document.querySelectorAll('.todo-row')].find(r => r.textContent.includes('首頁')).querySelector('[title^=期限]').click()`);
  await p.shot('form.png');
  await p.run(`(() => { const d = new Date(), z = n => String(n).padStart(2, '0'); ${$('.todo-form [type=datetime-local]')}.value = d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate()) + 'T' + z(d.getHours()) + ':' + z(d.getMinutes()); ${$('.todo-form')}.requestSubmit(); })()`);
  await until('提醒', () => p.run(`document.querySelector('#log').textContent.includes('⏰')`), 15000);
  assert.ok(file().some(i => i.reminded));
  await until('嘟嚕開口', () => pet.run(`document.querySelector('.avatar-speech.show')?.textContent.includes('該做')`));
  await pet.shot('pet.png');

  // drag the last row in front of the first
  await p.run(`${$('.todo-tab:nth-child(2)')}.click()`);
  await p.run(`(() => { const r = [...document.querySelectorAll('.todo-row')], dt = new DataTransfer(), f = (e, t) => e.dispatchEvent(new DragEvent(t, { bubbles: true, cancelable: true, dataTransfer: dt })); f(r[2], 'dragstart'); f(r[0], 'dragover'); f(r[0], 'drop'); f(r[2], 'dragend'); })()`);
  await until('拖曳排序', async () => file()[0].title.endsWith('兩包'));
  await p.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] }); await p.shot('dark.png');

  // closing and opening keeps everything
  assert.deepEqual(p.errors, []); assert.deepEqual(pet.errors, []);
  await p.run('window.close()'); await sleep(500); p = await open();
  await until('重新開啟', () => p.run(`document.querySelectorAll('.todo-row').length === 3 && ${$('#settings')}.hidden`));
  assert.equal(await p.run('typeof require'), 'undefined');
  console.log('OK');
  await Promise.race([pet.cdp('Browser.close'), sleep(5000)]);
} catch (e) { console.error('失敗：', e); code = 1; }
fake.close();
await Promise.race([new Promise(r => (child.exitCode !== null ? r() : child.on('exit', r))), sleep(8000)]);
if (child.exitCode === null) child.kill();
try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 }); } catch { /* still in use */ }
process.exit(code);
