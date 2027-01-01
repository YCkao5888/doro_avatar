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

/**
 * Tells stroking from a mouse that only passes by: the pointer goes back and forth on the head.
 * feed() returns true while it is being stroked.
 */
export class StrokeSensor {
  constructor({ travel = 14, turns = 3, withinMs = 1600 } = {}) { Object.assign(this, { travel, turns, withinMs }); this.reset(); }
  reset() { this.from = null; this.dir = 0; this.at = []; }
  /** @param {number} x  px, along the head */
  feed(x, now = performance.now()) {
    this.from ??= x;
    const d = x - this.from;
    if (Math.sign(d) === this.dir || !this.dir) { // further the same way: measure from the far end
      if (!this.dir && Math.abs(d) >= this.travel) this.dir = Math.sign(d);
      if (this.dir) this.from = x;
    } else if (Math.abs(d) >= this.travel) { this.dir = Math.sign(d); this.from = x; this.at.push(now); }
    this.at = this.at.filter(t => now - t < this.withinMs);
    return this.at.length >= this.turns;
  }
}

export class PetBrain {
  /**
   * @param {Avatar} avatar
   * @param {object} opts
   * @param {(dir:number, speed:number, riding:boolean)=>void} [opts.onWalkStart]  called when walking starts (dir ±1, speed in body radii / s);
   *   riding: on a vehicle, whose wheels turn at that speed (see rideSpan() of the renderers)
   * @param {()=>void} [opts.onWalkEnd]
   * @param {boolean} [opts.canWalk=true]
   * @param {boolean} [opts.hobbies=true]  now and then rides, types or writes by itself
   */
  constructor(avatar, { onWalkStart, onWalkEnd, canWalk = true, hobbies = true } = {}) {
    this.avatar = avatar;
    this.cfg = {
      sleepAfterMs: 60000, idleEveryMs: [4000, 9000],
      idleActions: [{ action: 'idle', weight: 1 }],
      pokeReactions: [{ action: 'jump', expression: 'surprised' }],
      lines: [], ...avatar.character.behavior,
    };
    this.onWalkStart = onWalkStart; this.onWalkEnd = onWalkEnd; this.canWalk = canWalk; this.hobbies = hobbies;
    this.own = null; // what it does for a while by itself: { action, timer }; anything else ends it
    this.lastInteraction = performance.now();
    this.asleep = false;
    this.quiet = false; // true: stays in place, says nothing by itself and does not fall asleep
    this.following = false; // true: stays with the mouse (see go) instead of wandering about
    this.travelling = false; // true while the app moves the character somewhere
    this.eating = null; // the food { id } while it eats
    this.holding = null; // the toy { id, before } it brings back
    this.busy = false; // true while a scripted sequence (kiosk) or drag is in control
  }

  start() { this._loop(); }
  stop() { clearTimeout(this._t); this._endOwn(); this._endWalk(); }

  _loop() {
    clearTimeout(this._t);
    this._t = setTimeout(() => { this._tick(); this._loop(); }, rand(...this.cfg.idleEveryMs));
  }

  _tick() {
    if (this.busy || this.eating || this.holding || this.travelling) return;
    if (this.following) { this.lastInteraction = performance.now(); if (this.avatar.action === 'idle') this.avatar.play('sit'); return; }
    if (this.quiet) { this.lastInteraction = performance.now(); return; }
    if (this.own) return; // no interaction either: it still falls asleep in time
    const av = this.avatar;
    if (!this.asleep && performance.now() - this.lastInteraction > this.cfg.sleepAfterMs && av.character.actions.sleep) {
      this.asleep = true;
      this._endWalk();
      av.play('sleep');
      return;
    }
    if (this.asleep) return;
    const doing = av.character.actions[av.action]; // asked to ride or write: not over after a few seconds
    if (doing?.stay && performance.now() - av.actionStartedAt < doing.stay * 1000) { this.lastInteraction = performance.now(); return; }
    let choice = weighted(this.cfg.idleActions.filter(c => this.hobbies || !av.character.actions[c.action]?.prop));
    if (choice.action === 'walk' && !this.canWalk) choice = { action: 'idle' };
    this._endWalk();
    if (choice.expression) av.setExpression(choice.expression, { duration: 3000 });
    if (choice.say) av.say(choice.say);
    else if (this.cfg.lines.length && Math.random() < 0.15) av.say(pick(this.cfg.lines));
    if (choice.action === 'walk') {
      const dir = Math.random() < 0.5 ? -1 : 1;
      av.setFacing(dir);
      const { chance = 0, forMs = [4000, 8000], actions = [] } = (this.hobbies && this.cfg.rides) || {}, rides = actions.filter(r => av.character.actions[r.action]?.move);
      const ride = rides.length && Math.random() < chance ? weighted(rides).action : null;
      this.walking = true;
      if (ride) this._begin(ride, rand(...forMs)); else av.play('walk');
      this.onWalkStart?.(dir, this._speed, !!ride);
      if (!ride) this._walkT = setTimeout(() => { this._endWalk(); av.play('idle'); }, rand(...(choice.walkMs || [1500, 3500])));
    } else if (choice.forMs) this._begin(choice.action, rand(...choice.forMs));
    else av.play(choice.action);
  }

  get _speed() { return this.avatar.character.actions[this.avatar.action]?.move ?? 0.8; }

  _begin(action, ms) { this._endOwn(); this.avatar.play(action, { loop: true }); this.own = { action, timer: setTimeout(() => this._endOwn(), ms) }; }
  _endOwn() {
    const { own, avatar: av } = this; if (!own) return;
    clearTimeout(own.timer); this.own = null; this._endWalk();
    if (av.action === own.action) av.play(this._rest);
  }
  /** Keeps it busy with an action for a while, until something else happens. False when it has better things to do. */
  occupy(action, ms) {
    if (this.quiet || this.busy || this.mouthful || this.travelling || this.following || !this.avatar.character.actions[action]) return false;
    this.wake(); this._endWalk(); this._begin(action, ms);
    return true;
  }

  _endWalk() {
    clearTimeout(this._walkT);
    if (this.walking) { this.walking = false; this.onWalkEnd?.(); }
  }

  /** What to do when nothing is going on. */
  get _rest() { return this.quiet ? 'sit' : 'idle'; }

  /** The app is moving the character: walk that way (dir ±1). May be called again and again. */
  go(dir) {
    this.wake(); this._endWalk();
    const av = this.avatar;
    if (dir) av.setFacing(dir);
    if (!this.travelling || av.action === 'idle' || av.action === 'sit') av.play('walk');
    this.travelling = true;
  }
  /** It is there, or the way was given up. */
  arrive() {
    if (!this.travelling) return;
    this.travelling = false;
    if (this.avatar.action === 'walk') this.avatar.play(this._rest);
  }

  /** Food from the equipment pack (items with "food"). Resolves to false when it cannot eat now. */
  async eat(id, { biteMs = 650, bites = 4 } = {}) {
    const av = this.avatar, item = av.character.equipment[id];
    if (!item?.food || this.eating || this.holding || this.busy) return false;
    this.wake(); this._endWalk(); this.travelling = false;
    const before = av.equipment.mouth === id ? null : av.equipment.mouth;
    const meal = this.eating = { id, before };
    av.equip('mouth', id, { left: 1 }); av.play('eat');
    for (let n = 1; n <= bites && this.eating === meal; n++) {
      av.setExpression('bite', { duration: biteMs }); await this._pause(biteMs * 0.4);
      if (this.eating !== meal) break;
      if (n < bites) av.setItemParams('mouth', { left: 1 - n / bites }); else av.equip('mouth', before);
      av.setExpression('chew', { duration: biteMs }); await this._pause(biteMs * 0.6);
    }
    if (this.eating && this.eating !== meal) return false; // the next one has begun
    const done = !!this.eating;
    this.eating = null;
    delete av.itemParams.mouth;
    if (av.equipment.mouth === id) av.equip('mouth', before);
    this.lastInteraction = performance.now();
    if (!done) return false;
    const { love, say } = item.food;
    av.setExpression(love ? 'love' : 'happy', { duration: 3000 });
    av.play(love ? 'happyBounce' : 'nod', { then: this._rest });
    if (say?.length) av.say(pick(say));
    return true;
  }

  _pause(ms) { return new Promise(r => { this._awake = r; this._biteT = setTimeout(r, ms); }); }
  /** Stops eating or carrying at once, with nothing left in the mouth and no timer running. */
  quit() {
    const { eating, avatar: av } = this;
    this.letGo();
    if (!eating) return;
    this.eating = null; clearTimeout(this._biteT);
    delete av.itemParams.mouth;
    if (av.equipment.mouth === eating.id) av.equip('mouth', eating.before);
    this._awake();
  }

  /** Something in the mouth for a while; not part of how it is dressed. */
  get mouthful() { return !!(this.eating || this.holding); }
  /** Takes a toy (items with "toy") in the mouth, to carry it. */
  take(id) {
    const av = this.avatar;
    if (!av.character.equipment[id]?.toy || this.mouthful) return false;
    this.wake(); this._endWalk();
    const before = av.equipment.mouth;
    this.holding = { id, before };
    av.equip('mouth', id); av.setExpression('happy', { duration: 2000 });
    return true;
  }
  /** Lets go of it: proudly when it has brought it back. */
  letGo(proud = false) {
    const h = this.holding, av = this.avatar;
    if (!h) return;
    if (av.equipment.mouth === h.id) av.equip('mouth', h.before);
    this.holding = null; this.lastInteraction = performance.now();
    if (!proud) return;
    av.setExpression('happy', { duration: 2500 }); av.play('happyBounce', { then: this._rest });
    const { say } = av.character.equipment[h.id].toy;
    if (say?.length) av.say(pick(say));
  }

  /** Being stroked; call it as long as it goes on. */
  stroke() {
    if (this.busy || this.mouthful || this.travelling) return;
    this.wake(); this._endWalk();
    const av = this.avatar, now = performance.now();
    this.lastInteraction = now;
    av.setExpression('bliss', { duration: 1800 });
    if (av.action !== 'nuzzle') av.play('nuzzle', { then: this._rest });
    if (this.cfg.strokeLines?.length && now - (this._strokeSaid ?? -Infinity) > 15000) { this._strokeSaid = now; av.say(pick(this.cfg.strokeLines)); }
  }

  /** Call when walking hits a screen edge: turn around. */
  bounce() {
    if (!this.walking) return;
    this.avatar.setFacing(-this.avatar.facing);
    this.onWalkStart?.(this.avatar.facing, this._speed, !!this.own);
  }

  wake() {
    this.lastInteraction = performance.now(); this._endOwn();
    if (this.asleep) { this.asleep = false; this.avatar.play('idle'); return true; }
    return false;
  }

  poke() {
    if (this.eating) return;
    if (this.wake()) { this.avatar.setExpression('surprised', { duration: 1500 }); this.avatar.say('……嗯？我醒了！'); return; }
    this._endWalk();
    const r = pick(this.cfg.pokeReactions);
    if (r.expression) this.avatar.setExpression(r.expression, { duration: 2000 });
    if (r.say) this.avatar.say(r.say);
    if (r.action) this.avatar.play(r.action);
  }

  dragStart() {
    this.wake(); this._endWalk(); this.busy = true; this.eating = null; this.travelling = false;
    if (this.cfg.dragExpression) this.avatar.setExpression(this.cfg.dragExpression, { duration: 600000 });
    if (this.avatar.character.actions.headache) this.avatar.play('headache', { loop: true });
  }
  dragEnd() {
    this.busy = false; this.lastInteraction = performance.now();
    this.avatar.setExpression(this.avatar.expression); // clears the temporary drag face
    this.avatar.play('jump');
  }
}
