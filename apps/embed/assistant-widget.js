// The character as the entrance to a website's own assistant (2D). The page places it, says what it
// shows and gets one call when it is activated; the character knows nothing about the page.
// Guide: docs/ASSISTANT-WIDGET.md. Standalone copy: node tools/package-assistant.mjs
//
//   const { apiVersion, mountAssistant } = await import('.../assistant-widget.js');
//   const pet = await mountAssistant({ container, onActivate: () => openMenu() });
//   pet.setState('thinking'); pet.say('想問問題，還是看示範？'); pet.destroy();
//
// Contract v1: keep these names and their meaning. Importing this file has no side effects.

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
:host{all:initial!important;display:block!important;position:relative!important;width:100%!important;height:100%!important}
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

const EDGE = 8, GAP = 8;

/**
 * @param {object} opts
 * @param {HTMLElement} opts.container  empty element of the page's own, with a width and a height; the page decides size, place and layer
 * @param {() => void} opts.onActivate  called once per click, tap, Enter or Space
 * @returns {Promise<{setState(state:string):void, say(text:string):void, destroy():void}>}  resolves when the character is drawn;
 *   rejects, with nothing left behind, when it cannot be
 */
export async function mountAssistant({ container, onActivate } = {}) {
  if (!(container instanceof Element)) throw new TypeError('mountAssistant: container must be an element');
  if (typeof onActivate !== 'function') throw new TypeError('mountAssistant: onActivate must be a function');

  const host = document.createElement('div'), root = host.attachShadow({ mode: 'open', delegatesFocus: true });
  const add = (tag, props) => root.appendChild(Object.assign(document.createElement(tag), props));
  const sheet = new CSSStyleSheet(); sheet.replaceSync(CSS); root.adoptedStyleSheets = [sheet];
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  let view, av, watch, timer, dead = false, state = 'idle', visible = true;

  const destroy = () => {
    if (dead) return;
    dead = true;
    clearTimeout(timer); calm.removeEventListener('change', onCalm); watch?.disconnect();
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
    av.play(!calm.matches && Object.hasOwn(actions, want.action) ? want.action : 'idle', { loop: want.loop });
    draw();
  };
  const onCalm = () => show();

  try {
    container.append(host);
    const stage = add('div', { className: 'stage' });
    stage.setAttribute('aria-hidden', 'true');
    view = await AvatarView.create(stage, { mode: '2d', speech: false, maxFps: 60 });
    av = view.avatar;
    view.renderer.frame(); // a character that cannot be drawn fails here, not later in the loop

    const button = add('button', { type: 'button' }), bubble = add('div', { className: 'say' });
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
        // keep it inside the window, wherever the page has put the character
        const at = host.getBoundingClientRect(), w = bubble.offsetWidth, mid = at.left + at.width / 2;
        const left = Math.max(EDGE, Math.min(document.documentElement.clientWidth - EDGE - w, mid - w / 2));
        bubble.style.left = `${left - at.left}px`;
        bubble.style.setProperty('--tail', `${Math.max(18, Math.min(w - 18, mid - left))}px`);
        bubble.classList.toggle('below', at.top < bubble.offsetHeight + GAP + EDGE);
        timer = setTimeout(hush, 2500 + text.length * 120);
      },
      /** Removes everything this call created. May be called again. */
      destroy,
    };
  } catch (e) { destroy(); throw e; }
}
