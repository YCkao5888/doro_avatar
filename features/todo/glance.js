// The few things that matter now, for a small card: tick off, put off, nothing else.

import { focus, isLate, isRinging, review } from './model.js';
import { whenLabel, stamp, repeatLabel, toDate, dateStr } from '../../packages/assistant/when.js';

/** @param {{dispatch: (op: object) => void, openAll: () => void, focus?: (item: object) => void}} host */
export function mountGlance(root, host) {
  let items = [], reviewing = false;
  const make = (tag, props, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
  function render() {
    const now = new Date(), { shown, urgent } = focus(items, now);
    if (reviewing) return renderReview(now);
    const later = (label, at) => make('button', { type: 'button', textContent: label, onclick: () => host.dispatch(at()) });
    const list = make('div', { className: 'glance-list' }), top = root.querySelector('.glance-list')?.scrollTop ?? 0;
    list.append(...(shown.length ? shown.flatMap(i => {
      const tick = make('input', { type: 'checkbox', ariaLabel: `完成：${i.title}`, onchange: () => host.dispatch({ type: 'done', id: i.id, done: true }) });
      const ringing = isRinging(i, now), late = isLate(i, now);
      const row = make('div', { className: 'glance-row' }, tick, make('button', { type: 'button', className: 'title', textContent: (i.priority === 'high' ? '★ ' : '') + i.title + (i.repeat ? ' ↻' : ''), title: `${i.project}：${i.title}${i.repeat ? `（${repeatLabel(i.repeat)}）` : ''}`, onclick: host.openAll }),
        make('span', { className: `when${late || ringing ? ' late' : ''}`, textContent: ringing ? '⏰ 時間到' : i.due ? whenLabel(i.due, now) : i.remindAt && !i.reminded ? `⏰ ${whenLabel(i.remindAt, now)}` : '' }),
        ...(host.focus ? [make('button', { type: 'button', className: 'go', textContent: '▶', title: '專注 25 分鐘做這件', ariaLabel: `專注做：${i.title}`, onclick: () => host.focus(i) })] : []));
      const remind = at => ({ type: 'update', id: i.id, patch: { remindAt: stamp(at) } });
      return ringing ? [row, make('div', { className: 'glance-later' }, later('10 分鐘後再提醒', () => remind(new Date(Date.now() + 600000))), later('1 小時後', () => remind(new Date(Date.now() + 3600000))),
        later('明天早上', () => { const t = new Date(); return remind(new Date(t.getFullYear(), t.getMonth(), t.getDate() + 1, 9)); }))] : [row];
    }) : [make('p', { className: 'glance-none', textContent: '目前沒有代辦。想到什麼就打在上面。' })]));
    root.replaceChildren(...(shown.length ? [make('p', { className: 'glance-count', textContent: `共 ${shown.length} 件${urgent ? `，今天要顧 ${urgent} 件` : ''}` })] : []), list);
    list.scrollTop = top;
  }
  function renderReview(now) {
    const { done, left, next } = review(items, now), day = whenLabel(next, now).replace(/（.*/, ''), days = Math.round((toDate(next) - toDate(dateStr(now))) / 864e5), label = days === 1 ? '明天' : `週一（${day}）`;
    const move = ids => host.dispatch({ type: 'postpone', ids, day: next }), list = make('div', { className: 'glance-list' });
    if (done.length) list.append(make('p', { className: 'glance-count', textContent: `今天完成 ${done.length} 件` }), ...done.map(i => make('div', { className: 'glance-row done', textContent: `✓ ${i.title}` })));
    list.append(make('p', { className: 'glance-count', textContent: left.length ? `還沒做完 ${left.length} 件` : '今天的事都處理完了，辛苦了！' }), ...left.map(i => make('div', { className: 'glance-row' },
      make('input', { type: 'checkbox', ariaLabel: `完成：${i.title}`, onchange: () => host.dispatch({ type: 'done', id: i.id, done: true }) }), make('span', { className: 'title', textContent: i.title }),
      make('button', { type: 'button', className: 'small', textContent: `移到${label}`, onclick: () => move([i.id]) }))));
    root.replaceChildren(list, make('div', { className: 'glance-end' }, ...(left.length > 1 ? [make('button', { type: 'button', textContent: `全部移到${label}`, onclick: () => move(left.map(i => i.id)) })] : []),
      make('button', { type: 'button', className: 'primary', textContent: '看完了', onclick: () => { reviewing = false; render(); } })));
  }
  setInterval(render, 30000);
  return { update(next) { items = next; render(); }, review(on = true) { reviewing = on; render(); } };
}
