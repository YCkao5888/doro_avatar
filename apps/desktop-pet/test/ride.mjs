// Starts the real pet and lets it ride by itself: the window moves as fast as the wheels turn, the vehicle turns round
// at the edge of the screen, and touching the pet ends it at once.
//   node test/ride.mjs [folder for screenshots]
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { connect, sleep, until } from './release/cdp.mjs';

const shots = process.argv[2], env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
let bad = 0;
const check = (what, ok, got) => { if (!ok) bad++; console.log(`${ok ? '通過' : '失敗'}  ${what}${ok ? '' : `：${JSON.stringify(got)}`}`); };

async function one(mode, rides) {
  const profile = mkdtempSync(path.join(tmpdir(), 'doro-ride-')), port = 9500 + Math.floor(Math.random() * 190);
  writeFileSync(path.join(profile, 'pet-settings.json'), JSON.stringify({ mode, size: 1, x: 160, y: 300 }));
  const child = spawn(createRequire(import.meta.url)('electron'), [path.resolve(import.meta.dirname, '..'), `--user-data-dir=${profile}`, `--remote-debugging-port=${port}`], { stdio: 'ignore', env });
  const gone = new Promise(r => child.on('exit', r));
  let page;
  try {
    const tab = await until('嘟嚕', async () => (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(t => t.type === 'page' && t.url.endsWith('pet.html')));
    page = await connect(tab.webSocketDebuggerUrl); const { ev, cdp } = page; await cdp('Runtime.enable');
    // the brain is not reachable from outside: take it at its next turn, and take its turns from here on
    await until('頁面', () => ev(`document.querySelector('svg.avatar-2d, canvas') !== null`));
    await ev(`(async () => { const { PetBrain } = await import('/packages/core/behavior.js'); const own = PetBrain.prototype._tick;
      PetBrain.prototype._tick = function () { window.brain = this; }; window.turn = () => own.call(brain); })()`);
    if (mode === '3d') await ev(`(async () => { const { ThreeRenderer } = await import('/packages/renderer-3d/three-renderer.js'), f = ThreeRenderer.prototype.frame; ThreeRenderer.prototype.frame = function (...a) { if (!this.host) window.three = this; return f.apply(this, a); }; })()`);
    await until('牠的下一步', () => ev('!!window.brain'), 15000);
    for (const [id, r] of rides) {
      await ev(`brain._endOwn(), brain.wake(), Object.assign(brain.cfg, { idleActions: [{ action: 'walk' }], rides: { chance: 1, forMs: [7000, 7000], actions: [{ action: '${id}' }] } }), 1`);
      // near the left edge of the last screen on that side, however many there are
      for (let x, was = null; x !== was;) { was = x; for (let i = 0; i < 10; i++) await ev('petHost.walkBy(-150)'); await sleep(150); x = await ev('screenX'); }
      await ev('petHost.walkBy(150)'); await sleep(100); await ev('brain.avatar.setFacing(1)');
      await ev(`window.log = []; window.rec = true; (function f() { if (!rec) return;
        const w = document.querySelector('[data-part=propBack] > g > [data-turn=roll]')?.parentNode, b = document.querySelector('[data-part=propBack]')?.getBoundingClientRect(), m = w?.getScreenCTM();
        const t = window.three, s = t && t._scene && t.rideSpan();
        log.push({ t: performance.now(), x: screenX, dir: brain.avatar.facing, a: w && +w.firstChild.getAttribute('transform').match(/-?[\\d.]+/)[0], k: m && Math.hypot(m.a, m.b), l: b && b.left, r: b && b.right, unit: s && s.unit, half: s && s.half });
        requestAnimationFrame(f); })(); 1`);
      await ev(`{ const r = Math.random; Math.random = () => 0.1; turn(); Math.random = r; } 1`); // to the left
      await sleep(900); if (shots) { mkdirSync(shots, { recursive: true }); writeFileSync(path.join(shots, `${mode}-${id}.png`), Buffer.from((await cdp('Page.captureScreenshot', { format: 'png' })).result.data, 'base64')); }
      await sleep(4300);
      const log = await ev('rec = false, log'), area = await ev('[screen.availLeft, screen.availLeft + screen.availWidth]'), left = log.findIndex(f => f.dir === -1), turned = log.findIndex((f, i) => i > left && f.dir === 1);
      check(`${mode} ${id} 碰到左邊會轉身`, left >= 0 && turned > 0 && log.at(-1).dir === 1, log.at(-1));
      const back = log.filter((f, i) => i > turned && f.t > log[turned].t + 400), first = back[0], last = back.at(-1), moved = last.x - first.x;
      check(`${mode} ${id} 往回走了一段`, moved > 80, moved);
      if (mode === '2d') {
        let deg = 0; for (let i = 1; i < back.length; i++) deg += (((back[i].a - back[i - 1].a) % 360 + 540) % 360 - 180) * Math.min(1, 50 / (back[i].t - back[i - 1].t)); // after a hitch the way counts 50 ms at most (pet.js), the wheel all of it
        const rolled = deg / 360 * 2 * Math.PI * r * last.k; check(`${mode} ${id} 輪子和地面一致`, Math.abs(rolled / moved - 1) < 0.15, { rolled, moved });
        const out = Math.min(...log.filter(f => f.dir === -1 && f.l != null).map(f => f.x + f.l)) - area[0]; check(`${mode} ${id} 車頭沒有超出螢幕`, out > -8, out);
      } else {
        const seen = await ev(`(() => { const t = three, n = t.prop.node, c = t.renderer.domElement.getBoundingClientRect(), at = z => { const v = n.localToWorld(n.position.clone().set(0, 0, z)).project(t.camera); return v.x * c.width / 2; }; return Math.abs(at(1) - at(-1)) / 2; })()`);
        check(`${mode} ${id} 輪子和地面一致`, Math.abs(seen / last.unit - 1) < 0.1, { seen, unit: last.unit });
      }
      await ev('brain.poke()'); await sleep(600);
      const after = await ev(`({ action: brain.avatar.action, own: !!brain.own, walking: !!brain.walking, prop: ${mode === '2d' ? `document.querySelector('[data-part=propBack]').childNodes.length` : '(three._scene ? 1 : 0)'} })`);
      check(`${mode} ${id} 點一下就收起來`, !after.own && !after.walking && !after.prop && after.action !== id, after);
      await ev(`brain.avatar.play('idle')`); await ev(`brain.hobbies = false, turn(), 1`); check(`${mode} ${id} 關掉「自己找事做」就用走的`, await ev('brain.avatar.action') === 'walk'); await ev('brain.hobbies = true, brain._endWalk(), 1');
    }
    check(`${mode} 沒有頁面錯誤`, !page.events.some(e => e.method === 'Runtime.exceptionThrown'), page.events.filter(e => e.method === 'Runtime.exceptionThrown').map(e => e.params.exceptionDetails.exception?.description));
  } finally {
    page?.cdp('Browser.close'); await Promise.race([gone, sleep(6000)]); if (child.exitCode === null) child.kill();
    try { rmSync(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 400 }); } catch { /* still in use */ }
  }
}
try { await one('2d', [['rideBike', 29], ['rideEbikeDuo', 28], ['rideQuad', 23]]); await one('3d', [['rideEbike', 28], ['rideEbikeDuo', 28]]); } catch (e) { console.error('失敗：', e); bad++; }
console.log(bad ? `失敗 ${bad} 項` : 'OK'); process.exit(bad ? 1 : 0);
