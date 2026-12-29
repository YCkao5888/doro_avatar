// Turns the way people say a time ("下週三下午兩點半", "三天後", "12/5") into a local
// date. Code does this instead of the model, because models are bad at calendars.
// Dates are strings in local time: 'YYYY-MM-DD' or 'YYYY-MM-DDTHH:mm'.

const pad = n => String(n).padStart(2, '0');
export const dateStr = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const timeStr = d => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
export const stamp = d => `${dateStr(d)}T${timeStr(d)}`;

/** 'YYYY-MM-DD[THH:mm]' that names a real date; anything else is null. */
export function cleanDate(s) {
  const m = /^(\d{4})-(\d\d)-(\d\d)(?:T(\d\d):(\d\d))?$/.exec(s ?? '');
  if (!m) return null;
  const d = new Date(+m[1], m[2] - 1, +m[3], +(m[4] ?? 0), +(m[5] ?? 0));
  return dateStr(d) === s.slice(0, 10) && +(m[4] ?? 0) < 24 && +(m[5] ?? 0) < 60 ? s : null;
}
export const toDate = s => new Date(s.length === 10 ? `${s}T00:00` : s); // both read as local time

const DIGIT = { 零: 0, 〇: 0, 一: 1, 二: 2, 兩: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
/** 十 -> 10, 二十五 -> 25; only before a unit, so names keep their characters. */
function arabic(s) {
  return s.replace(/([一二兩三四五六七八九]?)十([一二三四五六七八九]?)(?=個?(?:點|分|天|日|號|月|小時|鐘頭|週|周|星期|禮拜))/g, (_, a, b) => String((a ? DIGIT[a] : 1) * 10 + (b ? DIGIT[b] : 0)))
    .replace(/([零〇一二兩三四五六七八九])(?=個?(?:點|分鐘?|天|月|號|半?小時|半?鐘頭|週後|周後|星期後|禮拜後))/g, (_, a) => String(DIGIT[a]))
    .replace(/([一二三四五六七八九])(?=日(?!常|本|語|文))/g, (m, a, i, all) => (/(週|周|星期|禮拜)$/.test(all.slice(0, i)) ? m : String(DIGIT[a])));
}

const PERIOD = { 凌晨: '05:00', 清晨: '07:00', 早上: '09:00', 上午: '09:00', 中午: '12:00', 下午: '14:00', 傍晚: '18:00', 下班: '18:00', 晚上: '20:00' };
const WEEK = { 一: 0, 二: 1, 三: 2, 四: 3, 五: 4, 六: 5, 日: 6, 天: 6, 末: 5, 1: 0, 2: 1, 3: 2, 4: 3, 5: 4, 6: 5 };

/**
 * @returns {{date: string|null, time: string|null, approx: string|null}|null}
 *   time: a clock time was said. approx: only a part of the day was said ("下午").
 */
export function parseWhen(raw, now) {
  const s = arabic(String(raw ?? '').normalize('NFKC').replace(/\s+(?!\d)|(?<!\d)\s+/g, '')
    .replace(/今晚/g, '今天晚上').replace(/明晚/g, '明天晚上').replace(/今早/g, '今天早上').replace(/明早/g, '明天早上').replace(/後晚/g, '後天晚上'));
  const day = (add, base = now) => new Date(base.getFullYear(), base.getMonth(), base.getDate() + add);
  let m;

  // a duration from now gives the exact moment
  if ((m = /(?:(\d+)個?(半)?|(半)個?)(小時|鐘頭)(?:(\d+)分鐘?)?(?:之?後|以後)/.exec(s))) {
    const min = m[3] ? 30 : +m[1] * 60 + (m[2] ? 30 : 0) + +(m[5] || 0), d = new Date(now.getTime() + min * 60000);
    return { date: dateStr(d), time: timeStr(d), approx: null };
  }
  if ((m = /(\d+)分鐘?(?:之?後|以後)/.exec(s))) {
    const d = new Date(now.getTime() + m[1] * 60000);
    return { date: dateStr(d), time: timeStr(d), approx: null };
  }

  const real = (y, mo, da) => { const d = new Date(y, mo, da); return d.getMonth() === ((mo % 12) + 12) % 12 && d.getDate() === da ? d : null; };
  const today = day(0), y = now.getFullYear(), mo = now.getMonth(), monday = -((now.getDay() + 6) % 7);
  let date = null;
  const nth = /(下下|下|這|本)?個?月?(?:的)?第([1-5一二三四五])個?(?:週|周|星期|禮拜)([一二三四五六日天])/.exec(s);
  if (nth) { // "下個月第一個星期一"
    const want = (WEEK[nth[3]] + 1) % 7, k = DIGIT[nth[2]] ?? +nth[2];
    for (let add = { 下下: 2, 下: 1 }[nth[1]] ?? 0; !date && add < 4; add++) {
      const first = new Date(y, mo + add, 1), d = 1 + (want - first.getDay() + 7) % 7 + (k - 1) * 7;
      date = real(first.getFullYear(), first.getMonth(), d);
      if (date && date < today) date = null;
      if (nth[1]) break;
    }
  } else if ((m = /(\d{4})[-/年](\d{1,2})[-/月](\d{1,2})/.exec(s))) date = real(+m[1], m[2] - 1, +m[3]);
  else if ((m = /(\d{1,2})月(\d{1,2})[日號]?|(?<![\d/])(\d{1,2})\/(\d{1,2})(?![\d/])/.exec(s))) {
    const a = (m[1] ?? m[3]) - 1, b = +(m[2] ?? m[4]);
    if (a >= 0 && a < 12) { date = real(y, a, b); if (!date || date < today) date = real(y + 1, a, b) ?? date; }
  } else if ((m = /(下下|下|這|本)個?月(?:的)?(\d{1,2})[日號]/.exec(s))) date = real(y, mo + ({ 下下: 2, 下: 1 }[m[1]] ?? 0), +m[2]);
  else if (/大後天/.test(s)) date = day(3);
  else if (/後天/.test(s)) date = day(2);
  else if (/明天|明日/.test(s)) date = day(1);
  else if (/今天|今日/.test(s)) date = today;
  else if (/昨天/.test(s)) date = day(-1);
  else if ((m = /(\d+)天(?:之?後|以後)/.exec(s))) date = day(+m[1]);
  else if ((m = /(\d+)個?(?:週|周|星期|禮拜)(?:之?後|以後)/.exec(s))) date = day(7 * m[1]);
  else if ((m = /(\d+)個?月(?:之?後|以後)/.exec(s))) { const last = new Date(y, mo + +m[1] + 1, 0); date = new Date(y, mo + +m[1], Math.min(now.getDate(), last.getDate())); }
  else if ((m = /(下下|下|這|本)?個?(?:週|周|星期|禮拜)([一二三四五六日天末1-6])/.exec(s))) {
    const add = monday + WEEK[m[2]];
    date = day(m[1] === '下下' ? add + 14 : m[1] === '下' ? add + 7 : m[1] || add >= 0 ? add : add + 7);
  } else if ((m = /(下下|下)個?(?:週|周|星期|禮拜)/.exec(s))) date = day(monday + (m[1] === '下' ? 7 : 14));
  else if (/(?:這|本)個?(?:週|周|星期|禮拜)/.test(s)) date = day(Math.max(0, monday + 4)); // "this week": by Friday
  else if ((m = /(下)?個?月底/.exec(s))) date = new Date(y, mo + (m[1] ? 2 : 1), 0);
  else if ((m = /(下)?個?月(初|中)(?![午秋])/.exec(s))) { const d = m[2] === '初' ? 1 : 15; date = new Date(y, mo + (m[1] ? 1 : 0), d); if (date < today) date = new Date(y, mo + 1, d); }
  else if (/年底/.test(s)) date = new Date(y, 11, 31);
  else if ((m = /(?<!\d)(\d{1,2})[日號]/.exec(s))) { date = real(y, mo, +m[1]); if (!date || date < today) date = real(y, mo + 1, +m[1]); }

  const p = Object.keys(PERIOD).find(k => s.includes(k)) ?? null;
  let time = null, h, min;
  if ((m = /(?<!\d)(\d{1,2}):(\d{2})(?!\d)/.exec(s))) { h = +m[1]; min = +m[2]; }
  else if ((m = /(?<!\d)(\d{1,2})點(?:鐘|整)?(半|一刻|三刻|(\d{1,2})分?)?/.exec(s))) { h = +m[1]; min = { 半: 30, 一刻: 15, 三刻: 45 }[m[2]] ?? +(m[3] ?? 0); }
  if (h !== undefined && h <= 24 && min < 60) {
    if (h === 12 && (p === '凌晨' || p === '晚上')) h = 24; // midnight at the end of that evening
    else if (h < 12 && ['下午', '傍晚', '晚上', '下班'].includes(p)) h += 12;
    else if (h < 7 && !p && !m[0].includes(':')) h += 12; // "三點開會" means the afternoon
    if (h === 24) { h = 0; if (p !== '凌晨') date = day(1, date ?? today); }
    time = `${pad(h)}:${pad(min)}`;
  }
  if (!date && !time && !p) return null;
  return { date: date && dateStr(date), time, approx: time ? null : PERIOD[p] ?? null };
}

/** A due date; the time only when a clock time was said. */
export function dueFrom(text, now) {
  const w = parseWhen(text, now);
  if (!w) return null;
  let { date } = w;
  if (!date) { // only a time: today, or tomorrow when that has passed
    date = dateStr(now);
    if (w.time && toDate(`${date}T${w.time}`) <= now) date = dateStr(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1));
  }
  return w.time ? `${date}T${w.time}` : date;
}

/** A reminder always has a time (09:00 when none was said). May refer to the due date: "前一天", "30 分鐘前". */
export function remindFrom(text, now, due) {
  const s = arabic(String(text ?? '').normalize('NFKC').replace(/\s+/g, ''));
  const w = parseWhen(s, now), base = due && toDate(due), at = (d, t) => `${dateStr(d)}T${t}`;
  let m;
  if (base) {
    if ((m = /前(\d+|半)個?(半)?(分鐘?|小時|鐘頭)/.exec(s))) { // "前一個小時"
      const n = (m[1] === '半' ? 0.5 : +m[1]) + (m[2] ? 0.5 : 0);
      return stamp(new Date(toDate(due.length > 10 ? due : `${due}T09:00`).getTime() - n * (m[3][0] === '分' ? 1 : 60) * 60000));
    }
    const clock = w?.time ?? w?.approx ?? (due.length > 10 ? due.slice(11) : '09:00');
    if ((m = /(?:(\d+)個?(半)?|(半)個?)(分鐘?|小時|鐘頭)(?:之?前|以前)|(?:提前|提早)(?:(\d+)個?|(半)個?)(分鐘?|小時|鐘頭)/.exec(s))) {
      const n = m[3] || m[6] ? 0.5 : +(m[1] ?? m[5]) + (m[2] ? 0.5 : 0), unit = (m[4] ?? m[7])[0] === '分' ? 1 : 60;
      return stamp(new Date((due.length > 10 ? base : toDate(`${due}T09:00`)).getTime() - n * unit * 60000));
    }
    if ((m = /前(\d+)?[天日]|(\d+)天(?:之?前|以前)|(?:提前|提早)(\d+)天/.exec(s))) {
      return at(new Date(base.getFullYear(), base.getMonth(), base.getDate() - +(m[1] ?? m[2] ?? m[3] ?? 1)), clock);
    }
    if (!w || /當天|到時/.test(s) || (!w.date && !w.time)) return /當天|到時|準時|提醒/.test(s) || w ? at(base, clock) : null;
    if (!w.date) return at(base, w.time); // "三點提醒" for something due on a given day
  }
  if (!w) return null;
  const time = w.time ?? w.approx ?? '09:00';
  if (w.date) return `${w.date}T${time}`;
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate()), t = at(d, time);
  if (toDate(t) > now) return t;
  d.setDate(d.getDate() + 1);
  return at(d, time);
}

// ---------- repeats: { type: 'daily'|'workday' } | { type: 'weekly', days: [0-6] } | { type: 'monthly', day: 1-31 } ----------
export function cleanRepeat(r) {
  if (r?.type === 'daily' || r?.type === 'workday') return { type: r.type };
  if (r?.type === 'weekly') {
    const days = [...new Set(Array.isArray(r.days) ? r.days : [])].filter(d => Number.isInteger(d) && d >= 0 && d <= 6).sort((a, b) => (a + 6) % 7 - (b + 6) % 7);
    return days.length ? { type: 'weekly', days } : null;
  }
  return r?.type === 'monthly' && Number.isInteger(r.day) && r.day >= 1 && r.day <= 31 ? { type: 'monthly', day: r.day } : null;
}

/** "每週一三五", "每個工作日", "每月5號". Null when it is not a repeat we can do ("每兩週"). base: the day meant by a bare "每週". */
export function parseRepeat(raw, base) {
  const s = arabic(String(raw ?? '').normalize('NFKC').replace(/\s+/g, ''));
  if (/每(?:隔|兩|[2-9]|1\d)|隔(?:天|日|週|周)|每年/.test(s)) return null;
  if (/(?:每個?|週間)(?:工作日|上班日|平日)|週間每天/.test(s)) return { type: 'workday' };
  if (/每天|每日|天天|每(?:個)?(?:早上|上午|中午|下午|晚上|晚)/.test(s)) return { type: 'daily' };
  let m;
  if ((m = /每個?(?:週|周|星期|禮拜)((?:(?:週|周|星期|禮拜)?[一二三四五六日天末1-6][、,，和跟及到至~-]?)*)/.exec(s))) {
    const said = m[1].replace(/週|周|星期|禮拜/g, ''), days = [];
    if (/末/.test(said)) days.push(6, 0);
    const num = c => (WEEK[c] + 1) % 7, range = /([一二三四五六日天1-6])[到至~-]([一二三四五六日天1-6])/.exec(said);
    if (range) for (let d = WEEK[range[1]]; d <= WEEK[range[2]]; d++) days.push((d + 1) % 7);
    for (const c of said) if (c in WEEK && c !== '末') days.push(num(c));
    return cleanRepeat({ type: 'weekly', days: days.length ? days : [base.getDay()] });
  }
  if (/每個?月底/.test(s)) return { type: 'monthly', day: 31 };
  if ((m = /每個?月(?:的)?(\d{1,2})?/.exec(s))) return cleanRepeat({ type: 'monthly', day: m[1] ? +m[1] : base.getDate() });
  return null;
}

/** First matching day on or after the given one (a Date at midnight). Short months use their last day. */
export function occurrence(repeat, from) {
  for (let n = 0; n < 62; n++) {
    const d = new Date(from.getFullYear(), from.getMonth(), from.getDate() + n), last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    if (repeat.type === 'daily' || (repeat.type === 'workday' && d.getDay() % 6) || (repeat.type === 'weekly' && repeat.days.includes(d.getDay()))
      || (repeat.type === 'monthly' && d.getDate() === Math.min(repeat.day, last))) return d;
  }
  return null;
}
export function repeatLabel(r) {
  if (!r) return '';
  if (r.type === 'weekly') return `每週${r.days.map(d => '日一二三四五六'[d]).join('、')}`;
  return { daily: '每天', workday: '每個工作日' }[r.type] ?? (r.day === 31 ? '每月底' : `每月 ${r.day} 日`);
}
/** Moves a stored date to another day and keeps its clock time. */
export const onDay = (s, day) => dateStr(day) + s.slice(10);
export const midnight = (d, add = 0) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + add);
export const nextWorkday = now => occurrence({ type: 'workday' }, midnight(now, 1));

/** Short label: 今天、明天 14:00、12/5（五） */
export function whenLabel(s, now) {
  if (!s) return '';
  const d = toDate(s), days = Math.round((toDate(s.slice(0, 10)) - toDate(dateStr(now))) / 864e5);
  const name = { '-1': '昨天', 0: '今天', 1: '明天', 2: '後天' }[days]
    ?? `${d.getFullYear() === now.getFullYear() ? '' : d.getFullYear() + '/'}${d.getMonth() + 1}/${d.getDate()}（${'日一二三四五六'[d.getDay()]}）`;
  return s.length > 10 ? `${name} ${s.slice(11)}` : name;
}

/**
 * A question about time: "今天", "週四下午", "下週", "明天下午三點". from / to are midnights, to is not included.
 * @returns {{from: Date, to: Date, label: string, time: string|null, part: [string, string]|null, single: boolean}|null}
 */
export function rangeFrom(raw, now) {
  const s = arabic(String(raw ?? '').normalize('NFKC').replace(/\s+(?!\d)|(?<!\d)\s+/g, '')), today = midnight(now);
  const span = (from, to, label) => ({ from, to, label, time: null, part: partOf(s), single: false });
  const monday = midnight(now, -((now.getDay() + 6) % 7)), week = /(下下|下|這|本)?個?(?:週|周|星期|禮拜)(?![一二三四五六日天末1-6])/.exec(s);
  let m;
  if ((m = /(?:接下來|未來|之後|最近)(?:的)?(\d+)(天|個?(?:週|周|星期|禮拜))/.exec(s))) return span(today, midnight(now, +m[1] * (m[2] === '天' ? 1 : 7)), `接下來 ${m[1]} ${m[2] === '天' ? '天' : '週'}`);
  if (/接下來|未來|最近|這幾天/.test(s) && !week) return span(today, midnight(now, 7), '接下來 7 天');
  if (week && !/後/.test(s.slice(week.index + week[0].length, week.index + week[0].length + 2))) {
    const add = { 下下: 14, 下: 7 }[week[1]] ?? 0;
    return span(add ? midnight(monday, add) : today, midnight(monday, add + 7), { 下下: '下下週', 下: '下週' }[week[1]] ?? '這週');
  }
  if ((m = /(下|這|本)個?月(?!\d|底|中|初)/.exec(s))) {
    const add = m[1] === '下' ? 1 : 0;
    return span(add ? new Date(now.getFullYear(), now.getMonth() + 1, 1) : today, new Date(now.getFullYear(), now.getMonth() + add + 1, 1), add ? '下個月' : '這個月');
  }
  const w = parseWhen(s, now);
  if (!w) return null;
  const from = w.date ? midnight(toDate(w.date)) : today;
  return { from, to: midnight(from, 1), label: whenLabel(dateStr(from), now), time: w.time, part: w.time ? null : partOf(s), single: true };
}
function partOf(s) {
  const p = [[/早上|上午|今早|明早/, ['06:00', '12:00']], [/中午/, ['11:30', '13:30']], [/下午/, ['12:00', '18:00']], [/傍晚|下班/, ['17:00', '20:00']], [/晚上|今晚|明晚/, ['18:00', '23:00']]].find(x => x[0].test(s));
  return p ? p[1] : null;
}
