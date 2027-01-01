// Renderer side of the desktop pet. Works in a normal browser too (without
// window.petHost), which is handy for debugging: open /apps/desktop-pet/pet.html.

import { AvatarView } from '../../packages/ui/view.js';
import { PetBrain, StrokeSensor } from '../../packages/core/behavior.js';
import { SLOTS, SLOT_LABELS } from '../../packages/core/character.js';
import { bodyLayout, gillFingers } from '../../packages/core/body-shape.js';
import { U } from '../../packages/core/face.js';
import { sceneOf } from '../../packages/core/scene.js';

const host = window.petHost || {
  settings: async () => ({ mode: new URLSearchParams(location.search).get('mode') || '2d', size: 1 }),
  saveSnapshot() {}, setBody() {}, setAsleep() {}, setIgnoreMouse() {}, walkBy() {}, dragStart() {}, dragEnd() {},
  setMenuModel() {}, openCard() {}, hover() {}, stopPlay() {}, showMenu() {}, onCommand() {},
};

const settings = await host.settings();
const box = document.getElementById('pet'), hit = document.getElementById('hit');
const { stage = { width: 1, height: 1 }, margin = { side: 0, top: 0 }, below = 0 } = settings;
let size = settings.size || 1;
/** The stage stands in the middle of the window, `below` above its bottom; the room around it is for speech bubbles. */
function placeStage() {
  const w = Math.round(stage.width * size);
  box.style.cssText = stage.width > 1 ? `inset:auto auto ${below}px calc(50% - ${w / 2}px);width:${w}px;height:${Math.round(stage.height * size)}px` : '';
}
placeStage();
const view = await AvatarView.create(box, {
  mode: settings.mode, snapshot: settings.snapshot, maxFps: 60, pixelRatioCap: 1.5,
  bleed: { top: margin.top / stage.height, side: margin.side / stage.width },
  shadowColor: '#05070A', // the desktop behind it may be dark
});
const av = view.avatar;
const C = av.character;

// ---------- walking ----------
let walkDir = 0, walkSpeed = 0, last = 0, carry = 0, raf = 0;
let ride = null; // on a vehicle: { speed, from: when it sets off, px: page px per unit, reach: share of the stage }
const brain = new PetBrain(av, {
  canWalk: settings.walk !== false, hobbies: settings.hobbies !== false,
  onWalkStart: (dir, speed, riding) => { ride = riding ? ride || { speed, from: performance.now() + 300 } : null; walkDir = dir; walkSpeed = speed * 45; carry = 0; last = performance.now(); raf ||= requestAnimationFrame(tick); },
  onWalkEnd: () => { walkDir = 0; ride = null; },
});
function tick(now) {
  raf = 0;
  if (!walkDir) return; // nothing to do until the next walk
  const dt = Math.max(0, Math.min(0.05, (now - last) / 1000)); last = now;
  if (ride && !ride.px) {
    const span = now > ride.from && view.renderer?.rideSpan?.();
    if (!span) { raf = requestAnimationFrame(tick); return; } // it gets on first
    const half = span.half / box.getBoundingClientRect().width; ride.px = span.unit; ride.reach = { left: 0.5 - half, right: 0.5 + half };
  }
  carry += walkDir * (ride ? ride.speed * ride.px : walkSpeed * size) * dt;
  const step = Math.trunc(carry);
  if (step) { host.walkBy(step, ride?.reach); carry -= step; }
  raf = requestAnimationFrame(tick);
}
brain.start();

// ---------- mouse: click-through except on the drawn character ----------
function onCharacter(x, y) {
  if (view.mode !== '3d') return document.elementsFromPoint(x, y).some(el => el.closest('.avatar-2d') && !el.closest('svg.avatar-2d > [data-part="shadow"], [data-part="effect"]') && el.localName !== 'svg');
  const canvas = box.querySelector('canvas'), gl = view.renderer?.renderer.getContext();
  if (!canvas || !gl) return false;
  const r = canvas.getBoundingClientRect(), k = canvas.width / r.width, px = new Uint8Array(4);
  gl.readPixels((x - r.x) * k, canvas.height - 1 - (y - r.y) * k, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
  return px[3] > 200; // the ground shadow is fainter
}
let over = false, down = null;
let restTimer, rested = false, stroked = -Infinity; // stroked: when, last
const strokes = new StrokeSensor(); // slipping off the edge for a moment while stroking is not a new visit, see setOver
/** Moving back and forth on the head strokes it; holding still makes it say what is up, once per visit. */
function touch(x, y) {
  clearTimeout(restTimer);
  const st = box.getBoundingClientRect(), v = (y - st.y) / st.height;
  if (v < body.top + (body.bottom - body.top) * 0.55 && strokes.feed(x)) { rested = true; stroked = performance.now(); brain.stroke(); }
  if (!rested) restTimer = setTimeout(() => { if (over && !down && !brain.mouthful && !brain.travelling) { rested = true; host.hover(); } }, 700);
}
const setOver = v => { if (v !== over && !down) { over = v; clearTimeout(restTimer); rested = performance.now() - stroked < 1500; hit.style.cursor = v ? 'grab' : ''; host.setIgnoreMouse(!v); } };
addEventListener('mousemove', e => { if (!down) { setOver(onCharacter(e.clientX, e.clientY)); if (over) touch(e.clientX, e.clientY); } }); // the browser sends at most one per frame
document.documentElement.addEventListener('mouseleave', () => setOver(false));

hit.addEventListener('pointerdown', e => {
  if (e.button !== 0 || !over) return;
  down = { x: e.screenX, y: e.screenY, dragging: false };
  hit.setPointerCapture(e.pointerId); // keep receiving the release even if the window lags behind the cursor
});
hit.addEventListener('pointermove', e => {
  if (!down || down.dragging) return;
  if (Math.hypot(e.screenX - down.x, e.screenY - down.y) > 5) {
    down.dragging = true; hit.style.cursor = 'grabbing'; brain.dragStart(); host.dragStart();
  }
});
function release(e) {
  if (!down) return;
  const { dragging } = down;
  down = null; hit.style.cursor = over ? 'grab' : '';
  if (dragging) { host.dragEnd(); brain.dragEnd(); } else if (e.type === 'pointerup') {
    if (brain.following) { host.stopPlay(); av.setExpression('happy', { duration: 2000 }); av.say('好，我待在這裡'); return; }
    brain.poke(); host.openCard();
  }
}
for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) hit.addEventListener(type, release);
hit.addEventListener('contextmenu', e => { e.preventDefault(); if (over) host.showMenu(); });

// ---------- where the body is, for screen edges ----------
/** Screen edges are checked against the body: gills, head and feet at rest, without hats or held items. */
let body = { left: 0.07, right: 0.93, top: 0.29, bottom: 0.96 }; // share of the stage
function measureBody() {
  if (!view.renderer?.loop?.frames) return measureSoon(); // nothing drawn yet
  const L = bodyLayout(av.body), s = av.body.scale, R = view.renderer;
  const half = (av.features.gills ? Math.max(L.headHalf, L.gill[0] + Math.max(...gillFingers(av.body).map(f => f[1]))) : L.headHalf) * s, top = L.top * s;
  const st = box.getBoundingClientRect();
  let at; // units (x right, y up from the floor) -> page
  if (view.mode === '3d') {
    const c = box.querySelector('canvas')?.getBoundingClientRect();
    if (!c || !R.camera) return;
    const V = R.camera.matrixWorldInverse.elements, P = R.camera.projectionMatrix.elements;
    const mul = (m, v) => [0, 1, 2, 3].map(i => m[i] * v[0] + m[i + 4] * v[1] + m[i + 8] * v[2] + m[i + 12] * v[3]);
    at = (x, y) => { const p = mul(P, mul(V, [x, y, y ? 0 : L.foot.z + L.foot.size[2], 1])); return [c.x + (p[0] / p[3] + 1) / 2 * c.width, c.y + (1 - p[1] / p[3]) / 2 * c.height]; };
  } else {
    const m = box.querySelector('svg.avatar-2d')?.getScreenCTM();
    if (!m) return;
    at = (x, y) => [m.e + x * U * m.a, m.f - y * U * m.d];
  }
  const [l, t] = at(-half, top), [r, b] = at(half, 0), lim = v => Math.max(0, Math.min(1, v));
  body = { left: lim((l - st.x) / st.width), right: lim((r - st.x) / st.width), top: lim((t - st.y) / st.height), bottom: lim((b - st.y) / st.height) };
  host.setBody(body);
  followHead(); // the 3D loop starts later than the page
}
/** A number on the edge of the head, given by the shell. It follows the head: sitting and sleeping are lower, a vehicle is higher. */
const badge = document.getElementById('badge'); badge.style.visibility = 'hidden'; // until its place is known
function placeBadge() {
  const at = !badge.hidden && view.renderer?.headEdge?.(); if (!at) return;
  badge.style.left = at[0].toFixed(1) + 'px'; badge.style.top = at[1].toFixed(1) + 'px'; badge.style.visibility = '';
}
const followHead = () => { if (view.renderer?.loop) view.renderer.loop.after = placeBadge; placeBadge(); };
followHead();
let bodyTimer;
const measureSoon = () => { clearTimeout(bodyTimer); bodyTimer = setTimeout(measureBody, 1500); }; // the 3D camera eases to its new place first

/** px by which a desk or a vehicle lifts the head, or a roof goes above it. */
function raised(st) {
  const S = sceneOf(C, av.action, av.body); if (!S) return 0;
  const { top } = bodyLayout(av.body), up = S.def.roof ? Math.max(S.lift, S.def.box[2] * S.size / U - top) : S.lift;
  return up / top * (body.bottom - body.top) * st.height;
}

// ---------- speech bubble: stay on the screen when the pet is near an edge ----------
function placeSpeech() {
  const el = view.speech, st = box.getBoundingClientRect(), pad = 6;
  // over the head, which a held item may push aside; higher above a hat
  const dx = ((body.left + body.right) / 2 - 0.5) * st.width, dy = (body.top - 0.07 - (av.equipment.head ? 0.12 : 0) - 0.22) * st.height - raised(st);
  const half = el.offsetWidth / 2 + pad, center = screenX + st.x + st.width / 2, top = st.y + st.height * 0.22 + dy - el.offsetHeight;
  el.style.marginLeft = Math.max(screen.availLeft + half, Math.min(screen.availLeft + screen.availWidth - half, center + dx)) - center + 'px';
  // no room above on this screen: under the feet; if there is no room at all, over the face rather than cut off
  const under = below > el.offsetHeight + 12 && screenY + top < screen.availTop + pad;
  el.classList.toggle('below', under);
  el.style.marginTop = (under ? (body.bottom - 0.22) * st.height + 14 : Math.max(0, screen.availTop + pad - screenY - top, 2 - top) + dy) + 'px';
}
av.addEventListener('speech', placeSpeech);
av.addEventListener('action', placeSpeech); // it may sit higher now

// ---------- looking at the mouse: main.js polls it, except while asleep ----------
let asleep = false;
av.addEventListener('action', e => {
  const now = e.detail.id === 'sleep';
  if (now !== asleep) { asleep = now; host.setAsleep(now); }
});
host.setAsleep(false); // also after a reload

// ---------- tray / context menu ----------
const themeColors = id => ({ ...C.palette, ...C.themes[id].palette });
const currentTheme = () => Object.keys(C.themes).find(id => Object.entries(themeColors(id))
  .every(([k, v]) => String(av.palette[k]).toLowerCase() === v.toLowerCase())) ?? null;

let sent = '';
function sendMenuModel() {
  if (brain.mouthful) return; // food in the mouth is not something it wears
  const model = {
    expressions: Object.entries(C.expressions).map(([id, e]) => [id, e.name || id]),
    actions: Object.entries(C.actions).map(([id, a]) => [id, a.name || id]),
    themes: Object.entries(C.themes).map(([id, t]) => [id, t.name || id]),
    slots: SLOTS.map(slot => ({
      slot, label: SLOT_LABELS[slot] || slot,
      items: Object.entries(C.equipment).filter(([, it]) => it.slots.includes(slot) && !it.food && !it.toy).map(([id, it]) => [id, it.name || id]),
    })).filter(s => s.items.length),
    foods: Object.entries(C.equipment).filter(([, it]) => it.food).map(([id, it]) => [id, it.name || id]),
    toys: Object.entries(C.equipment).filter(([, it]) => it.toy).map(([id, it]) => [id, it.name || id]),
    state: { equipment: av.equipment, expression: av.expression, theme: currentTheme(), mode: view.mode },
  };
  const key = JSON.stringify(model);
  if (key !== sent) { sent = key; host.setMenuModel(model); }
}
const settle = () => { sendMenuModel(); if (!brain.mouthful) keep(); };
let saved = JSON.stringify(av.snapshot());
function keep() {
  const snap = av.snapshot(), key = JSON.stringify(snap);
  if (key !== saved) { saved = key; host.saveSnapshot(snap); } // temporary faces do not change the snapshot
}
av.addEventListener('change', e => {
  if (!['equipment', 'body', 'expression'].includes(e.detail.type)) return;
  sendMenuModel();
  if (brain.mouthful) return;
  if (e.detail.type !== 'expression') measureSoon();
  keep();
});
sendMenuModel();
measureSoon();

// How the pet shows the moods it is told about. It does not know what they are about.
const MOODS = {
  think: { expression: 'confused', ms: 60000, own: 'type', after: 1000 }, // answered at once: no desk for a blink
  noted: { expression: 'happy', own: 'write', ownMs: 4500, action: 'nod' }, // the action when it cannot sit down for it
  calm: {},
  happy: { expression: 'happy', action: 'nod' },
  cheer: { expression: 'starry', action: 'cheer' },
  confused: { expression: 'confused' },
  tell: { ms: 7000 },
  remind: { expression: 'surprised', action: 'wave', ms: 8000 },
};
let moodTimer;
function showMood({ mood, say }) {
  const m = MOODS[mood];
  if (!m) return;
  clearTimeout(moodTimer);
  const busy = m.own && (m.after ? (moodTimer = setTimeout(() => brain.occupy(m.own, m.ms), m.after)) : brain.occupy(m.own, m.ownMs));
  av.setExpression(m.expression ?? av.expression, m.expression ? { duration: m.ms ?? 3000 } : undefined);
  if (m.action && !busy) av.play(m.action);
  if (say) av.say(say, Math.max(m.ms ?? 0, 6000));
}

host.onCommand(async cmd => {
  if (cmd.type === 'edge') { if (cmd.dir === walkDir) brain.bounce(); return; } // ignore edges reported before we already turned
  if (cmd.type === 'look') { if (cmd.at) view.lookAt(...cmd.at); else view.lookAt(null); return; }
  if (cmd.type === 'size') { size = cmd.size; placeStage(); return; }
  if (cmd.type === 'visible') { view.setPaused(!cmd.on); if (cmd.on) brain.start(); else brain.stop(); return; } // nothing runs while hidden
  if (cmd.type === 'badge') { badge.hidden = !cmd.text; badge.textContent = cmd.text; badge.classList.toggle('calm', !!cmd.calm); placeBadge(); return; }
  if (cmd.type === 'follow') {
    brain.following = cmd.on; brain.wake();
    if (cmd.on) av.say('要去哪裡？我跟著你'); else if (av.action === 'sit' && !brain.quiet) av.play('idle');
    return;
  }
  if (cmd.type === 'go') return brain.go(cmd.dir);
  if (cmd.type === 'arrive') return brain.arrive();
  if (cmd.type === 'quiet') {
    if (cmd.on === brain.quiet) return;
    brain.wake(); brain.quiet = cmd.on;
    if (cmd.on) { brain._endWalk(); av.play('sit'); } else av.play('idle');
    return;
  }
  brain.wake();
  switch (cmd.type) {
    case 'mood': showMood(cmd); break;
    case 'spot': av.setExpression('starry', { duration: 2500 }); av.say(`是${C.equipment[cmd.id].name}！`); break;
    case 'thrown': av.setExpression('starry', { duration: 2000 }); break;
    case 'take': brain.take(cmd.id); break;
    case 'give': case 'let-go': brain.letGo(cmd.type === 'give'); settle(); break;
    case 'eat': brain.eat(cmd.id).then(settle); break; // whatever else was changed meanwhile
    case 'expression': av.setExpression(cmd.id); break;
    case 'action': brain._endWalk(); av.play(cmd.id); break; // or the end of the walk would end it
    case 'equip': av.equip(cmd.slot, cmd.id); break;
    case 'theme': if (C.themes[cmd.id]) av.setPalette(themeColors(cmd.id)); break;
    case 'mode': await view.setMode(cmd.mode); followHead(); sendMenuModel(); measureSoon(); break;
    case 'walk': brain.canWalk = cmd.enabled; break;
    case 'hobbies': brain.hobbies = cmd.enabled; break;
    case 'snapshot': av.applySnapshot(cmd.snapshot); break;
    case 'talk': {
      const lines = C.behavior.lines || [];
      if (lines.length) av.say(lines[Math.floor(Math.random() * lines.length)]);
      break;
    }
  }
});

setTimeout(() => av.say(C.profile.intro ? '嘟嚕～我在這裡喔！' : 'Hi!'), 800);
