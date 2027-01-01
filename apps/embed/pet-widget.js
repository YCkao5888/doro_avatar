// Floating web pet for any website / platform.
//
//   <script type="module" src="https://YOUR_HOST/apps/embed/pet-widget.js"
//           data-size="160" data-mode="2d" data-side="right"></script>
//
// Optional attributes: data-character (URL of character.json), data-walk="false", data-hobbies="false" (does not ride, type or write by itself),
// data-greeting="text". For data-mode="3d" the page also needs an import map for
// "three" (see apps/embed/demo.html); without it the pet falls back to 2D.
//
// JS API (after load): window.AvatarPet.say(text) / .play(action) / .express(id)
//   / .equip(slot, id) / .avatar (full Avatar object) / .destroy()

import { AvatarView } from '../../packages/ui/view.js';
import { PetBrain } from '../../packages/core/behavior.js';
import { loadSnapshot } from '../../packages/ui/storage.js';

export async function mountPet(opts = {}) {
  const size = +(opts.size || 160);
  const host = document.createElement('div');
  host.className = 'avatar-pet';
  host.style.cssText = `position:fixed;bottom:0;width:${size}px;height:${Math.round(size * 1.15)}px;z-index:2147483000;` +
    `cursor:grab;touch-action:none;user-select:none;-webkit-user-select:none`;
  let x = opts.side === 'left' ? 16 : window.innerWidth - size - 16;
  const place = () => { host.style.left = Math.round(x) + 'px'; };
  place();
  document.body.appendChild(host);

  const view = await AvatarView.create(host, {
    character: opts.character, mode: opts.mode || '2d', speechOptions: { top: '18%' }, maxFps: 60, followPointer: true, pixelRatioCap: 1.5, bleed: { top: 0.5, side: 0.2, hold: false }, // held items stay inside: the page edge is near
  });
  const av = view.avatar;
  av.applySnapshot(loadSnapshot(av.character.id));

  // walking: body radius on screen ~ size * 0.2px
  let walkDir = 0, walkSpeed = 0, last = performance.now(), raf, ride = null; // ride: on a vehicle, moves as fast as the wheels turn
  const brain = new PetBrain(av, {
    canWalk: opts.walk !== 'false' && opts.walk !== false, hobbies: opts.hobbies !== 'false' && opts.hobbies !== false,
    onWalkStart: (dir, speed, riding) => { walkDir = dir; walkSpeed = speed * size * 0.2; ride = riding ? ride || { speed, from: performance.now() + 300 } : null; },
    onWalkEnd: () => { walkDir = 0; ride = null; },
  });
  const tick = now => {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (ride && !ride.px && now > ride.from) ride.px = view.renderer?.rideSpan?.()?.unit;
    if (walkDir && (!ride || ride.px)) {
      x += walkDir * (ride ? ride.speed * ride.px : walkSpeed) * dt;
      const max = window.innerWidth - size;
      if (x < 0 || x > max) { x = Math.max(0, Math.min(max, x)); brain.bounce(); }
      place();
    }
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
  brain.start();

  // poke & drag
  let down = null;
  host.addEventListener('pointerdown', e => {
    down = { px: e.clientX, py: e.clientY, x, dragging: false };
    host.setPointerCapture(e.pointerId);
  });
  host.addEventListener('pointermove', e => {
    if (!down) return;
    const dx = e.clientX - down.px, dy = e.clientY - down.py;
    if (!down.dragging && Math.hypot(dx, dy) > 6) { down.dragging = true; brain.dragStart(); host.style.cursor = 'grabbing'; }
    if (down.dragging) {
      x = Math.max(0, Math.min(window.innerWidth - size, down.x + dx)); place();
      host.style.bottom = Math.max(0, -dy) + 'px';
    }
  });
  host.addEventListener('pointerup', () => {
    if (!down) return;
    if (down.dragging) { host.style.transition = 'bottom .35s cubic-bezier(.5,0,.8,.4)'; host.style.bottom = '0px'; setTimeout(() => host.style.transition = '', 400); brain.dragEnd(); }
    else brain.poke();
    host.style.cursor = 'grab';
    down = null;
  });
  const onResize = () => { x = Math.min(x, window.innerWidth - size); place(); };
  addEventListener('resize', onResize);

  const greeting = opts.greeting && setTimeout(() => av.say(opts.greeting), 600);

  const api = {
    avatar: av, view, brain,
    say: t => av.say(t),
    play: id => av.play(id),
    express: (id, ms) => av.setExpression(id, ms ? { duration: ms } : {}),
    equip: (slot, id, params) => av.equip(slot, id, params),
    setMode: m => view.setMode(m),
    destroy: () => { cancelAnimationFrame(raf); clearTimeout(greeting); removeEventListener('resize', onResize); brain.stop(); av.dispose(); view.dispose(); host.remove(); },
  };
  return api;
}

// auto-mount when included with <script src=".../pet-widget.js">
const tag = [...document.querySelectorAll('script[src]')].find(s => s.src.includes('pet-widget.js'));
if (tag && tag.dataset.auto !== 'false') {
  mountPet({ ...tag.dataset }).then(api => { window.AvatarPet = api; dispatchEvent(new CustomEvent('avatarpet:ready', { detail: api })); });
}
