import test from 'node:test';
import assert from 'node:assert';
import { dueFrom, remindFrom, cleanDate, whenLabel } from '../when.js';

const now = new Date(2026, 11, 29, 14, 20); // Tuesday

test('due dates', () => {
  const cases = {
    今天: '2026-12-29', 明天: '2026-12-30', 後天: '2026-12-31', 大後天: '2027-01-01', 三天後: '2027-01-01', 十五天後: '2027-01-13',
    明天下午: '2026-12-30', 明天下午三點: '2026-12-30T15:00', 明天下午三點半: '2026-12-30T15:30', '明天 15:45': '2026-12-30T15:45',
    明早十點: '2026-12-30T10:00', 今晚八點: '2026-12-29T20:00', 今晚十二點: '2026-12-30T00:00', 中午十二點: '2026-12-30T12:00',
    星期五: '2027-01-01', 禮拜一: '2027-01-04', 週二: '2026-12-29', 這週日: '2027-01-03', 下週三下午兩點: '2027-01-06T14:00', 下下週一: '2027-01-11', 下週: '2027-01-04', 週末: '2027-01-02',
    這週: '2027-01-01', 月底: '2026-12-31', 下個月底: '2027-01-31', 下個月五號: '2027-01-05', '12/5': '2027-12-05', '1/5': '2027-01-05', '12月31日': '2026-12-31', 十二月三十一日: '2026-12-31', '30號': '2026-12-30', '5號': '2027-01-05',
    '2027-02-03': '2027-02-03', '2027-02-03 09:30': '2027-02-03T09:30', 兩小時後: '2026-12-29T16:20', 半小時後: '2026-12-29T14:50', '一個半小時後': '2026-12-29T15:50', '20分鐘後': '2026-12-29T14:40',
    三點: '2026-12-29T15:00', 兩點: '2026-12-30T14:00', 兩週後: '2027-01-12', 下個月第一個星期一: '2027-01-04', 下個月的第二個禮拜五: '2027-01-08', 第三個週三: '2027-01-20', 下個月中: '2027-01-15', 月初: '2027-01-01', '每月 5 號': '2027-01-05', '明天 下午 3 點': '2026-12-30T15:00', 下班前: '2026-12-29', 明天早上9點一刻: '2026-12-30T09:15',
  };
  for (const [said, want] of Object.entries(cases)) assert.equal(dueFrom(said, now), want, said);
  for (const said of ['', '有空的時候', '買一本書', '十全大補湯', '2/30x']) assert.equal(dueFrom(said, now), null, said);
});

test('on a Sunday, weeks still start on Monday', () => {
  const sunday = new Date(2027, 0, 3, 10);
  assert.equal(dueFrom('下週一', sunday), '2027-01-04');
  assert.equal(dueFrom('週日', sunday), '2027-01-03');
});

test('reminders', () => {
  const cases = [
    ['明天早上九點', null, '2026-12-30T09:00'], ['明天', null, '2026-12-30T09:00'], ['下午', null, '2026-12-30T14:00'], ['晚上', null, '2026-12-29T20:00'],
    ['前一天', '2027-01-05', '2027-01-04T09:00'], ['前一天晚上八點', '2027-01-05T14:00', '2027-01-04T20:00'], ['前一天', '2027-01-05T14:00', '2027-01-04T14:00'],
    ['30分鐘前', '2026-12-30T15:00', '2026-12-30T14:30'], ['提前一小時', '2026-12-30T15:00', '2026-12-30T14:00'], ['半小時前', '2026-12-30T15:00', '2026-12-30T14:30'], ['兩天前', '2027-01-05', '2027-01-03T09:00'],
    ['報價前一個小時', '2026-12-30T15:00', '2026-12-30T14:00'], ['前半小時', '2026-12-30T15:00', '2026-12-30T14:30'], ['到時', '2026-12-30T15:00', '2026-12-30T15:00'], ['當天早上', '2027-01-05', '2027-01-05T09:00'], ['到時', null, null], ['十分鐘後', '2027-01-05', '2026-12-29T14:30'],
  ];
  for (const [said, due, want] of cases) assert.equal(remindFrom(said, now, due), want, `${said} / ${due}`);
});

test('stored dates must be real', () => {
  assert.equal(cleanDate('2026-02-30'), null); assert.equal(cleanDate('2026-02-28T25:00'), null);
  assert.equal(cleanDate('2026-02-28T09:05'), '2026-02-28T09:05'); assert.equal(cleanDate(5), null);
  assert.equal(whenLabel('2026-12-30T09:05', now), '明天 09:05'); assert.equal(whenLabel('2027-01-05', now), '2027/1/5（二）');
});

test('repeats', async () => {
  const { parseRepeat, occurrence, repeatLabel, dateStr, cleanRepeat } = await import('../when.js');
  const cases = { 每天: '每天', 每天早上九點: '每天', 每個工作日: '每個工作日', 每週一: '每週一', 每週一三五: '每週一、三、五', 每個禮拜二和週四: '每週二、四', 每週一到週五: '每週一、二、三、四、五', 每週末: '每週六、日', 每週: '每週二', '每月 5 號': '每月 5 日', 每個月十五號: '每月 15 日', 每月底: '每月底', 每個月: '每月 29 日' };
  for (const [said, want] of Object.entries(cases)) assert.equal(repeatLabel(parseRepeat(said, now)), want, said);
  for (const said of ['每兩週', '隔天', '每年', '週一', '每隔三天']) assert.equal(parseRepeat(said, now), null, said);
  assert.equal(dateStr(occurrence({ type: 'monthly', day: 31 }, new Date(2027, 1, 1))), '2027-02-28');
  assert.equal(dateStr(occurrence({ type: 'workday' }, new Date(2027, 0, 2))), '2027-01-04');
  assert.equal(cleanRepeat({ type: 'weekly', days: [9] }), null);
});
