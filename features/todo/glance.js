// The few things that matter now, for a small card: tick off, put off, nothing else.

import { focus, isLate, isRinging } from './model.js';
import { whenLabel, stamp } from './when.js';

/** @param {{dispatch: (op: object) => void, openAll: () => void}} host */
export function mountGlance(root, host) {
  let items = [];
  const make = (tag, props, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
  function render() {
    const now = new Date(), { shown } = focus(items, now);
    const later = (label, at) => make('button', { type: 'button', textContent: label, onclick: () => host.dispatch(at()) });
    root.replaceChildren(...(shown.length ? shown.flatMap(i => {
      const tick = make('input', { type: 'checkbox', ariaLabel: `完成：${i.title}`, onchange: () => host.dispatch({ type: 'done', id: i.id, done: true }) });
      const ringing = isRinging(i, now), late = isLate(i, now);
      const row = make('div', { className: 'glance-row' }, tick, make('button', { type: 'button', className: 'title', textContent: (i.priority === 'high' ? '★ ' : '') + i.title, title: `${i.project}：${i.title}`, onclick: host.openAll }),
        make('span', { className: `when${late || ringing ? ' late' : ''}`, textContent: ringing ? '⏰ 時間到' : i.due ? whenLabel(i.due, now) : i.remindAt && !i.reminded ? `⏰ ${whenLabel(i.remindAt, now)}` : '' }));
      const remind = at => ({ type: 'update', id: i.id, patch: { remindAt: stamp(at) } });
      return ringing ? [row, make('div', { className: 'glance-later' }, later('10 分鐘後再提醒', () => remind(new Date(Date.now() + 600000))), later('1 小時後', () => remind(new Date(Date.now() + 3600000))),
        later('明天早上', () => { const t = new Date(); return remind(new Date(t.getFullYear(), t.getMonth(), t.getDate() + 1, 9)); }))] : [row];
    }) : [make('p', { className: 'glance-none', textContent: '目前沒有代辦。想到什麼就打在上面。' })]));
  }
  setInterval(render, 30000);
  return { update(next) { items = next; render(); } };
}
