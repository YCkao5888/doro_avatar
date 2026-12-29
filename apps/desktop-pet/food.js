// Food or a toy in its own small window: hangs on the mouse. A click puts food down; a toy flies off when the
// button is released. The right button puts either away.

import { loadCharacter, applyTemplate, itemVars } from '../../packages/core/character.js';
import { DEFAULT_CHARACTER } from '../../packages/ui/view.js';

const character = await loadCharacter(DEFAULT_CHARACTER);
const item = character.equipment[new URLSearchParams(location.search).get('id')];
if (item?.food || item?.toy) {
  document.body.insertAdjacentHTML('beforeend', `<svg viewBox="-32 -19 64 64">${applyTemplate(item.svg, itemVars(item, character.palette, {}, { escape: true }))}</svg>`);
}
const host = window.petHost;
if (item?.toy) {
  addEventListener('pointerdown', e => {
    if (e.button !== 0) return host?.ball('away');
    try { document.body.setPointerCapture(e.pointerId); } catch { /* the window lags behind a fast mouse anyway */ }
    host?.ball('down');
  });
  addEventListener('pointerup', e => { if (e.button === 0) host?.ball('up'); });
  addEventListener('pointercancel', () => host?.ball('up'));
  host?.onCommand(c => { if (c.type === 'turn') document.querySelector('svg').style.transform = `rotate(${c.deg}deg)`; }); // the ball is in the middle of the picture
} else addEventListener('pointerdown', e => host?.dropFood(e.button === 0));
addEventListener('contextmenu', e => e.preventDefault());
