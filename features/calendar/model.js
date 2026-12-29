// Questions about a calendar, answered by plain arithmetic. An event is
// { id, title, start: Date, end: Date, allDay, busy, away, location }; where it comes from does not matter.

import { dateStr, midnight, toDate, whenLabel } from '../../packages/assistant/when.js';

/** Texts from a source -> events; anything malformed is left out, the same meeting in two calendars counts once. */
export function cleanEvents(raw) {
  const seen = new Set(), out = [];
  for (const e of Array.isArray(raw) ? raw : []) {
    const start = new Date(e?.start), end = new Date(e?.end), title = String(e?.title ?? '').trim().slice(0, 200) || '（沒有標題）';
    const key = `${title}|${+start}|${+end}`;
    if (!(end >= start) || seen.has(key)) continue; // also refuses invalid dates
    seen.add(key);
    out.push({ id: key, title, start, end, allDay: e.allDay === true, busy: e.busy !== false, away: e.away === true, location: String(e.location ?? '').trim().slice(0, 100) });
  }
  return out.sort((a, b) => a.start - b.start || a.end - b.end);
}

const clock = d => d.toTimeString().slice(0, 5);
const at = (day, hhmm) => new Date(day.getFullYear(), day.getMonth(), day.getDate(), ...hhmm.split(':').map(Number));
/** Meetings block their time. All-day entries do only when they mean being away (leave, a trip). */
const blocks = e => e.busy && (!e.allDay || e.away);

export const between = (events, from, to) => events.filter(e => e.start < to && (e.end > from || +e.start === +from));

/**
 * Free stretches of at least `minutes` in one day.
 * @param {{workStart: string, workEnd: string, lunchStart: string, lunchEnd: string}} hours
 * @param {[string, string]|null} part  only this part of the day; may reach beyond working hours when it lies outside them
 */
export function freeSlots(events, day, hours, minutes, now, part = null) {
  let from = at(day, hours.workStart), to = at(day, hours.workEnd);
  if (part) {
    const [a, b] = part.map(p => at(day, p));
    if (a >= to || b <= from) [from, to] = [a, b]; // "tonight"
    else { from = new Date(Math.max(from, a)); to = new Date(Math.min(to, b)); }
  }
  if (now > from) from = new Date(Math.ceil(now / 9e5) * 9e5); // from the next quarter of an hour
  const taken = between(events, from, to).filter(blocks).map(e => [+e.start, +e.end]);
  if (hours.lunchStart && hours.lunchEnd > hours.lunchStart) taken.push([+at(day, hours.lunchStart), +at(day, hours.lunchEnd)]);
  taken.sort((a, b) => a[0] - b[0]);
  const out = [];
  let t = +from;
  for (const [a, b] of [...taken, [+to, +to]]) {
    if (Math.min(a, +to) - t >= minutes * 60000) out.push({ start: new Date(t), end: new Date(Math.min(a, +to)) });
    t = Math.max(t, b);
  }
  return out;
}

const span = e => (e.allDay ? '整天' : `${clock(e.start)}–${clock(e.end)}`);
const line = e => `・${span(e)} ${e.title}${e.location ? `（${e.location}）` : ''}`;
const slotLine = s => `・${clock(s.start)}–${clock(s.end)}`;
const days = r => { const out = []; for (let d = r.from; d < r.to; d = midnight(d, 1)) out.push(d); return out; };
const label = (d, now) => { const l = whenLabel(dateStr(d), now); return /（/.test(l) ? l : `${l}（${'日一二三四五六'[d.getDay()]}）`; };

export function listText(events, range, keyword, now) {
  let found = between(events, range.from, range.to);
  if (range.part) found = found.filter(e => e.allDay || days(range).some(d => e.start < at(d, range.part[1]) && e.end > at(d, range.part[0])));
  if (range.time) found = found.filter(e => e.allDay || (e.start <= at(range.from, range.time) && e.end > at(range.from, range.time)));
  if (keyword) found = found.filter(e => (e.title + e.location).toLowerCase().includes(keyword.toLowerCase()));
  const about = keyword ? `跟「${keyword}」有關的` : '';
  if (!found.length && keyword) { // asked for one meeting, but on the wrong day
    const later = events.filter(e => e.end > now && (e.title + e.location).toLowerCase().includes(keyword.toLowerCase())).slice(0, 5);
    if (later.length) return [`${range.label}沒有${about}會議，之後有：`, ...later.map(e => `・${label(midnight(e.start), now)} ${line(e).slice(1)}`)].join('\n');
  }
  if (!found.length) return `${range.label}沒有${about}會議。`;
  const head = `${range.label}有 ${found.length} 場${about}會議：`;
  if (range.single) return [head, ...found.map(line)].join('\n');
  return [head, ...days(range).flatMap(d => {
    const list = found.filter(e => (e.start >= d && e.start < midnight(d, 1)) || (+d === +range.from && e.start < d));
    return list.length ? [`【${label(d, now)}】`, ...list.map(line)] : [];
  })].join('\n');
}

export function freeText(events, range, minutes, hours, now) {
  const long = minutes >= 60 && minutes % 30 === 0 ? `${minutes / 60} 小時` : `${minutes} 分鐘`;
  const notes = d => between(events, d, midnight(d, 1)).filter(e => e.allDay).map(e => `（當天有整天的行程：${e.title}）`);
  if (range.single && range.time) {
    const start = at(range.from, range.time), end = new Date(+start + minutes * 60000);
    if (start < now) return `${range.label} ${range.time} 已經過了。`;
    const hit = between(events, start, end).filter(e => blocks(e) && e.end > start), next = events.find(e => blocks(e) && !e.allDay && e.start >= end && e.start < midnight(range.from, 1));
    if (!hit.length) return [`${range.label} ${range.time} 有空，可以排 ${long}${next ? `，下一場會議是 ${clock(next.start)}` : '，之後當天都沒有會議'}。`, ...notes(range.from)].join('\n');
    const slots = freeSlots(events, range.from, hours, minutes, now);
    return [`${range.label} ${range.time} 沒空，撞到：`, ...hit.map(line), slots.length ? `當天可以排 ${long}的空檔：` : `當天沒有 ${long}的空檔了。`, ...slots.map(slotLine)].join('\n');
  }
  const list = range.single ? [range.from] : days(range).filter(d => d.getDay() % 6); // a week means its working days
  const open = list.map(d => [d, freeSlots(events, d, hours, minutes, now, range.part)]).filter(x => x[1].length);
  const part = range.part ? { '06:00': '上午', '11:30': '中午', '12:00': '下午', '17:00': '傍晚', '18:00': '晚上' }[range.part[0]] : '';
  if (!open.length) return [`${range.label}${part}沒有 ${long}的空檔。`, ...(range.single ? [...between(events, range.from, range.to).filter(e => blocks(e) || e.allDay).map(line)] : [])].join('\n');
  if (range.single) return [`${range.label}${part}可以排 ${long}的空檔：`, ...open[0][1].map(slotLine), ...notes(range.from)].join('\n');
  return [`${range.label}${part}可以排 ${long}的空檔：`, ...open.map(([d, s]) => `・${label(d, now)}：${s.map(x => `${clock(x.start)}–${clock(x.end)}`).join('、')}`)].join('\n');
}

/** What is still to come today, for the card and the speech bubble. */
export const upcoming = (events, now) => between(events, now, midnight(now, 1)).filter(e => !e.allDay && e.end > now);
export function nextText(events, now) {
  const [e] = upcoming(events, now);
  if (!e) return '';
  const title = e.title.length > 14 ? e.title.slice(0, 13) + '…' : e.title;
  return e.start <= now ? `會議中：${title}（到 ${clock(e.end)}）` : `${clock(e.start)} 開會：${title}`;
}
