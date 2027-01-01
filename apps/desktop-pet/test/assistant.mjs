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
// a private iCal address with one meeting, from now until just before midnight
const utc = d => d.toISOString().replace(/[-:]|\.\d+/g, ''), night = new Date(); night.setHours(23, 59, 0, 0);
const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'BEGIN:VEVENT', 'UID:1', `DTSTART:${utc(new Date(Date.now() - 60000))}`, `DTEND:${utc(night)}`, 'SUMMARY:測試會議', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
const fake = createServer((q, r) => { q.resume(); if (q.url.endsWith('.ics')) return r.end(ics); if (q.url.endsWith('/models')) return r.end(JSON.stringify({ data: [{ id: 'stand-in' }] })); setTimeout(() => r.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(answer) } }] })), 2500); }); // slow enough to see it type
await new Promise(r => fake.listen(0, '127.0.0.1', r));
const baseUrl = real ?? `http://127.0.0.1:${fake.address().port}/v1`;

writeFileSync(path.join(profile, 'pet-settings.json'), JSON.stringify({ mode: '2d', walk: false, hobbies: false }));
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const child = spawn(exe ?? createRequire(import.meta.url)('electron'), [...(exe ? [] : [path.resolve(import.meta.dirname, '..')]), ...(process.platform === 'darwin' ? ['--use-mock-keychain'] : []), `--user-data-dir=${profile}`, `--remote-debugging-port=${port}`], { env, stdio: 'inherit' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(what, fn, ms = 20000) {
  let last;
  for (const end = Date.now() + ms; Date.now() < end; await sleep(150)) { if (child.exitCode !== null) throw new Error('程式已經結束'); const v = await fn().catch(e => { last = e; }); if (v) return v; }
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
  const cdp = (method, params = {}) => new Promise((r, no) => {
    const t = setTimeout(() => no(new Error(`${file} 沒有回應：${params.expression ?? method}`)), 15000);
    waiting.set(++id, m => { clearTimeout(t); r(m); }); ws.send(JSON.stringify({ id, method, params }));
  });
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
  await sleep(800);
  await pet.run('petHost.openCard()');
  const card = await attach('card.html');
  await until('小卡', () => card.run(`document.querySelector('.glance-none')?.textContent.includes('目前沒有代辦')`));
  const open = async () => { await card.run('assistantHost.openPanel()'); return attach('panel.html'); };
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
  const desk = ink => pet.run(`(d => d.childNodes.length > 0 && !!d.querySelector('[data-ink]') === ${ink})(document.querySelector('[data-part=propFront]'))`);
  if (!real) await until('等回答時打字', () => desk(false), 8000);
  await until('三件代辦', () => p.run(`document.querySelectorAll('.todo-row').length === 3 && !${$('#send')}.disabled`), 40000);
  await until('嘟嚕的回覆', () => p.run(`${$('.msg.pet')}.textContent.includes('記下 3 件')`));
  await until('記好後寫字', () => desk(true), 4000);
  await until('寫完收起來', () => pet.run(`!document.querySelector('[data-part=propFront]').childNodes.length`), 9000);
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

  // version notes in the settings, and the way back to the card
  await p.run(`${$('#gear')}.click()`);
  await until('版本說明', () => p.run(`!${$('#settings')}.hidden && ${$('#changes')}.textContent.includes('重複') && ${$('#about summary')}.textContent.includes('0.')`));
  await p.run(`${$('#about')}.open = true`); await p.shot('settings.png');
  // with DORO_TEST_OUTLOOK=1 the real calendar is read; only the number of meetings is shown
  if (process.env.DORO_TEST_OUTLOOK) {
    await p.run(`${$('#outlook')}.checked = true; ${$('#testCalendar')}.click()`);
    await until('讀取 Outlook', () => p.run(`${$('#calendarTested')}.textContent.includes('可以讀取')`), 40000);
    console.log(await p.run(`${$('#calendarTested')}.textContent`));
  }
  // Google: test, save, the address is encrypted and never comes back to the page
  await p.run(`${$('#outlook')}.checked = false; if (!${$('#google')}.checked) ${$('#google')}.click(); ${$('#googleUrl')}.value = 'https://calendar.google.com/calendar/u/0/r'; ${$('#testCalendar')}.click()`);
  await until('錯的網址', () => p.run(`${$('#calendarTested')}.textContent.includes('iCal')`));
  await p.run(`${$('#googleUrl')}.value = 'http://127.0.0.1:${fake.address().port}/private-abc/basic.ics'; ${$('#testCalendar')}.click()`);
  await until('讀取 Google', () => p.run(`${$('#calendarTested')}.textContent.includes('Google 可以讀取：今天還有 1 場')`));
  await p.run(`${$('#about')}.open = false; ${$('#google')}.scrollIntoView()`); await p.shot('google.png');
  await p.run(`${$('#settings')}.requestSubmit()`); await until('儲存 Google', () => p.run(`${$('#settings')}.hidden`));
  assert.ok(!readFileSync(path.join(profile, 'assistant', 'settings.json'), 'utf8').includes('private-abc'), '網址沒有加密');
  assert.ok(!(await p.run('assistantHost.settings().then(JSON.stringify)')).includes('private-abc'));
  assert.match(await p.run(`assistantHost.ask('今天有哪些會議').then(r => r.text)`), /測試會議/);
  await p.run(`${$('#gear')}.click()`); await until('再開設定', () => p.run(`!${$('#settings')}.hidden && ${$('#google')}.checked && ${$('#googleUrl')}.value === ''`));
  await p.run(`${$('#settings')}.requestSubmit()`); await until('保留網址', () => p.run(`${$('#settings')}.hidden`));
  assert.match(await p.run(`assistantHost.ask('今天有哪些會議').then(r => r.text)`), /測試會議/);
  p.run(`${$('#shrink')}.click()`).catch(() => {});
  await until('收成小卡', async () => !(await (await fetch(`http://127.0.0.1:${port}/json`)).json()).some(t => t.url.endsWith('panel.html')) && card.run(`document.visibilityState === 'visible'`));
  assert.equal(await card.run(`document.querySelectorAll('.glance-row').length`), 3, '小卡要列出全部');
  await card.run('assistantHost.closeCard()'); await sleep(500);

  // the small card: what matters now, put off, one more thing, tick off
  await pet.run('petHost.openCard()'); await sleep(600);
  await until('時間到的在最上面', () => card.run(`${$('.glance-row')}.textContent.includes('時間到')`));
  await card.shot('card.png');
  await card.run(`${$('.glance-later button')}.click()`);
  await until('延後提醒', async () => file().some(i => i.remindAt && !i.reminded));
  await card.run(`${$('#text')}.focus()`); await card.type('提醒我'); await card.key('Enter', 13);
  await until('小卡回覆', () => card.run(`!${$('#reply')}.hidden && ${$('#reply')}.textContent.length > 6`), 40000);
  await card.shot('card-reply.png');
  const before = file().filter(i => i.done).length;
  await card.run(`${$('.glance-row input')}.click()`);
  await until('小卡勾選', async () => file().filter(i => i.done).length === before + 1);
  await card.run(`${$('#undo')}.click()`);
  await until('小卡復原', async () => file().filter(i => i.done).length === before);

  // focus: the pet shows the minutes and keeps quiet
  await card.run(`${$('.glance-row .go')}.click()`);
  await until('專注計時', () => card.run(`!${$('#focus')}.hidden && ${$('#focus')}.textContent.includes('專注中')`));
  await until('頭上的分鐘', () => pet.run(`document.querySelector('#badge.calm')?.textContent.includes('25')`));
  await until('坐著時分鐘貼著頭', () => pet.run(`(() => { const n = document.querySelector('#badge').getBoundingClientRect(), h = document.querySelector('[data-part=body]').getBoundingClientRect(), y = n.y + n.height / 2 - h.y; return y > 0 && y < h.height * 0.35 && n.x + n.width / 2 < h.right; })()`));
  await card.shot('focus.png'); await sleep(600); await pet.shot('focus-pet.png');
  await card.run(`${$('#focus button')}.click()`);
  await until('結束專注', () => card.run(`${$('#focus')}.hidden`));

  // notes save themselves, also when the card closes at once
  const noteFile = () => JSON.parse(readFileSync(path.join(profile, 'assistant', 'notes.json'), 'utf8')).notes;
  await card.run(`${$('[data-tab=notes]')}.click()`);
  await card.type('草稿第一行'); await card.key('Enter', 13); await card.type('第二行');
  await until('自動存檔', async () => noteFile()[0].text === '草稿第一行\n第二行');
  await card.shot('notes.png');
  await card.type('，補一句'); await card.key('Escape', 27);
  await until('收起前存檔', async () => noteFile()[0].text.endsWith('補一句'));
  await card.run(`${$('.notes-bar .del')}.click()`); await until('刪除筆記', async () => noteFile().length === 0);
  await card.key('z', 90); // plain z types; the real shortcut follows
  await card.run(`${$('.notes textarea')}.value = ''; dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true }))`);
  await until('復原筆記', async () => noteFile().some(n => n.text.startsWith('草稿')));

  // resting the mouse on the pet: it says what is next, and the number is there
  await sleep(300);
  await until('停留時說代辦', async () => { await pet.run('petHost.hover()'); return pet.run(`/今天要顧|手上有/.test(document.querySelector('.avatar-speech.show')?.textContent)`); }, 15000);
  assert.equal(await pet.run(`document.querySelector('#badge').hidden`), false);
  await sleep(400); await pet.shot('hover.png');
  assert.deepEqual(card.errors, []);

  // closing and opening keeps everything
  assert.deepEqual(pet.errors, []);
  p = await open();
  await until('重新開啟', () => p.run(`document.querySelectorAll('.todo-row').length === ${file().filter(i => !i.done).length} && ${$('#settings')}.hidden`));
  assert.equal(await p.run('typeof require'), 'undefined');
  console.log('OK');
  await Promise.race([pet.cdp('Browser.close'), sleep(5000)]);
} catch (e) { console.error('失敗：', e); code = 1; }
fake.close();
await Promise.race([new Promise(r => (child.exitCode !== null ? r() : child.on('exit', r))), sleep(8000)]);
if (child.exitCode === null) child.kill();
try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 }); } catch { /* still in use */ }
process.exit(code);
