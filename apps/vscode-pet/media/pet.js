// Webview side of the VS Code pet: the shared web pet (apps/embed/pet-widget.js)
// sized to the view, controlled by messages from extension.js.
// "doro/" and "three" come from the import map written by the extension.

import { mountPet } from 'doro/apps/embed/pet-widget.js';

const vscode = acquireVsCodeApi();
let pet = null, mode = '2d', walk = true, snapshot = null, size = 0, mounting = false, first = true;
let waiting = []; // commands and reactions that arrive while the pet is being (re)built

const WIDE = 1.15; // height / width of the pet's box, set by pet-widget.js
// The box keeps room above the head for hats and jumps. In a short view that room is
// moved out of sight, so the character itself fills the height; a hat gets it back.
const sizeFor = (w, hidden) => Math.round(Math.max(80, Math.min(260, w * 0.8, innerHeight / (WIDE * (1 - hidden)))));
const idealSize = () => sizeFor(innerWidth, 0.2);

function fitBox() {
  const eq = pet.avatar.equipment, tall = eq.head || eq.handL || eq.handR;
  const s = tall ? Math.min(size, sizeFor(innerWidth, 0.04)) : size, el = pet.view.container;
  el.style.width = s + 'px'; el.style.height = Math.round(s * WIDE) + 'px';
}

/** The default floor shadow glows on dark backgrounds, so dark themes get a black one. VS Code updates the body's class. */
function matchTheme() {
  const c = document.body.classList, dark = c.contains('vscode-dark') || (c.contains('vscode-high-contrast') && !c.contains('vscode-high-contrast-light'));
  pet?.view.setShadowColor(dark ? '#05070A' : null);
}
new MutationObserver(matchTheme).observe(document.body, { attributes: true, attributeFilter: ['class'] });

async function mount() {
  if (mounting) return;
  mounting = true;
  try {
    pet?.destroy(); pet = null;
    size = idealSize();
    pet = await mountPet({ character: document.body.dataset.character, size, mode, walk });
    const av = pet.avatar;
    matchTheme();
    av.applySnapshot(snapshot);
    pet.brain.canWalk = walk;
    fitBox();
    av.addEventListener('speech', keepBubbleInView);
    let saved = JSON.stringify(av.snapshot());
    av.addEventListener('change', e => {
      if (!['equipment', 'body', 'expression'].includes(e.detail.type)) return;
      if (e.detail.type === 'equipment') fitBox();
      const snap = av.snapshot(), key = JSON.stringify(snap);
      if (key === saved) return; // temporary faces do not change the snapshot
      saved = key;
      if (key !== JSON.stringify(snapshot)) { snapshot = snap; vscode.postMessage({ type: 'snapshot', snapshot }); }
    });
    document.getElementById('error').hidden = true;
    vscode.postMessage({ type: 'mounted' });
    if (first) { first = false; setTimeout(() => pet?.say('嘟嚕～我在這裡喔！'), 600); }
  } catch (e) {
    console.error(e);
    const p = document.getElementById('error');
    p.textContent = `嘟嚕載入失敗：${e.message}`; p.hidden = false;
  } finally { mounting = false; }
  const todo = waiting; waiting = [];
  if (pet) for (const msg of todo) handle(msg);
  checkSize(); // the view may have changed again meanwhile
}

/** Shift the speech bubble sideways near an edge; in a short view put it beside the head. */
function keepBubbleInView() {
  const el = pet.view.speech, box = pet.view.container.getBoundingClientRect();
  const left = box.x + 0.1 * box.width, right = innerWidth - box.right + 0.1 * box.width, room = Math.max(left, right) - 14;
  const beside = box.y < box.height * 0.1 && room >= 80;
  el.classList.toggle('beside', beside);
  el.classList.toggle('to-left', beside && left > right);
  el.style.marginLeft = ''; el.style.maxWidth = beside ? room + 'px' : '';
  if (beside) return;
  const half = el.offsetWidth / 2 + 4, center = box.x + box.width / 2;
  el.style.marginLeft = Math.max(half, Math.min(innerWidth - half, center)) - center + 'px';
}

document.documentElement.addEventListener('mouseleave', () => pet?.view.lookAt(null)); // pet-widget.js follows the mouse inside the view

// follow the view's size, but do not rebuild for every pixel
let resizeTimer;
addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(checkSize, 250); });
function checkSize() {
  if (!pet || mounting) return;
  if (Math.abs(idealSize() - size) > size * 0.12) mount(); else fitBox();
}

function command({ command: type, slot, id }) {
  const av = pet.avatar, C = av.character;
  pet.brain.wake();
  switch (type) {
    case 'expression': av.setExpression(id); break;
    case 'action': av.play(id); break;
    case 'equip': av.equip(slot, id); break;
    case 'theme': if (C.themes[id]) av.setPalette({ ...C.palette, ...C.themes[id].palette }); break;
    case 'mode': mode = id; pet.setMode(id); break;
    case 'talk': { const l = C.behavior.lines || []; if (l.length) av.say(l[Math.floor(Math.random() * l.length)]); break; }
  }
}

function react({ kind, count }) {
  const av = pet.avatar;
  pet.brain.wake();
  if (kind === 'errors') { av.setExpression('confused', { duration: 4000 }); av.play('headache'); av.say(`嗯……有 ${count} 個錯誤？`); }
  else { av.setExpression('happy', { duration: 4000 }); av.play('happyBounce'); av.say('錯誤都清掉了！好耶～'); }
}

function handle(msg) { if (msg.type === 'command') command(msg); else react(msg); }

addEventListener('message', ({ data }) => {
  if (data.type === 'init') { ({ mode, walk, snapshot } = data); mount(); return; }
  if (data.type === 'walk') { walk = data.enabled; if (pet) pet.brain.canWalk = walk; return; }
  if (data.type === 'snapshot') { snapshot = data.snapshot; if (pet && !mounting) pet.avatar.applySnapshot(snapshot); } // mount() applies the latest one
  else if (data.type !== 'command' && data.type !== 'react') return;
  else if (pet && !mounting) handle(data);
  else waiting.push(data);
});
vscode.postMessage({ type: 'ready' });
