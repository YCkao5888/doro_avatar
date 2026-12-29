// The assistant window: shows the to-do list and talks to assistant-host.js.

import { mountTodo } from '../../features/todo/view.js';

const host = window.assistantHost, $ = id => document.getElementById(id);

let toastTimer;
function toast(text) { $('toast').textContent = text; $('toast').classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => $('toast').classList.remove('show'), 2200); }

const view = mountTodo($('view'), {
  dispatch: async ops => { const error = await host.dispatch(ops); if (error) toast(error); },
  copy: async (text, what) => { await host.copy(text); toast(`已複製${what}`); },
});
function show(state) { view.update(state.items); $('undo').disabled = !state.canUndo; }
host.onState(show);
show(await host.state());
$('undo').onclick = () => host.undo();
addEventListener('keydown', e => {
  if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z' && !e.target.closest('input:not([type=checkbox]),textarea')) { e.preventDefault(); host.undo(); }
});

// ---------- talking ----------
$('hint').textContent = `Enter 送出，Shift+Enter 換行。${/Win/.test(navigator.platform) ? '語音輸入：按 Win+H' : '語音輸入：用系統的聽寫'}`;
function say(who, text) {
  const m = document.createElement('div');
  m.className = `msg ${who}`; m.textContent = text;
  $('log').hidden = false; $('log').append(m);
  while ($('log').childElementCount > 40) $('log').firstChild.remove();
  $('log').scrollTop = $('log').scrollHeight;
  return m;
}
host.onSay(text => say('pet', text));
let busy = false;
async function send() {
  const text = $('text').value.trim();
  if (!text || busy) return;
  busy = true; $('send').disabled = true;
  $('text').value = '';
  say('me', text);
  const wait = say('pet', '嗯……');
  try { wait.textContent = (await host.ask(text)).text; }
  catch (e) { console.error(e); wait.textContent = '出了點問題，這句話沒有處理。'; $('text').value ||= text; }
  $('log').scrollTop = $('log').scrollHeight;
  busy = false; $('send').disabled = false; $('text').focus();
}
$('ask').onsubmit = e => { e.preventDefault(); send(); };
$('text').onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); send(); } }; // not while choosing characters
addEventListener('focus', () => { if (document.activeElement === document.body) $('text').focus(); });
$('text').focus();

// ---------- model settings ----------
const TIMES = ['reviewAt', 'workStart', 'workEnd', 'lunchStart', 'lunchEnd'];
const values = () => ({ hotkey: $('hotkey').value, outlook: $('outlook').checked, google: $('google').checked, googleUrl: $('googleUrl').value, ...Object.fromEntries(TIMES.map(k => [k, $(k).value])), baseUrl: $('baseUrl').value, model: $('model').value, ...($('apiKey').value && { apiKey: $('apiKey').value }) });
function explain() {
  let name = ''; try { name = new URL($('baseUrl').value).hostname; } catch { /* still typing */ }
  $('where').textContent = !name ? '沒有設定時仍可手動使用清單，新的事會照原文記下。'
    : /^(localhost|127\.|\[::1\])/.test(name) ? '模型在這台電腦上，內容不會離開電腦。' : `你說的話與目前的代辦會傳到 ${name}。`;
}
async function openSettings() {
  const s = await host.settings();
  $('baseUrl').value = s.baseUrl; $('model').value = s.model; $('apiKey').value = ''; $('apiKey').placeholder = s.hasKey ? '已儲存（輸入新的可取代）' : '不需要就留空';
  $('hotkey').replaceChildren(...s.hotkeys.map(([k, label]) => new Option(label, k, false, k === s.hotkey)));
  for (const k of TIMES) $(k).value = s[k];
  $('outlook').checked = s.outlook; $('outlook').disabled = !s.canOutlook; $('outlookRow').title = s.canOutlook ? '' : '只能在 Windows 上使用'; $('calendarTested').textContent = '';
  $('google').checked = s.google; $('googleMore').hidden = !s.google; $('googleUrl').value = ''; $('googleUrl').placeholder = s.google ? '已儲存（貼上新的可取代）' : 'https://calendar.google.com/…/basic.ics';
  await showAbout();
  $('settings').hidden = false; document.body.classList.add('setting'); $('gear').setAttribute('aria-expanded', 'true'); $('tested').textContent = $('saved').textContent = ''; if (s.hotkeyBlocked) $('saved').textContent = '目前的快捷鍵被其他程式占用，可以換一組。'; explain();
}
/** Version notes: CHANGELOG.md, which has only headings and lists. */
async function showAbout() {
  const { version, changes } = await host.about(), make = (tag, text) => Object.assign(document.createElement(tag), { textContent: text });
  $('about').querySelector('summary').textContent = `版本說明（目前 ${version}）`;
  const out = [];
  for (const line of changes.split(/\r?\n/)) {
    if (line.startsWith('## ')) out.push(make('h3', line.slice(3)));
    else if (line.startsWith('- ')) { if (out.at(-1)?.tagName !== 'UL') out.push(document.createElement('ul')); out.at(-1).append(make('li', line.slice(2))); }
  }
  $('changes').replaceChildren(...(out.length ? out : [make('p', '找不到版本說明。')]));
}
const closeSettings = () => { $('settings').hidden = true; document.body.classList.remove('setting'); $('gear').setAttribute('aria-expanded', 'false'); };
$('gear').onclick = () => ($('settings').hidden ? openSettings() : closeSettings());
$('testCalendar').onclick = async () => { $('calendarTested').textContent = '讀取中…'; $('calendarTested').textContent = await host.testCalendar(values()); };
$('google').onchange = () => { $('googleMore').hidden = !$('google').checked; };
$('cancel').onclick = closeSettings;
$('shrink').onclick = () => host.shrink();
addEventListener('keydown', e => { if (e.key === 'Escape' && !e.isComposing) { if ($('settings').hidden) host.shrink(); else closeSettings(); } });
$('baseUrl').oninput = explain;
$('test').onclick = async () => {
  $('tested').textContent = '連線中…';
  const r = await host.testModel(values());
  $('tested').textContent = r.error ?? `連線成功：${r.models.join('、') || '沒有模型'}`;
  $('models').replaceChildren(...(r.models ?? []).map(m => new Option(m, m)));
};
$('settings').onsubmit = async e => {
  e.preventDefault();
  const error = await host.saveSettings(values());
  if (error) $('saved').textContent = error; else { closeSettings(); toast('已儲存'); }
};
if (!(await host.settings()).baseUrl) openSettings();
