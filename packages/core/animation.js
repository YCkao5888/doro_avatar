// Renderer-independent animation. An action is a set of keyframes over
// abstract pose parameters; both the 2D and the 3D renderer map the same pose
// onto their own model, so one action file drives both.
//
// Pose parameters (units):
//   x, y     offset in body radii (y up)
//   squash   vertical scale (1 = normal; width compensates)
//   tilt     body roll, degrees (positive = clockwise on screen)
//   turn     yaw, degrees (3D rotates; 2D fakes it)
//   pitch    forward lean, degrees
//   lean     lean towards where it faces, degrees (2D rolls, 3D pitches)
//   spin     extra yaw for spinning, degrees
//   armL/R   arm raise, degrees (0 = hanging, 180 = straight up)
//   legL/R   leg lift, degrees
//   tail     tail swing, degrees
//   gill     gill flutter, -1..1
//   pointL/R 0..1, arm stretched out towards `aim`
//   aim      where it points, degrees (0 = down, 90 = sideways, 180 = up); Animator.pointAt() takes over
//   holdL/R  0..1, hand on the side of the head (ignored while holding an item)
//   sway     hat and held items, degrees (positive = clockwise)
//   lookX/Y  gaze, -1..1 (right / up)
// Only while an action brings a prop (core/scene.js):
//   prop     0..1, how much of it is there (set by itself)      lift  height of the seat, units (set by itself)
//   reachL/R 0..1, hand on its place on the prop (1 by itself)  handLX, handLY, handRX, handRY  px away from that place, y down
//   handLZ, handRZ  px over the desk towards the viewer
//   ink      lines written so far       pedal, roll  degrees of the crank and the wheels (from the action's "turns")
//
// gill, tail and sway also swing on springs, driven by the body's own movement,
// so actions only need the main poses. `physics: false` switches springs and gaze off.

import { sceneOf } from './scene.js';

export const POSE_DEFAULTS = {
  x: 0, y: 0, squash: 1, tilt: 0, turn: 0, pitch: 0, lean: 0, spin: 0, pointL: 0, pointR: 0, aim: 90,
  armL: 0, armR: 0, legL: 0, legR: 0, tail: 0, gill: 0, holdL: 0, holdR: 0, sway: 0, lookX: 0, lookY: 0,
  prop: 0, lift: 0, reachL: 0, reachR: 0, handLX: 0, handLY: 0, handRX: 0, handRY: 0, handLZ: 0, handRZ: 0, ink: 0, pedal: 0, roll: 0,
};
const PARAMS = Object.keys(POSE_DEFAULTS);

const ease = t => 0.5 - 0.5 * Math.cos(Math.PI * t);

// Pre-split keys into per-parameter tracks (cached on the action object).
function tracks(action) {
  if (action._tracks) return action._tracks;
  const tr = {};
  const keys = [...(action.keys || [])].sort((a, b) => a.t - b.t);
  for (const p of PARAMS) {
    const k = keys.filter(k => k[p] !== undefined).map(k => [k.t, k[p]]);
    if (k.length) tr[p] = k;
  }
  Object.defineProperty(action, '_tracks', { value: tr, enumerable: false });
  return tr;
}

function sampleTrack(track, phase) {
  if (phase <= track[0][0]) return track[0][1];
  for (let i = 1; i < track.length; i++) {
    const [t1, v1] = track[i];
    if (phase <= t1) {
      const [t0, v0] = track[i - 1];
      return v0 + (v1 - v0) * ease((phase - t0) / (t1 - t0 || 1));
    }
  }
  return track[track.length - 1][1];
}

/** Pose of `action` at `elapsed` seconds. */
export function samplePose(action, elapsed, loop = action.loop) {
  const pose = { ...POSE_DEFAULTS };
  if (!action) return pose;
  const d = action.duration || 1;
  const reps = action.repeat || 1;
  let phase;
  if (loop && action.loopRange) {
    // intro once, then cycle inside [a, b]
    const [a, b] = action.loopRange, t = elapsed / d;
    phase = t < b ? t : a + ((t - b) % (b - a));
  } else if (loop) phase = (elapsed / d) % 1;
  else if (elapsed >= d * reps) phase = 1;
  else phase = (elapsed / d) % 1;
  const tr = tracks(action);
  if (action.prop) pose.prop = pose.reachL = pose.reachR = 1;
  for (const p in tr) pose[p] = sampleTrack(tr[p], phase);
  if (action.turns) [pose.pedal, pose.roll] = action.turns.map(n => n * 360 * elapsed / d); // evenly, never eased
  return pose;
}

/**
 * How much of an action's jump fits above the head, 0..1. `top` is the resting height of
 * everything worn or held, `limit` the highest visible point (units above the floor).
 * Scaling the whole jump keeps its rhythm; the camera never has to move for it.
 * With no room left it still hops `floor` units: better a cut hat than no jump.
 */
export function airRoom(action, top, limit, floor = 0.32) {
  let y = 0, squash = 1;
  for (const k of action?.keys || []) { y = Math.max(y, k.y || 0); squash = Math.max(squash, k.squash || 1); }
  const need = y + top * (squash - 1);
  const least = y > 0.02 ? Math.min(0.6, floor / y) : 0;
  return need > 0.02 ? Math.max(least, Math.min(1, (limit - top) / need)) : 1;
}

/**
 * Height and stretch of the pose as shown, scaled by airRoom(). Every action has its own scale, so a
 * change in mid-air carries the difference over and lets it fade together with the pose. Other changes of
 * the scale (dressing, resizing) fade by themselves. One per renderer.
 */
export class AirScale {
  constructor(animator) { this.animator = animator; this.air = 1; this.key = NaN; this.off = [0, 0]; }

  /** @param {number} key  changes whenever `room` (a function giving the scale) has to be asked again  @returns {[number, number]} y, squash */
  apply(P, key, room, now) {
    const { blendLeft, blendMs, physics } = this.animator, live = physics && now - this.now < 250;
    this.now = now;
    if (key !== this.key) this.since = !blendLeft && live ? now : null; // null: fade with the pose
    const left = this.since == null ? blendLeft : 1 - ease(Math.min(1, (now - this.since) / blendMs)), scaled = ([y, sq]) => [y * this.air, sq > 1 ? 1 + (sq - 1) * this.air : sq];
    if (key !== this.key) {
      this.key = key; this.air = room();
      const fresh = this.raw && scaled(this.raw);
      this.off = fresh && left > 0 ? fresh.map((v, i) => (this.shown[i] - v) / left) : [0, 0];
    }
    const [y, sq] = scaled(this.raw = [P.y, P.squash]);
    return this.shown = [Math.max(Math.min(0, P.y), y + this.off[0] * left), sq + this.off[1] * left];
  }
}

const lerp = (a, b, t) => a + (b - a) * t;

// ---------- secondary motion ----------
const STEP = 1 / 120;      // fixed sub-steps: the same motion at 60, 30 or 15 frames per second

/** Small damped spring: follows its target and can be pushed; how far it may swing away is limited. */
class Spring {
  /** @param {number} hz  own frequency  @param {number} damping  1 = no overshoot  @param {number} limit  largest distance from the target */
  constructor(hz, damping, limit = Infinity) { this.w = hz * 2 * Math.PI; this.z = damping; this.limit = limit; this.rest(0); }

  rest(target) { this.x = this.goal = target; this.v = 0; }

  /** Move on by dt seconds while the target glides to `target`; `push` is a change of speed spread over that time. */
  step(target, dt, push = 0) {
    const n = Math.max(1, Math.ceil(dt / STEP)), h = dt / n, from = this.goal;
    for (let i = 1; i <= n; i++) {
      const goal = from + (target - from) * i / n;
      this.v += push / n + h * (this.w * this.w * (goal - this.x) - 2 * this.z * this.w * this.v);
      this.x += this.v * h;
    }
    this.goal = target;
    return this.value;
  }

  get value() {
    const d = this.x - this.goal;
    return this.limit === Infinity ? this.x : this.goal + this.limit * Math.tanh(d / this.limit);
  }

  /** Still visibly swinging? */
  get moving() { return Math.abs(this.x - this.goal) > 0.08 * this.limit || Math.abs(this.v) > this.limit; }
}

const HEAD = 1.8;         // height of the head above the floor, units
const PAUSE = 0.25;       // longer gaps between frames (hidden page) start from rest
const halfTurn = a => ((a + 540) % 360 + 360) % 360 - 180;

/** Springs on top of an action's pose. The body's changes of speed push them the other way. */
class Swing {
  constructor() { this.gill = new Spring(2.2, 0.28, 1.5); this.tail = new Spring(1.6, 0.30, 14); this.sway = new Spring(1.4, 0.40, 5); }

  apply(pose, now) {
    const dt = (now - this.now) / 1000, was = this.was;
    this.now = now;
    const at = { x: pose.x + Math.sin(pose.tilt * Math.PI / 180) * HEAD, y: pose.y + pose.squash * HEAD, yaw: pose.turn + pose.spin };
    if (!(dt > 0 && dt <= PAUSE)) { // first frame, a jump in time
      this.was = { ...at, vx: 0, vy: 0, vyaw: 0 };
      for (const k of ['gill', 'tail', 'sway']) this[k].rest(pose[k]);
      return;
    }
    const v = this.was = { ...at, vx: (at.x - was.x) / dt, vy: (at.y - was.y) / dt, vyaw: halfTurn(at.yaw - was.yaw) / dt };
    const ax = v.vx - was.vx, ay = v.vy - was.vy, ayaw = v.vyaw - was.vyaw;
    pose.gill = this.gill.step(pose.gill, dt, 4 * ay);
    pose.tail = this.tail.step(pose.tail, dt, -40 * ax + 20 * ay - 0.6 * ayaw);
    pose.sway = this.sway.step(pose.sway, dt, -30 * ax);
  }

  get moving() { return this.gill.moving || this.tail.moving || this.sway.moving; }
}

/** Unhurried gaze: notices a target once it holds still, looks for a while, then loses interest. */
class Gaze {
  constructor() { this.x = new Spring(1.3, 1); this.y = new Spring(1.3, 1); this.goal = null; }

  /** Same place again (a host polling the mouse) is not a new target. null = nothing to look at. */
  target(x, y, now) {
    if (x == null) { this.seen = this.goal = null; return; }
    if (this.seen && Math.hypot(x - this.seen.x, y - this.seen.y) < 0.03) return;
    const k = v => Math.max(-1, Math.min(1, v));
    this.seen = { x, y, at: now, look: { x: k(x), y: k(y) } }; // far targets still count as moving
  }

  apply(pose, now, awake) {
    const dt = (now - this.now) / 1000, t = this.seen ? now - this.seen.at : Infinity;
    this.now = now;
    if (t > 3400) this.goal = null; else if (t > 400) this.goal = this.seen.look;
    const g = awake && this.goal ? this.goal : { x: 0, y: 0 };
    if (!(dt > 0 && dt <= PAUSE)) { this.x.rest(g.x); this.y.rest(g.y); }
    pose.lookX += this.x.step(g.x, Math.max(0, dt <= PAUSE ? dt : 0)); pose.lookY += this.y.step(g.y, Math.max(0, dt <= PAUSE ? dt : 0));
  }

  get moving() { return Math.abs(this.x.x - this.x.goal) + Math.abs(this.y.x - this.y.goal) > 0.03; }
}

/** Arm and eyes towards something the character points at, while the action points at all (pointL / pointR). */
class Aim {
  constructor() { this.arm = new Spring(1.8, 1); this.to = null; }

  apply(pose, now, facing, smooth) {
    const share = Math.min(1, Math.max(pose.pointL, pose.pointR) / 0.8), dt = (now - this.now) / 1000;
    this.now = now;
    if (!(share > 0)) { this.on = false; return; }
    let angle = pose.aim;
    if (this.to) {
      angle = Math.atan2(this.to.x * facing, -this.to.y) * 180 / Math.PI;
      if (angle < 0) angle = this.to.y > 0 ? 180 : 0; // behind it: straight up or down
      angle = Math.max(AIM[0], Math.min(AIM[1], angle));
    }
    if (smooth && this.on && dt >= 0 && dt <= PAUSE) angle = this.arm.step(angle, dt); else this.arm.rest(angle);
    this.on = true; pose.aim = angle;
    const look = this.to || { x: facing, y: 0 };
    pose.lookX = lerp(pose.lookX, look.x, share); pose.lookY = lerp(pose.lookY, look.y, share);
  }

  get moving() { return !!this.on && Math.abs(this.arm.x - this.arm.goal) > 0.5; }
}
const AIM = [20, 150]; // the short arm stays off the belly and the face

// eyelids, ms: half shut, shut, half shut
const BLINK = { lazy: [50, 90, 90], other: [60, 120, 100] };

/**
 * Animator: samples the avatar's current action, cross-fades between actions
 * and drives automatic blinking. pose(now) is memoized per timestamp, so
 * several renderers can share one animator.
 */
export class Animator {
  constructor(avatar, { blendMs = 200, physics = true, rider = 0 } = {}) {
    this.avatar = avatar; this.rider = rider;
    this.scene = null; // the prop in use, or the last one while it fades away
    this.blendMs = blendMs;
    this.physics = physics; // false: poses depend on the time alone (screenshots)
    this.swing = new Swing(); this.gaze = new Gaze(); this.aim = new Aim();
    this.base = this.last = { ...POSE_DEFAULTS };
    this.from = null;
    this.blendLeft = 0; // share of the previous action still in the pose, 1..0
    this.blendStart = 0;
    this._now = -1;
    this.nextBlink = performance.now() + 2000;
    this.blinkAt = -Infinity; this.blinkLag = 0;
    avatar.addEventListener('action', () => {
      this.from = { ...this.base };
      this.from.spin -= 360 * Math.round(this.from.spin / 360); // a finished full turn is not unwound
      this.blendStart = performance.now();
    });
  }

  pose(now = performance.now()) {
    if (now === this._now) return this.last;
    this._now = now;
    const av = this.avatar;
    const act = av.character.actions[av.action];
    let pose = samplePose(act, (now - av.actionStartedAt) / 1000, av.actionLoop);
    const scene = sceneOf(av.character, av.action, av.body, this.rider);
    if (scene) { this.scene = scene; pose.lift = scene.lift; }
    this.blendLeft = 0;
    if (this.from) {
      const t = (now - this.blendStart) / this.blendMs;
      if (t >= 1) this.from = null;
      else {
        const e = ease(t);
        this.blendLeft = 1 - e;
        const { pedal, roll } = scene ? pose : this.from; // wheels never spin back
        for (const p of PARAMS) pose[p] = lerp(this.from[p], pose[p], e);
        Object.assign(pose, { pedal, roll });
      }
    }
    if (!(pose.prop > 0)) this.scene = null;
    this.base = pose; // the next action blends from here, without the springs
    this.last = pose = { ...pose };
    if (this.physics) { this.swing.apply(pose, now); this.gaze.apply(pose, now, act?.look !== false); }
    this.aim.apply(pose, now, av.facing, this.physics);
    return pose;
  }

  /** Something to look at, from the character (x right, y up; 1 = full turn, may be more); null = nothing. May be called as often as you like. */
  lookAt(x, y, now = performance.now()) { this.gaze.target(x, y, now); }

  /** Direction of what an action like `point` points at, from the shoulder (x right, y up); null = straight ahead. The host turns it with setFacing(). */
  pointAt(x, y) { const d = Math.hypot(x, y); this.aim.to = x != null && d > 0 ? { x: x / d, y: y / d } : null; }

  /** True while springs or gaze are still moving: draw at full rate. */
  get lively() { return this.physics && (this.swing.moving || this.gaze.moving || this.aim.moving); }

  /** Eyelids of a blink: false, or [left, right] with 0 open, 1 half shut, 2 shut. */
  blinking(now = performance.now()) {
    if (now > this.nextBlink) {
      this.blinkAt = now;
      this.blinkLag = Math.random() < 0.1 ? 40 : 0; // now and then the right eye is late
      this.nextBlink = now + 2500 + Math.random() * 3500;
    }
    const [a, b, c] = this.avatar.currentExpression.eyes === 'lazy' ? BLINK.lazy : BLINK.other;
    const lid = t => (t < 0 || t >= a + b + c ? 0 : t >= a && t < a + b ? 2 : 1);
    const t = now - this.blinkAt, lids = [lid(t), lid(t - this.blinkLag)];
    return lids[0] || lids[1] ? lids : false;
  }
}
