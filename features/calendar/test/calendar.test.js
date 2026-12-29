import test from 'node:test';
import assert from 'node:assert';
import { cleanEvents, freeSlots, nextText } from '../model.js';
import { createCalendarFeature } from '../feature.js';
import { createAssistant } from '../../../packages/assistant/assistant.js';
import { rangeFrom, dateStr } from '../../../packages/assistant/when.js';

const now = new Date(2026, 11, 29, 14, 20); // Tuesday
const hours = { workStart: '09:00', workEnd: '18:00', lunchStart: '12:00', lunchEnd: '13:00' };
const e = (title, start, end, more) => ({ title, start: `2026-12-${start}`, end: `2026-12-${end}`, ...more });
const raw = [
  e('週會', '29T10:00', '29T11:00'), e('機密客戶會議', '29T15:00', '29T16:00', { location: 'A 室' }), e('機密客戶會議', '29T15:00', '29T16:00'),
  e('面試', '31T13:30', '31T15:00'), e('對焦', '31T14:30', '31T16:00'), e('可去可不去', '31T16:00', '31T17:00', { busy: false }),
  e('公司日', '30T00:00', '31T00:00', { allDay: true, busy: true }), { title: '出差', start: '2027-01-01T00:00', end: '2027-01-02T00:00', allDay: true, away: true }, { title: '壞的', start: 'x', end: 'y' }, null,
];
const read = async () => ({ events: raw, at: now, from: new Date(2026, 11, 22), to: new Date(2027, 1, 27) });
const setup = (commands, r = read) => {
  const asked = [], f = createCalendarFeature({ read: r, hours: () => hours });
  return { asked, a: createAssistant({ features: [f], now: () => now, model: () => ({ json: async q => { asked.push(q); return { commands }; } }) }) };
};
const slots = (d, min, part) => freeSlots(cleanEvents(raw), new Date(2026, 11, d), hours, min, now, part).map(s => s.start.toTimeString().slice(0, 5) + '-' + s.end.toTimeString().slice(0, 5));

test('ranges', () => {
  const r = s => { const x = rangeFrom(s, now); return x && [dateStr(x.from), dateStr(x.to), x.time, x.part?.[0] ?? null]; };
  assert.deepEqual(r('今天'), ['2026-12-29', '2026-12-30', null, null]); assert.deepEqual(r('禮拜四下午'), ['2026-12-31', '2027-01-01', null, '12:00']);
  assert.deepEqual(r('明天下午三點'), ['2026-12-30', '2026-12-31', '15:00', null]); assert.deepEqual(r('這週'), ['2026-12-29', '2027-01-04', null, null]);
  assert.deepEqual(r('下週'), ['2027-01-04', '2027-01-11', null, null]); assert.deepEqual(r('下週三'), ['2027-01-06', '2027-01-07', null, null]);
  assert.deepEqual(r('下個月'), ['2027-01-01', '2027-02-01', null, null]); assert.deepEqual(r('接下來三天'), ['2026-12-29', '2027-01-01', null, null]);
  assert.deepEqual(r('下週上午'), ['2027-01-04', '2027-01-11', null, '06:00']); assert.deepEqual(r('1/8'), ['2027-01-08', '2027-01-09', null, null]); assert.equal(r('改天'), null);
});
test('free time: overlaps, lunch, the past, free and all-day entries', () => {
  assert.deepEqual(slots(29, 30), ['14:30-15:00', '16:00-18:00']);
  assert.deepEqual(slots(31, 30), ['09:00-12:00', '13:00-13:30', '16:00-18:00']);
  assert.deepEqual(slots(31, 60), ['09:00-12:00', '16:00-18:00']); assert.deepEqual(slots(31, 60, ['12:00', '18:00']), ['16:00-18:00']);
  assert.deepEqual(slots(30, 60), ['09:00-12:00', '13:00-18:00'], 'an all-day note does not block'); assert.deepEqual(slots(32, 60), [], 'being away does');
  assert.deepEqual(slots(30, 60, ['18:00', '23:00']), ['18:00-23:00']);
});
test('questions', async () => {
  const ask = async (...c) => (await setup(c).a.ask('…')).text;
  assert.equal(await ask({ tool: 'calendar.list', when: '今天' }), '今天有 2 場會議：\n・10:00–11:00 週會\n・15:00–16:00 機密客戶會議（A 室）');
  assert.match(await ask({ tool: 'calendar.list', when: '這週', keyword: '面試' }), /有 1 場跟「面試」有關的會議：\n【後天（四）】\n・13:30/);
  assert.match(await ask({ tool: 'calendar.list', when: '今天', keyword: '面試' }), /之後有：\n・後天（四） 13:30–15:00 面試/);
  assert.match(await ask({ tool: 'calendar.free', when: '今天下午三點', minutes: 60 }), /沒空，撞到：\n・15:00–16:00 機密[^]*空檔：\n・16:00–18:00/);
  assert.match(await ask({ tool: 'calendar.free', when: '今天下午四點', minutes: 90 }), /有空，可以排 1.5 小時/);
  assert.match(await ask({ tool: 'calendar.free', when: '這週', minutes: 120 }), /今天（二）：16:00–18:00\n・明天（三）：09:00–12:00、13:00–18:00\n・後天（四）：09:00–12:00、16:00–18:00$/);
  assert.match(await ask({ tool: 'calendar.free', when: '今天早上九點', minutes: 30 }), /已經過了/);
  assert.match(await ask({ tool: 'calendar.list', when: '2027-06-01' }), /我只看得到/); assert.match(await ask({ tool: 'calendar.list', when: '改天' }), /看不懂/);
  assert.equal(nextText(cleanEvents(raw), now), '15:00 開會：機密客戶會議');
});
test('plain questions need no model; meetings never reach it', async () => {
  const { a, asked } = setup([{ tool: 'calendar.list', when: '今天' }]);
  for (const [q, want] of [['我今天有哪些會議？', /機密/], ['明天下午有空嗎', /空檔/], ['後天有什麼行程', /面試/], ['今天的會議', /週會/]]) assert.match((await a.ask(q)).text, want, q);
  assert.equal(asked.length, 0);
  await a.ask('那跟客戶那場是什麼時候呢，我有點忘記了'); await a.ask('還有別的嗎，剛剛那個再說一次好了');
  assert.equal(asked.length, 2); assert.doesNotMatch(JSON.stringify(asked), /機密|週會|面試/);
});
test('a clock time that was said is not lost', async () => {
  const { a } = setup([{ tool: 'calendar.free', when: '後天下午', minutes: 60 }]);
  assert.match((await a.ask('後天兩點可以約人碰面嗎')).text, /後天（四） 14:00 沒空|後天 14:00 沒空/);
});
test('without a connection it says why; also when only a part could be read', async () => {
  assert.equal((await setup([], async () => ({ error: '還沒連接。' })).a.ask('今天有哪些會議')).text, '還沒連接。');
  assert.match((await setup([], async () => ({ ...await read(), error: 'Outlook 沒有開啟。這是 14:20 讀到的資料。' })).a.ask('今天有哪些會議')).text, /週會[^]*沒有開啟。這是 14:20 讀到的/);
});
test('without a model a question about a day is still answered, anything else is not guessed', async () => {
  const f = createCalendarFeature({ read, hours: () => hours }), down = Object.assign(new Error('沒有連到模型'), { kind: 'network' });
  const a = createAssistant({ features: [f], now: () => now, model: () => ({ json: async () => { throw down; } }) });
  for (const [q, want] of [['明天下午三點有空嗎', /有空[^]*沒有連到模型/], ['我後天有會嗎', /面試/], ['我這週哪天有空', /空檔/]]) assert.match((await a.ask(q)).text, want, q);
  for (const q of ['明天提醒我問他有沒有空', '幫我取消明天的會議好嗎', '跟客戶的會議是什麼時候']) assert.match((await a.ask(q)).text, /^沒有連到模型。\n這句話我還沒處理/, q);
});
