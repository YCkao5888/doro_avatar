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
    this.animator = new Animator(avatar);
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
   * @param {object} [opts.snapshot]   saved customization to apply
   */
  static async create(container, opts = {}) {
    const character = await loadCharacter(opts.character || DEFAULT_CHARACTER);
    const avatar = new Avatar(character);
    if (opts.snapshot) avatar.applySnapshot(opts.snapshot);
    const view = new AvatarView(container, avatar, opts);
    await view.setMode(opts.mode || '2d');
    return view;
  }

  async setMode(mode) {
    if (this.mode === mode && this.renderer) return;
    const job = this._job = {}; // a newer setMode() or dispose() cancels this one while 3D is loading
    this.renderer?.dispose();
    this.renderer = null;
    this.mode = mode;
    const o = { fit: this.opts.fit, controls: this.opts.controls };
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
    return this.mode;
  }

  dispose() { this._job = null; this.renderer?.dispose(); this.renderer = null; this.speech?.remove(); this.stage.remove(); }
}
