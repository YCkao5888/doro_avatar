// Face and effect drawing as SVG markup. Shared by both renderers:
// the 2D renderer inlines it, the 3D renderer paints it onto the body texture.
// Coordinates: face center at (0,0), 50px = one body radius (U).
//
// To add a new eye/mouth style: add a case below and use its name in an
// expressions pack. Nothing else needs to change.

export const U = 50;
export const FACE_BOX = [-90, -60, 180, 120]; // viewBox that contains every face part

export const EYE_STYLES = ['dot', 'blank', 'wide', 'happy', 'closed', 'sleepy', 'derp', 'spiral', 'heart', 'star', 'wink', 'x', 'line'];
export const MOUTH_STYLES = ['smile', 'grin', 'open', 'o', 'flat', 'frown', 'wavy', 'cat', 'tongue'];
export const EFFECTS = ['question', 'exclaim', 'zzz', 'anger', 'heart', 'music', 'sparkle', 'idea'];

const BLINKABLE = new Set(['dot', 'blank', 'wide', 'sleepy']);

function eye(style, x, y, s, p, side) {
  const ink = p.eye, o = p.outline;
  switch (style) {
    case 'blank':
      return `<circle cx="${x}" cy="${y}" r="${3.2 * s}" fill="${ink}"/>`;
    case 'wide':
      return `<circle cx="${x}" cy="${y}" r="${8.5 * s}" fill="#fff" stroke="${o}" stroke-width="2"/>` +
        `<circle cx="${x}" cy="${y + 1}" r="${4 * s}" fill="${ink}"/>` +
        `<circle cx="${x + 1.5 * s}" cy="${y - 1}" r="${1.4 * s}" fill="#fff"/>`;
    case 'happy':
      return `<path d="M ${x - 7 * s},${y + 3} Q ${x},${y - 7 * s} ${x + 7 * s},${y + 3}" stroke="${ink}" stroke-width="3.2" fill="none" stroke-linecap="round"/>`;
    case 'closed':
      return `<path d="M ${x - 7 * s},${y} Q ${x},${y + 5 * s} ${x + 7 * s},${y}" stroke="${ink}" stroke-width="3" fill="none" stroke-linecap="round"/>`;
    case 'line':
      return `<path d="M ${x - 7 * s},${y} L ${x + 7 * s},${y}" stroke="${ink}" stroke-width="3" stroke-linecap="round"/>`;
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
      return `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="${ink}"/>` +
        `<circle cx="${x + 1.5 * s}" cy="${y + 1.6 * s}" r="${1.3 * s}" fill="#fff"/>` +
        `<path d="M ${x - hw},${yl} A ${rx + 0.6} ${ry + 0.6} 0 0 1 ${x + hw},${yl} Z" fill="${p.primary}"/>` +
        `<path d="M ${x - rx - 2},${yl + 0.5} Q ${x},${yl - 1.5} ${x + rx + 2},${yl + 0.5}" stroke="${ink}" stroke-width="2.6" fill="none" stroke-linecap="round"/>`;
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
    default:
      // small glossy bead eye with two highlights
      return `<ellipse cx="${x}" cy="${y}" rx="${4.4 * s}" ry="${5.8 * s}" fill="${ink}"/>` +
        `<ellipse cx="${x + 1.3 * s}" cy="${y - 2.2 * s}" rx="${1.7 * s}" ry="${1.9 * s}" fill="#fff"/>` +
        `<circle cx="${x - 1.6 * s}" cy="${y + 2.4 * s}" r="${0.8 * s}" fill="#fff" opacity="0.8"/>`;
  }
}

/** y of the default smile curve at x (quadratic bezier from -w..w). */
function smileY(x, y0, w) {
  const t = (x + w) / (2 * w), a = y0 - 3, c = y0 + w * 0.55;
  return (1 - t) * (1 - t) * a + 2 * t * (1 - t) * c + t * t * a;
}

/** One crooked snaggle tooth poking up from the lower lip. */
function tooth(mouthStyle, y, w, p) {
  const closed = { smile: 1, flat: 1, cat: 1, wavy: 1, tongue: 1, frown: 1 };
  if (!closed[mouthStyle]) return '';
  const x = w * 0.38;
  const by = mouthStyle === 'smile' || mouthStyle === 'tongue' ? smileY(x, y, w) : mouthStyle === 'frown' ? y + 1 : y + 2.5;
  return `<path d="M ${x - 3.4},${by + 0.8} L ${x - 0.6},${by - 6.2} L ${x + 3.4},${by + 0.8} Z" fill="#fffaf0" stroke="${p.outline}" stroke-width="1.6" stroke-linejoin="round"/>`;
}

function mouth(style, y, w, p) {
  const ink = p.outline, dark = '#5b2a35', tongue = '#ff8fa3';
  switch (style) {
    case 'grin':
      return `<path d="M ${-w * 0.7},${y - 2} Q 0,${y - 4} ${w * 0.7},${y - 2} Q ${w * 0.6},${y + w * 0.75} 0,${y + w * 0.75} Q ${-w * 0.6},${y + w * 0.75} ${-w * 0.7},${y - 2} Z" fill="${dark}" stroke="${ink}" stroke-width="2.5" stroke-linejoin="round"/>` +
        `<ellipse cx="0" cy="${y + w * 0.5}" rx="${w * 0.35}" ry="${w * 0.18}" fill="${tongue}"/>`;
    case 'open':
      return `<path d="M ${-w * 0.55},${y} Q 0,${y + w * 1.0} ${w * 0.55},${y} Q 0,${y + 3} ${-w * 0.55},${y} Z" fill="${dark}" stroke="${ink}" stroke-width="2.5" stroke-linejoin="round"/>` +
        `<ellipse cx="0" cy="${y + w * 0.36}" rx="${w * 0.25}" ry="${w * 0.12}" fill="${tongue}"/>`;
    case 'o':
      return `<ellipse cx="0" cy="${y + 3}" rx="4.5" ry="5.5" fill="${dark}" stroke="${ink}" stroke-width="2"/>`;
    case 'flat':
      return `<path d="M ${-w * 0.45},${y + 2} L ${w * 0.45},${y + 2}" stroke="${ink}" stroke-width="3" stroke-linecap="round"/>`;
    case 'frown':
      return `<path d="M ${-w * 0.5},${y + 6} Q 0,${y - 4} ${w * 0.5},${y + 6}" stroke="${ink}" stroke-width="3" fill="none" stroke-linecap="round"/>`;
    case 'wavy': {
      let d = `M ${-w * 0.6},${y + 2}`;
      for (let i = 1; i <= 6; i++) d += ` L ${(-w * 0.6 + i * w * 0.2).toFixed(1)},${y + (i % 2 ? -2 : 3)}`;
      return `<path d="${d}" stroke="${ink}" stroke-width="2.6" fill="none" stroke-linejoin="round" stroke-linecap="round"/>`;
    }
    case 'cat':
      return `<path d="M ${-w * 0.5},${y} Q ${-w * 0.25},${y + 7} 0,${y} Q ${w * 0.25},${y + 7} ${w * 0.5},${y}" stroke="${ink}" stroke-width="2.8" fill="none" stroke-linecap="round"/>`;
    case 'tongue':
      return mouth('smile', y, w, p) +
        `<path d="M ${w * 0.1},${y + w * 0.22} Q ${w * 0.25},${y + w * 0.55} ${w * 0.42},${y + w * 0.18}" fill="${tongue}" stroke="${ink}" stroke-width="2"/>`;
    case 'smile':
    default:
      // the wide, slightly silly amphibian smile
      return `<path d="M ${-w},${y - 3} Q 0,${y + w * 0.55} ${w},${y - 3}" stroke="${ink}" stroke-width="3" fill="none" stroke-linecap="round"/>`;
  }
}

function brows(style, ex, y, p) {
  const ink = p.outline;
  const line = (x1, y1, x2, y2) => `<path d="M ${x1},${y1} L ${x2},${y2}" stroke="${ink}" stroke-width="3" stroke-linecap="round"/>`;
  switch (style) {
    case 'angry': return line(-ex - 8, y - 4, -ex + 7, y + 3) + line(ex + 8, y - 4, ex - 7, y + 3);
    case 'sad': return line(-ex - 8, y + 3, -ex + 7, y - 4) + line(ex + 8, y + 3, ex - 7, y - 4);
    case 'raised':
      return `<path d="M ${-ex - 7},${y} Q ${-ex},${y - 7} ${-ex + 7},${y}" stroke="${ink}" stroke-width="2.6" fill="none" stroke-linecap="round"/>` +
        `<path d="M ${ex - 7},${y} Q ${ex},${y - 7} ${ex + 7},${y}" stroke="${ink}" stroke-width="2.6" fill="none" stroke-linecap="round"/>`;
    default: return '';
  }
}

const drop = (x, y, s = 1) =>
  `<path transform="translate(${x},${y}) scale(${s})" d="M 0,-8 Q 6,0 4,4 A 4.5,4.5 0 1,1 -4,4 Q -6,0 0,-8 Z" fill="#7cc8ff" stroke="#3d8fd1" stroke-width="1.2"/>`;

/** Inner SVG markup of a face (no <svg> wrapper). */
export function faceSVG(expr, { palette, body, features = {}, blink = false }) {
  const s = body.eyeSize, ex = 21 * body.eyeSpacing, ey = -4, w = 22 * body.mouthWidth;
  const eyes = blink && BLINKABLE.has(expr.eyes) ? 'closed' : expr.eyes;
  let out = '';
  // cheeks: always a faint flush, stronger when the expression asks for blush
  const cheekOp = expr.blush ? 0.7 : 0.28;
  out += `<ellipse cx="${-ex - 8}" cy="9" rx="8.5" ry="4.8" fill="${palette.cheek}" opacity="${cheekOp}"/>` +
    `<ellipse cx="${ex + 8}" cy="9" rx="8.5" ry="4.8" fill="${palette.cheek}" opacity="${cheekOp}"/>`;
  out += eye(eyes, -ex, ey, s, palette, -1) + eye(eyes, ex, ey, s, palette, 1);
  out += brows(expr.brows, ex, ey - 13 * s, palette);
  if (features.nostrils) out += `<ellipse cx="-4.5" cy="5" rx="1.3" ry="1" fill="${palette.outline}" opacity="0.7"/><ellipse cx="4.5" cy="5" rx="1.3" ry="1" fill="${palette.outline}" opacity="0.7"/>`;
  out += mouth(expr.mouth, 13, w, palette);
  if (features.tooth) out += tooth(expr.mouth, 13, w, palette);
  if (expr.tear) out += drop(ex + 2, ey + 14, 0.9);
  if (expr.sweat) out += drop(ex + 22, ey - 18, 1.1);
  const fs = body.faceScale;
  return fs === 1 ? out : `<g transform="scale(${fs})">${out}</g>`;
}

/** Cache key for a rendered face. */
export function faceKey(expr, { palette, body, features = {}, blink }) {
  return JSON.stringify([expr, blink && BLINKABLE.has(expr.eyes), palette.eye, palette.outline, palette.cheek, palette.primary,
    body.eyeSize, body.eyeSpacing, body.mouthWidth, body.faceScale, !!features.tooth, !!features.nostrils]);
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
