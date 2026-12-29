// Reads a calendar from its private iCal address (Google Calendar; others offer the same).
// The address works like a key: it is never logged, shown again or part of an error message.

const ICAL = require('ical.js');
const { createSource } = require('./calendar-source.js');

const MAX = 30e6;
const REASONS = {
  offline: '連不上 Google 行事曆，請確認網路。',
  gone: 'Google 行事曆的網址無效，可能已經重設。請到設定重新貼上「iCal 格式的私人網址」。',
  other: '這個網址的內容不是行事曆。請複製「iCal 格式的私人網址」。',
  lost: '已儲存的 Google 行事曆網址無法解密，請到設定重新貼上。',
  failed: '讀取 Google 行事曆失敗，請稍後再試。',
};

/** The address to read, or null when it cannot be one. Unencrypted only on this computer. */
function cleanIcalUrl(text) {
  try {
    const u = new URL(String(text).trim().replace(/^webcals?:/i, 'https:'));
    if (u.protocol !== 'https:' && !(u.protocol === 'http:' && u.hostname === '127.0.0.1')) return null;
    if (/(^|\.)google\.com$/.test(u.hostname) && !u.pathname.endsWith('.ics')) return null; // the page or the embed code
    return u.href;
  } catch { return null; }
}

/** A zone the file names without describing it: the system knows its rules. */
class NamedZone extends ICAL.Timezone {
  constructor(name) {
    super({ tzid: name });
    this.known = new Map();
    this.format = new Intl.DateTimeFormat('en-US', { timeZone: name, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });
  }
  /** Rules only change on a quarter of an hour. */
  offsetAt(ms) {
    const at = Math.floor(ms / 9e5) * 9e5;
    if (!this.known.has(at)) this.known.set(at, this.look(at));
    return this.known.get(at);
  }
  look(ms) {
    const p = {};
    for (const x of this.format.formatToParts(ms)) p[x.type] = +x.value;
    return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - ms;
  }
  utcOffset(t) {
    const wall = Date.UTC(t.year, t.month - 1, t.day, t.hour, t.minute, t.second);
    return this.offsetAt(wall - this.offsetAt(wall)) / 1000;
  }
}
function knowZones(text) {
  for (const [, quoted, plain] of text.matchAll(/;TZID=(?:"([^"\r\n]+)"|([^:;\r\n]+))/g)) {
    const name = quoted ?? plain;
    if (!ICAL.TimezoneService.has(name)) try { ICAL.TimezoneService.register(new NamedZone(name), name); } catch { /* unknown name: toDate refuses it, unless the file describes it */ }
  }
}
function toDate(t, zone) {
  if (t.isDate) return new Date(t.year, t.month - 1, t.day);
  if (zone && t.zone === ICAL.Timezone.localTimezone) throw new Error('unknown time zone');
  return t.toJSDate();
}

/**
 * Everything between two days, repeats written out.
 * @param {string} me  the owner's address, to leave out what was declined
 * @returns {Promise<{events: object[], skipped: number}>} skipped: entries that could not be understood
 */
async function readIcal(text, from, to, me = '') {
  knowZones(text);
  const root = new ICAL.Component(ICAL.parse(text)), changed = new Map(), all = root.getAllSubcomponents('vevent'), events = [];
  let skipped = 0;
  const value = (c, name) => String(c.getFirstPropertyValue(name) ?? '');
  const zoneOf = (c, name) => c.getFirstProperty(name)?.getFirstParameter('tzid');
  // One meeting of a series that was moved, edited or cancelled is an entry of its own; the series leaves it out.
  for (const c of all) {
    const id = c.getFirstPropertyValue('recurrence-id');
    if (!id) continue;
    const uid = value(c, 'uid');
    if (!changed.has(uid)) changed.set(uid, new Set());
    try { changed.get(uid).add(+toDate(id, zoneOf(c, 'recurrence-id'))); } catch { skipped++; }
  }
  let pause = Date.now() + 12;
  const breathe = async () => { if (Date.now() > pause) { await new Promise(setImmediate); pause = Date.now() + 12; } }; // the pet moves in this process too
  for (const c of all) {
    await breathe();
    try {
      if (value(c, 'status').toUpperCase() === 'CANCELLED') continue;
      if (me && c.getAllProperties('attendee').some(a => String(a.getFirstValue()).toLowerCase() === `mailto:${me}` && String(a.getParameter('partstat')).toUpperCase() === 'DECLINED')) continue;
      const e = new ICAL.Event(c, { exceptions: [] }), zone = zoneOf(c, 'dtstart'), first = toDate(e.startDate, zone), allDay = e.startDate.isDate;
      const length = toDate(e.endDate, zoneOf(c, 'dtend') ?? zone) - first, days = Math.round(length / 864e5);
      const add = start => {
        const end = allDay ? new Date(start.getFullYear(), start.getMonth(), start.getDate() + days) : new Date(+start + length);
        if (start < to && (end > from || +start === +from)) events.push({
          title: value(c, 'summary'), location: value(c, 'location'), start: start.toISOString(), end: end.toISOString(), allDay,
          busy: value(c, 'transp').toUpperCase() !== 'TRANSPARENT', away: value(c, 'x-microsoft-cdo-busystatus').toUpperCase() === 'OOF',
        });
      };
      if (c.hasProperty('recurrence-id') || !(c.hasProperty('rrule') || c.hasProperty('rdate'))) { add(first); continue; }
      if (first >= to) continue;
      const skip = changed.get(value(c, 'uid')), next = e.iterator();
      for (let t = next.next(), n = 0; t && n < 50000; t = next.next(), n++) {
        if (n % 50 === 49) await breathe();
        const start = toDate(t, zone);
        if (start >= to) break;
        if (!skip?.has(+start)) add(start);
      }
    } catch { skipped++; }
  }
  return { events, skipped };
}

/** @param {{url: () => string|null, fetch: typeof fetch, onChange?: () => void}} o  url: '' = not connected, null = saved but unreadable */
function createIcalSource({ url, fetch, onChange }) {
  async function run(from, to) {
    const address = url();
    if (!address) return { error: 'lost' };
    let text;
    try {
      const r = await fetch(address, { signal: AbortSignal.timeout(15000), cache: 'no-store', credentials: 'omit' });
      if ([400, 401, 403, 404, 410].includes(r.status)) return { error: 'gone' };
      if (!r.ok || +r.headers.get('content-length') > MAX) return { error: 'failed' };
      text = await r.text();
    } catch { return { error: 'offline' }; }
    if (!/^\uFEFF?\s*BEGIN:VCALENDAR/i.test(text)) return { error: 'other' };
    try {
      const owner = /\/ical\/([^/]+)\//.exec(address)?.[1] ?? '', { events, skipped } = await readIcal(text, from, to, decodeURIComponent(owner).toLowerCase());
      return { events, note: skipped ? `Google 行事曆有 ${skipped} 筆資料看不懂，沒有列入。` : null };
    } catch { return { error: 'failed' }; }
  }
  return createSource({ enabled: () => url() !== '', run, reasons: REASONS, fresh: 5 * 60000, onChange });
}

module.exports = { createIcalSource, cleanIcalUrl, readIcal };
