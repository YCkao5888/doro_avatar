// Pet "brain": idle wandering, random actions, falling asleep, reacting to pokes.
// Driven entirely by character.behavior in character.json, so each character
// can have its own personality. Apps supply movement through onWalk.

const rand = (a, b) => a + Math.random() * (b - a);
const pick = arr => arr[Math.floor(Math.random() * arr.length)];
function weighted(list) {
  const total = list.reduce((s, x) => s + (x.weight ?? 1), 0);
  let r = Math.random() * total;
  for (const x of list) if ((r -= x.weight ?? 1) <= 0) return x;
  return list[0];
}

export class PetBrain {
  /**
   * @param {Avatar} avatar
   * @param {object} opts
   * @param {(dir:number, speed:number)=>void} [opts.onWalkStart]  called when walking starts (dir ±1, speed in body radii / s)
   * @param {()=>void} [opts.onWalkEnd]
   * @param {boolean} [opts.canWalk=true]
   */
  constructor(avatar, { onWalkStart, onWalkEnd, canWalk = true } = {}) {
    this.avatar = avatar;
    this.cfg = {
      sleepAfterMs: 60000, idleEveryMs: [4000, 9000],
      idleActions: [{ action: 'idle', weight: 1 }],
      pokeReactions: [{ action: 'jump', expression: 'surprised' }],
      lines: [], ...avatar.character.behavior,
    };
    this.onWalkStart = onWalkStart; this.onWalkEnd = onWalkEnd; this.canWalk = canWalk;
    this.lastInteraction = performance.now();
    this.asleep = false;
    this.quiet = false; // true: stays in place, says nothing by itself and does not fall asleep
    this.busy = false; // true while a scripted sequence (kiosk) or drag is in control
  }

  start() { this._loop(); }
  stop() { clearTimeout(this._t); this._endWalk(); }

  _loop() {
    clearTimeout(this._t);
    this._t = setTimeout(() => { this._tick(); this._loop(); }, rand(...this.cfg.idleEveryMs));
  }

  _tick() {
    if (this.busy) return;
    if (this.quiet) { this.lastInteraction = performance.now(); return; }
    const av = this.avatar;
    if (!this.asleep && performance.now() - this.lastInteraction > this.cfg.sleepAfterMs && av.character.actions.sleep) {
      this.asleep = true;
      this._endWalk();
      av.play('sleep');
      return;
    }
    if (this.asleep) return;
    let choice = weighted(this.cfg.idleActions);
    if (choice.action === 'walk' && !this.canWalk) choice = { action: 'idle' };
    this._endWalk();
    if (choice.expression) av.setExpression(choice.expression, { duration: 3000 });
    if (choice.say) av.say(choice.say);
    else if (this.cfg.lines.length && Math.random() < 0.15) av.say(pick(this.cfg.lines));
    if (choice.action === 'walk') {
      const dir = Math.random() < 0.5 ? -1 : 1;
      av.setFacing(dir);
      av.play('walk');
      this.walking = true;
      this.onWalkStart?.(dir, av.character.actions.walk?.move ?? 0.8);
      this._walkT = setTimeout(() => { this._endWalk(); av.play('idle'); }, rand(...(choice.walkMs || [1500, 3500])));
    } else {
      av.play(choice.action);
    }
  }

  _endWalk() {
    clearTimeout(this._walkT);
    if (this.walking) { this.walking = false; this.onWalkEnd?.(); }
  }

  /** Call when walking hits a screen edge: turn around. */
  bounce() {
    if (!this.walking) return;
    this.avatar.setFacing(-this.avatar.facing);
    this.onWalkStart?.(this.avatar.facing, this.avatar.character.actions.walk?.move ?? 0.8);
  }

  wake() {
    this.lastInteraction = performance.now();
    if (this.asleep) { this.asleep = false; this.avatar.play('idle'); return true; }
    return false;
  }

  poke() {
    if (this.wake()) { this.avatar.setExpression('surprised', { duration: 1500 }); this.avatar.say('……嗯？我醒了！'); return; }
    this._endWalk();
    const r = pick(this.cfg.pokeReactions);
    if (r.expression) this.avatar.setExpression(r.expression, { duration: 2000 });
    if (r.say) this.avatar.say(r.say);
    if (r.action) this.avatar.play(r.action);
  }

  dragStart() {
    this.wake(); this._endWalk(); this.busy = true;
    if (this.cfg.dragExpression) this.avatar.setExpression(this.cfg.dragExpression, { duration: 600000 });
    if (this.avatar.character.actions.headache) this.avatar.play('headache', { loop: true });
  }
  dragEnd() {
    this.busy = false; this.lastInteraction = performance.now();
    this.avatar.setExpression(this.avatar.expression); // clears the temporary drag face
    this.avatar.play('jump');
  }
}
