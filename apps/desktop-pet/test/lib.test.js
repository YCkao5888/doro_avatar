const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
const path = require('path');
const { resolvePublic, startServer, clampToDisplays, cleanSnapshot, cleanSettings, cleanBody, isLoginItemOn, windowRect, MARGIN } = require('../lib.js');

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

test('the body stays on a display', () => {
  const A = { x: 0, y: 0, width: 1920, height: 1040 }, B = { x: 1920, y: -200, width: 1280, height: 984 };
  const body = { left: 0.1, right: 0.9, top: 0.4, bottom: 0.96 }; // of 220 x 250: 22..198, 100..240
  const at = (x, y, areas, size = 1) => clampToDisplays(x, y, size, body, areas);
  assert.deepStrictEqual(at(300, 200, [A]), [300, 200]);
  assert.deepStrictEqual(at(2500, 100, [A, B]), [2500, 100]);
  assert.deepStrictEqual(at(2500, 100, [A]), [1920 - 198, 100]); // display removed
  assert.deepStrictEqual(at(-9999, 9999, [A, B]), [-22, 1040 - 240]);
  assert.deepStrictEqual(at(500, -9999, [A]), [500, -100]); // the empty top may leave the screen
  assert.deepStrictEqual(at(-9999, 0, [A], 2), [-44, 0]);
  assert.deepStrictEqual(at(50, 50, [{ x: 0, y: 0, width: 100, height: 100 }]), [-22, -100]); // larger than the display
  assert.deepStrictEqual(windowRect(100, 100, 1), { x: 100 - MARGIN.side, y: 100 - MARGIN.top, width: 220 + 2 * MARGIN.side, height: 250 + MARGIN.top });
});

test('settings and snapshots are sanitized', () => {
  assert.deepStrictEqual(cleanSettings('junk'), { mode: '2d', size: 1, walk: true, gaze: true, passThrough: false, x: null, y: null, body: cleanBody(null), snapshot: null });
  assert.strictEqual(cleanSettings({ size: 99 }).size, 2.5);
  assert.strictEqual(cleanSnapshot({ hello: 1 }), null);
  const s = cleanSnapshot({ character: 'doro', body: { scale: 1, bad: 'x' }, palette: { primary: '#fff3de', eye: '"/><script>' }, features: { mud: false }, equipment: { head: null }, itemParams: {}, expression: 'happy' });
  assert.deepStrictEqual(s, { character: 'doro', expression: 'happy', body: { scale: 1 }, palette: { primary: '#fff3de' }, features: { mud: false }, equipment: { head: null }, itemParams: {} });
});

test('launch at login state', () => {
  const item = { name: 'DoroPet', path: 'C:\\a.exe', args: [], scope: 'user', enabled: true };
  assert.strictEqual(isLoginItemOn({ openAtLogin: false, launchItems: [item] }, 'DoroPet'), true); // what Windows reports for a named entry
  assert.strictEqual(isLoginItemOn({ openAtLogin: false, launchItems: [{ ...item, enabled: false }] }, 'DoroPet'), false);
  assert.strictEqual(isLoginItemOn({ openAtLogin: false, launchItems: [{ ...item, name: 'Other' }] }, 'DoroPet'), false);
  assert.strictEqual(isLoginItemOn({ openAtLogin: false, launchItems: [] }, 'DoroPet'), false);
  assert.strictEqual(isLoginItemOn({ openAtLogin: true }, null), true); // macOS
});
