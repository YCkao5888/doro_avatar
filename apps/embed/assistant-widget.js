// The character as the entrance to a website's own assistant (2D). The page places it, says what it
// shows and gets one call when it is activated; the character knows nothing about the page.
// Guide: docs/ASSISTANT-WIDGET.md. Standalone copy: node tools/package-assistant.mjs
//
//   const { apiVersion, mountAssistant } = await import('.../assistant-widget.js');
//   const pet = await mountAssistant({ container, onActivate: () => openMenu() });
//   pet.setState('thinking'); pet.say('想問問題，還是看示範？'); pet.destroy();
// With walk: true it can also show the way: await pet.goTo(element or Range); await pet.goTo(null) brings it back.
// With mark: true what it points at gets a frame. pet.play('pudding') lets the user feed it, pet.play('ball') throw a ball.
//
// Contract v1: keep these names and their meaning; new things are optional additions. Importing this file has no side effects.

import { AvatarView } from '../../packages/ui/view.js';
import { SLOT_LABELS, applyTemplate, itemVars } from '../../packages/core/character.js';
import { PetBrain } from '../../packages/core/behavior.js';
import { throwSpeed, rollBall } from '../../packages/core/ball.js';

export const apiVersion = 1;

// What each state looks like. once: moves a single time, the face stays until the next state.
const STATES = {
  idle: { action: 'idle' },
  thinking: { expression: 'confused', action: 'headache', loop: true },
  success: { expression: 'happy', action: 'happyBounce', once: true },
  error: { expression: 'sad', action: 'mope', loop: true },
  guiding: { expression: 'smug', action: 'present', loop: true }, // beside a target: POINT
};
const POINT = 'point';

// Everything lives in a shadow root: the page's CSS does not reach in, nothing is added to its <head>,
// and a strict style-src policy does not matter. Only the button takes clicks, exactly as large as the container.
const CSS = `
:host{all:initial!important;display:block!important;position:relative!important;width:100%!important;height:100%!important;transform:var(--move,none)!important}
.stage,button{position:absolute;inset:0}
.stage{pointer-events:none}
.stage.talks [data-part=effect]{visibility:hidden}
.mark{position:absolute;display:none;box-sizing:border-box;border:calc(3px * var(--size,1)) solid #d9480f;border-radius:calc(10px * var(--size,1));box-shadow:0 0 0 2px rgba(217,72,15,.35);pointer-events:none;animation:mark 1.2s ease-in-out infinite}
@keyframes mark{50%{box-shadow:0 0 0 7px rgba(217,72,15,.12)}}
button{width:100%;height:100%;margin:0;padding:0;border:0;border-radius:16px;background:none;cursor:pointer;
  touch-action:manipulation;-webkit-tap-highlight-color:transparent}
button:focus{outline:none}
button:focus-visible{outline:3px solid #1b5fd0;outline-offset:2px;box-shadow:0 0 0 2px #fff}
.say{position:absolute;left:0;top:0;z-index:1;box-sizing:border-box;width:max-content;pointer-events:none}
.say.show{max-width:min(17.34em,calc(100vw - 16px));padding:.5em .85em;border:.134em solid var(--line,#2b3a4a);border-radius:1em;background:var(--paper,#fff);color:var(--ink,#2b3a4a);
  font:600 calc(15px * var(--size,1))/1.45 "Noto Sans TC","Microsoft JhengHei",system-ui,sans-serif;text-align:center;white-space:pre-wrap;overflow-wrap:anywhere;
  box-shadow:0 .27em .93em rgba(0,0,0,.18);animation:pop .2s ease-out}
.say.show::after{content:"";position:absolute;left:var(--tail);bottom:-.4em;width:.533em;height:.533em;margin-left:-.334em;background:var(--paper,#fff);
  border:solid var(--line,#2b3a4a);border-width:0 .134em .134em 0;transform:rotate(45deg)}
.say.below.show::after{bottom:auto;top:-.4em;transform:rotate(225deg)}
[data-theme=dark]{--paper:#24303c;--ink:#f2f6f9;--line:#8da2b5}
.catch{position:absolute;display:none;z-index:2;cursor:grabbing;touch-action:none;user-select:none;-webkit-user-select:none}
.thing{position:absolute;display:none;z-index:3;pointer-events:none;touch-action:none;cursor:grab;filter:drop-shadow(0 2px 2px rgba(0,0,0,.25))}
.thing svg{display:block;width:100%;height:100%;overflow:visible}
@keyframes pop{from{opacity:0;transform:scale(.8)}}
@media (prefers-reduced-motion:reduce){.say.show,.mark{animation:none}}`;

// Lengths below are for a container of 132×144 px; what is drawn grows and shrinks with it, but not below SMALL: 12 px letters.
const WIDTH = 132, HEIGHT = 144, SMALL = 0.8;
const EDGE = 8, GAP = 8;       // px to the window's edge, and between bubble and head (or hat)
const BESIDE = 12;             // px between the character and what it points at
const TALK = 80;               // px a bubble of two lines needs above the head
const PATIENCE = 1000;         // ms a target may be out of sight (the page is scrolling) before it is given up
const RUN = 400;               // px: it runs when it has further to go than this
const FRAME = 5;               // px from the target to the outside of its frame
const DRAG = 5;                // px the pointer may move between press and release and still click
const { mouth: _, ...PARTS } = SLOT_LABELS; // what may be dressed; the mouth is for food and toys
const CARRY_MS = 30000, BALL_MS = 15000; // food, or a ball on its way, is put away after this; a ball that was brought back lies ready this long
const LEAP = 200;              // px: a target that moves less is followed at once, further away it walks again

/**
 * @param {object} opts
 * @param {HTMLElement} opts.container  empty element of the page's own, with a width and a height; the page decides size, place and layer,
 *   and may move it, or put it into another parent of the same document, at any time
 * @param {() => void} opts.onActivate  called once per click, tap, Enter or Space; not after a drag
 * @param {boolean} [opts.walk=false]  may leave the container to stand beside an element, only when goTo() asks for it
 * @param {boolean} [opts.mark=false]  draw a frame around what goTo() has reached; it takes no clicks and leaves the page's elements alone
 * @param {'light'|'dark'} [opts.theme='light']  colors of the bubble and of the shadow on the floor
 * @returns {Promise<{setState(state:string):void, say(text:string):void, setWalk(on:boolean):void, goTo(target:Element|Range|null):Promise<boolean>,
 *   setEquip(part:string, id:string|null):boolean, setPalette(id:string|null):boolean, options():object,
 *   play(id:string|null, how?:{direct?:boolean}):Promise<boolean>, setTheme(theme:string):void, destroy():void}>}  resolves when the character is drawn;
 *   rejects, with nothing left behind, when it cannot be
 */
export async function mountAssistant({ container, onActivate, walk = false, mark = false, theme = 'light' } = {}) {
  if (!(container instanceof Element)) throw new TypeError('mountAssistant: container must be an element');
  if (typeof onActivate !== 'function') throw new TypeError('mountAssistant: onActivate must be a function');

  const host = document.createElement('div'), root = host.attachShadow({ mode: 'open', delegatesFocus: true });
  const add = (tag, props) => root.appendChild(Object.assign(document.createElement(tag), props));
  const sheet = new CSSStyleSheet(); sheet.replaceSync(CSS); root.adoptedStyleSheets = [sheet];
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  let view, av, watch, timer, dead = false, state = 'idle', visible = true;
  // the way: offset from the container, where to, which side of it, and the promise of the current goTo()
  let trap, girth = 0, pos = { x: 0, y: 0 }, target = null, side, walking = false, arrived = true, speed, gait, aimed, lost, last, raf = 0, answer, bubble, frame, stage;
  let scale = 1, colors = null, brain, game = null, grab, thing, was, room = 0, out = 0, up = 0, press, dragged = false, held, track = 0; // last places of container and target; px from the container's top to the head, and how far a held thing reaches out of its side and top; the pointer; the bubble

  const destroy = () => {
    if (dead) return;
    dead = true; endPlay(false);
    clearTimeout(timer); cancelAnimationFrame(raf); cancelAnimationFrame(track); release(); reply(false); calm.removeEventListener('change', onCalm); watch?.disconnect();
    av?.dispose(); view?.dispose(); host.remove();
  };

  /** Reduced motion: one still picture per state. Otherwise the view's own loop draws. */
  const draw = () => {
    const { animator } = view;
    animator.physics = !calm.matches;
    if (calm.matches) animator.nextBlink = Infinity;
    else if (animator.nextBlink === Infinity) animator.nextBlink = performance.now() + 2000;
    view.setPaused(calm.matches || !visible);
    if (calm.matches) view.renderer.frame(av.actionStartedAt + 1000); // past the blend and any blink
  };
  /** A container that is hidden (display: none) costs nothing, and is measured when it appears. */
  const measure = () => {
    const w = host.clientWidth, h = host.clientHeight, now = w > 0 && h > 0, to = Math.max(SMALL, Math.min(w / WIDTH, h / HEIGHT));
    if (now && to !== scale) { // the drawing fits itself into the container; bubble and frame follow here
      scale = to; for (const el of [bubble, frame]) el.style.setProperty('--size', scale);
      if (held) held = { down: held.down };
      if (target || game) outline();
    }
    if (now === visible) return;
    visible = now;
    if (now) { view.refresh(); follow(); }
    draw();
  };
  const show = () => {
    const want = STATES[game ? 'idle' : state], { expressions, actions, defaults } = av.character;
    av.setExpression(Object.hasOwn(expressions, want.expression ?? '') ? want.expression : defaults.expression);
    const pointing = state === 'guiding' && target && arrived && Object.hasOwn(actions, POINT);
    const action = walking ? gait : pointing ? POINT : want.action, has = (!calm.matches || pointing) && Object.hasOwn(actions, action);
    if (!(walking && has && av.action === action)) av.play(has ? action : 'idle', { loop: walking || want.loop }); // on the way: no new start
    draw();
  };

  /** What it wears decides how much room it needs. */
  const outline = () => {
    const at = host.getBoundingClientRect(), d = view.renderer.extent();
    room = d.rest - at.top; up = Math.max(0, -room); out = Math.max(0, d.half - at.width / 2);
    girth = Math.min(d.half, at.width * 0.42);
  };
  const reply = ok => { const a = answer; answer = null; a?.(ok); };
  const size = () => [document.documentElement.clientWidth, document.documentElement.clientHeight];
  const face = dir => { if (av.facing !== dir) { av.setFacing(dir); if (calm.matches) draw(); } };

  /** Free place beside the target, as an offset from the container; null when it is out of sight or would be covered. */
  const spot = () => {
    const r = target.getBoundingClientRect(), at = host.getBoundingClientRect(), [W, H] = size(), w = at.width, h = at.height, middle = r.left + r.width / 2, gap = BESIDE * scale;
    if (!r.width || !r.height || r.right <= 0 || r.bottom <= 0 || r.left >= W || r.top >= H) return null;
    const into = (v, max) => Math.max(EDGE, Math.min(max - EDGE, v));
    // beside it: the pointing arm level with a line or a button, the feet level with something taller
    const low = into(r.height > h ? r.bottom - h : r.top + r.height / 2 - (view.renderer.shoulder()[1] - at.top), H - h);
    // above or below something narrow: a little to one side, so that the arm does not cross the face
    const off = r.width < w ? w * 0.55 : 0, mid = into(middle - off - w / 2 >= EDGE ? middle - off - w / 2 : middle + off - w / 2, W - w);
    const over = mid + w / 2 > middle ? -1 : 1;
    const beside = [{ side: 'right', x: r.right + gap + out, y: low, dir: -1 }, { side: 'left', x: r.left - gap - out - w, y: low, dir: 1 }]
      .sort((a, b) => Math.abs(a.x - at.left) - Math.abs(b.x - at.left));
    const above = { side: 'above', x: mid, y: r.top - gap - h, dir: over }, below = { side: 'below', x: mid, y: r.bottom + gap + up, dir: over };
    const free = [...beside, ...(above.y + room >= TALK * scale ? [above, below] : [below, above])] // above only with room to talk
      .filter(s => s.x >= EDGE && s.x + w <= W - EDGE && s.y >= EDGE && s.y + h <= H - EDGE);
    const s = free.find(s => s.side === side) || free[0]; // stays on its side while there is room
    return s ? { ...s, x: s.x - at.left + pos.x, y: s.y - at.top + pos.y } : null;
  };

  const move = to => {
    pos = { x: to.x, y: to.y };
    if (pos.x || pos.y) host.style.setProperty('--move', `translate(${pos.x}px,${pos.y}px)`); else host.style.removeProperty('--move');
  };
  /** Arm and eyes to the nearest part of the target, and the frame around it. */
  const point = () => {
    const r = target.getBoundingClientRect(), at = host.getBoundingClientRect(), [sx, sy] = view.renderer.shoulder();
    const near = (v, a, b) => { const inset = Math.min(16, (b - a) / 2); return Math.max(a + inset, Math.min(b - inset, v)); };
    const x = near(sx + av.facing * 24, r.left, r.right), y = near(sy, r.top, r.bottom), angle = Math.atan2(y - sy, x - sx);
    view.pointAt(x, y);
    if (calm.matches && !(Math.abs(angle - aimed) < 0.03)) { aimed = angle; draw(); }
    const f = FRAME * scale;
    if (mark) Object.assign(frame.style, { display: 'block', left: `${r.left - at.left - f}px`, top: `${r.top - at.top - f}px`, width: `${r.width + 2 * f}px`, height: `${r.height + 2 * f}px` });
  };
  const goHome = () => { frame.style.display = ''; aimed = NaN; view.pointAt(null); target = null; side = undefined; arrived = walking = false; if (state === 'guiding') state = 'idle'; };
  /** The page may move the container while the character is away from it: it stays where it is on the screen, unless the target went along (scrolling). */
  const keepPlace = () => {
    const c = container.getBoundingClientRect(), t = target?.getBoundingClientRect(), now = { target, x: c.left, y: c.top, tx: t?.left, ty: t?.top };
    const dx = was ? now.x - was.x : 0, dy = was ? now.y - was.y : 0;
    const along = target && was?.target === target && Math.abs(now.tx - was.tx - dx) < 1 && Math.abs(now.ty - was.ty - dy) < 1;
    if ((dx || dy) && !along) move({ x: pos.x - dx, y: pos.y - dy });
    was = now;
  };
  /** Runs only while it is away from the container or on its way. */
  const step = now => {
    raf = requestAnimationFrame(step);
    const dt = Math.min(0.05, Math.max(0, now - last) / 1000); last = now;
    if (!visible) { // the page has hidden the container: back at once
      endPlay(false); const home = !target; if (!home) { reply(false); goHome(); }
      walking = false; arrived = true; move({ x: 0, y: 0 }); av.setFacing(1); show(); cancelAnimationFrame(raf); raf = 0; return reply(home);
    }
    keepPlace();
    if (game) return playOn(now, dt);
    let to = { x: 0, y: 0, dir: 1 };
    if (target) {
      const s = spot();
      if (s) { lost = 0; side = s.side; to = s; }
      else if (now - (lost ||= now) < PATIENCE) return;
      else { reply(false); goHome(); }
    }
    const dx = to.x - pos.x, dy = to.y - pos.y, far = Math.hypot(dx, dy);
    if (arrived && far > LEAP) arrived = false;
    if (!arrived && !walking && far > 1 && !calm.matches) {
      const run = far > RUN && Object.hasOwn(av.character.actions, 'run');
      walking = true; gait = run ? 'run' : 'walk'; speed = run ? Math.max(420, far / 1.8) : Math.max(220, far / 2.5); frame.style.display = ''; show();
    }
    if (walking && !calm.matches && far > speed * dt) {
      if (Math.abs(dx) > 4) face(Math.sign(dx));
      return move({ x: pos.x + dx / far * speed * dt, y: pos.y + dy / far * speed * dt });
    }
    if (far) move(to);
    face(to.dir);
    if (arrived) { if (target) point(); return; }
    arrived = true; walking = false;
    if (target && answer) state = 'guiding';
    show();
    if (target) point();
    if (!target) { cancelAnimationFrame(raf); raf = 0; }
    reply(true);
  };
  const start = () => { if (!raf) { was = null; last = performance.now(); raf = requestAnimationFrame(step); } };

  /**
   * Above the head, or below the feet: inside the window and, where possible, not on what it points at.
   * Measured on the drawing. The bubble gives way to a rising head at once and sinks back slowly, so that a hop does not shake the text.
   */
  const placeBubble = () => {
    if (!bubble?.textContent) return;
    const at = host.getBoundingClientRect(), d = view.renderer.extent(), now = performance.now();
    const top = d.top - at.top, bottom = d.bottom - at.top, middle = d.middle - at.left;
    if (held?.top === undefined || calm.matches) held = { top, bottom, middle, down: held?.down };
    else {
      const ease = 1 - Math.exp((held.now - now) / 200), sink = (from, to, slack) => (Math.abs(to - from) > slack ? from + (to - Math.sign(to - from) * slack - from) * ease : from);
      held.top = Math.min(top, sink(held.top, top, 1)); held.bottom = Math.max(bottom, sink(held.bottom, bottom, 1)); held.middle = sink(held.middle, middle, 2);
    }
    held.now = now;
    const r = target?.getBoundingClientRect(), [W, H] = size(), w = bubble.offsetWidth, h = bubble.offsetHeight, mid = at.left + held.middle, gap = GAP * scale, tail = 18 * scale;
    let left = mid - w / 2;
    if (r && side === 'right') left = Math.max(left, r.right + 4 * scale); else if (r && side === 'left') left = Math.min(left, r.left - 4 * scale - w);
    left = Math.max(EDGE, Math.min(W - EDGE - w, left));
    const above = d.rest - gap - h, below = at.top + held.bottom + gap; // which side: by the head at rest, not in the middle of a hop
    const clear = y => !r || y + h <= r.top || y >= r.bottom || left + w <= r.left || left >= r.right;
    held.down = above < (held.down ? EDGE + 4 : EDGE) || (!clear(above) && clear(below) && below + h <= H - EDGE); // no flicker at the limit
    bubble.style.left = `${left - at.left}px`;
    bubble.style.top = `${(held.down ? below : Math.max(EDGE, at.top + held.top - gap - h)) - at.top}px`;
    bubble.style.setProperty('--tail', `${Math.max(tail, Math.min(w - tail, mid - left))}px`);
    bubble.classList.toggle('below', held.down);
    stage.classList.toggle('talks', !held.down); // the signs over the head would be half under the bubble
  };
  /** Runs only while there is a bubble. */
  const follow = () => {
    cancelAnimationFrame(track); track = 0;
    if (!bubble?.textContent || !visible) return;
    placeBubble(); track = requestAnimationFrame(follow);
  };

  // A press that moves is a drag of the page's: the browser still sends a click for it. Listened to on the window, as the page may capture the pointer.
  const onPointer = e => {
    if (e.pointerId !== press?.id) return;
    if (Math.hypot(e.clientX - press.x, e.clientY - press.y) > DRAG) dragged = true;
    if (e.type !== 'pointermove') release();
  };
  const release = () => { press = null; for (const type of ['pointermove', 'pointerup', 'pointercancel']) removeEventListener(type, onPointer, true); };

  // ---------- food and a ball ----------
  // game.phase: 'hand' on the pointer; food then 'lie's, is eaten ('eat') and it is happy about it ('glad');
  // a ball 'fly's, is carried back in the 'mouth' and is at 'rest' at its feet, to be thrown again.
  const put = (x, y, turn = 0) => {
    const at = host.getBoundingClientRect(), s = game.size;
    Object.assign(thing.style, { display: 'block', width: `${s}px`, height: `${s}px`, left: `${x - at.left - s / 2}px`, top: `${y - at.top - s / 2}px`, transform: `rotate(${turn}deg)` });
  };
  /** The layer over the whole window that takes the press while something is on the pointer. */
  const cover = () => {
    const at = host.getBoundingClientRect(), [W, H] = size();
    Object.assign(trap.style, { display: 'block', left: `${-at.left}px`, top: `${-at.top}px`, width: `${W}px`, height: `${H}px` });
  };
  /** Distance from a point to its body. */
  const apart = (p, at = host.getBoundingClientRect()) => { const x = at.left + at.width / 2; return Math.hypot(Math.max(0, Math.abs(p.x - x) - girth), Math.max(at.top + room - p.y, 0, p.y - at.bottom)); };
  /** One step to a place beside a point; true when it is there. */
  const approach = (p, away, dt, hurry) => {
    const at = host.getBoundingClientRect(), [W, H] = size(), w = at.width, h = at.height, here = at.left + w / 2;
    const beside = s => { const x = Math.max(EDGE + girth, Math.min(W - EDGE - girth, p.x + s * (girth + away))); return { x, dir: -s, free: Math.abs(x - p.x) - girth >= away - 1.5 }; };
    const s = here >= p.x ? 1 : -1, first = beside(s), other = beside(-s), to = first.free || !other.free ? first : other;
    const dx = to.x - here, dy = Math.max(EDGE - Math.max(0, room), Math.min(H - EDGE - h, p.y - h * 0.75)) - at.top, far = Math.hypot(dx, dy);
    if (far < 2 || calm.matches) {
      if (far) move({ x: pos.x + dx, y: pos.y + dy });
      stand(); face(to.dir); return true;
    }
    if (!walking) { walking = true; gait = (hurry || far > RUN) && Object.hasOwn(av.character.actions, 'run') ? 'run' : 'walk'; show(); }
    if (Math.abs(dx) > 4) face(Math.sign(dx));
    const part = Math.min(1, Math.max(150, Math.min(480, far * 1.4)) * (hurry ? 1.5 : 1) * dt / far);
    move({ x: pos.x + dx * part, y: pos.y + dy * part });
    return false;
  };
  const stand = () => { if (walking) { walking = false; show(); } };
  const eat = async g => {
    g.phase = 'eat'; g.until = Infinity; thing.style.display = 'none'; stand(); view.lookAt(null);
    const ok = await brain.eat(g.id);
    if (game === g) { g.phase = 'glad'; g.done = ok; g.until = performance.now() + 1800; }
  };
  const playOn = (now, dt) => {
    const g = game, [W, H] = size();
    if (now > g.until) return endPlay(g.done);
    if (g.phase === 'hand') {
      cover();
      put(g.at.x, g.at.y); view.lookAt(g.at.x, g.at.y); stand();
      g.track.push({ ...g.at, t: now }); if (g.track.length > 40) g.track.shift();
    } else if (g.phase === 'lie') {
      if (apart(g.at) <= 6 || approach(g.at, 2, dt)) eat(g); else put(g.at.x, g.at.y); // placed after the move: it hangs on the character's own box
    } else if (g.phase === 'fly') {
      const b = g.ball, area = { x: 0, y: 0, width: W, height: H };
      if (calm.matches) { b.y = H - b.r; b.x = Math.max(b.r, Math.min(W - b.r, b.x)); } else rollBall(b, dt, area); // no flight: it lies on the floor
      const there = (calm.matches || now - g.thrown > 350) && approach({ x: b.x, y: H }, 2, dt, true);
      put(b.x, b.y, b.turn); view.lookAt(b.x, b.y);
      if (apart(b) <= b.r + 6 || there && calm.matches) { brain.take(g.id); g.phase = 'mouth'; g.until = now + CARRY_MS; thing.style.display = 'none'; view.lookAt(null); }
    } else if (g.phase === 'mouth') {
      if (apart(g.at) > 46 && !approach(g.at, 40, dt)) return;
      stand(); brain.letGo(true);
      const at = host.getBoundingClientRect(), mid = at.left + at.width / 2, r = g.ball.r, s = g.at.x < mid ? -1 : 1, x = mid + s * (girth + r + 4);
      Object.assign(g.ball, { x: Math.max(r, Math.min(W - r, x)), y: Math.min(H - r, at.bottom - r), turn: 0 });
      Object.assign(g, { phase: 'rest', done: true, until: now + BALL_MS }); thing.style.pointerEvents = 'auto';
    } else if (g.phase === 'rest') put(g.ball.x, g.ball.y);
  };
  /** The user lets go of it. */
  const letGo = () => {
    const g = game; grab = null; trap.style.display = 'none';
    g.until = performance.now() + CARRY_MS;
    if (g.toy) {
      g.track.push({ ...g.at, t: performance.now() });
      g.phase = 'fly'; g.thrown = performance.now(); g.ball = { ...g.at, r: g.r, turn: 0, ...throwSpeed(g.track) };
    } else if (walk) g.phase = 'lie';
    else if (apart(g.at) <= 24) return eat(g);
    else return endPlay(false); // it may not go and get it
    if (Object.hasOwn(av.character.expressions, 'starry')) av.setExpression('starry', { duration: 2500 });
  };
  const onHand = e => {
    if (!game) return;
    if (e.type === 'keydown') { if (e.key === 'Escape') endPlay(game.done); return; }
    if (e.type === 'pointermove') { if (e.isPrimary) game.at = { x: e.clientX, y: e.clientY }; return; }
    if (e.type === 'contextmenu' || e.type === 'touchend') return e.preventDefault(); // touchend: no click on what lies below
    if (e.type === 'pointerdown') {
      if (!e.isPrimary) return;
      if (e.button) return endPlay(game.done);
      grab = e.pointerId; game.at = { x: e.clientX, y: e.clientY }; game.track = [{ ...game.at, t: performance.now() }];
      if (game.phase === 'rest') { game.phase = 'hand'; game.until = performance.now() + CARRY_MS; thing.style.pointerEvents = ''; trap.style.display = 'block'; }
      try { trap.setPointerCapture(grab); } catch { /* the pointer is gone already */ }
    } else if (e.pointerId === grab && game.phase === 'hand') {
      if (e.type === 'pointerup') { game.at = { x: e.clientX, y: e.clientY }; letGo(); } else if (game.toy) letGo(); else grab = null;
    }
  };
  const endPlay = ok => {
    const g = game; if (!g) return;
    game = null; grab = null;
    for (const type of ['pointermove', 'keydown']) removeEventListener(type, onHand, true);
    trap.style.display = thing.style.display = 'none'; thing.style.pointerEvents = ''; thing.textContent = '';
    brain.quit(); view.lookAt(null);
    walking = false; arrived = false; // back to the container, as after goTo()
    if (!dead) start();
    g.answer(!!ok);
  };

  const onCalm = () => { if (game) draw(); else show(); };
  /** After a change of clothes or colors: drawn at once, so that a bubble or a way asked for next is measured on the new look. */
  const dressed = () => { if (!visible) return; view.renderer.frame(); draw(); if (target || game) outline(); };

  try {
    container.append(host);
    frame = add('div', { className: 'mark' }); // below the character
    stage = add('div', { className: 'stage' });
    stage.setAttribute('aria-hidden', 'true');
    view = await AvatarView.create(stage, { mode: '2d', speech: false, maxFps: 60, bleed: { top: 1, side: 1 } });
    av = view.avatar;
    view.renderer.frame(); // a character that cannot be drawn fails here, not later in the loop

    const button = add('button', { type: 'button' });
    bubble = add('div', { className: 'say' });
    button.setAttribute('aria-label', `開啟小幫手（${av.character.name}）`);
    bubble.setAttribute('role', 'status');
    // A held Enter key repeats the click, and so does a double click: both count once.
    button.addEventListener('keydown', e => { if (e.repeat && e.key === 'Enter') e.preventDefault(); });
    button.addEventListener('pointerdown', e => {
      if (!e.isPrimary) return;
      release(); dragged = false; press = { id: e.pointerId, x: e.clientX, y: e.clientY };
      for (const type of ['pointermove', 'pointerup', 'pointercancel']) addEventListener(type, onPointer, true);
    });
    button.addEventListener('click', e => { if (!dead && e.detail < 2 && !(dragged && e.detail)) onActivate(); }); // detail 0: keyboard

    trap = add('div', { className: 'catch' }); thing = add('div', { className: 'thing' });
    for (const el of [trap, thing]) for (const type of ['pointerdown', 'pointerup', 'pointercancel', 'contextmenu', 'touchend']) el.addEventListener(type, onHand, { passive: false });
    brain = new PetBrain(av, { canWalk: false }); // only what it does with food and a ball; it never acts by itself
    av.addEventListener('speech', e => { if (game && !bubble.textContent) say(e.detail.text); });
    av.addEventListener('change', () => { if (calm.matches && game && !dead) draw(); });

    calm.addEventListener('change', onCalm);
    watch = new ResizeObserver(measure);
    watch.observe(host);
    measure();
    show();

    const hush = () => { bubble.className = 'say'; bubble.textContent = ''; stage.className = 'stage'; held = null; follow(); };
    const say = text => {
      clearTimeout(timer); hush();
      text = String(text ?? '').trim();
      if (!text) return;
      bubble.textContent = text;
      bubble.className = 'say show';
      measure(); follow();
      timer = setTimeout(hush, 2500 + text.length * 120);
    };
    const setTheme = to => {
      const dark = to === 'dark';
      bubble.dataset.theme = dark ? 'dark' : 'light';
      view.setShadowColor(dark ? '#05070A' : null); if (calm.matches && visible) draw();
    };
    setTheme(theme);
    return {
      /** idle | thinking | success | error | guiding; anything else is idle. Stays until the next call. */
      setState(next) {
        if (dead) return;
        const to = typeof next === 'string' && Object.hasOwn(STATES, next) ? next : 'idle';
        if (to === state && !STATES[to].once) return;
        state = to; if (!game) show(); // after playing
      },
      /** Short plain text; goes away by itself. Replaces the one before; empty text only removes it. */
      say(text) {
        if (!dead) say(text);
      },
      /** Allow or forbid walking at any time; when forbidden it returns to the container. */
      setWalk(on) {
        if (dead) return;
        const might = walk; walk = !!on;
        if (might && !walk) endPlay(false);
        if (!walk && target) { reply(false); goHome(); start(); }
      },
      /**
       * Walk (or run, when it is far) beside an element or a Range of text and point at it, looking like guiding;
       * null: back into the container. Only the target's place is read. Resolves true on arrival; false when walking is off, the element cannot
       * be reached, or another goTo(), setWalk(false) or destroy() came first.
       */
      goTo(goal) {
        if (!dead) measure(); // the page may have shown or moved the container just now
        if (dead || (goal !== null && !(walk && visible && (goal instanceof Element || goal instanceof Range)))) return Promise.resolve(false);
        endPlay(false); reply(false);
        goHome(); target = goal; lost = 0; outline();
        const result = new Promise(ok => { answer = ok; });
        start();
        return result;
      },
      /** Put on an item of the character's own (see options()), or take it off with null. False, and no change, for anything it does not have. */
      setEquip(part, id) {
        if (dead || !Object.hasOwn(PARTS, part)) return false;
        const { equipment } = av.character;
        if (id !== null && !(typeof id === 'string' && Object.hasOwn(equipment, id) && equipment[id].slots.includes(part))) return false;
        if (av.equipment[part] !== id) { av.equip(part, id); dressed(); }
        return true;
      },
      /** One of the character's own color sets (see options()); null: the colors it came with. False, and no change, for an unknown one. */
      setPalette(id) {
        const { palette, themes } = av.character;
        if (dead || (id !== null && !(typeof id === 'string' && Object.hasOwn(themes, id)))) return false;
        colors = id; av.setPalette({ ...palette, ...themes[id]?.palette }); dressed();
        return true;
      },
      /** What setEquip(), setPalette() and play() take, with names for a menu, and what is chosen now. A copy: changing it changes nothing. */
      options() {
        const { equipment, themes, palette } = av.character, items = Object.entries(equipment);
        return {
          equip: Object.entries(PARTS).map(([part, name]) => ({ part, name, current: av.equipment[part], items: items.filter(([, it]) => it.slots.includes(part)).map(([id, it]) => ({ id, name: it.name })) })),
          play: items.filter(([, it]) => it.food || it.toy).map(([id, it]) => ({ id, name: it.name, kind: it.food ? 'food' : 'toy' })),
          palettes: Object.entries(themes).map(([id, t]) => ({ id, name: t.name, color: t.palette.primary })),
          palette: colors ?? Object.keys(themes).find(id => Object.entries(themes[id].palette).every(([k, v]) => palette[k] === v)) ?? null,
        };
      },
      /**
       * Food or a toy (see options()) hangs on the pointer until the user puts it down or throws it; null puts it away. Resolves when it is over:
       * true when it has eaten, or brought the ball back at least once. A toy needs walk; without it, food has to be put down on the character.
       * direct: it eats at once where it is, without a pointer (food only).
       */
      play(id, { direct = false } = {}) {
        if (id === null) { const on = !!game; endPlay(game?.done); return Promise.resolve(on); }
        const item = !dead && typeof id === 'string' && Object.hasOwn(av.character.equipment, id) && av.character.equipment[id];
        if (!dead) measure();
        if (!item || !visible || !(item.food || (item.toy && walk && !direct))) return Promise.resolve(false);
        endPlay(false); reply(false); goHome();
        const { unit } = view.renderer.extent(), at = host.getBoundingClientRect(), k = unit * av.body.faceScale;
        outline();
        thing.innerHTML = `<svg viewBox="-32 -19 64 64">${applyTemplate(item.svg, itemVars(item, av.palette, {}, { escape: true }))}</svg>`;
        const result = new Promise(answer => { // 64: the box around every such drawing, 12: the ball in it
          game = { id, toy: !!item.toy, phase: 'hand', done: false, size: 64 * k, r: 12 * k, at: { x: at.left + at.width * 0.85, y: at.top + at.height * 0.45 }, track: [], until: performance.now() + CARRY_MS, answer };
        });
        for (const type of ['pointermove', 'keydown']) addEventListener(type, onHand, true);
        show(); start();
        if (direct) eat(game); else cover(); // at once: a press before the next frame counts, too
        return result;
      },
      /** 'dark' or 'light', for a page that switches. */
      setTheme(to) { if (!dead) setTheme(to); },
      /** Removes everything this call created. May be called again. */
      destroy,
    };
  } catch (e) { destroy(); throw e; }
}
