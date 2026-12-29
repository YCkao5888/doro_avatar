// The food in its own small window: hangs on the mouse, a click puts it down, the right button throws it away.

import { loadCharacter, applyTemplate, itemVars } from '../../packages/core/character.js';
import { DEFAULT_CHARACTER } from '../../packages/ui/view.js';

const character = await loadCharacter(DEFAULT_CHARACTER);
const item = character.equipment[new URLSearchParams(location.search).get('id')];
if (item?.food) {
  document.body.insertAdjacentHTML('beforeend', `<svg viewBox="-32 -19 64 64">${applyTemplate(item.svg, itemVars(item, character.palette, {}, { escape: true }))}</svg>`);
}
addEventListener('pointerdown', e => window.petHost?.dropFood(e.button === 0));
addEventListener('contextmenu', e => e.preventDefault());
