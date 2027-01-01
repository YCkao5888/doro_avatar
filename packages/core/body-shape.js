// The one description of the character's silhouette. Pure math, no DOM and no
// Three.js: the 2D renderer projects it to an outline, the 3D renderer turns it
// into meshes, so both always show the same shape.
//
// Units: 1 = body radius. Coordinates here are relative to the body center,
// y up, z towards the viewer, x positive = right side of the picture.

import { U, faceLayout } from './face.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
/** Held items never make the character smaller than this share of its size (views with free space around, see bleed). */
export const HOLD_MIN = 0.75;
/** The body leans around this height above the floor (units), so the feet stay planted. */
export const TILT_PIVOT = 0.25;
/** 0 = feet planted, 1 = feet lean with the body: only once the character is in the air. */
export const footLean = y => smoothstep(0.05, 0.2, y);

const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// ---------- silhouette table ----------
// [normalized height, half width, half depth]; edit this to reshape the character.
const PROFILE = [
  [1, 0, 0], [0.975, 0.29, 0.27], [0.93, 0.49, 0.455], [0.86, 0.69, 0.64], [0.76, 0.875, 0.81],
  [0.64, 1.015, 0.94], [0.5, 1.12, 1.035], [0.36, 1.17, 1.08], [0.22, 1.19, 1.10], [0.08, 1.19, 1.10],
  [-0.06, 1.17, 1.08], [-0.18, 1.10, 1.02], [-0.28, 0.99, 0.92], [-0.37, 0.87, 0.82], [-0.45, 0.82, 0.78],
  [-0.56, 0.86, 0.82], [-0.68, 0.87, 0.83], [-0.79, 0.80, 0.76], [-0.88, 0.65, 0.62], [-0.95, 0.45, 0.42],
  [-0.985, 0.25, 0.24], [-1, 0, 0],
];
const HEAD_HALF = 1.19;   // widest value of the table
const DROOP = 0.03;       // how far the ends of the head hang down
const droop = xn => Math.abs(xn) ** 2.6; // mostly at the ends, the crown stays level
const FACE_YN = 0.08;     // face center: low on the head, for a big forehead
export const NECK_YN = -0.43; // where the head ends: scarf anchor and chin shade

// Monotone cubic (Fritsch-Carlson) over the polar angle, which keeps the poles round.
const TH = PROFILE.map(p => Math.acos(p[0]));
function pchip(ys) {
  const n = ys.length, d = [], m = [];
  for (let i = 0; i < n - 1; i++) d.push((ys[i + 1] - ys[i]) / (TH[i + 1] - TH[i]));
  m.push(d[0]);
  for (let i = 1; i < n - 1; i++) m.push(d[i - 1] * d[i] <= 0 ? 0 : 2 * d[i - 1] * d[i] / (d[i - 1] + d[i]));
  m.push(d[n - 2]);
  return th => {
    let i = 0;
    while (i < n - 2 && th > TH[i + 1]) i++;
    const h = TH[i + 1] - TH[i], t = clamp((th - TH[i]) / h, 0, 1), t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h * m[i] + (3 * t2 - 2 * t3) * ys[i + 1] + (t3 - t2) * h * m[i + 1];
  };
}
// Resampled and blurred a little: no visible bands where the table changes slope.
const SAMPLES = 180, BLUR = 3;
function smoothTable(ys) {
  const raw = pchip(ys), at = i => (i < 0 ? -raw(-i * Math.PI / SAMPLES) : i > SAMPLES ? -raw((2 * SAMPLES - i) * Math.PI / SAMPLES) : raw(i * Math.PI / SAMPLES));
  const tab = Array.from({ length: SAMPLES + 1 }, (_, i) => {
    let sum = 0, w = 0;
    for (let k = -3 * BLUR; k <= 3 * BLUR; k++) { const g = Math.exp(-0.5 * (k / BLUR) ** 2); sum += g * at(i + k); w += g; }
    return sum / w;
  });
  tab[0] = tab[SAMPLES] = 0;
  return th => {
    const q = clamp(th / Math.PI, 0, 1) * SAMPLES, i = Math.min(SAMPLES - 1, Math.floor(q)), t = q - i;
    const b = tab[i], c = tab[i + 1], a = i ? tab[i - 1] : -c, d = i < SAMPLES - 1 ? tab[i + 2] : -b;
    return b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
  };
}
const widthAt = smoothTable(PROFILE.map(p => p[1])), depthAt = smoothTable(PROFILE.map(p => p[2]));

/** Sizes and part positions derived from the body parameters. */
export function bodyLayout(body) {
  const rx = body.width, ry = 1.27 * body.height, legH = body.legLength * 0.6;
  const cy = ry + legH, face = faceLayout(body), fs = body.faceScale;
  const L = {
    rx, ry, legH, cy, top: cy + ry, headHalf: HEAD_HALF * rx,
    faceY: FACE_YN * ry,                               // face center
    eye: [face.ex * fs / U, FACE_YN * ry - face.ey * fs / U], // right eye
    eyeHalf: face.eyeHalf * fs / U,                    // half width of the widest eye part
    bulge: face.bulge || 0,
    shoulder: [0.74 * rx, -0.49 * ry, 0.42 * rx],
    foot: { x: 0.42 * rx, y: 0.12, z: 0.42 * rx, size: [0.30 * rx, 0.14, 0.34] },
    gill: [1.12 * rx - 0.06, 0.33 * ry, -0.08 * rx],
    neckY: NECK_YN * ry,
    belly: { y: -0.72 * ry, rx: 0.50 * rx * body.bellySize, ry: 0.33 * body.height * body.bellySize },
  };
  L.itemRise = Math.max(0, 1.5 * (ry - 1.27)); // tall held items grow with a tall body
  L.contact = holdContact(L, body);
  return L;
}

/** Surface point at polar angle theta (0 = top) and longitude phi (0 = front, + = picture right). */
export function surfacePoint(L, theta, phi) {
  const yn = Math.cos(theta), xn = widthAt(theta) * Math.sin(phi), c = Math.cos(phi);
  const x = xn * L.rx, y = yn * L.ry - DROOP * L.ry * smoothstep(-0.25, 0.15, yn) * droop(xn);
  let z = depthAt(theta) * c * L.rx;
  if (L.bulge && c > 0) z += L.bulge * Math.min(1, c * 3) * Math.exp(-((Math.abs(x) - L.eye[0]) ** 2 + (y - L.eye[1]) ** 2) / 0.0576);
  return [x, y, z];
}

/** Where a small mark sits on the head: polar angle from the top, towards a side. */
export const MARK_THETA = 0.8;

/** Outward unit normal of the surface. */
export function surfaceNormal(L, theta, phi) {
  if (theta < 1e-3) return [0, 1, 0];
  if (theta > Math.PI - 1e-3) return [0, -1, 0];
  const e = 1e-3, a = surfacePoint(L, theta - e, phi), b = surfacePoint(L, theta + e, phi);
  const c = surfacePoint(L, theta, phi - e), d = surfacePoint(L, theta, phi + e);
  const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [d[0] - c[0], d[1] - c[1], d[2] - c[2]];
  const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const l = Math.hypot(...n) || 1;
  return n.map(k => k / l);
}

/** [theta, phi] of the front surface seen at (x, y); clamps to the silhouette. */
export function surfaceAt(L, x, y) {
  let lo = 0, hi = Math.PI;
  const xn = x / L.rx;
  for (let i = 0; i < 30; i++) {
    const th = (lo + hi) / 2, yn = Math.cos(th);
    if (yn * L.ry - DROOP * L.ry * smoothstep(-0.25, 0.15, yn) * droop(xn) > y) lo = th; else hi = th;
  }
  const th = (lo + hi) / 2;
  return [th, Math.asin(clamp(xn / (widthAt(th) || 1e-6), -1, 1))];
}

/** Half width / half depth at normalized height yn. */
export const bodyWidth = (L, yn) => widthAt(Math.acos(yn)) * L.rx;
export const bodyDepth = (L, yn) => depthAt(Math.acos(yn)) * L.rx;

/** Outline as a closed list of [x, y], clockwise from the top. */
export function outlinePoints(L, n = 28) {
  const right = [];
  for (let i = 1; i < n; i++) { const [x, y] = surfacePoint(L, Math.PI * i / n, Math.PI / 2); right.push([x, y]); }
  return [[0, L.ry], ...right, [0, -L.ry], ...right.reverse().map(([x, y]) => [-x, y])];
}

/** Smooth SVG path (Catmull-Rom as beziers) through points in units; y is flipped to SVG. */
export function smoothPath(pts, closed = false) {
  const n = pts.length, f = v => +(v * U).toFixed(2), p = (x, y) => `${f(x)},${f(-y)}`;
  const at = i => (closed ? pts[(i + n) % n] : pts[clamp(i, 0, n - 1)]);
  let d = `M ${p(...pts[0])}`;
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const a = at(i - 1), b = at(i), c = at(i + 1), e = at(i + 2);
    d += ` C ${p(b[0] + (c[0] - a[0]) / 6, b[1] + (c[1] - a[1]) / 6)} ${p(c[0] - (e[0] - b[0]) / 6, c[1] - (e[1] - b[1]) / 6)} ${p(...c)}`;
  }
  return closed ? d + ' Z' : d;
}

// ---------- limbs ----------
/** Gill finger: [distance from root, radius] list from root to round tip. */
export function gillProfile(len, r) {
  const out = [], root = 0.08;
  for (let i = 0; i < 8; i++) {
    const t = i / 8, s = 1 - t;
    out.push([3 * s * s * t * 0.4 * len + 3 * s * t * t * 0.7 * len + t * t * t * (len - r), s * s * s * root + (1 - s * s * s) * r]);
  }
  for (let i = 0; i <= 8; i++) { const a = i / 8 * Math.PI / 2; out.push([len - r + r * Math.sin(a), r * Math.cos(a)]); }
  return out;
}
/** Three gill fingers per side: [angle in degrees above horizontal, length, radius]. */
export const gillFingers = body => [[38, 0.52], [2, 0.58], [-34, 0.48]].map(([a, l]) => [a, l * body.gillSize, 0.135 * body.gillSize]);

const HAND_R = 0.15, SHOULDER_R = 0.12;
/** Arm: [distance from shoulder, radius]. Only the part between shoulder and hand stretches. */
export function armProfile(len) {
  const out = [];
  for (let i = 0; i < 5; i++) { const a = i / 5 * Math.PI / 2; out.push([-SHOULDER_R * Math.cos(a), SHOULDER_R * Math.sin(a)]); }
  const a0 = 85 * Math.PI / 180, s1 = Math.max(0.02, len - HAND_R * Math.cos(a0)), r1 = HAND_R * Math.sin(a0);
  for (let i = 0; i < 5; i++) out.push([s1 * i / 5, lerp(SHOULDER_R, r1, i / 5)]);
  for (let i = 0; i <= 12; i++) { const a = lerp(a0, Math.PI, i / 12); out.push([len - HAND_R * Math.cos(a), HAND_R * Math.sin(a)]); }
  return out;
}

/** Tail as rings along a curve: { c: center, t: tangent, r: radius }. `flare`: wider root that melts into the body (3D). */
export function tailRings(L, body, flare = false) {
  const k = body.tailLength / 0.95, radii = flare ? [0.38, 0.31, 0.26, 0.20, 0.17, 0.10] : [0.24, 0.24, 0.22, 0.20, 0.17, 0.10];
  const root = [-0.40, -0.55, -0.50], ctrl = [-1.05, -0.72, -0.60], tip = [-1.25, -0.35, -0.50];
  const P = [root, root.map((v, i) => v + (ctrl[i] - v) * k), root.map((v, i) => v + (tip[i] - v) * k)]
    .map(([x, y, z]) => [x * L.rx, y * L.ry, z * L.rx]);
  const rings = [];
  for (let i = 0; i <= 16; i++) {
    const t = i / 16, s = 1 - t, q = t * 5, j = Math.min(4, Math.floor(q));
    const c = P[0].map((_, a) => s * s * P[0][a] + 2 * s * t * P[1][a] + t * t * P[2][a]);
    const g = P[0].map((_, a) => s * (P[1][a] - P[0][a]) + t * (P[2][a] - P[1][a])), l = Math.hypot(...g);
    rings.push({ c, t: g.map(v => v / l), r: lerp(radii[j], radii[j + 1], q - j) });
  }
  const e = rings[rings.length - 1];
  for (let i = 1; i <= 6; i++) { const a = i / 6 * Math.PI / 2; rings.push({ c: e.c.map((v, n) => v + e.t[n] * e.r * Math.sin(a)), t: e.t, r: Math.max(1e-4, e.r * Math.cos(a)) }); }
  return rings;
}

// ---------- arm solver (shared by 2D and 3D) ----------
const RAD = Math.PI / 180;
const HOLD_LIFT = 0.09;   // hand center above the skin while touching the head
const STRETCH = 2.1;      // longest arm, relative to armLength: only to reach the head
const RAISE_STRETCH = 1.7; // a freely raised arm
const POINT_STRETCH = 2.1; // an arm that points at something
const SLIDE = 0.35;       // how far the shoulder may follow a hand that cannot reach

/** Arm that puts the hand on the side of the face, whatever the body shape. */
function holdContact(L, body) {
  const [sx, sy, sz] = L.shoulder, max = STRETCH * body.armLength;
  // next to the eyes, never on them; with eyes at the very ends of the head, just below them
  const beside = L.eye[0] + L.eyeHalf + HAND_R + 0.05, below = beside > 1.1 * L.rx;
  const x = below ? L.eye[0] : Math.max(0.92 * L.rx, beside);
  let y = below ? L.eye[1] - 1.2 * L.eyeHalf - HAND_R - 0.02 : 0.10 * L.ry;
  for (; ; y -= 0.04) {
    let q, n, tx = x, ty = y;
    for (let i = 0; i < 8; i++) {
      const [th, ph] = surfaceAt(L, tx, ty);
      q = surfacePoint(L, th, ph); n = surfaceNormal(L, th, ph);
      tx = x - n[0] * HOLD_LIFT; ty = y - n[1] * HOLD_LIFT;
    }
    const d = [0, 1, 2].map(i => q[i] + n[i] * HOLD_LIFT - L.shoulder[i]), dist = Math.hypot(...d);
    if (dist > max + SLIDE && y > sy + 0.1) continue; // out of reach: lower on the head
    const len = Math.min(dist, max), slide = Math.min(SLIDE, dist - len);
    return {
      angle: Math.atan2(d[0], -d[1]) / RAD, lean: Math.asin(d[2] / dist) / RAD, len,
      slide: d.map(v => v / dist * slide),
    };
  }
}

/**
 * Pose of one arm. `raise` is the armL/armR pose value, `hold` 0..1 pulls the
 * hand onto the head, `item` is the equipped item definition (or null).
 * `side` and the body's lean keep the hand above the floor and a pointing arm on its target.
 * `at` { R, L }: a place to put the hand on (from the body center, x to the right of the picture), as far as reachR / reachL say.
 * Returns values for the right side; mirror x and angle for the left:
 *   shoulder [x, y, z], angle (deg from hanging, outwards), lean (deg towards viewer), len
 */
export function solveArm(L, body, raise, hold, item, side = 1, { tilt = 0, pitch = 0, aim = 90, pointL = 0, pointR = 0, reachL = 0, reachR = 0, at, near } = {}) {
  const base = body.armLength, up = item?.orient === 'upright', point = side > 0 ? pointR : pointL;
  if (up) raise = lerp(raise, 100, point); // a sign or umbrella is held out, it does not aim
  let angle, len, lean;
  if (up) { angle = 62 + raise * 0.3; len = base * 0.72 / 0.27; lean = 8; }
  else {
    const t = smoothstep(60, 120, raise);
    angle = (raise <= 100 ? raise : 100 + (raise - 100) * 0.3) + 6;
    len = base * lerp(1, RAISE_STRETCH, t); lean = lerp(8, 15, t);
    angle = lerp(angle, aim + side * tilt, Math.min(1, point / 0.8)); // below 1 the hand draws back, still on target
    len = lerp(len, base * POINT_STRETCH, point); lean = lerp(lean, 12, point);
    // a hanging hand rests on the floor instead of going through it, also while the body leans
    const st = Math.sin(tilt * RAD), ct = Math.cos(tilt * RAD), sp = Math.sin(pitch * RAD), cp = Math.cos(pitch * RAD);
    const upright = (x, y, z) => (y * ct - x * st) * cp - z * sp;
    const cl = Math.cos(lean * RAD), down = -upright(side * Math.sin(angle * RAD) * cl, -Math.cos(angle * RAD) * cl, Math.sin(lean * RAD));
    const room = TILT_PIVOT + upright(side * L.shoulder[0], L.shoulder[1] + L.cy - TILT_PIVOT, L.shoulder[2]) - HAND_R;
    if (down > 0.05) len = Math.min(len, Math.max(0.05, room / down));
  }
  const h = item ? 0 : clamp(hold || 0, 0, 1), c = L.contact, r = at ? clamp(side > 0 ? reachR : reachL, 0, 1) : 0;
  if (r > 0) { // however short the arm is: it is always long enough for its own prop
    const from = [L.shoulder[0] + (near?.[side > 0 ? 'R' : 'L'] || 0) * r, L.shoulder[1], L.shoulder[2]]; // 2D, turned to the side: the shoulder is elsewhere
    const to = at[side > 0 ? 'R' : 'L'], d = [side * to[0] - from[0], to[1] - L.shoulder[1], to[2] - L.shoulder[2]], dist = Math.max(0.05, Math.hypot(...d));
    return { angle: lerp(angle, Math.atan2(d[0], -d[1]) / RAD, r), lean: lerp(lean, Math.asin(d[2] / dist) / RAD, r), len: lerp(len, dist, r), shoulder: from };
  }
  return {
    angle: lerp(angle, c.angle, h), lean: lerp(lean, c.lean, h), len: lerp(len, c.len, h),
    shoulder: L.shoulder.map((v, i) => v + c.slide[i] * h),
  };
}

/** Hats swing by this part of the pose's `sway`, around this height of the head (y / ry), so they slide over it. */
export const HAT_SWAY = 0.6, HAT_PIVOT = 0.2;
/** Swing of a held item: freely outwards, only a little towards the head (an umbrella would cut into it). */
export const itemSway = (sway, side) => sway * (sway * side < 0 ? 0.2 : 1);
/** Scale of the head anchor. Items made to hug the head ("fit": "head") follow its height, too. */
export const headScale = (body, item) => [body.width, item?.fit === 'head' ? body.height : body.width];

/** How far a hat with this "rim" radius sinks (units) until the rim touches the head, whatever its shape. */
export function headSink(L, body, item) {
  if (!item?.rim) return 0;
  const x = Math.min(item.rim * body.width, bodyWidth(L, 0.3));
  let lo = 0.3, hi = 1;
  for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; if (bodyWidth(L, m) > x) lo = m; else hi = m; }
  return (1 - lo) * L.ry;
}

/** Where the floating effect goes (units, y from the feet): away from held items. */
export function effectAnchor(L, equipment) {
  const y = L.top + 0.36, x = 1.05 * L.rx;
  if (equipment.handR && equipment.handL) return [0, y + (equipment.head ? 0.7 : 0.15)];
  return [equipment.handR ? -x : x, y];
}

// ---------- shared decoration ----------
export const GLASSES_X = 0.42; // lens center used by the face items' drawings; stretched to the real eye distance
/** Optional spots [x / rx, y / ry, radius], away from the face. */
export const SPOTS = [[0.62, 0.74, 0.09], [0.86, 0.60, 0.055], [-0.70, 0.72, 0.06], [-0.95, 0.42, 0.075], [0.72, -0.42, 0.07]];
/** Two short toe lines on a bare foot: x as a part of the foot's half width. */
export const TOES = { x: 0.34 };
/** Optional highlight stroke on the head [x / rx, y / ry]. */
export const SHINE = [[-1.02, 0.60], [-0.88, 0.74], [-0.68, 0.83], [-0.48, 0.87]];
