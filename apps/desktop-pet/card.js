// The small card next to the pet: write something down or see what is next, then it is gone.

import { mountGlance } from '../../features/todo/glance.js';
import { mountAgenda } from '../../features/calendar/glance.js';
import { mountFocus } from '../../features/focus/glance.js';
import { mountNotes } from '../../features/notes/view.js';

const host = window.assistantHost, $ = id => document.getElementById(id);
let tab = 'todo', toastTimer, asked = 0;
function toast(text) { $('toast').textContent = text; $('toast').classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => $('toast').classList.remove('show'), 2000); }
function reply(text, undo) { $('reply').hidden = !text; $('reply').querySelector('p').textContent = text ?? ''; $('undo').hidden = !undo; }

const glance = mountGlance($('glance'), {
  focus: async i => { const error = await host.focus(25, i.title); reply(error ?? '開始專注 25 分鐘，我會安靜陪你。'); },
  openAll: () => host.openPanel(),
  dispatch: async op => { const error = await host.dispatch(op); reply(error ?? ({ done: '完成一件！', postpone: '移好了。' }[op.type] ?? '好，晚點再提醒你。'), !error); $('text').focus(); },
});
const focus = mountFocus($('focus'), { stop: () => host.focus(0) });
const agenda = mountAgenda($('agenda'));
const notes = mountNotes($('notes'), {
  put: host.putNote, toast,
  remove: async id => { await host.removeNote(id); reply('刪掉了。', false); toast(`已刪除（${/Mac/.test(navigator.platform) ? '⌘' : 'Ctrl+'}Z 可以復原）`); },
  copy: async (text, what) => { await host.copy(text); toast(`已複製${what}`); },
  toTodo: text => { select('todo'); ask(text); },
});
function show(s) {
  glance.update(s.items); agenda.update(s.meetings); focus.update(s.focus); notes.update(s.notes);
  $('hint').textContent = tab === 'todo' ? `Enter 記下，Esc 收起${s.hotkey ? `。隨時按 ${s.hotkey} 叫我` : ''}` : '自動存檔，Esc 收起';
}
let state = await host.state();
host.onState(s => { state = s; show(s); });

function select(name) {
  tab = name;
  for (const b of document.querySelectorAll('.tab')) b.setAttribute('aria-pressed', String(b.dataset.tab === name));
  $('todo').hidden = name !== 'todo'; $('notes').hidden = name !== 'notes';
  show(state);
  if (name === 'todo') $('text').focus(); else notes.focus();
}
for (const b of document.querySelectorAll('.tab')) b.onclick = () => select(b.dataset.tab);
$('all').onclick = () => host.openPanel();
$('undo').onclick = async () => { await host.undo(); reply('復原了。'); $('text').focus(); };

// ---------- one line in, one answer out; the card may be closed meanwhile ----------
const grow = () => { $('text').style.height = 'auto'; $('text').style.height = $('text').scrollHeight + 2 + 'px'; };
$('text').oninput = grow;
async function ask(text) {
  const mine = ++asked;
  reply('嗯……');
  let r;
  try { r = await host.ask(text); }
  catch (e) { console.error(e); r = { text: '出了點問題，這句話沒有處理。' }; $('text').value ||= text; grow(); }
  if (mine === asked) reply(r.text, r.changed);
}
$('text').onkeydown = e => {
  if (e.key !== 'Enter' || e.shiftKey || e.isComposing || e.keyCode === 229) return; // not while choosing characters
  e.preventDefault();
  const text = $('text').value.trim();
  if (!text) return;
  $('text').value = ''; grow(); ask(text);
};
addEventListener('keydown', async e => {
  if (e.key === 'Escape' && !e.isComposing) { await notes.flush(); host.closeCard(); }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey && tab === 'notes' && !$('notes').querySelector('textarea').value) {
    const id = await host.restoreNote(); // an empty pad has nothing of its own to undo
    if (id) { state = await host.state(); show(state); notes.open(id); }
  }
});
addEventListener('blur', () => notes.flush());
host.onCardShown(({ review }) => { if (!$('text').value) reply(null); if (review) glance.review(); select(review ? 'todo' : tab); });

new ResizeObserver(() => host.cardHeight(Math.ceil($('card').getBoundingClientRect().height))).observe($('card'));
select(tab);
