// Things an action brings along: a desk with a keyboard, a bicycle, its passengers. Pure math, no DOM and no
// Three.js: both renderers draw the same list of parts (character/packs/props.*.json) and put hands and feet
// on the same points. They come and go with the action and are never part of how the character is dressed.
//
// The pack is written in px like all drawings: 50 = 1 unit, x right, y down, 0,0 = on the floor under the rider.
// `w` is the way towards the viewer. A prop with "view": "side" is seen from its side: x is the way it goes.

import { U } from './face.js';
import { bodyDepth, bodyLayout } from './body-shape.js';

const BELLY = 0; // height (-1..1) where the belly comes out furthest
const SHOULDER = 32; // height of the shoulders above the saddle the packs are drawn for, px

/** The prop an action uses, for one rider: the character itself (0) or a passenger (1, 2...). */
export function sceneOf(character, action, body, rider = 0) {
  const id = character.actions[action]?.prop, prop = id && character.props?.[id];
  if (!prop) return null;
  const def = rider ? prop.riders?.[rider - 1] : prop;
  if (!def) return null;
  const L = bodyLayout(body), side = prop.view === 'side';
  // a wide character gets a bigger bicycle (passengers come with it), a low one a small desk
  const size = rider ? 1 : side ? body.width : Math.max(0.7, Math.min(1.2, body.width, body.height));
  const belly = b => bodyDepth(b, BELLY) * U;
  return {
    id, def, size, rider, side, tip: def.tip || 0, yaw: prop.yaw || 0, twist: prop.twist || 0,
    lift: def.seat ? Math.max(0, def.seat * size / U / (rider ? body.scale : 1) - L.legH) : 0, // the belly rests on the saddle
    push: side ? 0 : Math.max(0, belly(L) - belly(bodyLayout({ ...body, width: 1, height: 1 })) * size), // px (of the character) a desk moves towards the viewer, clear of a big belly
    grip: side && !rider ? Math.max(-28, Math.min(24, (L.ry + L.shoulder[1]) * U / size - SHOULDER)) : 0, // px the handlebar moves up, to stay below the face
  };
}

/** Length of the crank and where it turns, as units of the character: [x, y] up. */
const units = (S, [x, y], body) => { const k = S.size / U / (S.rider ? body.scale : 1); return [x * k, -y * k]; };

/**
 * Where the hands go, in units above the floor: { R, L }, each [x, y, w]. `flat`: as drawn in 2D, where the
 * character always faces the viewer; otherwise as in 3D, with [forward, up, to the right of the picture].
 */
export function handsAt(S, P, body, flat) {
  // handLZ / handRZ: over the desk towards the viewer, seen from above in 2D
  const h = (!flat && S.def.hands3d) || S.def.hands, slope = S.def.flat || 0, k = S.size / U / (S.rider ? body.scale : 1), out = {};
  for (const [i, s] of ['R', 'L'].entries()) {
    const [x, y] = units(S, h[i], body);
    out[s] = [x + P[`hand${s}X`] * k, y - P[`hand${s}Y`] * k - (flat ? P[`hand${s}Z`] * slope * k : 0) + S.grip * k, (h[i][2] || 0) * k + (flat ? 0 : P[`hand${s}Z`] * k) + (flat ? 0 : S.push / U)];
  }
  return out;
}

/** Middle of each foot on its pedal, like handsAt(); null without pedals. */
export function feetAt(S, P, body, flat) {
  const c = S.def.crank; if (!c) return null;
  const k = S.size / U / (S.rider ? body.scale : 1), [x, y] = units(S, c.at, body), out = {}, r = c.r * k;
  for (const [s, side] of [['R', 1], ['L', -1]]) {
    const a = P.pedal * Math.PI / 180, px = x + side * r * Math.cos(a), py = y - side * r * Math.sin(a) + 0.1;
    out[s] = flat ? [px + side * 0.05, py, 0] : [px, py, side * c.apart * k];
  }
  return out;
}

/** How far parts marked "rise" move up (px of the pack), so a roof clears the head and whatever is worn on it. */
export const riseOf = (S, top) => (S.def.roof ? Math.max(-40, (S.lift + top) * U / S.size + 8 - S.def.roof) : 0);

/** A part as it is drawn: "rise" and "grip" say above which height (px) its points move along with the roof or the handlebar. */
export function fitted(p, rise, grip = 0) {
  const by = p.rise ? rise : p.grip ? grip : 0;
  return by ? { ...p, path: p.path && raisePath(p.path, p.rise || p.grip, by), at: p.path ? p.at : p.at && [p.at[0], p.at[1] - by] } : p;
}

/** Same path with every point above `from` (px, up) moved up by `by`. */
export const raisePath = (d, from, by) => d.replace(/(-?[\d.]+),(-?[\d.]+)/g, (m, x, y) => (-y >= from ? `${x},${(y - by).toFixed(2)}` : m));

/** Size and shift that bring [left, right, top] (units) into the room there is; nothing changes when it fits. */
export function fitScene([x0, x1, top], [left, right, high]) {
  const k = Math.min(1, (right - left) / (x1 - x0), high / top);
  return [k, Math.max(left - x0 * k, Math.min(0, right - x1 * k))];
}

/** Colors of a passenger: a ready-made set that differs from the others on board. */
export function passengerPalette(character, palette, n) {
  const sets = Object.values(character.themes || {}).map(t => ({ ...palette, ...t.palette })).filter(p => p.primary.toLowerCase() !== palette.primary.toLowerCase());
  return sets.length ? sets[(n - 1) % sets.length] : { ...palette, primary: palette.accent, accent: palette.primary };
}
