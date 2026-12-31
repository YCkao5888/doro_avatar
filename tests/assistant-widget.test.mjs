// The website assistant as a package: complete, self-contained, reproducible, and free of anything about one website.
// How it behaves in a browser: tests/assistant-widget-browser.mjs.
import test from 'node:test';
import assert from 'node:assert';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { packageAssistant } from '../tools/package-assistant.mjs';
import { normalizeCharacter } from '../packages/core/character.js';
import { Avatar } from '../packages/core/avatar.js';
import { PetBrain } from '../packages/core/behavior.js';
import * as ball from '../packages/core/ball.js';
import { createRequire } from 'node:module';

const tmp = mkdtempSync(path.join(tmpdir(), 'doro-widget-'));
test.after(() => rmSync(tmp, { recursive: true, force: true }));
const pack = packageAssistant(path.join(tmp, 'a')), text = p => readFileSync(path.join(pack.dir, p), 'utf8');

test('importing has no side effects, and the contract is v1', async () => {
  const mod = await import(pathToFileURL(path.join(pack.dir, 'assistant-widget.js'))); // no document here: touching it would throw
  assert.deepEqual(Object.keys(mod).sort(), ['apiVersion', 'mountAssistant']);
  assert.equal(mod.apiVersion, 1); assert.equal(pack.api, 1);
});
test('everything it needs is inside, and nothing else', () => {
  for (const p of pack.files.filter(p => p.endsWith('.js'))) for (const [, from] of text(p).matchAll(/from '([^']+)'/g))
    assert.ok(existsSync(path.join(pack.dir, path.dirname(p), from)), `${p} → ${from}`);
  const packs = Object.values(JSON.parse(text('character/doro/character.json')).packs).flat();
  for (const f of packs) assert.ok(existsSync(path.join(pack.dir, 'character/doro', f)), f);
  for (const p of ['LICENSE', 'character/LICENSE-ASSETS', 'NOTICE.txt']) assert.ok(pack.files.includes(p), p);
  assert.deepEqual(pack.files.filter(p => /^(features|packages\/(assistant|vendor|renderer-3d))\/|storage\.js|pet-widget/.test(p)), []);
});
test('no outside addresses, storage or website business', () => {
  for (const p of pack.files.filter(p => /\.js$/.test(p))) {
    assert.doesNotMatch(text(p).replaceAll('http://www.w3.org/2000/svg', ''), /https?:\/\/|localStorage|sessionStorage|XMLHttpRequest|WebSocket|sendBeacon/, p);
    assert.doesNotMatch(text(p), /\bbikes?\b|rental|租車|自行車/i, p);
  }
});
test('checksums are right, and the same sources give the same bytes', () => {
  const sums = text('SHA256SUMS'), sha = b => createHash('sha256').update(b).digest('hex');
  for (const line of sums.trim().split('\n')) { const [want, p] = line.split('  '); assert.equal(sha(readFileSync(path.join(pack.dir, p))), want, p); }
  assert.equal(sums.trim().split('\n').length, pack.files.length);
  assert.doesNotMatch(sums, /\r/);
  assert.equal(packageAssistant(path.join(tmp, 'b')).digest, pack.digest);
});
test('packaging never clears a folder with other files', () => {
  const dir = path.join(tmp, 'mine'); mkdirSync(dir); writeFileSync(path.join(dir, 'keep.txt'), 'x');
  assert.throws(() => packageAssistant(dir)); assert.ok(existsSync(path.join(dir, 'keep.txt')));
});
test('a ball flies the same on a web page and on the desktop', () => {
  const lib = createRequire(import.meta.url)('../apps/desktop-pet/lib.js'), area = { x: 10, y: 20, width: 900, height: 600 };
  const track = [{ x: 0, y: 0, t: 0 }, { x: 40, y: 10, t: 900 }, { x: 120, y: -30, t: 960 }, { x: 200, y: -90, t: 1000 }];
  assert.deepEqual(ball.throwSpeed(track), lib.throwSpeed(track)); assert.deepEqual(ball.throwSpeed(track.slice(0, 1)), { vx: 0, vy: 0 });
  const make = () => ({ x: 200, y: 300, r: 12, turn: 0, ...ball.throwSpeed(track) }), a = make(), b = make();
  let n = 0; for (; n < 2000; n++) { const x = ball.rollBall(a, 0.016, area), y = lib.rollBall(b, 0.016, area); assert.deepEqual([x, a], [y, b]); if (!x) break; }
  assert.ok(n > 30 && n < 1500 && a.y === 608, `${n} ${a.y}`);
});
test('eating or carrying can be broken off at once, with nothing left in the mouth', async () => {
  const av = new Avatar(normalizeCharacter({}, { expressions: { bite: {}, chew: {}, happy: {} }, actions: { eat: { duration: 1, loop: true, keys: [{ t: 0 }] }, nod: { duration: 0.01, keys: [{ t: 0 }] } },
    equipment: { pie: { name: 'pie', slots: ['mouth'], food: {} }, cake: { name: 'cake', slots: ['mouth'], food: {} }, ball: { name: 'ball', slots: ['mouth'], toy: {} } } }));
  const brain = new PetBrain(av), first = brain.eat('pie', { biteMs: 60000 });
  assert.equal(av.equipment.mouth, 'pie'); brain.quit(); assert.equal(av.equipment.mouth, null); assert.equal(brain.mouthful, false);
  const second = brain.eat('cake', { biteMs: 4 }); assert.equal(await first, false); assert.equal(await second, true); assert.equal(av.equipment.mouth, null);
  brain.take('ball'); assert.equal(av.equipment.mouth, 'ball'); brain.quit(); assert.equal(av.equipment.mouth, null); brain.quit(); av.dispose();
});
test('a disposed avatar has no timer left', async () => {
  const av = new Avatar(normalizeCharacter({}, { actions: { hop: { duration: 0.02, keys: [{ t: 0 }] } }, expressions: { smile: { eyes: 'dot', mouth: 'smile' } } }));
  av.play('hop'); av.setExpression('smile', { duration: 20 }); av.dispose();
  let changes = 0; av.addEventListener('change', () => changes++);
  await new Promise(r => setTimeout(r, 60));
  assert.equal(changes, 0);
});
