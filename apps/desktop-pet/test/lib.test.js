const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
const path = require('path');
const { resolvePublic, startServer, clampToDisplays, cleanSnapshot, cleanSettings, OVERHANG } = require('../lib.js');

const ROOT = path.resolve(__dirname, '..', '..', '..');

test('only the pet files are served', () => {
  for (const ok of ['/packages/core/avatar.js', '/character/doro/character.json', '/apps/desktop-pet/pet.html', '/apps/desktop-pet/../desktop-pet/pet.js'])
    assert.ok(resolvePublic(ROOT, ok), ok);
  for (const bad of ['/', '/.git/config', '/README.md', '/apps/desktop-pet/main.js', '/packages/../.git/config', '/packages/%2e%2e/.git/config',
    '/packages/..%2f..%2fsecret', '/packages/..%5c..%5csecret', '/packages/C:/Windows/win.ini', '/packages/a.js%00', '/packages/a.js::$DATA', '/%E0%A4%A', '//server/share'])
    assert.strictEqual(resolvePublic(ROOT, bad), null, bad);
});

test('server: loopback only, checks Host, sends CSP', async () => {
  const port = await startServer(ROOT);
  const get = (p, headers = {}) => new Promise((res, rej) => http.get({ host: '127.0.0.1', port, path: p, headers, agent: false }, r => { r.resume(); res(r); }).on('error', rej));
  const page = await get('/apps/desktop-pet/pet.html');
  assert.strictEqual(page.statusCode, 200);
  assert.match(page.headers['content-security-policy'], /script-src 'self' 'sha256-/);
  assert.strictEqual((await get('/packages/../../x')).statusCode, 403);
  assert.strictEqual((await get('/packages/none.js')).statusCode, 404);
  assert.strictEqual((await get('/packages/core/avatar.js', { Host: 'evil.example' })).statusCode, 403);
  setImmediate(() => process.exit());
});

test('window stays on a display', () => {
  const A = { x: 0, y: 0, width: 1920, height: 1040 }, B = { x: 1920, y: -200, width: 1280, height: 984 };
  const o = 200 * OVERHANG;
  assert.deepStrictEqual(clampToDisplays(300, 200, 200, 250, [A]), [300, 200]);
  assert.deepStrictEqual(clampToDisplays(2500, 100, 200, 250, [A, B]), [2500, 100]);
  assert.deepStrictEqual(clampToDisplays(2500, 100, 200, 250, [A]), [1920 - 200 + o, 100]); // display removed
  assert.deepStrictEqual(clampToDisplays(-9999, 9999, 200, 250, [A, B]), [-o, 1040 - 250]);
  assert.deepStrictEqual(clampToDisplays(50, 50, 400, 500, [{ x: 0, y: 0, width: 300, height: 300 }]), [-32, 0]); // larger than the display
});

test('settings and snapshots are sanitized', () => {
  assert.deepStrictEqual(cleanSettings('junk'), { mode: '2d', size: 1, walk: true, passThrough: false, x: null, y: null, snapshot: null });
  assert.strictEqual(cleanSettings({ size: 99 }).size, 2.5);
  assert.strictEqual(cleanSnapshot({ hello: 1 }), null);
  const s = cleanSnapshot({ character: 'doro', body: { scale: 1, bad: 'x' }, palette: { primary: '#fff3de', eye: '"/><script>' }, features: { mud: false }, equipment: { head: null }, itemParams: {}, expression: 'happy' });
  assert.deepStrictEqual(s, { character: 'doro', expression: 'happy', body: { scale: 1 }, palette: { primary: '#fff3de' }, features: { mud: false }, equipment: { head: null }, itemParams: {} });
});
