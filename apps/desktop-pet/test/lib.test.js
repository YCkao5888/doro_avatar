const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const Module = require('module');
const { spawn } = require('child_process');
const { resolvePublic, startServer, clampToDisplays, walkStep, cleanSnapshot, cleanSettings, cleanBody, cleanOldUnpacks, isLoginItemOn, windowRect, bodyRect, besideGap, goalBeside, throwSpeed, rollBall, MARGIN, BUBBLE } = require('../lib.js');

const ROOT = path.resolve(__dirname, '..', '..', '..');

test('only abandoned portable folders are deleted', { skip: process.platform !== 'win32' }, async t => {
  const box = fs.mkdtempSync(path.join(os.tmpdir(), 'doro-test-')), tmp = path.join(box, 'tmp'), away = path.join(box, 'away');
  let child;
  t.after(async () => {
    if (child) { child.kill(); await new Promise(r => child.once('close', r)); }
    fs.rmSync(box, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });
  const unpack = (root, name, exe = 'Doro Pet.exe') => {
    const app = path.join(root, name, 'app');
    fs.mkdirSync(path.join(app, 'resources', 'web'), { recursive: true });
    fs.mkdirSync(path.join(root, name, '7z-out'));
    for (const f of [exe, 'resources/app.asar', 'resources/web/a.js', 'ffmpeg.dll']) fs.writeFileSync(path.join(app, f), 'x');
    return path.join(app, exe);
  };
  const own = unpack(tmp, 'nsOwn.tmp');
  unpack(tmp, 'nsOld.tmp'); unpack(tmp, 'nsHalf.old.tmp'); fs.rmSync(path.join(tmp, 'nsHalf.old.tmp', 'app', 'ffmpeg.dll'));
  unpack(tmp, 'nsOther.tmp', 'Other.exe'); // another program's
  fs.mkdirSync(path.join(tmp, 'nsInstaller.tmp')); fs.writeFileSync(path.join(tmp, 'nsInstaller.tmp', 'System.dll'), 'x');
  unpack(tmp, 'nsNoRes.tmp'); fs.rmSync(path.join(tmp, 'nsNoRes.tmp', 'app', 'resources'), { recursive: true });
  unpack(tmp, 'doro.tmp'); unpack(tmp, 'ns1.tmp.bak'); unpack(path.join(tmp, 'deeper'), 'nsDeep.tmp');
  fs.writeFileSync(path.join(tmp, 'nsFile.tmp'), 'x');
  unpack(away, 'nsLinked.tmp'); fs.symlinkSync(path.join(away, 'nsLinked.tmp'), path.join(tmp, 'nsLinked.tmp'), 'junction');
  unpack(away, 'nsInner.tmp'); fs.mkdirSync(path.join(tmp, 'nsInner.tmp')); fs.symlinkSync(path.join(away, 'nsInner.tmp', 'app'), path.join(tmp, 'nsInner.tmp', 'app'), 'junction');
  // a junction inside a leftover is removed, but not what it points to
  fs.mkdirSync(path.join(away, 'photos')); fs.writeFileSync(path.join(away, 'photos', 'a.txt'), 'x');
  fs.symlinkSync(path.join(away, 'photos'), path.join(tmp, 'nsOld.tmp', 'app', 'photos'), 'junction');
  // in use: a file held open, and the .exe itself running
  unpack(tmp, 'nsOpen.tmp'); const held = fs.openSync(path.join(tmp, 'nsOpen.tmp', 'app', 'ffmpeg.dll'), 'r');
  const runs = unpack(tmp, 'nsRuns.tmp'); fs.copyFileSync(process.execPath, runs);
  child = spawn(runs, ['-e', 'console.log(1);setInterval(()=>{},1e3)'], { cwd: box, stdio: ['ignore', 'pipe', 'ignore'] });
  await new Promise(r => child.stdout.once('data', r));
  const before = fs.readdirSync(tmp).sort(), walk = p => fs.readdirSync(p, { recursive: true }).sort(), awayBefore = walk(away), openBefore = walk(path.join(tmp, 'nsOpen.tmp'));

  assert.deepStrictEqual(await cleanOldUnpacks({ tmp, exec: own }), []); // all too new
  assert.deepStrictEqual(await cleanOldUnpacks({ tmp, exec: own, now: Date.now() + 9 * 60e3 }), []);
  assert.deepStrictEqual(fs.readdirSync(tmp).sort(), before);
  const later = Date.now() + 11 * 60e3;
  assert.deepStrictEqual((await cleanOldUnpacks({ tmp, exec: own, now: later })).sort(), ['nsHalf.old.tmp', 'nsOld.tmp']);
  assert.deepStrictEqual(fs.readdirSync(tmp).sort(), before.filter(n => !['nsHalf.old.tmp', 'nsOld.tmp'].includes(n)));
  assert.deepStrictEqual(walk(away), awayBefore);
  assert.deepStrictEqual(walk(path.join(tmp, 'nsOpen.tmp')), openBefore); // skipped as a whole
  fs.closeSync(held);
  assert.deepStrictEqual(await cleanOldUnpacks({ tmp, exec: own, now: later }), ['nsOpen.tmp']); // no longer in use
  assert.ok(fs.existsSync(own) && fs.existsSync(runs));
  assert.deepStrictEqual(await cleanOldUnpacks({ tmp: path.join(box, 'none'), exec: own }), []);
  assert.deepStrictEqual(await cleanOldUnpacks({ tmp, exec: path.join(box, 'x', 'app', 'Doro Pet.exe'), now: later }), []); // own folder unknown
  // stopped half way: what is left can still be recognised next time
  const stuck = unpack(tmp, 'nsStuck.tmp'), broken = { ...fs.promises, rm: async p => { if (p.endsWith('.dll')) throw new Error('EBUSY'); return fs.promises.rm(p, { recursive: true, force: true }); } };
  assert.deepStrictEqual(await cleanOldUnpacks({ tmp, exec: own, now: later, fs: broken }), []);
  assert.ok(!fs.existsSync(stuck));
  assert.deepStrictEqual(await cleanOldUnpacks({ tmp, exec: own, now: later }), ['nsStuck.old.tmp']);
});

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
  assert.deepStrictEqual(windowRect(100, 100, 2), { x: 100 - 2 * MARGIN.side, y: 100 - BUBBLE.top, width: 440 + 4 * MARGIN.side, height: 500 + BUBBLE.top + BUBBLE.below });
  for (const size of [0.5, 0.6, 1]) { // a small pet keeps the room for its speech bubble, and stands where it stood
    const r = windowRect(100, 100, size), w = Math.round(220 * size);
    assert.ok(r.width >= 420 && 100 - r.y >= BUBBLE.top);
    assert.strictEqual(r.x + r.width / 2, 100 + w / 2); assert.strictEqual(r.y + r.height, 100 + Math.round(250 * size) + BUBBLE.below);
  }
});

test('goes next to a point, never on top of it', () => {
  const A = { x: 0, y: 0, width: 1920, height: 1040 }, B = { x: 1920, y: 0, width: 1280, height: 984 }, body = { left: 0.1, right: 0.9, top: 0.4, bottom: 0.96 };
  const at = (x, y, p, gap = 40, areas = [A, B]) => { const pet = { x, y, size: 1, body }, g = goalBeside(pet, p, gap, areas), r = bodyRect({ ...pet, ...g }); return { r, gap: besideGap(r, p) }; };
  let g = at(1000, 500, { x: 500, y: 500 }); assert.ok(g.r.x > 500 && Math.abs(g.gap - 40) < 2); // stays on its side
  g = at(100, 500, { x: 500, y: 500 }); assert.ok(g.r.x < 500 && Math.abs(g.gap - 40) < 2);
  g = at(1000, 500, { x: 1900, y: 500 }); assert.ok(g.r.x + g.r.width <= 1862);
  g = at(1700, 500, { x: 5, y: 1035 }, 40, [A]); assert.ok(g.r.x >= 43 && g.r.y + g.r.height <= 1041);
  g = at(-10, 500, { x: 3, y: 500 }, 40, [A]); assert.ok(g.gap >= 38); // no room on its side: the other one
  g = at(1000, 500, { x: 1930, y: 500 }); assert.ok(g.r.x >= 1920 && g.gap >= 38); // on the other display with the point
});

test('a thrown ball bounces off the edges and comes to rest inside', () => {
  const A = { x: -1920, y: 0, width: 1920, height: 1032 };
  for (const [vx, vy] of [[2400, 0], [-1700, -1700], [0, 0], [30, 2400]]) {
    const b = { x: -900, y: 500, vx, vy, r: 12, turn: 0 }; let t = 0, hits = 0, was = Math.sign(vx);
    while (rollBall(b, 0.016, A)) {
      assert.ok(b.x >= -1908 && b.x <= -12 && b.y >= 12 && b.y <= 1020); if (b.vx && Math.sign(b.vx) !== was) { hits++; was = Math.sign(b.vx); }
      assert.ok((t += 0.016) < 12, '停不下來');
    }
    assert.strictEqual(b.y, 1020); if (Math.abs(vx) > 1000) assert.ok(hits >= 1);
  }
  const track = [0, 20, 40, 60, 80].map(t => ({ x: t, y: -t / 2, t }));
  assert.deepStrictEqual(throwSpeed(track), { vx: 1000, vy: -500 });
  assert.deepStrictEqual(throwSpeed([...track, { x: 80, y: -40, t: 500 }]), { vx: 0, vy: 0 }); // held still before letting go
  const s = throwSpeed([{ x: 0, y: 0, t: 0 }, { x: 900, y: 0, t: 50 }]); assert.ok(Math.hypot(s.vx, s.vy) <= 2401);
  assert.deepStrictEqual(throwSpeed([]), { vx: 0, vy: 0 });
});

test('every file of the main process can be parsed', () => { // a mistake there stops the pet at the start
  const dir = path.join(__dirname, '..');
  for (const f of fs.readdirSync(dir)) {
    const src = f.endsWith('.js') ? fs.readFileSync(path.join(dir, f), 'utf8') : '';
    if (src && !/^import /m.test(src)) new vm.Script(Module.wrap(src), { filename: f });
  }
});

test('settings and snapshots are sanitized', () => {
  assert.deepStrictEqual(cleanSettings('junk'), { mode: '2d', size: 1, walk: true, hobbies: true, gaze: true, passThrough: false, x: null, y: null, body: cleanBody(null), snapshot: null });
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

test('a vehicle stops with its front at the edge and is not pushed when it turns round', () => {
  const body = { left: 0.1, right: 0.9, top: 0.4, bottom: 0.96 }, A = [{ x: 0, y: 0, width: 1920, height: 1040 }], wide = { left: -0.2, right: 1.2 }, W = 220;
  const go = (x, dx, reach) => { const r = walkStep(x, 500, dx, 1, body, reach, A); return [r.x, r.edge]; };
  assert.deepStrictEqual(go(500, -5, wide), [495, false]);
  assert.deepStrictEqual(go(46, -5, wide), [44, true]); // 0.2 of the stage is in front
  assert.deepStrictEqual(go(10, -5, wide), [10, true]); // got on too near to the edge: no jump
  assert.deepStrictEqual(go(10, 5, wide), [15, false]);
  assert.deepStrictEqual(go(1920 - W * 1.2 - 2, 5, wide), [1920 - W * 1.2, true]);
  assert.deepStrictEqual(go(-20, -5), [-22, true]); // on foot
  assert.deepStrictEqual(go(-20, -5, { left: NaN, right: 1 }), [-22, true]);
});
