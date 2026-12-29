const test = require('node:test');
const assert = require('node:assert');
const { createIcalSource, cleanIcalUrl, readIcal } = require('../calendar-ical.js');
const { createSource, combineSources } = require('../calendar-source.js');

const NY = 'BEGIN:VTIMEZONE\nTZID:America/New_York\nBEGIN:DAYLIGHT\nTZOFFSETFROM:-0500\nTZOFFSETTO:-0400\nDTSTART:19700308T020000\nRRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU\nEND:DAYLIGHT\nBEGIN:STANDARD\nTZOFFSETFROM:-0400\nTZOFFSETTO:-0500\nDTSTART:19701101T020000\nRRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU\nEND:STANDARD\nEND:VTIMEZONE';
const ev = (...lines) => `BEGIN:VEVENT\n${lines.join('\n')}\nEND:VEVENT`;
const file = (...parts) => ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Google Inc//Google Calendar 70.9054//EN', ...parts, 'END:VCALENDAR'].join('\n').replace(/\n/g, '\r\n');
const T = 'TZID=Asia/Taipei', from = new Date('2026-12-28T00:00:00+08:00'), to = new Date('2027-01-25T00:00:00+08:00');
const read = (text, me) => readIcal(text, from, to, me);
const starts = async (text, me) => (await read(text, me)).events.map(e => e.start.slice(0, 16)).sort();

test('a series with a skipped, a moved and a cancelled meeting', async () => {
  const s = file(
    ev('UID:a', `DTSTART;${T}:20200106T100000`, `DTEND;${T}:20200106T110000`, 'RRULE:FREQ=WEEKLY;BYDAY=MO', `EXDATE;${T}:20270104T100000`, 'SUMMARY:週會\\, 全員', 'LOCATION:A 室'),
    ev('UID:a', `RECURRENCE-ID;${T}:20270111T100000`, `DTSTART;${T}:20270112T150000`, `DTEND;${T}:20270112T160000`, 'SUMMARY:週會（改期）'),
    ev('UID:a', `RECURRENCE-ID;${T}:20270118T100000`, `DTSTART;${T}:20270118T100000`, `DTEND;${T}:20270118T110000`, 'STATUS:CANCELLED', 'SUMMARY:週會'),
    // moved here from outside the days that are read
    ev('UID:a', `RECURRENCE-ID;${T}:20270201T100000`, `DTSTART;${T}:20270122T090000`, `DTEND;${T}:20270122T093000`, 'SUMMARY:提前'));
  assert.deepEqual(await starts(s), ['2026-12-28T02:00', '2027-01-12T07:00', '2027-01-22T01:00']);
  const e = (await read(s)).events[0]; assert.equal(e.title, '週會, 全員'); assert.equal(e.location, 'A 室'); assert.equal(e.end, '2026-12-28T03:00:00.000Z');
});
test('time zones: described in the file, only named, UTC, summer time', async () => {
  assert.deepEqual(await starts(file(NY, ev('UID:b', 'DTSTART;TZID=America/New_York:20260701T090000', 'DTEND;TZID=America/New_York:20260701T100000', 'RRULE:FREQ=MONTHLY', 'SUMMARY:x'))), ['2027-01-01T14:00']);
  assert.deepEqual(await starts(file(ev('UID:c', 'DTSTART;TZID=America/New_York:20270105T090000', 'DTEND;TZID=America/New_York:20270105T100000'), ev('UID:d', 'DTSTART:20270106T010000Z', 'DTEND:20270106T020000Z'))), ['2027-01-05T14:00', '2027-01-06T01:00']);
  const summer = file(NY, ev('UID:s', 'DTSTART;TZID=America/New_York:20270308T090000', 'DTEND;TZID=America/New_York:20270308T100000', 'RRULE:FREQ=WEEKLY;COUNT=2'));
  assert.deepEqual((await readIcal(summer, new Date(2027, 2, 1), new Date(2027, 3, 1))).events.map(e => e.start.slice(0, 16)), ['2027-03-08T14:00', '2027-03-15T13:00']);
});
test('all-day, free, away, declined, UNTIL, last weekday, damaged', async () => {
  const day = (await read(file(ev('UID:e', 'DTSTART;VALUE=DATE:20270101', 'DTEND;VALUE=DATE:20270103', 'TRANSP:TRANSPARENT', 'SUMMARY:連假')))).events[0];
  assert.equal(+new Date(day.start), +new Date(2027, 0, 1)); assert.equal(+new Date(day.end), +new Date(2027, 0, 3)); assert.ok(day.allDay && !day.busy);
  const rsvp = who => ev('UID:f' + who, 'DTSTART:20270105T010000Z', 'DTEND:20270105T020000Z', `ATTENDEE;CN=x;PARTSTAT=DECLINED:mailto:${who}`);
  assert.equal((await starts(file(rsvp('me@example.com'), rsvp('other@example.com')), 'me@example.com')).length, 1);
  assert.deepEqual(await starts(file(ev('UID:g', `DTSTART;${T}:20261201T080000`, `DTEND;${T}:20261201T083000`, 'RRULE:FREQ=DAILY;UNTIL=20261230T000000Z'))), ['2026-12-28T00:00', '2026-12-29T00:00', '2026-12-30T00:00']);
  assert.deepEqual(await starts(file(ev('UID:h', `DTSTART;${T}:20260130T080000`, `DTEND;${T}:20260130T090000`, 'RRULE:FREQ=MONTHLY;BYDAY=-1FR'))), []); // 29 January is outside
  assert.deepEqual(await starts(file(ev('UID:i', `DTSTART;${T}:20261031T080000`, `DTEND;${T}:20261031T090000`, 'RRULE:FREQ=MONTHLY;BYMONTHDAY=31'))), ['2026-12-31T00:00']);
  const bad = await read(file(ev('UID:j', 'SUMMARY:沒有時間'), ev('UID:k', 'DTSTART;TZID=Nowhere/City:20270105T090000'), ev('UID:l', 'DTSTART:20270105T010000Z', 'DTEND:20270105T020000Z')));
  assert.equal(bad.events.length, 1); assert.equal(bad.skipped, 2);
});
test('addresses', () => {
  const ok = 'https://calendar.google.com/calendar/ical/me%40example.com/private-abc/basic.ics';
  assert.equal(cleanIcalUrl(` ${ok} `), ok); assert.equal(cleanIcalUrl(ok.replace('https', 'webcal')), ok);
  for (const no of ['', 'abc', ok.replace('https', 'http'), 'https://calendar.google.com/calendar/embed?src=me', 'file:///c:/x.ics']) assert.equal(cleanIcalUrl(no), null, no);
});
test('says what went wrong without showing the address', async () => {
  const secret = 'https://example.com/ical/me%40example.com/private-abc/basic.ics';
  const from = f => createIcalSource({ url: () => secret, fetch: f }).read();
  const body = (text, status = 200) => async () => new Response(text, { status });
  for (const [f, want] of [[body('', 404), /無效/], [body('', 400), /無效/], [body('<html>'), /不是行事曆/], [body('', 500), /失敗/], [async u => { throw new Error(u); }, /連不上/]]) { const { error } = await from(f); assert.match(error, want); assert.ok(!error.includes('private-abc')); }
  assert.match((await createIcalSource({ url: () => null, fetch: body('') }).read()).error, /重新貼上/);
  assert.match((await createIcalSource({ url: () => '', fetch: body('') }).read()).error, /還沒連接/);
  assert.deepEqual((await from(body(file()))).events, []);
});
test('two calendars as one: names the one that failed, forgets an old address', async () => {
  const make = (r, on = true) => createSource({ enabled: () => on, run: async () => r, reasons: { failed: 'B 壞了。' }, fresh: 1e5 });
  const a = make({ events: [{ title: 'A' }] }), b = make({ error: 'failed' });
  const both = await combineSources([a, b]).read(); assert.equal(both.events.length, 1); assert.equal(both.error, 'B 壞了。上面不包含它的會議。');
  assert.equal((await combineSources([a, make({}, false)]).read()).error, null);
  assert.equal((await combineSources([b]).read()).error, 'B 壞了。'); assert.match((await combineSources([]).read()).error, /還沒連接/);
  let done; const slow = createSource({ enabled: () => true, run: () => new Promise(r => { done = r; }), reasons: { failed: 'x' }, fresh: 1e5 });
  const old = slow.read(); slow.forget(); done({ events: [{ title: '舊的' }] }); await old; assert.deepEqual(slow.events, []);
});
