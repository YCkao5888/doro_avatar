// Webview side of the VS Code pet: the shared web pet (apps/embed/pet-widget.js)
// sized to the view, controlled by messages from extension.js.
// "doro/" and "three" come from the import map written by the extension.

import { mountPet } from 'doro/apps/embed/pet-widget.js';

const vscode = acquireVsCodeApi();
let pet = null, mode = '2d', walk = true, snapshot = null, size = 0, mounting = false, first = true;

const idealSize = () => Math.round(Math.max(80, Math.min(260, innerWidth * 0.8, innerHeight / 1.3)));

async function mount() {
  if (mounting) return;
  mounting = true;
  try {
    pet?.destroy();
    size = idealSize();
    pet = await mountPet({ character: document.body.dataset.character, size, mode, walk });
    const av = pet.avatar;
    av.applySnapshot(snapshot);
    av.addEventListener('speech', keepBubbleInView);
    let saved = JSON.stringify(av.snapshot());
    av.addEventListener('change', e => {
      if (!['equipment', 'body', 'expression'].includes(e.detail.type)) return;
      const snap = av.snapshot(), key = JSON.stringify(snap);
      if (key === saved) return; // temporary faces do not change the snapshot
      saved = key;
      if (key !== JSON.stringify(snapshot)) { snapshot = snap; vscode.postMessage({ type: 'snapshot', snapshot }); }
    });
    vscode.postMessage({ type: 'mounted' });
    if (first) { first = false; setTimeout(() => pet?.say('嘟嚕～我在這裡喔！'), 600); }
  } catch (e) {
    console.error(e);
    const p = document.getElementById('error');
    p.textContent = `嘟嚕載入失敗：${e.message}`; p.hidden = false;
  } finally { mounting = false; }
}

/** Shift the speech bubble sideways when the pet stands near an edge. */
function keepBubbleInView() {
  const el = pet.view.speech, box = pet.view.container.getBoundingClientRect();
  const half = el.offsetWidth / 2 + 4, center = box.x + box.width / 2;
  el.style.marginLeft = Math.max(half, Math.min(innerWidth - half, center)) - center + 'px';
}

// follow the view's size, but do not rebuild for every pixel
let resizeTimer;
addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => { if (pet && Math.abs(idealSize() - size) > size * 0.12) mount(); }, 250);
});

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

addEventListener('message', ({ data }) => {
  if (data.type === 'init') { ({ mode, walk, snapshot } = data); mount(); return; }
  if (data.type === 'walk') { walk = data.enabled; if (pet) pet.brain.canWalk = walk; return; }
  if (!pet || mounting) return;
  if (data.type === 'snapshot') { snapshot = data.snapshot; pet.avatar.applySnapshot(snapshot); }
  else if (data.type === 'command') command(data);
  else if (data.type === 'react') react(data);
});
vscode.postMessage({ type: 'ready' });
