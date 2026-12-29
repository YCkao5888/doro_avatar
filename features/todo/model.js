// The to-do list itself: plain data and the operations on it. Everything that changes
// the list, by hand or by the assistant, goes through apply(). No DOM, no files.

import { cleanDate, toDate, stamp, whenLabel } from './when.js';

export const INBOX = '未分類';
export const PRIORITIES = { high: '高', normal: '中', low: '低' };
const MAX_ITEMS = 5000, UNDO_STEPS = 30;

const str = (v, max) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const note = v => (typeof v === 'string' ? v.trim().slice(0, 2000) : '');

/** Keeps the known, well-formed fields only. Null without a title. */
function cleanItem(raw) {
  const title = str(raw?.title, 200);
  if (!title || typeof raw.id !== 'string') return null;
  const remindAt = cleanDate(raw.remindAt);
  return {
    id: raw.id, title, project: str(raw.project, 40) || INBOX, note: note(raw.note),
    priority: Object.hasOwn(PRIORITIES, raw.priority) ? raw.priority : 'normal',
    due: cleanDate(raw.due), remindAt: remindAt?.length > 10 ? remindAt : null, reminded: raw.reminded === true,
    done: raw.done === true, doneAt: raw.done === true ? cleanDate(raw.doneAt) : null, createdAt: cleanDate(raw.createdAt),
  };
}
export function cleanItems(raw) {
  const seen = new Set();
  return (Array.isArray(raw?.items) ? raw.items : []).map(cleanItem).filter(i => i && !seen.has(i.id) && seen.add(i.id));
}

const EDITABLE = ['title', 'project', 'note', 'priority', 'due', 'remindAt'];
const rank = { high: 0, normal: 1, low: 2 };

/** Returns a new list, or throws when the operation makes no sense. */
export function apply(items, op, now, newId) {
  const has = id => { if (!items.some(i => i.id === id)) throw new Error('找不到這件代辦，可能已經刪除了'); };
  const change = (id, fn) => { has(id); return items.map(i => (i.id === id ? cleanItem({ ...i, ...fn(i) }) ?? i : i)); };
  switch (op?.type) {
    case 'add': {
      if (items.length >= MAX_ITEMS) throw new Error('代辦太多了，請先清掉一些已完成的');
      const item = cleanItem({ ...op.item, id: newId(), done: false, reminded: false, createdAt: stamp(now) });
      if (!item) throw new Error('代辦需要一個名稱');
      return [...items, item];
    }
    case 'update': {
      const patch = Object.fromEntries(Object.entries(op.patch ?? {}).filter(([k]) => EDITABLE.includes(k)));
      if ('title' in patch && !str(patch.title, 200)) throw new Error('代辦需要一個名稱');
      return change(op.id, i => ({ ...patch, ...('remindAt' in patch && patch.remindAt !== i.remindAt ? { reminded: false } : {}) }));
    }
    case 'done': return change(op.id, () => ({ done: op.done === true, doneAt: op.done === true ? stamp(now) : null }));
    case 'remove': has(op.id); return items.filter(i => i.id !== op.id);
    case 'clearDone': return items.filter(i => !i.done);
    case 'move': { // in front of op.before, or to the end
      has(op.id);
      if (op.before === op.id) return items;
      const item = cleanItem({ ...items.find(i => i.id === op.id), ...(op.project && { project: op.project }) });
      const rest = items.filter(i => i.id !== op.id), at = rest.findIndex(i => i.id === op.before);
      rest.splice(at < 0 ? rest.length : at, 0, item);
      return rest;
    }
    case 'order': { // the named ones first, in this order
      const first = [...new Set(op.ids)].map(id => { has(id); return items.find(i => i.id === id); });
      return [...first, ...items.filter(i => !first.includes(i))];
    }
    case 'sort': // most important first, then the earliest due; otherwise as it was
      return [...items].sort((a, b) => rank[a.priority] - rank[b.priority] || (a.due ?? '9').localeCompare(b.due ?? '9'));
    case 'renameProject': {
      const to = str(op.to, 40);
      if (!to) throw new Error('專案需要一個名稱');
      return items.map(i => (i.project === op.from ? { ...i, project: to } : i));
    }
    default: throw new Error('不支援的操作');
  }
}

/**
 * Holds the list, saves it and can undo.
 * @param {{data?: object, save?: (data: object) => void, now?: () => Date, newId?: () => string}} o
 */
export function createStore({ data, save = () => {}, now = () => new Date(), newId = () => crypto.randomUUID() } = {}) {
  let items = cleanItems(data), past = [];
  const listeners = new Set();
  const set = next => { items = next; save({ version: 1, items }); for (const l of listeners) l(); };
  return {
    get items() { return items; },
    get canUndo() { return past.length > 0; },
    onChange(l) { listeners.add(l); return () => listeners.delete(l); },
    /** All operations or none; one undo step. */
    dispatch(ops) {
      const next = [ops].flat().reduce((list, op) => apply(list, op, now(), newId), items);
      if (next === items) return;
      past = [...past, items].slice(-UNDO_STEPS);
      set(next);
    },
    undo() {
      if (!past.length) return false;
      const fired = new Map(items.filter(i => i.reminded).map(i => [i.id, i.remindAt]));
      const back = past.pop().map(i => (fired.has(i.id) && fired.get(i.id) === i.remindAt ? { ...i, reminded: true } : i)); // do not remind twice
      set(back);
      return true;
    },
    /** Reminders whose time has come, each returned once. Not an undo step. */
    takeDue() {
      const t = now(), due = items.filter(i => !i.done && !i.reminded && i.remindAt && toDate(i.remindAt) <= t);
      if (due.length) set(items.map(i => (due.includes(i) ? { ...i, reminded: true } : i)));
      return due;
    },
  };
}

// ---------- views ----------
export function byProject(items) {
  const groups = new Map();
  for (const i of items) groups.set(i.project, [...(groups.get(i.project) ?? []), i]);
  return [...groups].sort((a, b) => (a[0] === INBOX) - (b[0] === INBOX));
}
/** Due before now: a date alone is late only when the day is over. */
export function isLate(i, now) { return !i.done && !!i.due && (i.due.length > 10 ? toDate(i.due) < now : i.due < stamp(now).slice(0, 10)); }

/** Its reminder went off within the last day and nobody has dealt with it. */
export const isRinging = (i, now) => !i.done && i.reminded && !!i.remindAt && now - toDate(i.remindAt) < 864e5;
const isToday = (i, now) => { const d = stamp(now).slice(0, 10); return !i.done && (i.due?.slice(0, 10) === d || i.remindAt?.slice(0, 10) === d); };

/** What to look at first: gone off, late, today, important, then by date. urgent counts the first three. */
export function focus(items, now, max = 5) {
  const rank = i => (isRinging(i, now) ? 0 : isLate(i, now) ? 1 : isToday(i, now) ? 2 : i.priority === 'high' ? 3 : i.due ? 4 : 5);
  const open = items.filter(i => !i.done).map(i => [rank(i), i]).sort((a, b) => a[0] - b[0] || (a[1].due ?? '9').localeCompare(b[1].due ?? '9'));
  return { shown: open.slice(0, max).map(x => x[1]), total: open.length, urgent: open.filter(x => x[0] < 3).length };
}

/** A few short lines for a speech bubble. Empty when there is nothing to do. */
export function glanceText(items, now) {
  const { shown, total, urgent } = focus(items, now, 3);
  if (!total) return '';
  const cut = s => (s.length > 16 ? s.slice(0, 15) + '…' : s);
  const line = i => `・${cut(i.title)}${isRinging(i, now) ? '（時間到）' : isLate(i, now) ? '（逾期）' : i.due ? `（${whenLabel(i.due, now)}）` : ''}`;
  return [urgent ? `今天要顧 ${urgent} 件：` : `今天沒有到期的，手上有 ${total} 件：`, ...shown.map(line), ...(total > shown.length ? [`…還有 ${total - shown.length} 件`] : [])].join('\n');
}

export function describe(i, now) {
  const more = [i.priority === 'high' && '優先', i.priority === 'low' && '不急', i.due && `${whenLabel(i.due, now)}${isLate(i, now) ? '，已逾期' : ''}`,
    i.remindAt && !i.reminded && !i.done && `提醒 ${whenLabel(i.remindAt, now)}`].filter(Boolean);
  return i.title + (more.length ? `（${more.join('，')}）` : '');
}
/** For the clipboard; dates in full, because the text may be read on another day. */
export function toText(items) {
  const line = i => `- [${i.done ? 'x' : ' '}] ${i.title}${i.due ? `（${i.due.replaceAll('-', '/').replace('T', ' ')}）` : ''}${i.priority === 'high' ? ' ★' : ''}`
    + (i.note ? '\n' + i.note.split('\n').map(l => '  ' + l).join('\n') : '');
  return byProject(items).map(([p, list]) => `${p}\n${list.map(line).join('\n')}`).join('\n\n');
}
