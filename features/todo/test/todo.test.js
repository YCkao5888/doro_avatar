import test from 'node:test';
import assert from 'node:assert';
import { createStore, toText, byProject, focus, glanceText } from '../model.js';
import { createTodoFeature } from '../feature.js';
import { createAssistant } from '../../../packages/assistant/assistant.js';
import { ModelError } from '../../../packages/assistant/openai-client.js';

let clock = new Date(2026, 11, 29, 14, 20);
const now = () => clock;
const ids = () => { let n = 0; return () => `i${++n}`; };
const add = (title, more) => ({ type: 'add', item: { title, ...more } });
/** A feature with an assistant whose model gives these commands. */
function setup(commands, items = []) {
  const f = createTodoFeature({ now, newId: ids() }), asked = [];
  if (items.length) f.store.dispatch(items);
  const a = createAssistant({ features: [f], now, model: () => ({ json: async q => { asked.push(q); if (commands instanceof Error) throw commands; return { commands }; } }) });
  return { f, a, asked, titles: () => f.store.items.map(i => i.title) };
}

test('add, edit, tick, sort, undo', () => {
  const saved = [], s = createStore({ now, newId: ids(), save: d => saved.push(d) });
  s.dispatch([add('A', { project: '甲' }), add('B', { priority: 'high' }), add(' C  c ', { due: '2026-12-30' })]);
  assert.deepEqual(s.items.map(i => i.title), ['A', 'B', 'C c']);
  s.dispatch({ type: 'sort' }); assert.deepEqual(s.items.map(i => i.id), ['i2', 'i3', 'i1']);
  s.dispatch({ type: 'move', id: 'i1', before: 'i2', project: '乙' }); assert.equal(s.items[0].project, '乙');
  s.dispatch({ type: 'done', id: 'i2', done: true }); assert.equal(s.items[1].doneAt, '2026-12-29T14:20');
  s.undo(); assert.equal(s.items[1].done, false);
  assert.throws(() => s.dispatch([add('D'), { type: 'remove', id: 'nope' }])); assert.equal(s.items.length, 3, 'all or nothing');
  assert.throws(() => s.dispatch({ type: 'update', id: 'i1', patch: { title: ' ' } }));
  assert.deepEqual(createStore({ data: JSON.parse(JSON.stringify(saved.at(-1))) }).items, s.items);
  assert.deepEqual(byProject(s.items).map(g => g[0]), ['乙', '未分類']);
  assert.match(toText(s.items), /乙\n- \[ \] A\n\n未分類\n- \[ \] B ★\n- \[ \] C c（2026\/12\/30）/);
});

test('a damaged file cannot break the list', () => {
  const s = createStore({ data: { items: [null, 5, { id: 'x' }, { id: 'a', title: 'ok', due: 'soon', priority: 'toString', remindAt: '2026-01-01' }, { id: 'a', title: 'twice' }] } });
  assert.equal(s.items.length, 1); assert.equal(s.items[0].due, null); assert.equal(s.items[0].priority, 'normal'); assert.equal(s.items[0].remindAt, null);
  assert.deepEqual(createStore({ data: null }).items, []);
});

test('each reminder comes once, also after undo; a new time reminds again', () => {
  const s = createStore({ now, newId: ids() });
  s.dispatch([add('A', { remindAt: '2026-12-29T14:20' }), add('B', { remindAt: '2026-12-29T15:00' })]);
  s.dispatch({ type: 'update', id: 'i1', patch: { note: 'n' } });
  assert.deepEqual(s.takeDue().map(i => i.title), ['A']); assert.deepEqual(s.takeDue(), []);
  s.undo(); assert.deepEqual(s.takeDue(), []);
  s.dispatch({ type: 'update', id: 'i1', patch: { remindAt: '2026-12-29T14:10' } });
  s.dispatch({ type: 'done', id: 'i2', done: true });
  clock = new Date(2026, 11, 29, 16); assert.deepEqual(s.takeDue().map(i => i.title), ['A']); clock = new Date(2026, 11, 29, 14, 20);
});

test('what matters now comes first', () => {
  const s = createStore({ now, newId: ids() });
  assert.equal(glanceText(s.items, now()), '');
  s.dispatch([add('有空再做'), add('重要', { priority: 'high' }), add('下週', { due: '2027-01-05' }), add('今天', { due: '2026-12-29' }), add('遲了', { due: '2026-12-28' }), add('響過', { remindAt: '2026-12-29T14:00' }), add('做完', { due: '2026-12-29' })]);
  s.takeDue(); s.dispatch({ type: 'done', id: 'i7', done: true });
  const f = focus(s.items, now(), 5);
  assert.deepEqual(f.shown.map(i => i.title), ['響過', '遲了', '今天', '重要', '下週']); assert.equal(f.total, 6); assert.equal(f.urgent, 3);
  assert.match(glanceText(s.items, now()), /^今天要顧 3 件：\n・響過（時間到）\n・遲了（逾期）\n・今天（今天）\n…還有 3 件$/);
});

test('commands become items, in one undo step', async () => {
  const { f, a, titles } = setup([
    { tool: 'todo.add', title: '給王經理報價', project: '業務', due: '明天下午三點', remind: '前一天', priority: 'high' },
    { tool: 'todo.add', title: '換官網首頁的圖', project: '官網', due: '改天', remind: '30分鐘前' },
  ]);
  const r = await a.ask('…');
  assert.deepEqual(titles(), ['給王經理報價', '換官網首頁的圖']);
  assert.equal(f.store.items[0].due, '2026-12-30T15:00');
  assert.match(r.text, /記下 2 件/); assert.match(r.text, /改天.*看不懂/);
  f.store.undo(); assert.deepEqual(titles(), []);
});

test('numbers refer to what the model saw; wrong ones are reported', async () => {
  const { f, a, asked } = setup([{ tool: 'todo.update', no: 2, due: '無', project: '丙' }, { tool: 'todo.done', nos: [1, 99], done: true }, { tool: 'todo.remove', nos: [3] }],
    [add('A'), add('B', { due: '2026-12-30' }), add('C')]);
  const r = await a.ask('…');
  assert.match(asked[0].user, /2\. \[未分類\] B（明天）/);
  assert.deepEqual(f.store.items.map(i => [i.title, i.done, i.due, i.project]), [['A', true, null, '未分類'], ['B', false, null, '丙']]);
  assert.match(r.text, /找不到編號 99/);
});

test('a new time for a finished item adds it anew, so the reminder rings and the record stays', async () => {
  const done = [add('看測試效果', { project: '測試', due: '2026-12-29T14:00' }), { type: 'done', id: 'i1', done: true }];
  const { f, a, asked } = setup([{ tool: 'todo.update', no: 1, remind: '下午三點' }], done);
  const r = await a.ask('下午三點提醒我看測試效果');
  assert.match(asked[0].user, /1\. \[測試\] 看測試效果.*（已完成）/);
  const [old, again] = f.store.items;
  assert.deepEqual([old.done, old.remindAt], [true, null]);
  assert.deepEqual([again.title, again.project, again.done, again.remindAt], ['看測試效果', '測試', false, '2026-12-29T15:00']);
  assert.match(r.text, /記下 1 件/); assert.doesNotMatch(r.text, /改好了/);
  f.store.undo(); assert.equal(f.store.items.length, 1);

  const later = setup([{ tool: 'todo.postpone', nos: [1], when: '明天' }], done);
  await later.a.ask('看測試效果改到明天');
  assert.deepEqual(later.f.store.items.map(i => [i.done, i.due]), [[true, '2026-12-29T14:00'], [false, '2026-12-30T14:00']]);
});

test('nonsense from the model changes nothing', async () => {
  for (const c of [null, [], [null, 3], [{ tool: 'rm' }], [{ tool: 'todo.done', nos: 'all', done: true }], [{ tool: 'todo.add', project: 'x' }], [{ tool: 'constructor' }]]) {
    const { a, titles } = setup(c, [add('A')]);
    assert.ok((await a.ask('…')).text); assert.deepEqual(titles(), ['A']);
  }
});

test('asking for the list needs no model', async () => {
  const items = [add('A', { project: '官網', due: '2026-12-29' }), add('B', { due: '2026-12-28' }), add('C')];
  for (const [q, want, not] of [['我目前有哪些代辦事項？', /A[^]*B|B[^]*A/, /沒有/], ['今天有什麼事要做', /A/, /C/], ['官網還有哪些事', /A/, /B/], ['有哪些逾期的', /B/, /A/]]) {
    const { a, asked } = setup([], items), r = await a.ask(q);
    assert.equal(asked.length, 0, q); assert.match(r.text, want, q); assert.doesNotMatch(r.text, not, q);
  }
  for (const q of ['王經理有哪些事', '幫我記下來要看一下合約', '這週有哪些事']) { const { a, asked } = setup([], items); await a.ask(q); assert.equal(asked.length, 1, q); }
});

test('a filter that names no project does not hide things', async () => {
  for (const [project, want] of [['all', /A[^]*B/], ['全部', /A[^]*B/], ['官網', /A/], ['B', /B/]]) {
    const { a } = setup([{ tool: 'todo.list', scope: 'all', project }], [add('A', { project: '官網' }), add('B')]);
    assert.match((await a.ask('…')).text, want, project);
  }
});

test('without a model: keep the words, never guess at changes', async () => {
  const down = new ModelError('network', '連不上模型伺服器');
  let s = setup(down); let r = await s.a.ask('明天下午三點開會，還有買牛奶\n寄信');
  assert.ok(r.offline); assert.deepEqual(s.titles(), ['明天下午三點開會', '買牛奶', '寄信']); assert.equal(s.f.store.items[0].due, '2026-12-30T15:00');
  s = setup(down, [add('A')]); r = await s.a.ask('把 A 刪掉'); assert.deepEqual(s.titles(), ['A']); assert.match(r.text, /連不上[^]*還沒處理/); assert.doesNotMatch(r.text, /清單上修改/);
});

test('repeating items: the next one comes with the tick and goes with taking it back', () => {
  const s = createStore({ now, newId: ids() });
  s.dispatch(add('週報', { repeat: { type: 'weekly', days: [1] }, due: '2026-12-28T09:00', remindAt: '2026-12-28T08:30' }));
  s.dispatch({ type: 'done', id: 'i1', done: true });
  const next = s.items[1]; assert.deepEqual([next.due, next.remindAt, next.done, next.reminded], ['2027-01-04T09:00', '2027-01-04T08:30', false, false]);
  s.dispatch({ type: 'done', id: 'i1', done: false }); assert.equal(s.items.length, 1);
  s.dispatch({ type: 'done', id: 'i1', done: true }); s.undo(); assert.equal(s.items.length, 1);
  s.dispatch(add('沒有日期', { repeat: { type: 'daily' } })); assert.equal(s.items[1].due, '2026-12-29');
});

test('an unticked repeat reminds again on its next day, once for all missed days', () => {
  const s = createStore({ now, newId: ids() }), at = clock;
  s.dispatch(add('吃藥', { repeat: { type: 'daily' }, remindAt: '2026-12-29T14:00' }));
  assert.equal(s.takeDue().length, 1); assert.equal(s.takeDue().length, 0);
  clock = new Date(2026, 11, 30, 13); assert.equal(s.takeDue().length, 0);
  clock = new Date(2027, 0, 2, 15); assert.deepEqual(s.takeDue().map(i => i.remindAt), ['2027-01-02T14:00']); assert.equal(s.takeDue().length, 0);
  clock = at;
});

test('review and putting off', async () => {
  const f = createTodoFeature({ now, newId: ids() }), s = f.store;
  s.dispatch([add('A', { due: '2026-12-29T16:00', remindAt: '2026-12-29T15:30' }), add('B', { due: '2026-12-31' }), add('C')]);
  s.dispatch({ type: 'done', id: 'i3', done: true });
  assert.match(f.quick('今天做了什麼', now()).text, /完成 1 件：\n・C\n還沒做完 1 件：\n・A/);
  s.dispatch({ type: 'postpone', ids: ['i1'] }); assert.deepEqual([s.items[0].due, s.items[0].remindAt], ['2026-12-30T16:00', '2026-12-30T15:30']);
  const r = f.run([{ tool: 'todo.add', title: '週報', project: '工作', repeat: '每週一', due: '早上九點', remind: '到時' }, { tool: 'todo.add', title: '站立會議', project: '工作', repeat: '每天早上九點' }, { tool: 'todo.add', title: '盤點', project: '工作', repeat: '每兩週' }], new Map(), now());
  assert.deepEqual(s.items.slice(3).map(i => [i.due, i.remindAt]), [['2027-01-04T09:00', '2027-01-04T09:00'], ['2026-12-30T09:00', null], [null, null]]);
  assert.match(r.text, /每兩週.*還不會/);
});
