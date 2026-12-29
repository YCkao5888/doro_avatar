// The to-do list as a web page part. It knows only the list and the functions it is
// given, so any shell (desktop window, VS Code webview, web page) can show it.

import { byProject, isLate, toText, INBOX, PRIORITIES } from './model.js';
import { whenLabel, repeatLabel, toDate } from '../../packages/assistant/when.js';

const el = (tag, props = {}, ...kids) => {
  const e = Object.assign(document.createElement(tag), props);
  for (const [k, v] of Object.entries(props)) if (k.startsWith('aria-')) e.setAttribute(k, v);
  e.append(...kids.filter(k => k !== null && k !== undefined && k !== false));
  return e;
};
const NEXT = { normal: 'high', high: 'low', low: 'normal' };

/** @param {{dispatch: (ops: object|object[]) => void, copy: (text: string, what: string) => void}} host */
export function mountTodo(root, host) {
  let items = [], tab = 'project', open = null, drag = null, stale = false;
  root.classList.add('todo');
  const list = el('div', { className: 'todo-list' }), tabs = el('div', { className: 'todo-bar' });
  const names = el('datalist', { id: 'todo-projects' });
  root.append(tabs, list, names);

  const button = (label, title, onclick, className = '') => el('button', { type: 'button', textContent: label, title, 'aria-label': title, onclick, className });
  /** Text turns into an input; Enter or leaving saves, Escape does not. */
  function editInline(from, value, save) {
    const input = el('input', { className: 'todo-title', value, maxLength: 200 });
    let over = false;
    const end = keep => { if (over) return; over = true; const v = input.value.trim(); input.replaceWith(from); if (keep && v && v !== value) save(v); if (stale) render(); };
    input.onkeydown = e => { if (e.isComposing) return; if (e.key === 'Enter') end(true); if (e.key === 'Escape') { e.stopPropagation(); end(false); } };
    input.onblur = () => end(true);
    from.replaceWith(input); input.focus(); input.select();
  }

  function form(i) {
    const field = (tag, props) => el(tag, props);
    const project = field('input', { value: i.project, maxLength: 40 }); project.setAttribute('list', 'todo-projects');
    const day = field('input', { type: 'date', value: i.due?.slice(0, 10) ?? '' }), time = field('input', { type: 'time', value: i.due?.slice(11) ?? '' });
    const remind = field('input', { type: 'datetime-local', value: i.remindAt ?? '' });
    const priority = field('select', {}); for (const [k, v] of Object.entries(PRIORITIES)) priority.append(new Option(v, k, false, k === i.priority));
    const repeat = field('select', {}); for (const [k, v] of [['', '不重複'], ['daily', '每天'], ['workday', '每個工作日'], ['weekly', '每週…'], ['monthly', '每月同一天']]) repeat.append(new Option(v, k, false, k === (i.repeat?.type ?? '')));
    const week = el('div', { className: 'todo-week' }, ...[1, 2, 3, 4, 5, 6, 0].map(d => el('label', {}, el('input', { type: 'checkbox', value: d, checked: i.repeat?.type === 'weekly' && i.repeat.days.includes(d) }), '日一二三四五六'[d])));
    const showWeek = () => { week.hidden = repeat.value !== 'weekly'; }; repeat.onchange = showWeek; showWeek();
    const chosen = () => {
      const base = day.value ? toDate(day.value) : new Date(), days = [...week.querySelectorAll(':checked')].map(c => +c.value);
      return repeat.value ? { type: repeat.value, days: days.length ? days : [base.getDay()], day: i.repeat?.type === 'monthly' && day.value === (i.due?.slice(0, 10) ?? '') ? i.repeat.day : base.getDate() } : null;
    };
    const note = field('textarea', { value: i.note, rows: 2, maxLength: 2000 });
    const close = () => { open = null; render(true); };
    const save = () => {
      const patch = { project: project.value, due: day.value ? day.value + (time.value ? `T${time.value}` : '') : null, remindAt: remind.value || null, priority: priority.value, note: note.value, repeat: chosen() };
      open = null; host.dispatch({ type: 'update', id: i.id, patch }); render(true);
    };
    const row = (label, ...f) => { f[0].setAttribute('aria-label', label); return [el('span', { textContent: label }), f.length > 1 ? el('div', { className: 'pair' }, ...f) : f[0]]; };
    time.setAttribute('aria-label', '時間');
    const f = el('form', { className: 'todo-form' }, ...row('專案', project), ...row('期限', day, time), ...row('提醒', remind), ...row('重複', repeat), week, ...row('優先', priority), ...row('備註', note),
      el('div', { className: 'wide' }, button('取消', '不儲存', close), el('button', { textContent: '儲存', className: 'primary' })));
    f.onsubmit = e => { e.preventDefault(); save(); };
    f.onkeydown = e => { if (e.key === 'Escape' && !e.isComposing) { e.stopPropagation(); close(); } };
    return f;
  }

  function row(i, now, showProject) {
    const title = el('button', { type: 'button', className: 'todo-title', textContent: i.title, title: '點一下修改' });
    title.onclick = () => editInline(title, i.title, v => host.dispatch({ type: 'update', id: i.id, patch: { title: v } }));
    const edit = () => { open = open === i.id ? null : i.id; render(true); if (open) { list.querySelector('.todo-form input')?.focus({ preventScroll: true }); list.querySelector('.todo-form')?.scrollIntoView({ block: 'nearest' }); } };
    const chip = (text, late) => el('button', { type: 'button', className: `todo-chip${late ? ' late' : ''}`, textContent: text, title: '修改', onclick: edit });
    const late = isLate(i, now);
    const chips = [showProject && chip(i.project), i.due && chip(`📅 ${whenLabel(i.due, now)}${late ? ' 已逾期' : ''}`, late),
      i.repeat && chip(`↻ ${repeatLabel(i.repeat)}`),
      i.remindAt && !i.done && chip(`${i.reminded ? '已提醒' : '⏰'} ${whenLabel(i.remindAt, now)}`)].filter(Boolean);
    const tick = el('input', { type: 'checkbox', checked: i.done, 'aria-label': `完成：${i.title}`, onchange: e => host.dispatch({ type: 'done', id: i.id, done: e.target.checked }) });
    const star = button(i.priority === 'high' ? '★' : i.priority === 'low' ? '↓' : '☆', `優先：${PRIORITIES[i.priority]}（點一下切換）`, () => host.dispatch({ type: 'update', id: i.id, patch: { priority: NEXT[i.priority] } }), `star${i.priority === 'high' ? ' on' : ''}`);
    const r = el('div', { className: `todo-row${i.done ? ' done' : ''}` }, tick,
      el('div', { className: 'todo-main' }, title, chips.length ? el('div', { className: 'todo-chips' }, ...chips) : null, i.note ? el('div', { className: 'todo-note', textContent: i.note }) : null),
      el('div', { className: 'todo-tools' }, star, button('✎', '期限、提醒、專案、備註', edit), button('⧉', '複製這件', () => host.copy(i.title + (i.note ? `\n${i.note}` : ''), '這件代辦')),
        button('✕', '刪除（可以復原）', () => host.dispatch({ type: 'remove', id: i.id })), !i.done && el('span', { className: 'grip', textContent: '⠿', title: '拖曳排序' })));
    if (!i.done) {
      const grip = r.querySelector('.grip');
      grip.onmousedown = () => { r.draggable = true; }; grip.onmouseup = () => { r.draggable = false; };
      r.ondragstart = e => { drag = i; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', i.title); r.classList.add('dragging'); };
      r.ondragend = () => { drag = null; render(true); };
      r.ondragover = e => { if (drag && drag.id !== i.id) { e.preventDefault(); r.classList.add('over'); } };
      r.ondragleave = () => r.classList.remove('over');
      r.ondrop = e => { e.preventDefault(); e.stopPropagation(); if (drag) host.dispatch({ type: 'move', id: drag.id, before: i.id, ...(showProject ? {} : { project: i.project }) }); };
    }
    return open === i.id ? [r, form(i)] : [r];
  }

  function group(name, members, now) {
    const label = el('button', { type: 'button', className: 'name', textContent: name, title: '點一下改專案名稱' });
    if (name !== INBOX) label.onclick = () => editInline(label, name, to => host.dispatch({ type: 'renameProject', from: name, to }));
    const g = el('section', { className: 'todo-group' }, el('h2', {}, label, el('span', { textContent: members.length })), ...members.flatMap(i => row(i, now)));
    g.ondragover = e => { if (drag) e.preventDefault(); }; // below the last row: to the end of this project
    g.ondrop = e => { e.preventDefault(); if (drag) host.dispatch({ type: 'move', id: drag.id, before: null, project: name }); };
    return g;
  }

  function render(force) {
    // never pull a field away from under someone who is typing
    if (!force && (drag || list.querySelector('input.todo-title, .todo-form'))) { stale = true; return; }
    stale = false;
    const now = new Date(), todo = items.filter(i => !i.done), done = items.filter(i => i.done).reverse(), shown = tab === 'done' ? done : todo;
    const tabButton = (id, label) => el('button', { type: 'button', className: 'todo-tab', textContent: label, 'aria-pressed': String(tab === id), onclick: () => { tab = id; open = null; render(true); } });
    tabs.replaceChildren(tabButton('project', `專案 ${todo.length}`), tabButton('order', '先後順序'), tabButton('done', `已完成 ${done.length}`), el('span', { className: 'space' }),
      ...(tab === 'order' && todo.length > 1 ? [button('自動排序', '依優先程度與期限排序', () => host.dispatch({ type: 'sort' }))] : []),
      ...(tab === 'done' && done.length ? [button('清空', '刪除所有已完成的代辦（可以復原）', () => host.dispatch({ type: 'clearDone' }))] : []),
      ...(shown.length ? [button('複製全部', '複製這一頁的代辦', () => host.copy(toText(shown), `${shown.length} 件代辦`))] : []));
    names.replaceChildren(...[...new Set(items.map(i => i.project))].map(p => new Option(p, p)));
    const top = list.scrollTop;
    list.replaceChildren(...(!shown.length ? [el('p', { className: 'todo-empty', textContent: tab === 'done' ? '還沒有完成的代辦' : '目前沒有代辦\n在下面用平常說話的方式告訴嘟嚕就好' })]
      : tab === 'project' ? byProject(shown).map(([p, l]) => group(p, l, now)) : shown.flatMap(i => row(i, now, true))));
    list.scrollTop = top;
  }

  setInterval(() => render(), 60000); // "today" and "late" change with the clock
  render();
  return { update(next) { items = next; render(); } };
}
