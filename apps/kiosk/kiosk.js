import { AvatarView } from '../../packages/ui/view.js';
import { runSteps } from '../../packages/core/script-runner.js';
import { loadSnapshot } from '../../packages/ui/storage.js';

const q = new URLSearchParams(location.search);
const script = await (await fetch(q.get('script') || 'script.json')).json();
document.getElementById('title').textContent = script.title || '';
document.getElementById('subtitle').textContent = script.subtitle || '';

const view = await AvatarView.create(document.getElementById('stage'), {
  character: q.get('character') || undefined, mode: q.get('mode') || '3d', bleed: { top: 0.35, side: 0.1, hold: false },
});
const av = view.avatar;
av.applySnapshot(loadSnapshot(av.character.id));
const baseEquip = { ...av.equipment };

let ctrl = null, idleTimer;
async function run(steps, { loop = false } = {}) {
  ctrl?.abort();
  const c = ctrl = new AbortController();
  do { await runSteps(av, steps, { signal: c.signal }); } while (loop && !c.signal.aborted);
  return !c.signal.aborted;
}
function resetLook() {
  for (const [slot, id] of Object.entries(baseEquip)) av.equip(slot, id);
  av.setExpression(av.character.defaults.expression);
}
function attract() {
  setActive(null);
  resetLook();
  run(script.attract || [], { loop: true });
}
function armIdle() {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(attract, script.idleTimeoutMs || 30000);
}

const nav = document.getElementById('topics');
const setActive = id => { for (const b of nav.children) b.classList.toggle('on', b.dataset.id === id); };
for (const t of script.topics || []) {
  const b = document.createElement('button');
  b.textContent = t.label; b.dataset.id = t.id;
  b.onclick = async () => {
    armIdle(); setActive(t.id); resetLook();
    if (await run(t.steps)) setActive(null);
  };
  nav.appendChild(b);
}

// tapping the character itself
document.getElementById('stage').addEventListener('pointerdown', () => {
  armIdle();
  av.setExpression('surprised', { duration: 1200 });
  av.play('jump');
});
// double-click bottom-right corner toggles 2D/3D (hidden staff control)
document.querySelector('.corner').addEventListener('dblclick', () => view.setMode(view.mode === '3d' ? '2d' : '3d'));

attract();
