// The character as the entrance to a website's own assistant (2D). The page places it, says what it
// shows and gets one call when it is activated; the character knows nothing about the page.
// Guide: docs/ASSISTANT-WIDGET.md. Standalone copy: node tools/package-assistant.mjs
//
//   const { apiVersion, mountAssistant } = await import('.../assistant-widget.js');
//   const pet = await mountAssistant({ container, onActivate: () => openMenu() });
//   pet.setState('thinking'); pet.say('想問問題，還是看示範？'); pet.destroy();
// With walk: true it can also show the way: await pet.goTo(element); await pet.goTo(null) brings it back.
//
// Contract v1: keep these names and their meaning; new things are optional additions. Importing this file has no side effects.

import { AvatarView } from '../../packages/ui/view.js';

export const apiVersion = 1;

// What each state looks like. once: moves a single time, the face stays until the next state.
const STATES = {
  idle: { action: 'idle' },
  thinking: { expression: 'confused', action: 'headache', loop: true },
  success: { expression: 'happy', action: 'happyBounce', once: true },
  error: { expression: 'sad', action: 'mope', loop: true },
  guiding: { expression: 'smug', action: 'present', loop: true },
};

// Everything lives in a shadow root: the page's CSS does not reach in, nothing is added to its <head>,
// and a strict style-src policy does not matter. Only the button takes clicks, exactly as large as the container.
const CSS = `
:host{all:initial!important;display:block!important;position:relative!important;width:100%!important;height:100%!important;transform:var(--move,none)!important}
.stage,button{position:absolute;inset:0}
.stage{pointer-events:none}
button{width:100%;height:100%;margin:0;padding:0;border:0;border-radius:16px;background:none;cursor:pointer;
  touch-action:manipulation;-webkit-tap-highlight-color:transparent}
button:focus{outline:none}
button:focus-visible{outline:3px solid #1b5fd0;outline-offset:2px;box-shadow:0 0 0 2px #fff}
.say{position:absolute;left:0;bottom:calc(100% + 8px);z-index:1;box-sizing:border-box;width:max-content;pointer-events:none}
.say.below{bottom:auto;top:calc(100% + 8px)}
.say.show{max-width:min(260px,calc(100vw - 16px));padding:.5em .85em;border:2px solid #2b3a4a;border-radius:1em;background:#fff;color:#2b3a4a;
  font:600 15px/1.45 "Noto Sans TC","Microsoft JhengHei",system-ui,sans-serif;text-align:center;white-space:pre-wrap;overflow-wrap:anywhere;
  box-shadow:0 4px 14px rgba(0,0,0,.18);animation:pop .2s ease-out}
.say.show::after{content:"";position:absolute;left:var(--tail);bottom:-8px;width:12px;height:12px;margin-left:-7px;background:#fff;
  border:solid #2b3a4a;border-width:0 2px 2px 0;transform:rotate(45deg)}
.say.below.show::after{bottom:auto;top:-8px;transform:rotate(225deg)}
@keyframes pop{from{opacity:0;transform:scale(.8)}}
@media (prefers-reduced-motion:reduce){.say.show{animation:none}}`;

const EDGE = 8, GAP = 8;       // px to the window's edge, and between character and bubble
const BESIDE = 12;             // px between the character and what it points at
const TALK = 80;               // px a bubble of two lines needs above or below the character
const PATIENCE = 1000;         // ms a target may be out of sight (the page is scrolling) before it is given up
const LEAP = 200;              // px: a target that moves less is followed at once, further away it walks again

/**
 * @param {object} opts
 * @param {HTMLElement} opts.container  empty element of the page's own, with a width and a height; the page decides size, place and layer
 * @param {() => void} opts.onActivate  called once per click, tap, Enter or Space
 * @param {boolean} [opts.walk=false]  may leave the container to stand beside an element, only when goTo() asks for it
 * @returns {Promise<{setState(state:string):void, say(text:string):void, setWalk(on:boolean):void, goTo(element:Element|null):Promise<boolean>, destroy():void}>}  resolves when the character is drawn;
 *   rejects, with nothing left behind, when it cannot be
 */
export async function mountAssistant({ container, onActivate, walk = false } = {}) {
  if (!(container instanceof Element)) throw new TypeError('mountAssistant: container must be an element');
  if (typeof onActivate !== 'function') throw new TypeError('mountAssistant: onActivate must be a function');

  const host = document.createElement('div'), root = host.attachShadow({ mode: 'open', delegatesFocus: true });
  const add = (tag, props) => root.appendChild(Object.assign(document.createElement(tag), props));
  const sheet = new CSSStyleSheet(); sheet.replaceSync(CSS); root.adoptedStyleSheets = [sheet];
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  let view, av, watch, timer, dead = false, state = 'idle', visible = true;
  // the way: offset from the container, where to, which side of it, and the promise of the current goTo()
  let pos = { x: 0, y: 0 }, target = null, side, walking = false, arrived = true, speed, lost, last, raf = 0, answer, bubble;

  const destroy = () => {
    if (dead) return;
    dead = true;
    clearTimeout(timer); cancelAnimationFrame(raf); reply(false); calm.removeEventListener('change', onCalm); watch?.disconnect();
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
  const show = () => {
    const want = STATES[state], { expressions, actions, defaults } = av.character;
    av.setExpression(Object.hasOwn(expressions, want.expression ?? '') ? want.expression : defaults.expression);
    const action = walking ? 'walk' : want.action, has = !calm.matches && Object.hasOwn(actions, action);
    if (!(walking && has && av.action === 'walk')) av.play(has ? action : 'idle', { loop: walking || want.loop }); // on the way: no new start
    draw();
  };

  const reply = ok => { const a = answer; answer = null; a?.(ok); };
  const size = () => [document.documentElement.clientWidth, document.documentElement.clientHeight];
  const face = dir => { if (av.facing !== dir) { av.setFacing(dir); if (calm.matches) draw(); } };

  /** Free place beside the target, as an offset from the container; null when it is out of sight or would be covered. */
  const spot = () => {
    const r = target.getBoundingClientRect(), at = host.getBoundingClientRect(), [W, H] = size(), w = at.width, h = at.height;
    if (!r.width || !r.height || r.right <= 0 || r.bottom <= 0 || r.left >= W || r.top >= H) return null;
    const into = (v, max) => Math.max(EDGE, Math.min(max - EDGE, v)), mid = into(r.left + (r.width - w) / 2, W - w), low = into(r.bottom - h, H - h);
    const over = mid + w / 2 > r.left + r.width / 2 ? -1 : 1;
    const beside = [{ side: 'right', x: r.right + BESIDE, y: low, dir: -1 }, { side: 'left', x: r.left - BESIDE - w, y: low, dir: 1 }]
      .sort((a, b) => Math.abs(a.x - at.left) - Math.abs(b.x - at.left));
    const above = { side: 'above', x: mid, y: r.top - BESIDE - h, dir: over }, below = { side: 'below', x: mid, y: r.bottom + BESIDE, dir: over };
    const free = [...beside, ...(above.y >= TALK ? [above, below] : [below, above])] // above only with room to talk
      .filter(s => s.x >= EDGE && s.x + w <= W - EDGE && s.y >= EDGE && s.y + h <= H - EDGE);
    const s = free.find(s => s.side === side) || free[0]; // stays on its side while there is room
    return s ? { ...s, x: s.x - at.left + pos.x, y: s.y - at.top + pos.y } : null;
  };

  const move = to => {
    pos = { x: to.x, y: to.y };
    if (pos.x || pos.y) host.style.setProperty('--move', `translate(${pos.x}px,${pos.y}px)`); else host.style.removeProperty('--move');
    placeBubble();
  };
  const goHome = () => { target = null; side = undefined; arrived = walking = false; if (state === 'guiding') state = 'idle'; };
  /** Runs only while it is away from the container or on its way. */
  const step = now => {
    raf = requestAnimationFrame(step);
    const dt = Math.min(0.05, Math.max(0, now - last) / 1000); last = now;
    if (!visible) { // the page has hidden the container: back at once
      const home = !target; if (!home) { reply(false); goHome(); }
      walking = false; arrived = true; move({ x: 0, y: 0 }); av.setFacing(1); show(); cancelAnimationFrame(raf); raf = 0; return reply(home);
    }
    let to = { x: 0, y: 0, dir: 1 };
    if (target) {
      const s = spot();
      if (s) { lost = 0; side = s.side; to = s; }
      else if (now - (lost ||= now) < PATIENCE) return;
      else { reply(false); goHome(); }
    }
    const dx = to.x - pos.x, dy = to.y - pos.y, far = Math.hypot(dx, dy);
    if (arrived && far > LEAP) arrived = false;
    if (!arrived && !walking && far > 1 && !calm.matches) { walking = true; speed = Math.max(220, far / 2.5); show(); }
    if (walking && !calm.matches && far > speed * dt) {
      if (Math.abs(dx) > 4) face(Math.sign(dx));
      return move({ x: pos.x + dx / far * speed * dt, y: pos.y + dy / far * speed * dt });
    }
    if (far) move(to);
    face(to.dir);
    if (arrived) return;
    arrived = true; walking = false;
    if (target && answer) state = 'guiding';
    show();
    if (!target) { cancelAnimationFrame(raf); raf = 0; }
    reply(true);
  };
  const start = () => { if (!raf) { last = performance.now(); raf = requestAnimationFrame(step); } };

  /** Above the character, or below it: inside the window and, where possible, not on what it points at. */
  const placeBubble = () => {
    if (!bubble?.textContent) return;
    const at = host.getBoundingClientRect(), r = target?.getBoundingClientRect(), [W, H] = size(), w = bubble.offsetWidth, h = bubble.offsetHeight, mid = at.left + at.width / 2;
    let left = mid - w / 2;
    if (r && side === 'right') left = Math.max(left, r.right + 4); else if (r && side === 'left') left = Math.min(left, r.left - 4 - w);
    left = Math.max(EDGE, Math.min(W - EDGE - w, left));
    const above = at.top - GAP - h, below = at.bottom + GAP;
    const clear = y => !r || y + h <= r.top || y >= r.bottom || left + w <= r.left || left >= r.right;
    const down = above < EDGE || (!clear(above) && clear(below) && below + h <= H - EDGE);
    bubble.style.left = `${left - at.left}px`;
    bubble.style.setProperty('--tail', `${Math.max(18, Math.min(w - 18, mid - left))}px`);
    bubble.classList.toggle('below', down);
  };
  const onCalm = () => show();

  try {
    container.append(host);
    const stage = add('div', { className: 'stage' });
    stage.setAttribute('aria-hidden', 'true');
    view = await AvatarView.create(stage, { mode: '2d', speech: false, maxFps: 60 });
    av = view.avatar;
    view.renderer.frame(); // a character that cannot be drawn fails here, not later in the loop

    const button = add('button', { type: 'button' });
    bubble = add('div', { className: 'say' });
    button.setAttribute('aria-label', `開啟小幫手（${av.character.name}）`);
    bubble.setAttribute('role', 'status');
    // A held Enter key repeats the click, and so does a double click: both count once.
    button.addEventListener('keydown', e => { if (e.repeat && e.key === 'Enter') e.preventDefault(); });
    button.addEventListener('click', e => { if (!dead && e.detail < 2) onActivate(); });

    calm.addEventListener('change', onCalm);
    watch = new ResizeObserver(() => { // a container that is hidden (display: none) costs nothing, and is measured when it appears
      const now = host.clientWidth > 0 && host.clientHeight > 0;
      if (now === visible) return;
      visible = now;
      if (now) view.refresh();
      draw();
    });
    watch.observe(host);
    show();

    const hush = () => { bubble.className = 'say'; bubble.textContent = ''; };
    return {
      /** idle | thinking | success | error | guiding; anything else is idle. Stays until the next call. */
      setState(next) {
        if (dead) return;
        const to = typeof next === 'string' && Object.hasOwn(STATES, next) ? next : 'idle';
        if (to === state && !STATES[to].once) return;
        state = to; show();
      },
      /** Short plain text; goes away by itself. Replaces the one before; empty text only removes it. */
      say(text) {
        if (dead) return;
        clearTimeout(timer); hush();
        text = String(text ?? '').trim();
        if (!text) return;
        bubble.textContent = text;
        bubble.className = 'say show';
        placeBubble();
        timer = setTimeout(hush, 2500 + text.length * 120);
      },
      /** Allow or forbid walking at any time; when forbidden it returns to the container. */
      setWalk(on) {
        if (dead) return;
        walk = !!on;
        if (!walk && target) { reply(false); goHome(); start(); }
      },
      /**
       * Walk beside an element of the page, turn to it and look like guiding; null: back into the container.
       * Only the element's place is read. Resolves true on arrival; false when walking is off, the element cannot
       * be reached, or another goTo(), setWalk(false) or destroy() came first.
       */
      goTo(element) {
        if (dead || (element !== null && !(walk && visible && element instanceof Element))) return Promise.resolve(false);
        reply(false);
        goHome(); target = element; lost = 0;
        const result = new Promise(ok => { answer = ok; });
        start();
        return result;
      },
      /** Removes everything this call created. May be called again. */
      destroy,
    };
  } catch (e) { destroy(); throw e; }
}
