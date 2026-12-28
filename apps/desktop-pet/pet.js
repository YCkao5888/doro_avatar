// Renderer side of the desktop pet. Works in a normal browser too (without
// window.petHost), which is handy for debugging: open /apps/desktop-pet/pet.html.

import { AvatarView } from '../../packages/ui/view.js';
import { PetBrain } from '../../packages/core/behavior.js';
import { SLOTS, SLOT_LABELS } from '../../packages/core/character.js';

const host = window.petHost || {
  settings: async () => ({ mode: new URLSearchParams(location.search).get('mode') || '2d', size: 1 }),
  saveSnapshot() {}, setIgnoreMouse() {}, walkBy() {}, dragStart() {}, dragEnd() {},
  setMenuModel() {}, showMenu() {}, onCommand() {},
};

const settings = await host.settings();
const view = await AvatarView.create(document.getElementById('pet'), { mode: settings.mode, snapshot: settings.snapshot, maxFps: 60 });
const av = view.avatar;
const C = av.character;

// ---------- walking ----------
let size = settings.size || 1;
let walkDir = 0, walkSpeed = 0, last = 0, carry = 0, raf = 0;
const brain = new PetBrain(av, {
  canWalk: settings.walk !== false,
  onWalkStart: (dir, speed) => { walkDir = dir; walkSpeed = speed * 45; carry = 0; last = performance.now(); raf ||= requestAnimationFrame(tick); },
  onWalkEnd: () => { walkDir = 0; },
});
function tick(now) {
  raf = 0;
  if (!walkDir) return; // nothing to do until the next walk
  const dt = Math.max(0, Math.min(0.05, (now - last) / 1000)); last = now;
  carry += walkDir * walkSpeed * size * dt;
  const step = Math.trunc(carry);
  if (step) { host.walkBy(step); carry -= step; }
  raf = requestAnimationFrame(tick);
}
brain.start();

// ---------- mouse: click-through except over the pet ----------
const hit = document.getElementById('hit');
let over = false, down = null;
const setOver = v => { if (v !== over && !down) { over = v; host.setIgnoreMouse(!v); } };
addEventListener('mousemove', e => setOver(e.target === hit));
document.documentElement.addEventListener('mouseleave', () => setOver(false));

hit.addEventListener('pointerdown', e => {
  if (e.button !== 0) return;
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
  down = null; hit.style.cursor = '';
  if (dragging) { host.dragEnd(); brain.dragEnd(); } else if (e.type === 'pointerup') brain.poke();
}
for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) hit.addEventListener(type, release);
hit.addEventListener('contextmenu', e => { e.preventDefault(); host.showMenu(); });

// ---------- tray / context menu ----------
const themeColors = id => ({ ...C.palette, ...C.themes[id].palette });
const currentTheme = () => Object.keys(C.themes).find(id => Object.entries(themeColors(id))
  .every(([k, v]) => String(av.palette[k]).toLowerCase() === v.toLowerCase())) ?? null;

let sent = '';
function sendMenuModel() {
  const model = {
    expressions: Object.entries(C.expressions).map(([id, e]) => [id, e.name || id]),
    actions: Object.entries(C.actions).map(([id, a]) => [id, a.name || id]),
    themes: Object.entries(C.themes).map(([id, t]) => [id, t.name || id]),
    slots: SLOTS.map(slot => ({
      slot, label: SLOT_LABELS[slot] || slot,
      items: Object.entries(C.equipment).filter(([, it]) => it.slots.includes(slot)).map(([id, it]) => [id, it.name || id]),
    })).filter(s => s.items.length),
    state: { equipment: av.equipment, expression: av.expression, theme: currentTheme(), mode: view.mode },
  };
  const key = JSON.stringify(model);
  if (key !== sent) { sent = key; host.setMenuModel(model); }
}
let saved = JSON.stringify(av.snapshot());
av.addEventListener('change', e => {
  if (!['equipment', 'body', 'expression'].includes(e.detail.type)) return;
  sendMenuModel();
  const snap = av.snapshot(), key = JSON.stringify(snap);
  if (key !== saved) { saved = key; host.saveSnapshot(snap); } // temporary faces do not change the snapshot
});
sendMenuModel();

host.onCommand(async cmd => {
  if (cmd.type === 'edge') { if (cmd.dir === walkDir) brain.bounce(); return; } // ignore edges reported before we already turned
  if (cmd.type === 'size') { size = cmd.size; return; }
  brain.wake();
  switch (cmd.type) {
    case 'expression': av.setExpression(cmd.id); break;
    case 'action': av.play(cmd.id); break;
    case 'equip': av.equip(cmd.slot, cmd.id); break;
    case 'theme': if (C.themes[cmd.id]) av.setPalette(themeColors(cmd.id)); break;
    case 'mode': await view.setMode(cmd.mode); sendMenuModel(); break;
    case 'walk': brain.canWalk = cmd.enabled; break;
    case 'snapshot': av.applySnapshot(cmd.snapshot); break;
    case 'talk': {
      const lines = C.behavior.lines || [];
      if (lines.length) av.say(lines[Math.floor(Math.random() * lines.length)]);
      break;
    }
  }
});

setTimeout(() => av.say(C.profile.intro ? '嘟嚕～我在這裡喔！' : 'Hi!'), 800);
