// Renderer side of the desktop pet. Works in a normal browser too (without
// window.petHost), which is handy for debugging: open /apps/desktop-pet/pet.html.

import { AvatarView } from '../../packages/ui/view.js';
import { PetBrain } from '../../packages/core/behavior.js';
import { SLOTS } from '../../packages/core/character.js';

const host = window.petHost || {
  settings: async () => ({ mode: new URLSearchParams(location.search).get('mode') || '2d', size: 1 }),
  saveSnapshot() {}, setIgnoreMouse() {}, moveBy() {}, dragStart() {}, dragEnd() {},
  setMenuModel() {}, showMenu() {}, onCommand() {},
};

const settings = await host.settings();
const view = await AvatarView.create(document.getElementById('pet'), { mode: settings.mode, snapshot: settings.snapshot });
const av = view.avatar;
const C = av.character;

// ---------- walking ----------
let walkDir = 0, walkSpeed = 0, last = performance.now(), carry = 0;
const brain = new PetBrain(av, {
  canWalk: settings.walk !== false,
  onWalkStart: (dir, speed) => { walkDir = dir; walkSpeed = speed * 45 * (settings.size || 1); },
  onWalkEnd: () => { walkDir = 0; },
});
function tick(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (walkDir) {
    carry += walkDir * walkSpeed * dt;
    const step = Math.trunc(carry);
    if (step) { host.moveBy(step, 0); carry -= step; }
  }
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);
brain.start();

// ---------- mouse: click-through except over the pet ----------
const hit = document.getElementById('hit');
let over = false;
addEventListener('mousemove', e => {
  const isOver = e.target === hit;
  if (isOver !== over) { over = isOver; host.setIgnoreMouse(!isOver); }
});
let down = null;
hit.addEventListener('pointerdown', e => {
  if (e.button === 2) return;
  down = { x: e.screenX, y: e.screenY, dragging: false };
});
addEventListener('pointermove', e => {
  if (!down || down.dragging) return;
  if (Math.hypot(e.screenX - down.x, e.screenY - down.y) > 5) {
    down.dragging = true; brain.dragStart(); host.dragStart();
  }
});
addEventListener('pointerup', () => {
  if (!down) return;
  if (down.dragging) { host.dragEnd(); brain.dragEnd(); } else brain.poke();
  down = null;
});
hit.addEventListener('contextmenu', e => { e.preventDefault(); sendMenuModel(); host.showMenu(); });

// ---------- tray / context menu ----------
function sendMenuModel() {
  const equipment = {};
  for (const slot of SLOTS) equipment[slot] = Object.entries(C.equipment).filter(([, it]) => it.slots.includes(slot)).map(([id, it]) => [id, it.name]);
  host.setMenuModel({
    expressions: Object.entries(C.expressions).map(([id, e]) => [id, e.name || id]),
    actions: Object.entries(C.actions).map(([id, a]) => [id, a.name || id]),
    equipment, state: { equipment: av.equipment, mode: view.mode },
  });
}
sendMenuModel();
av.addEventListener('equipment', () => { sendMenuModel(); host.saveSnapshot(av.snapshot()); });
av.addEventListener('expression', () => host.saveSnapshot(av.snapshot()));

host.onCommand(cmd => {
  brain.wake();
  switch (cmd.type) {
    case 'expression': av.setExpression(cmd.id); break;
    case 'action': av.play(cmd.id); break;
    case 'equip': av.equip(cmd.slot, cmd.id); break;
    case 'mode': view.setMode(cmd.mode); break;
    case 'walk': brain.canWalk = cmd.enabled; break;
    case 'edge': brain.bounce(); break;
    case 'snapshot': av.applySnapshot(cmd.snapshot); break;
    case 'talk': {
      const lines = C.behavior.lines || [];
      if (lines.length) av.say(lines[Math.floor(Math.random() * lines.length)]);
      break;
    }
  }
});

setTimeout(() => av.say(C.profile.intro ? '嘟嚕～我在這裡喔！' : 'Hi!'), 800);
