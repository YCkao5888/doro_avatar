import test from 'node:test';
import assert from 'node:assert';
import { createFocus } from '../model.js';
import { createFocusFeature } from '../feature.js';

test('runs, ends once, counts the day, survives a restart', () => {
  let t = new Date(2026, 11, 29, 14).getTime(), saved;
  const now = () => new Date(t), s = createFocus({ now, save: d => { saved = JSON.parse(JSON.stringify(d)); } });
  s.start(25, '寫報告'); t += 24 * 60000; assert.equal(s.tick(), null); assert.equal(s.left(), 60000);
  const again = createFocus({ now, data: saved }); t += 60000;
  assert.deepEqual([again.tick().what, again.tick(), again.run], ['寫報告', null, null]);
  again.start(5, '', 'break'); t += 300000; assert.equal(again.tick().kind, 'break');
  again.start(50, 'x'); t += 10 * 60000; assert.ok(again.stop()); assert.equal(again.stop(), false);
  assert.deepEqual(again.today(), { times: 2, minutes: 35 });
  again.start(25); t += 3600000; assert.equal(again.tick().late, true);
  for (const m of [0, 1.5, 999, '25']) assert.throws(() => again.start(m));
  assert.equal(createFocus({ data: { run: { kind: 'work', start: 'x' }, log: [null] } }).run, null);
});
test('commands', () => {
  const f = createFocusFeature();
  assert.match(f.run([{ tool: 'focus.start', minutes: 30, what: '報價' }]).text, /30 分鐘：報價/); assert.match(f.context().text, /正在專注，剩 30/);
  assert.match(f.run([{ tool: 'focus.start', minutes: 9999 }]).text, /240/); assert.match(f.run([{ tool: 'focus.stop' }]).text, /停下來/);
});
