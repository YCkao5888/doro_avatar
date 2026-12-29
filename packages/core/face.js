// Face and effect drawing as SVG markup. Shared by both renderers:
// the 2D renderer inlines it, the 3D renderer paints it onto the body texture.
// Coordinates: face center at (0,0), 50px = one body radius (U).
//
// To add a new eye/mouth style: add a case below and use its name in an
// expressions pack. Nothing else needs to change.

import { isCool } from './color.js';

export const U = 50;
export const FACE_BOX = [-90, -60, 180, 120]; // viewBox that contains every face part

export const EYE_STYLES = ['lazy', 'panic', 'dot', 'blank', 'wide', 'happy', 'closed', 'sleepy', 'derp', 'spiral', 'heart', 'star', 'wink', 'x', 'line'];
export const MOUTH_STYLES = ['dull', 'tremble', 'smile', 'grin', 'open', 'o', 'flat', 'frown', 'wavy', 'cat', 'tongue'];
export const EFFECTS = ['question', 'exclaim', 'zzz', 'anger', 'heart', 'music', 'sparkle', 'idea'];

const BLINKABLE = new Set(['lazy', 'panic', 'dot', 'blank', 'wide', 'sleepy']);

// ---------- face proportions (px, before eyeSize / mouthWidth) ----------
const FACE = {
  ex: 15.2, w: 8, mouthY: 4, line: 2.4, eyeHalf: 9.6, sweat: [9, -19], bulge: 0,
  lazy: { rx: 5.2, ry: 5.6, lid: 7, lidW: 2.4, drop: 0.8, sag: 4 },
  panic: { rx: 8.5, ry: 10, dx: 1.8, dy: 1.6, r: 2.1 },
  dull: w => `M ${-0.55 * w},0 Q 0,0.6 ${0.55 * w},1.2`,
  tremble: w => `M ${-0.7 * w},3 Q ${-0.35 * w},0.5 0,2 Q ${0.35 * w},3.5 ${0.7 * w},2 Q ${0.9 * w},9 ${0.35 * w},9.5 Q 0,8 ${-0.35 * w},10 Q ${-0.9 * w},9.5 ${-0.7 * w},3 Z`,
  tooth: { x: 0.28, w: 4.5, h: 5.5, lean: 1.2, dull: 1, tremble: 9 },
};
const EYE_Y = -4;

/** Food is held just below the mouth (px from the face center). */
export const FOOD_Y = FACE.mouthY + 5;
/** Size of food that is partly eaten: item param `left`, 1..0. */
export const foodScale = (params = {}) => 0.4 + 0.6 * Math.max(0, Math.min(1, params.left ?? 1));

/** Positions the rest of the character depends on (glasses, hands): eye center and widest eye half width, px. */
export function faceLayout(body) {
  // keep the eyes on the head when the body is slim
  const max = 0.72 * 1.3 * U * body.width / body.faceScale;
  return { ex: Math.min(FACE.ex * body.eyeSpacing, max), ey: EYE_Y, eyeHalf: FACE.eyeHalf * body.eyeSize, bulge: FACE.bulge };
}

function eye(style, x, y, s, p, side, half = false) {
  if (half && style !== 'lazy') return `<g transform="translate(0,${y * 0.5}) scale(1,0.5)">${eye(style, x, y, s, p, side)}</g>`;
  const ink = p.eye, o = p.outline, lw = FACE.line;
  switch (style) {
    case 'lazy':
    default: {
      // heavy straight lid over a half-round pupil: awake, but not in a hurry
      const e = FACE.lazy, yl = y - 1 + (side > 0 ? e.drop : 0);
      return `<g transform="rotate(${side * e.sag} ${x} ${yl})"><path d="M ${x - e.rx * s},${yl} A ${e.rx * s},${e.ry * s * (half ? 0.45 : 1)} 0 0 0 ${x + e.rx * s},${yl} Z" fill="${ink}"/>` +
        `<path d="M ${x - e.lid * s},${yl} L ${x + e.lid * s},${yl}" stroke="${ink}" stroke-width="${e.lidW}" stroke-linecap="round"/></g>`;
    }
    case 'panic': {
      // tiny pupils that do not agree on where to look
      const e = FACE.panic;
      return `<ellipse cx="${x}" cy="${y}" rx="${e.rx * s}" ry="${e.ry * s}" fill="#FFFBEF" stroke="${ink}" stroke-width="2"/>` +
        `<circle cx="${x + side * e.dx * s}" cy="${y + side * e.dy * s}" r="${e.r * s}" fill="${ink}"/>`;
    }
    case 'blank':
      return `<circle cx="${x}" cy="${y}" r="${3.2 * s}" fill="${ink}"/>`;
    case 'wide':
      return `<circle cx="${x}" cy="${y}" r="${7.5 * s}" fill="#FFFBEF" stroke="${ink}" stroke-width="2"/>` +
        `<circle cx="${x}" cy="${y + 0.5}" r="${2.8 * s}" fill="${ink}"/>`;
    case 'happy':
      return `<path d="M ${x - 6 * s},${y + 2.5} Q ${x},${y - 7 * s} ${x + 6 * s},${y + 2.5}" stroke="${ink}" stroke-width="${lw}" fill="none" stroke-linecap="round"/>`;
    case 'closed':
      return `<path d="M ${x - 6 * s},${y} Q ${x},${y + 5 * s} ${x + 6 * s},${y}" stroke="${ink}" stroke-width="${lw}" fill="none" stroke-linecap="round"/>`;
    case 'line':
      return `<path d="M ${x - 6 * s},${y} L ${x + 6 * s},${y}" stroke="${ink}" stroke-width="${lw}" stroke-linecap="round"/>`;
    case 'spiral': {
      let d = `M ${x},${y}`;
      for (let a = 0; a < Math.PI * 5; a += 0.35) {
        const r = 0.75 * a * s;
        d += ` L ${(x + Math.cos(a * side) * r).toFixed(1)},${(y + Math.sin(a) * r).toFixed(1)}`;
      }
      return `<path d="${d}" stroke="${ink}" stroke-width="2" fill="none" stroke-linecap="round"/>`;
    }
    case 'heart':
      return `<path transform="translate(${x},${y}) scale(${s})" d="M 0,6 C -10,-1 -8,-10 -3,-9 C -1,-9 0,-7 0,-5 C 0,-7 1,-9 3,-9 C 8,-10 10,-1 0,6 Z" fill="#ff4f7b" stroke="${o}" stroke-width="1.2"/>`;
    case 'star': {
      const pts = [];
      for (let i = 0; i < 10; i++) {
        const r = (i % 2 ? 3.6 : 8.5) * s, a = -Math.PI / 2 + i * Math.PI / 5;
        pts.push(`${(x + Math.cos(a) * r).toFixed(1)},${(y + Math.sin(a) * r).toFixed(1)}`);
      }
      return `<polygon points="${pts.join(' ')}" fill="#ffd84d" stroke="${o}" stroke-width="1.5" stroke-linejoin="round"/>`;
    }
    case 'x':
      return `<path d="M ${x - 6 * s},${y - 6 * s} L ${x + 6 * s},${y + 6 * s} M ${x + 6 * s},${y - 6 * s} L ${x - 6 * s},${y + 6 * s}" stroke="${ink}" stroke-width="3" stroke-linecap="round"/>`;
    case 'wink':
      return side > 0 ? eye('happy', x, y, s, p, side) : eye('dot', x, y, s, p, side);
    case 'sleepy': {
      // half-closed lid: the "meh" look
      // lid covers only the top of the eye (exact cap of the ellipse), so no box shows on shaded skin
      const rx = 5 * s, ry = 6.4 * s, yl = y - 0.2 * ry;
      const hw = rx * Math.sqrt(1 - ((yl - y) / ry) ** 2) + 0.6;
      return `<g transform="rotate(${side * 8} ${x} ${yl})"><ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="${ink}"/>` +
        `<circle cx="${x + 1.5 * s}" cy="${y + 1.6 * s}" r="${1.3 * s}" fill="#fff"/>` +
        `<path d="M ${x - hw},${yl} A ${rx + 0.6} ${ry + 0.6} 0 0 1 ${x + hw},${yl} Z" fill="${p.primary}"/>` +
        `<path d="M ${x - rx - 2},${yl + 0.5} Q ${x},${yl - 1.5} ${x + rx + 2},${yl + 0.5}" stroke="${ink}" stroke-width="2.6" fill="none" stroke-linecap="round"/></g>`;
    }
    case 'derp': {
      // mismatched eyes: one small looking up, one big looking down
      const big = side > 0, r = (big ? 8.5 : 6.2) * s, pr = (big ? 3.8 : 2.4) * s;
      const ox = big ? 2.2 * s : -1.6 * s, oy = big ? 2.6 * s : -2.4 * s;
      return `<circle cx="${x}" cy="${y}" r="${r}" fill="#fff" stroke="${o}" stroke-width="2.2"/>` +
        `<circle cx="${x + ox}" cy="${y + oy}" r="${pr}" fill="${ink}"/>` +
        `<circle cx="${x + ox + pr * 0.35}" cy="${y + oy - pr * 0.4}" r="${pr * 0.35}" fill="#fff"/>`;
    }
    case 'dot':
      return `<ellipse cx="${x}" cy="${y}" rx="${3.8 * s}" ry="${4.6 * s}" fill="${ink}"/>` +
        `<circle cx="${x + 1.2 * s}" cy="${y - 1.7 * s}" r="${1.2 * s}" fill="#fff"/>`;
  }
}

/** y of the default smile curve at x (quadratic bezier from -w..w). */
function smileY(x, y0, w) {
  const t = (x + w) / (2 * w), a = y0 - 2, c = y0 + w * 0.55;
  return (1 - t) * (1 - t) * a + 2 * t * (1 - t) * c + t * t * a;
}

/** One small crooked tooth poking up from the lower lip, leaning outwards. */
function tooth(style, y, w, p) {
  const T = FACE.tooth, x = T.x * w;
  const by = { dull: y + T.dull, tremble: y + T.tremble, smile: smileY(x, y, w), tongue: smileY(x, y, w), flat: y + 2, cat: y + 2.5, wavy: y + 2.5, frown: y + 1 }[style];
  if (by === undefined) return '';
  return `<path d="M ${x - T.w / 2},${by + 0.6} L ${x + T.lean},${by - T.h} L ${x + T.w / 2},${by + 0.6} Z" fill="#fffaf0" stroke="${p.eye}" stroke-width="1.2" stroke-linejoin="round"/>`;
}

function mouth(style, y, w, p) {
  const ink = p.eye, lw = FACE.line, dark = '#5B2A35', tongue = '#D98A84';
  const line = d => `<path d="${d}" stroke="${ink}" stroke-width="${lw}" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`;
  switch (style) {
    case 'dull': return `<g transform="translate(0,${y})">${line(FACE.dull(w))}</g>`;
    case 'tremble':
      return `<path transform="translate(0,${y})" d="${FACE.tremble(w)}" fill="${dark}" stroke="${ink}" stroke-width="2" stroke-linejoin="round"/>`;
    case 'grin':
      return `<path d="M ${-w * 0.9},${y - 2} Q 0,${y - 3} ${w * 0.9},${y - 2} Q ${w * 0.75},${y + w * 0.85} 0,${y + w * 0.85} Q ${-w * 0.75},${y + w * 0.85} ${-w * 0.9},${y - 2} Z" fill="${dark}" stroke="${ink}" stroke-width="2" stroke-linejoin="round"/>` +
        `<ellipse cx="0" cy="${y + w * 0.55}" rx="${w * 0.42}" ry="${w * 0.17}" fill="${tongue}"/>`;
    case 'open':
      return `<path d="M ${-w * 0.7},${y - 1} Q 0,${y + w * 1.5} ${w * 0.7},${y - 1} Q 0,${y + 1.5} ${-w * 0.7},${y - 1} Z" fill="${dark}" stroke="${ink}" stroke-width="2" stroke-linejoin="round"/>` +
        `<ellipse cx="0" cy="${y + w * 0.5}" rx="${w * 0.24}" ry="${w * 0.13}" fill="${tongue}"/>`;
    case 'o':
      return `<ellipse cx="0" cy="${y + 2.5}" rx="3" ry="3.8" fill="${dark}" stroke="${ink}" stroke-width="2"/>`;
    case 'flat': return line(`M ${-w * 0.5},${y + 1.5} L ${w * 0.5},${y + 1.5}`);
    case 'frown': return line(`M ${-w * 0.6},${y + 4} Q 0,${y - 3} ${w * 0.6},${y + 4}`);
    case 'wavy': {
      let d = `M ${-w * 0.75},${y + 2}`;
      for (let i = 1; i <= 6; i++) d += ` L ${(-w * 0.75 + i * w * 0.25).toFixed(1)},${y + (i % 2 ? -0.5 : 3)}`;
      return line(d);
    }
    case 'cat': return line(`M ${-w * 0.7},${y} Q ${-w * 0.35},${y + 5} 0,${y} Q ${w * 0.35},${y + 5} ${w * 0.7},${y}`);
    case 'tongue': // tongue on the left, the tooth is on the right
      return `<path d="M ${-w * 0.55},${y + w * 0.1} Q ${-w * 0.42},${y + w * 0.9} ${-w * 0.02},${y + w * 0.2}" fill="${tongue}" stroke="${ink}" stroke-width="2"/>` + mouth('smile', y, w, p);
    case 'smile':
    default: return line(`M ${-w},${y - 2} Q 0,${y + w * 0.55} ${w},${y - 2}`);
  }
}

function brows(style, ex, y, p) {
  const line = d => `<path d="${d}" stroke="${p.eye}" stroke-width="${FACE.line}" fill="none" stroke-linecap="round"/>`;
  const h = 5.5;
  switch (style) {
    case 'angry': return line(`M ${-ex - h},${y - 3} L ${-ex + h},${y + 2.5} M ${ex + h},${y - 3} L ${ex - h},${y + 2.5}`);
    case 'sad': return line(`M ${-ex - h},${y + 2.5} L ${-ex + h},${y - 3} M ${ex + h},${y + 2.5} L ${ex - h},${y - 3}`);
    case 'raised': return line(`M ${-ex - h},${y} Q ${-ex},${y - 5.5} ${-ex + h},${y} M ${ex - h},${y} Q ${ex},${y - 5.5} ${ex + h},${y}`);
    default: return '';
  }
}

const drop = (x, y, p, s = 1) =>
  `<path transform="translate(${x},${y}) scale(${s})" d="M 0,-8 Q 6,0 4,4 A 4.5,4.5 0 1,1 -4,4 Q -6,0 0,-8 Z" fill="#C4EBFF" stroke="${p.outline}" stroke-width="1.8"/>`;

/** Inner SVG markup of a face (no <svg> wrapper). blink: true, or [left, right] with 1 = half shut, 2 = shut. */
export function faceSVG(expr, { palette, body, features = {}, blink = false }) {
  const s = body.eyeSize, { ex, ey } = faceLayout(body), w = FACE.w * body.mouthWidth, my = FACE.mouthY;
  const lids = blink && BLINKABLE.has(expr.eyes) ? (blink === true ? [2, 2] : blink) : [0, 0];
  let out = '';
  // chubby cheeks: always a faint flush, stronger when the expression asks for blush
  const flush = expr.blush ? 0.95 : isCool(palette.primary) ? 0.85 : 0.55; // thin pink over blue skin would turn purple
  for (const k of [-1, 1]) out += `<ellipse cx="${k * (ex + 7)}" cy="8" rx="6" ry="3.6" fill="${palette.cheek}" opacity="${flush}"/>`;
  for (const [i, k] of [-1, 1].entries()) out += eye(lids[i] === 2 ? 'closed' : expr.eyes, k * ex, ey, s, palette, k, lids[i] === 1);
  out += brows(expr.brows, ex, ey - 12 * s, palette);
  if (features.nostrils) out += [-2.5, 2.5].map(x => `<ellipse cx="${x}" cy="${my - 8.5}" rx="1" ry="0.8" fill="${palette.eye}" opacity="0.7"/>`).join('');
  out += mouth(expr.mouth, my, w, palette);
  if (features.tooth) out += tooth(expr.mouth, my, w, palette);
  if (expr.tear) out += drop(ex + 1, ey + 12, palette, 0.7);
  if (expr.sweat) out += drop(ex + FACE.sweat[0], ey + FACE.sweat[1], palette, 0.8);
  const fs = body.faceScale;
  return fs === 1 ? out : `<g transform="scale(${fs})">${out}</g>`;
}

/** Cache key for a rendered face. */
export function faceKey(expr, { palette, body, features = {}, blink }) {
  return JSON.stringify([expr, BLINKABLE.has(expr.eyes) && blink, palette.eye, palette.outline, palette.cheek, palette.primary,
    body.eyeSize, body.eyeSpacing, body.mouthWidth, body.faceScale, body.width, !!features.tooth, !!features.nostrils]);
}

/** Inner SVG markup of an expression effect, centered at (0,0), roughly 60px. */
export function effectSVG(effect, palette = {}) {
  const o = palette.outline || '#2b3a4a';
  const txt = (t, x, y, size, fill) =>
    `<text x="${x}" y="${y}" font-size="${size}" font-weight="900" font-family="Arial Rounded MT Bold, Arial, sans-serif" text-anchor="middle" fill="${fill}" stroke="${o}" stroke-width="2.5" paint-order="stroke">${t}</text>`;
  switch (effect) {
    case 'question': return txt('?', 0, 14, 40, '#ffd84d');
    case 'exclaim': return txt('!', 0, 14, 42, '#ff6b6b');
    case 'zzz': return txt('Z', -10, 14, 26, '#a8c8ff') + txt('z', 10, -4, 18, '#a8c8ff');
    case 'music': return txt('♪', 0, 12, 36, '#8e7cf0');
    case 'heart':
      return `<path transform="scale(2.2)" d="M 0,6 C -10,-1 -8,-10 -3,-9 C -1,-9 0,-7 0,-5 C 0,-7 1,-9 3,-9 C 8,-10 10,-1 0,6 Z" fill="#ff4f7b" stroke="${o}" stroke-width="1.2"/>`;
    case 'anger':
      return `<g stroke="#e8344e" stroke-width="5" stroke-linecap="round" fill="none">` +
        `<path d="M -14,-4 Q -4,-4 -4,-14"/><path d="M 14,-4 Q 4,-4 4,-14"/><path d="M -14,4 Q -4,4 -4,14"/><path d="M 14,4 Q 4,4 4,14"/></g>`;
    case 'sparkle':
      return `<path d="M 0,-18 Q 2,-2 18,0 Q 2,2 0,18 Q -2,2 -18,0 Q -2,-2 0,-18 Z" fill="#ffe66d" stroke="${o}" stroke-width="2" stroke-linejoin="round"/>` +
        `<path transform="translate(16,-14) scale(0.4)" d="M 0,-18 Q 2,-2 18,0 Q 2,2 0,18 Q -2,2 -18,0 Q -2,-2 0,-18 Z" fill="#ffe66d" stroke="${o}" stroke-width="3"/>`;
    case 'idea':
      return `<circle cx="0" cy="-4" r="13" fill="#ffe66d" stroke="${o}" stroke-width="2.5"/>` +
        `<rect x="-6" y="8" width="12" height="8" rx="2" fill="#cfd8dc" stroke="${o}" stroke-width="2"/>` +
        `<path d="M -22,-16 L -17,-12 M 22,-16 L 17,-12 M 0,-26 L 0,-21" stroke="${o}" stroke-width="2.5" stroke-linecap="round"/>`;
    default: return '';
  }
}
