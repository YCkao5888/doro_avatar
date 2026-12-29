import test from 'node:test';
import assert from 'node:assert';
import { cleanBaseUrl, extractJSON, createClient } from '../openai-client.js';

test('addresses', () => {
  for (const u of ['http://h:5050', 'http://h:5050/', 'http://h:5050/v1/', ' http://h:5050/v1/chat/completions']) assert.equal(cleanBaseUrl(u), 'http://h:5050/v1');
  for (const u of ['', null, 'h:5050', 'file:///c:/x', 'http://a:b@h/v1']) assert.equal(cleanBaseUrl(u), null);
});
test('JSON in all kinds of wrapping', () => {
  for (const t of ['{"a":1}', '```json\n{"a":1}\n```', '<think>{hm}</think>\n{"a":1}', 'Sure: {"a":1} ok']) assert.deepEqual(extractJSON(t), { a: 1 });
  assert.throws(() => extractJSON('no'), { kind: 'output' }); assert.throws(() => extractJSON(null), { kind: 'output' });
});
const reply = (body, status = 200) => ({ ok: status < 300, status, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) });
test('falls back to a plain request, picks the first model, reports problems', async () => {
  const sent = [];
  const c = createClient({ baseUrl: 'http://h', apiKey: 'k', fetch: async (url, o) => {
    if (url.endsWith('/models')) return reply({ data: [{ id: 'm1' }] });
    const b = JSON.parse(o.body); sent.push(b); assert.equal(o.headers.Authorization, 'Bearer k');
    return b.response_format ? reply('bad', 400) : reply({ choices: [{ message: { content: '{"commands":[]}' } }] });
  } });
  assert.deepEqual(await c.json({ system: 's', user: 'u', schema: {} }), { commands: [] });
  assert.equal(sent.length, 2); assert.equal(sent[1].model, 'm1');
  const bad = r => createClient({ baseUrl: 'http://h', model: 'm', fetch: async () => { if (r instanceof Error) throw r; return r; } }).json({});
  await assert.rejects(bad(new Error('x')), { kind: 'network' }); await assert.rejects(bad(reply('x', 500)), { kind: 'http' }); await assert.rejects(bad(reply('<html>')), { kind: 'output' });
  await assert.rejects(createClient({}).json({}), { kind: 'config' });
});

const late = () => Promise.reject(Object.assign(new Error(), { name: 'TimeoutError' }));
const askWith = fetch => createClient({ baseUrl: 'http://192.0.2.9:5050', model: 'm', fetch }).json({ system: '', user: '', schema: {} });

test('a server that is not there and one that is slow are told apart', async () => {
  await assert.rejects(askWith(late), e => e.kind === 'network' && /沒有連到模型：連不上 192\.0\.2\.9:5050/.test(e.message));
  await assert.rejects(askWith(async () => { throw new TypeError('fetch failed'); }), e => e.kind === 'network');
  await assert.rejects(askWith(u => (u.endsWith('/models') ? Promise.resolve(new Response('{"data":[]}')) : late())), e => e.kind === 'slow' && /有連到模型/.test(e.message));
});

test('a busy server (503) is asked once more, but not forever', async () => {
  let n = 0;
  const busyOnce = createClient({ baseUrl: 'http://h', model: 'm', retryDelay: 0, fetch: async () => (++n === 1 ? reply('busy', 503) : reply({ choices: [{ message: { content: '{"commands":[]}' } }] })) });
  assert.deepEqual(await busyOnce.json({ system: '', user: '', schema: {} }), { commands: [] });
  assert.equal(n, 2);
  let m = 0;
  const busy = createClient({ baseUrl: 'http://h', model: 'm', retryDelay: 0, fetch: async () => { m++; return reply('busy', 503); } });
  await assert.rejects(busy.json({ system: '', user: '', schema: {} }), e => e.kind === 'http' && e.status === 503);
  assert.equal(m, 2);
});
