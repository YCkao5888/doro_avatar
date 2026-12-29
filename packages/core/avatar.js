// Runtime state of one avatar instance. Renderers and apps read from it and
// listen to its events; nothing here knows about 2D/3D or the DOM layout.
//
// Events (CustomEvent, detail shown):
//   change      { type }            any change below
//   expression  { id }
//   action      { id }
//   equipment   { slot, id }
//   body        { body }            body / palette / features changed (rebuild)
//   speech      { text, ms }

import { SLOTS, BODY_RANGES } from './character.js';

const clone = o => JSON.parse(JSON.stringify(o));

export class Avatar extends EventTarget {
  constructor(character) {
    super();
    this.character = character;
    this.reset();
  }

  reset() {
    const c = this.character;
    this.body = { ...c.body };
    this.palette = { ...c.palette };
    this.features = { ...c.features };
    this.equipment = { ...c.defaults.equipment };
    this.itemParams = clone(c.defaults.itemParams || {});
    this.expression = c.defaults.expression;
    this.tempExpression = null;
    this.facing = 1;              // 1 = right, -1 = left (used while walking)
    this.action = null;
    this.play(c.defaults.action);
    this._emit('body', { body: this.body });
  }

  _emit(type, detail = {}) {
    this.dispatchEvent(new CustomEvent(type, { detail }));
    this.dispatchEvent(new CustomEvent('change', { detail: { type, ...detail } }));
  }

  // ---------- expression ----------
  get currentExpressionId() {
    const act = this.character.actions[this.action];
    return this.tempExpression || act?.expression || this.expression;
  }
  get currentExpression() {
    return this.character.expressions[this.currentExpressionId] || this.character.expressions.neutral;
  }
  /** Set base expression; with {duration} it is temporary and reverts. */
  setExpression(id, { duration } = {}) {
    if (!this.character.expressions[id]) return console.warn('unknown expression', id);
    clearTimeout(this._exprTimer);
    if (duration) {
      this.tempExpression = id;
      this._exprTimer = setTimeout(() => { this.tempExpression = null; this._emit('expression', { id: this.expression }); }, duration);
    } else {
      this.tempExpression = null;
      this.expression = id;
    }
    this._emit('expression', { id });
  }

  // ---------- action ----------
  /**
   * Play an action. Non-looping actions return to `then` (default idle) when done.
   * Returns a promise that resolves when a non-looping action ends.
   */
  play(id, { then = 'idle', loop } = {}) {
    const act = this.character.actions[id];
    if (!act) { console.warn('unknown action', id); return Promise.resolve(); }
    clearTimeout(this._actTimer);
    this.action = id;
    this.actionStartedAt = performance.now();
    this.actionLoop = loop ?? !!act.loop;
    this._emit('action', { id });
    if (this.actionLoop) return Promise.resolve();
    const ms = act.duration * (act.repeat || 1) * 1000;
    return new Promise(resolve => {
      this._actTimer = setTimeout(() => {
        if (this.action === id) this.play(then);
        resolve();
      }, ms);
    });
  }

  // ---------- equipment ----------
  equip(slot, itemId, params) {
    if (!SLOTS.includes(slot)) return console.warn('unknown slot', slot);
    if (itemId) {
      const item = this.character.equipment[itemId];
      if (!item) return console.warn('unknown item', itemId);
      if (!item.slots.includes(slot)) return console.warn(`${itemId} 不能裝在 ${slot}`);
    }
    this.equipment[slot] = itemId || null;
    if (params) this.itemParams[slot] = { ...(this.itemParams[slot] || {}), ...params };
    this._emit('equipment', { slot, id: itemId });
  }
  unequip(slot) { this.equip(slot, null); }
  setItemParams(slot, params) {
    this.itemParams[slot] = { ...(this.itemParams[slot] || {}), ...params };
    this._emit('equipment', { slot, id: this.equipment[slot] });
  }

  // ---------- body ----------
  setBody(patch) { Object.assign(this.body, patch); this._emit('body', { body: this.body }); }
  setPalette(patch) { Object.assign(this.palette, patch); this._emit('body', { body: this.body }); }
  setFeatures(patch) { Object.assign(this.features, patch); this._emit('body', { body: this.body }); }
  setFacing(dir) { this.facing = dir < 0 ? -1 : 1; }

  /** Height in cm, derived from profile.baseHeightCm and body scale/height. */
  get heightCm() {
    return Math.round((this.character.profile.baseHeightCm || 40) * this.body.scale * this.body.height);
  }

  // ---------- speech ----------
  say(text, ms = 2500 + String(text).length * 120) { this._emit('speech', { text, ms }); }

  /** Stop the timers of a running action or temporary expression, when the avatar is no longer used. */
  dispose() { clearTimeout(this._actTimer); clearTimeout(this._exprTimer); }

  // ---------- persistence ----------
  /** Serializable customization (what differs per user/install). */
  snapshot() {
    return clone({
      character: this.character.id, version: this.character.version,
      body: this.body, palette: this.palette, features: this.features,
      equipment: this.equipment, itemParams: this.itemParams, expression: this.expression,
    });
  }
  applySnapshot(s) {
    if (!s) return;
    // Saves written before a redesign contain every old default. Fields still equal
    // to that old default follow the new design; values the user changed are kept.
    const c = this.character, old = !s.character || s.character === c.id ? c.legacyDefaults[s.version || 'unversioned'] : null;
    const theme = old?.themes && this._savedTheme(s.palette, old.themes), was = old?.themes?.[theme] || {};
    if (s.features && typeof s.features === 'object') this.features = { ...c.features }; // switches newer than the file: default
    for (const part of ['body', 'palette', 'features']) for (const [k, v] of Object.entries(s[part] || {})) {
      const renewed = part === 'palette' && [].concat(was[k] ?? []).includes(v);
      this[part][k] = renewed ? c.themes[theme].palette[k] : old?.[part]?.[k] === v ? c[part][k] : v;
      const range = part === 'body' && BODY_RANGES[k]; // damaged files must not break the model
      if (range) this.body[k] = Number.isFinite(v) ? Math.max(range[0], Math.min(range[1], this.body[k])) : c.body[k];
    }
    if (s.equipment) for (const slot of SLOTS) {
      const id = s.equipment[slot];
      this.equipment[slot] = id && this.character.equipment[id] ? id : null;
    }
    if (s.itemParams) this.itemParams = clone(s.itemParams);
    if (s.expression && this.character.expressions[s.expression]) this.expression = s.expression;
    this._emit('body', { body: this.body });
    this._emit('equipment', {});
    this._emit('expression', { id: this.expression });
  }

  /** Color set a saved palette was made from: the one sharing the most colors (a few may be customized). */
  _savedTheme(palette = {}, oldThemes) {
    const { themes } = this.character;
    const same = t => Object.entries(palette).filter(([k, v]) => [].concat(oldThemes[t]?.[k] ?? themes[t].palette[k]).includes(v)).length;
    return Object.keys(themes).reduce((best, t) => (same(t) > (best ? same(best) : 0) ? t : best), null);
  }

  /** Full character.json with current customization baked in (for saving as a new character). */
  exportCharacterJSON() {
    const src = clone(this.character.source);
    Object.assign(src, {
      body: this.body, palette: this.palette, features: this.features,
      defaults: { ...(src.defaults || {}), expression: this.expression, equipment: this.equipment, itemParams: this.itemParams },
    });
    return JSON.stringify(src, null, 2);
  }
}
