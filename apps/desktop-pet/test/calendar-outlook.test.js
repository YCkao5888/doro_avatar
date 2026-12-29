const test = require('node:test');
const assert = require('node:assert');
const { createOutlookSource } = require('../calendar-outlook.js');

test('reads once for several questions, keeps old data when Outlook closes, forgets when switched off', async () => {
  let calls = 0, answer = { events: [{ title: 'A' }] }, on = true;
  const s = createOutlookSource({ enabled: () => on, platform: 'win32', run: async () => { calls++; return answer; } });
  const [a, b] = await Promise.all([s.read(), s.read()]);
  assert.equal(calls, 1); assert.equal(a.events, b.events); await s.read(); assert.equal(calls, 1);
  answer = { error: 'closed' };
  await new Promise(r => setTimeout(r, 5));
  const old = await s.read({ maxAge: 0 }); assert.equal(old.events.length, 1); assert.match(old.error, /沒有開啟/);
  on = false; assert.match((await s.read()).error, /還沒連接/); assert.deepEqual(s.events, []);
  assert.match((await createOutlookSource({ enabled: () => true, platform: 'darwin' }).read()).error, /只能在 Windows/);
});
