// Convenience layer used by every app: load a character, create the Avatar,
// Animator, a 2D or 3D renderer and the speech bubble, and allow switching
// between 2D and 3D at runtime.

import { loadCharacter } from '../core/character.js';
import { Avatar } from '../core/avatar.js';
import { Animator } from '../core/animation.js';
import { SvgRenderer } from '../renderer-2d/svg-renderer.js';
import { attachSpeech } from './speech.js';

export const DEFAULT_CHARACTER = new URL('../../character/doro/character.json', import.meta.url).href;

export class AvatarView {
  /** Use AvatarView.create(). */
  constructor(container, avatar, opts) {
    this.container = container; this.avatar = avatar; this.opts = opts;
    this.animator = new Animator(avatar, { physics: opts.physics });
    if (getComputedStyle(container).position === 'static') container.style.position = 'relative';
    this.stage = document.createElement('div');
    this.stage.style.cssText = 'position:absolute;inset:0';
    container.appendChild(this.stage);
    if (opts.speech !== false) this.speech = attachSpeech(container, avatar, opts.speechOptions);
  }

  /**
   * @param {HTMLElement} container
   * @param {object} [opts]
   * @param {string} [opts.character]  URL of character.json
   * @param {'2d'|'3d'} [opts.mode]
   * @param {'contain'|'world'} [opts.fit]
   * @param {boolean} [opts.controls]  orbit controls in 3D
   * @param {number} [opts.maxFps]     power saving: at most this many frames per second, fewer while idle or asleep, none while hidden
   * @param {number} [opts.pixelRatioCap]  3D: highest device pixel ratio to render at (default 2)
   * @param {{top?:number, side?:number, hold?:boolean}} [opts.bleed]  3D: let the canvas reach outside the container (share of its
   *   height / width), so jumps and hats are not cut off; the character keeps its size. 2D always may.
   *   Tall held items use that space too (character at least 75% of its size); hold: false keeps them inside.
   * @param {string} [opts.shadowColor]  floor shadow. '#05070A' never glows: use it on dark pages and where the
   *   background is unknown (desktop). Default: tinted by the skin, for light pages.
   * @param {boolean} [opts.physics]   false: no springs and no gaze, every frame depends on the time alone (screenshots)
   * @param {boolean} [opts.followPointer]  look at the mouse; touch is ignored
   * @param {object} [opts.snapshot]   saved customization to apply
   */
  static async create(container, opts = {}) {
    const character = await loadCharacter(opts.character || DEFAULT_CHARACTER);
    const avatar = new Avatar(character);
    if (opts.snapshot) avatar.applySnapshot(opts.snapshot);
    const view = new AvatarView(container, avatar, opts);
    try { await view.setMode(opts.mode || '2d'); } catch (e) { view.dispose(); throw e; }
    if (opts.followPointer) {
      view._onPointer = e => { if (e.pointerType === 'mouse') view.lookAt(e.clientX, e.clientY); };
      addEventListener('pointermove', view._onPointer, { passive: true });
    }
    return view;
  }

  async setMode(mode) {
    if (this.mode === mode && this.renderer) return;
    const job = this._job = {}; // a newer setMode() or dispose() cancels this one while 3D is loading
    this.renderer?.dispose();
    this.renderer = null;
    this.mode = mode;
    const o = { fit: this.opts.fit, controls: this.opts.controls, maxFps: this.opts.maxFps, pixelRatioCap: this.opts.pixelRatioCap, bleed: this.opts.bleed, shadowColor: this.opts.shadowColor };
    if (mode === '3d') {
      try {
        const { ThreeRenderer } = await import('../renderer-3d/three-renderer.js');
        if (this._job !== job) return this.mode;
        this.renderer = new ThreeRenderer(this.stage, this.avatar, this.animator, o);
      } catch (e) {
        if (this._job !== job) return this.mode;
        console.error('3D 載入失敗，改用 2D', e);
        this.mode = '2d';
        this.renderer = new SvgRenderer(this.stage, this.avatar, this.animator, o);
      }
    } else {
      this.renderer = new SvgRenderer(this.stage, this.avatar, this.animator, o);
    }
    this.setPaused(!!this._paused);
    return this.mode;
  }

  /** Stop or resume drawing by hand (needs maxFps), e.g. while the app's window is hidden. */
  setPaused(on) {
    this._paused = on;
    if (this.renderer) { this.renderer.paused = on; this.renderer.loop?.setPaused(on); } // 3D starts its loop a little later
  }

  /**
   * Look at a point given in page coordinates (like clientX / clientY; it may lie outside the window).
   * Call it as often as you like, e.g. from a timer; the character reacts once the point holds still.
   * lookAt(null) = nothing to look at.
   */
  lookAt(x, y) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return this.animator.lookAt(null);
    const r = this.container.getBoundingClientRect();
    this.animator.lookAt((x - r.left - r.width / 2) / (r.width || 1), (r.top + r.height * 0.55 - y) / (r.height || 1));
  }

  /**
   * What an action like `point` points at, in page coordinates; null = straight ahead. Follows only when called again.
   * Turn the character to that side with avatar.setFacing() first.
   */
  pointAt(x, y) {
    if (!this.renderer || !Number.isFinite(x) || !Number.isFinite(y)) return this.animator.pointAt(null);
    const [sx, sy] = this.renderer.shoulder();
    this.animator.pointAt(x - sx, sy - y);
  }

  /** Measure and draw anew with the next frame, e.g. after the container was hidden (nothing can be measured then). */
  refresh() { if (this.renderer) this.renderer._dirty = true; }

  /** Change the floor shadow at runtime, e.g. when the page switches to a dark theme; null = default. */
  setShadowColor(color) {
    this.opts.shadowColor = color || undefined;
    if (this.renderer) { this.renderer.shadowColor = this.opts.shadowColor; this.renderer._dirty = true; }
  }

  dispose() {
    this._job = null; removeEventListener('pointermove', this._onPointer);
    this.renderer?.dispose(); this.renderer = null; this.speech?.remove(); this.stage.remove(); }
}
