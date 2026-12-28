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
//   spin     extra yaw for spinning, degrees
//   armL/R   arm raise, degrees (0 = hanging, 180 = straight up)
//   legL/R   leg lift, degrees
//   tail     tail swing, degrees
//   gill     gill flutter, -1..1
//   holdL/R  0..1, hand on the side of the head (ignored while holding an item)

export const POSE_DEFAULTS = {
  x: 0, y: 0, squash: 1, tilt: 0, turn: 0, pitch: 0, spin: 0,
  armL: 0, armR: 0, legL: 0, legR: 0, tail: 0, gill: 0, holdL: 0, holdR: 0,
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
  for (const p in tr) pose[p] = sampleTrack(tr[p], phase);
  return pose;
}

/**
 * How much of an action's jump fits above the head, 0..1. `top` is the resting height of
 * everything worn or held, `limit` the highest visible point (units above the floor).
 * Scaling the whole jump keeps its rhythm; the camera never has to move for it.
 */
export function airRoom(action, top, limit) {
  let y = 0, squash = 1;
  for (const k of action?.keys || []) { y = Math.max(y, k.y || 0); squash = Math.max(squash, k.squash || 1); }
  const need = y + top * (squash - 1);
  return need > 0.02 ? Math.max(0, Math.min(1, (limit - top) / need)) : 1;
}

const lerp = (a, b, t) => a + (b - a) * t;

/**
 * Animator: samples the avatar's current action, cross-fades between actions
 * and drives automatic blinking. pose(now) is memoized per timestamp, so
 * several renderers can share one animator.
 */
export class Animator {
  constructor(avatar, { blendMs = 200 } = {}) {
    this.avatar = avatar;
    this.blendMs = blendMs;
    this.last = { ...POSE_DEFAULTS };
    this.from = null;
    this.blendStart = 0;
    this._now = -1;
    this.nextBlink = performance.now() + 2000;
    this.blinkUntil = 0;
    avatar.addEventListener('action', () => {
      this.from = { ...this.last };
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
    if (this.from) {
      const t = (now - this.blendStart) / this.blendMs;
      if (t >= 1) this.from = null;
      else {
        const e = ease(t);
        for (const p of PARAMS) pose[p] = lerp(this.from[p], pose[p], e);
      }
    }
    this.last = pose;
    return pose;
  }

  /** True while the eyes should be closed for a blink. */
  blinking(now = performance.now()) {
    if (now > this.nextBlink) {
      this.blinkUntil = now + 130;
      this.nextBlink = now + 2500 + Math.random() * 3500;
    }
    return now < this.blinkUntil;
  }
}
