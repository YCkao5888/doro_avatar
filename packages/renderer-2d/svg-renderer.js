// 2D renderer: parametric SVG. Static markup is rebuilt only when body,
// palette, equipment or face change; each frame just updates transforms.
//
// Coordinate system: origin at the feet, y down (SVG), 50px = 1 body radius.
// Look: pear-shaped "melting mochi" body, soft gradient shading, clipped
// detail layers (spots, mud socks, wet shine) and one silhouette outline on top.

import { U, faceSVG, faceKey, effectSVG } from '../core/face.js';
import { applyTemplate, itemVars } from '../core/character.js';
import { shade, mix } from '../core/color.js';

const f = n => +n.toFixed(2);
let uidCounter = 0;

/** Geometry shared by build() and frame(); everything in px. */
export function layout2D(body) {
  const rx = U * body.width, ry = U * 1.1 * body.height;
  const legH = body.legLength * U * 0.6;
  const cy = -(ry + legH);              // body center
  const top = cy - ry, bot = cy + ry;
  const faceY = cy - 0.35 * ry;
  return {
    rx, ry, cy, top, bot, legH, faceY,
    shoulder: [0.92 * rx, cy + 0.12 * ry],
    armLen: body.armLength * U,
    neckY: faceY + 0.42 * U * body.faceScale + 4,
    headTop: top,
    totalH: -top,
  };
}

/** Pear / melting-mochi silhouette: narrow head, bulging bottom, flat base. */
export function bodyPath(rx, ry, cy) {
  const top = cy - ry, bot = cy + ry;
  const p = (x, y) => `${f(x)},${f(y)}`;
  // right half as cubic segments [c1, c2, end], top -> bottom
  const segs = [
    [[0.56, top], [0.86, cy - 0.62 * ry], [0.93, cy - 0.06 * ry]],
    [[1.0, cy + 0.38 * ry], [1.06, bot - 0.06 * ry], [0.62, bot - 0.01 * ry]],
    [[0.36, bot + 0.03 * ry], [0, bot + 0.03 * ry], [0, bot + 0.03 * ry]],
  ];
  const right = segs.map(([a, b, c]) => `C ${p(a[0] * rx, a[1])} ${p(b[0] * rx, b[1])} ${p(c[0] * rx, c[1])}`);
  // left half: mirror and reverse (bottom -> top)
  const starts = [[0, top], segs[0][2], segs[1][2]];
  const left = [2, 1, 0].map(i => {
    const [a, b] = segs[i], s0 = starts[i];
    return `C ${p(-b[0] * rx, b[1])} ${p(-a[0] * rx, a[1])} ${p(-s0[0] * rx, s0[1])}`;
  });
  return `M ${p(0, top)} ${right.join(' ')} ${left.join(' ')} Z`;
}

/** Irregular mud line with splash blobs; returns {fill, dots}. */
function mudShapes(L, seed = 1) {
  const y0 = L.bot - 0.46 * L.ry, w = L.rx * 1.3;
  let d = `M ${f(-w)},${f(L.bot + 20)} L ${f(-w)},${f(y0)}`;
  const n = 14;
  for (let i = 0; i <= n; i++) {
    const x = -w + (2 * w * i) / n;
    const wave = Math.sin(i * 1.3 + seed) * 2.5 + Math.sin(i * 0.7 + seed * 2) * 2;
    const peak = i === 4 ? -7 : i === 11 ? -5 : 0; // two taller mud tongues
    d += ` Q ${f(x - w / n)},${f(y0 + wave + peak - 3)} ${f(x)},${f(y0 + wave * 0.5 + peak)}`;
  }
  d += ` L ${f(w)},${f(L.bot + 20)} Z`;
  const dots = [[-0.8, -0.18, 2.6], [0.74, -0.24, 2.2], [0.88, -0.08, 1.6]]
    .map(([x, y, r]) => `<circle cx="${f(x * L.rx)}" cy="${f(y0 + y * L.ry)}" r="${r}"/>`).join('');
  return { d, dots };
}

export class SvgRenderer {
  /**
   * @param {HTMLElement} container
   * @param {Avatar} avatar
   * @param {Animator} animator
   * @param {{fit?: 'contain'|'world'}} opts  contain: always fit the character; world: fixed frame so size changes are visible
   */
  constructor(container, avatar, animator, { fit = 'contain' } = {}) {
    this.container = container; this.avatar = avatar; this.animator = animator; this.fit = fit;
    this.uid = 'av' + (++uidCounter);
    this.svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    this.svg.setAttribute('class', 'avatar-2d');
    this.svg.style.cssText = 'width:100%;height:100%;display:block;overflow:visible';
    container.appendChild(this.svg);
    this._dirty = true;
    this._onChange = e => {
      if (['body', 'equipment'].includes(e.detail.type)) this._dirty = true;
    };
    avatar.addEventListener('change', this._onChange);
    this._raf = requestAnimationFrame(t => this._loop(t));
  }

  dispose() {
    cancelAnimationFrame(this._raf);
    this.avatar.removeEventListener('change', this._onChange);
    this.svg.remove();
  }

  _loop(now) {
    this.frame(now);
    this._raf = requestAnimationFrame(t => this._loop(t));
  }

  /** Character bounds in px (for apps that size their container). */
  bounds() {
    const L = layout2D(this.avatar.body), s = this.avatar.body.scale;
    const h = (L.totalH + 70) * s, w = Math.max(L.rx * 2 + 120, 220) * s;
    return { w, h };
  }

  _viewBox(bb) {
    const b = this.avatar.body;
    if (this.fit === 'world') return [-175, -300, 350, 318];
    // fit the real drawing (incl. held items, measured at rest) plus room for effects
    const L = layout2D(b), s = b.scale;
    let top = L.top - 65, half = L.rx + 60;
    if (bb && bb.width) { top = Math.min(top, bb.y - 8); half = Math.max(half, -bb.x + 8, bb.x + bb.width + 8); }
    return [-half * s, top * s, 2 * half * s, (-top + 14) * s];
  }

  _applyViewBox() {
    let bb = null;
    try { bb = this.parts.tilt.getBBox(); } catch { /* not rendered yet */ }
    const [vx, vy, vw, vh] = this._viewBox(bb);
    this.svg.setAttribute('viewBox', `${f(vx)} ${f(vy)} ${f(vw)} ${f(vh)}`);
  }

  _faceOpts(blink) {
    const av = this.avatar;
    return { palette: av.palette, body: av.body, features: av.features, blink };
  }

  build() {
    const av = this.avatar, b = av.body, p = av.palette, F = av.features;
    const L = layout2D(b), id = this.uid;
    const OL = p.outline;
    const stroke = (w = 3) => (F.outline ? `stroke="${OL}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"` : '');
    const skinDark = shade(p.primary, -0.2), skinLight = shade(p.primary, 0.22);
    const mudCol = p.mud || '#8a6a4f';

    const item = slot => {
      const iid = av.equipment[slot]; const it = iid && av.character.equipment[iid];
      if (!it) return null;
      return { it, vars: itemVars(it, p, av.itemParams[slot], { escape: true }) };
    };
    const itemSvg = (slot, key = 'svg') => {
      const x = item(slot); if (!x || !x.it[key]) return '';
      return applyTemplate(x.it[key], x.vars);
    };
    // upright items are counter-rotated each frame (see frame()). The left hand
    // flips the tilt but does not mirror the drawing, so text stays readable.
    const handItem = (slot, side) => {
      const x = item(slot); if (!x) return '';
      return `<g data-part="${slot}Item"><g transform="rotate(${(x.it.rotate || 0) * side})">${applyTemplate(x.it.svg, x.vars)}</g></g>`;
    };

    // ---------- defs: gradients + clip ----------
    const body = bodyPath(L.rx, L.ry, L.cy);
    const defs = `<defs>
      <radialGradient id="${id}-skin" cx="0.36" cy="0.22" r="0.95">
        <stop offset="0" stop-color="${skinLight}"/><stop offset="0.5" stop-color="${p.primary}"/><stop offset="1" stop-color="${skinDark}"/>
      </radialGradient>
      <linearGradient id="${id}-limb" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="${shade(p.primary, 0.12)}"/><stop offset="1" stop-color="${shade(p.primary, -0.14)}"/>
      </linearGradient>
      <radialGradient id="${id}-belly" cx="0.45" cy="0.35" r="0.75">
        <stop offset="0" stop-color="${shade(p.secondary, 0.35)}"/><stop offset="0.75" stop-color="${p.secondary}"/><stop offset="1" stop-color="${mix(p.secondary, p.primary, 0.35)}"/>
      </radialGradient>
      <linearGradient id="${id}-gill" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0" stop-color="${shade(p.accent, -0.12)}"/><stop offset="0.6" stop-color="${p.accent}"/><stop offset="1" stop-color="${shade(p.accent, 0.45)}"/>
      </linearGradient>
      <linearGradient id="${id}-mud" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="${shade(mudCol, 0.08)}"/><stop offset="1" stop-color="${shade(mudCol, -0.25)}"/>
      </linearGradient>
      <clipPath id="${id}-clip"><path d="${body}"/></clipPath>
    </defs>`;

    // ---------- parts ----------
    const tail = F.tail ? (() => {
      const len = b.tailLength * U, bx = -0.5 * L.rx, by = L.cy + 0.66 * L.ry;
      const d = `M ${f(bx + 10)},${f(by - 20)} Q ${f(bx - len * 0.45)},${f(by - 18)} ${f(bx - len * 0.92)},${f(by - 26)}` +
        ` Q ${f(bx - len * 1.08)},${f(by - 28)} ${f(bx - len * 1.02)},${f(by - 16)}` +
        ` Q ${f(bx - len * 0.5)},${f(by + 14)} ${f(bx + 10)},${f(by + 16)} Z`;
      const mud = F.mud ? `<path d="M ${f(bx - len * 0.2)},${f(by + 16)} Q ${f(bx - len * 0.45)},${f(by + 2)} ${f(bx - len * 0.62)},${f(by + 4)} Q ${f(bx - len * 0.4)},${f(by + 14)} ${f(bx - len * 0.2)},${f(by + 16)} Z" fill="url(#${id}-mud)" opacity="0.9"/>` : '';
      return `<g data-part="tail" data-pivot="${f(bx)},${f(by)}"><path d="${d}" fill="url(#${id}-limb)" ${stroke(3)}/>${mud}` +
        `<path d="M ${f(bx - len * 0.15)},${f(by - 12)} Q ${f(bx - len * 0.55)},${f(by - 12)} ${f(bx - len * 0.85)},${f(by - 20)}" stroke="${skinLight}" stroke-width="2.5" fill="none" stroke-linecap="round" opacity="0.7"/></g>`;
    })() : '';

    // soft rounded ridge bumps peeking over the head (backSpikes)
    const ridge = F.backSpikes ? [-0.42, 0, 0.42].map((t, i) => {
      const x = t * L.rx * 0.78, y = L.top + Math.abs(t) * 20 + 7, h = i === 1 ? 17 : 12, w = i === 1 ? 10 : 8;
      return `<path d="M ${f(x - w)},${f(y + 6)} Q ${f(x - w)},${f(y - h)} ${f(x + t * 6)},${f(y - h)} Q ${f(x + w)},${f(y - h)} ${f(x + w)},${f(y + 6)} Z" fill="${p.spike}" ${stroke(2.6)}/>`;
    }).join('') : '';

    const gill = side => {
      if (!F.gills) return '';
      const gx = side * 0.8 * L.rx, gy = L.cy - 0.52 * L.ry, g = b.gillSize;
      const fronds = [[50, 0.95], [14, 1.12], [-22, 0.88]].map(([up, k]) => {
        const len = 24 * g * k, w = 7 * g * k;
        const ang = side > 0 ? -up : 180 + up;
        // feather-shaped frond with a scalloped lower edge and a vein
        const d = `M 0,-2.5 C ${f(len * 0.3)},${f(-w * 1.35)} ${f(len * 0.8)},${f(-w * 1.1)} ${f(len)},0 ` +
          `Q ${f(len * 0.86)},${f(w * 0.75)} ${f(len * 0.7)},${f(w * 0.55)} Q ${f(len * 0.55)},${f(w * 1.25)} ${f(len * 0.38)},${f(w * 0.8)} ` +
          `Q ${f(len * 0.2)},${f(w * 1.1)} 0,2.5 Z`;
        return `<g transform="rotate(${ang})"><path d="${d}" fill="url(#${id}-gill)" ${stroke(1.9)}/>` +
          `<path d="M 3,0 Q ${f(len * 0.5)},${f(-w * 0.2)} ${f(len * 0.85)},${f(-w * 0.05)}" stroke="${shade(p.accent, 0.5)}" stroke-width="1.6" fill="none" stroke-linecap="round" opacity="0.8"/></g>`;
      }).join('');
      return `<g data-part="gill${side > 0 ? 'R' : 'L'}" data-pivot="${f(gx)},${f(gy)}"><g transform="translate(${f(gx)},${f(gy)})">${fronds}</g></g>`;
    };

    const tuft = b.tuft > 0 ? (() => {
      let s = '';
      const n = Math.round(b.tuft);
      for (let i = 0; i < n; i++) {
        const t = n === 1 ? 0 : i / (n - 1) - 0.5, x = t * 14;
        s += `<path d="M ${f(x)},${f(L.top + 3)} Q ${f(x + t * 18 - 4)},${f(L.top - 20)} ${f(x + t * 26 + 6)},${f(L.top - 24)}" stroke="${OL}" stroke-width="2.6" fill="none" stroke-linecap="round"/>`;
      }
      return s;
    })() : '';

    // details painted inside the body silhouette
    const bellyCy = L.cy + 0.3 * L.ry, bellyRx = 0.6 * L.rx * b.bellySize, bellyRy = 0.55 * L.ry * b.bellySize;
    const belly = `<ellipse cx="0" cy="${f(bellyCy)}" rx="${f(bellyRx)}" ry="${f(bellyRy)}" fill="url(#${id}-belly)"/>` +
      [0.62, 0.42].map(k => `<path d="M ${f(-bellyRx * k)},${f(bellyCy - bellyRy * 0.62 + (0.62 - k) * 14)} Q 0,${f(bellyCy - bellyRy * 0.5 + (0.62 - k) * 14)} ${f(bellyRx * k)},${f(bellyCy - bellyRy * 0.62 + (0.62 - k) * 14)}" stroke="${mix(p.secondary, p.primary, 0.45)}" stroke-width="1.6" fill="none" stroke-linecap="round" opacity="0.55"/>`).join('');
    const spots = F.spots ? [[0.46, 0.22, 5.5], [0.64, 0.4, 3.6], [-0.34, 0.12, 3.2], [-0.62, 0.32, 2.4], [0.8, 1.0, 4.2], [-0.84, 1.1, 3.4]]
      .map(([x, y, r]) => `<ellipse cx="${f(x * L.rx)}" cy="${f(L.top + y * L.ry)}" rx="${r}" ry="${f(r * 0.8)}" fill="${p.spot || skinDark}" opacity="0.6"/>`).join('') : '';
    const mud = F.mud ? (() => { const m = mudShapes(L); return `<path d="${m.d}" fill="url(#${id}-mud)"/><g fill="${mudCol}" opacity="0.9">${m.dots}</g>`; })() : '';
    const shine = F.shine ? `<path d="M ${f(-0.6 * L.rx)},${f(L.top + 0.42 * L.ry)} Q ${f(-0.5 * L.rx)},${f(L.top + 0.1 * L.ry)} ${f(-0.18 * L.rx)},${f(L.top + 0.07 * L.ry)}" stroke="#fff" stroke-width="4.5" fill="none" stroke-linecap="round" opacity="0.6"/>` +
      `<circle cx="${f(-0.68 * L.rx)}" cy="${f(L.top + 0.58 * L.ry)}" r="2.3" fill="#fff" opacity="0.55"/>` +
      `<path d="M ${f(0.84 * L.rx)},${f(L.cy + 0.2 * L.ry)} Q ${f(0.9 * L.rx)},${f(L.cy + 0.45 * L.ry)} ${f(0.82 * L.rx)},${f(L.cy + 0.62 * L.ry)}" stroke="${skinDark}" stroke-width="5" fill="none" stroke-linecap="round" opacity="0.35"/>` : '';

    const foot = side => {
      const cx = side * 0.5 * L.rx, rxF = 17 * b.width, col = F.mud ? `url(#${id}-mud)` : `url(#${id}-limb)`;
      const toes = [-0.35, 0.35].map(t => `<path d="M ${f(cx + t * rxF)},${f(-1.5)} L ${f(cx + t * rxF)},${f(-5.5)}" stroke="${OL}" stroke-width="1.8" stroke-linecap="round" opacity="0.7"/>`).join('');
      const leg = b.legLength > 0.38 ? `<rect x="${f(cx - 10)}" y="${f(-L.legH - 6)}" width="20" height="${f(L.legH + 2)}" fill="${F.mud ? mudCol : p.primary}"/>` : '';
      return `<g data-part="leg${side > 0 ? 'R' : 'L'}">${leg}<path d="M ${f(cx - rxF)},${f(-2)} Q ${f(cx - rxF)},${f(-15)} ${f(cx)},${f(-15)} Q ${f(cx + rxF)},${f(-15)} ${f(cx + rxF)},${f(-2)} Q ${f(cx)},${f(1.5)} ${f(cx - rxF)},${f(-2)} Z" fill="${col}" ${stroke(2.8)}/>${toes}</g>`;
    };

    const arm = side => {
      const [sx, sy] = L.shoulder, len = L.armLen;
      const slot = side > 0 ? 'handR' : 'handL';
      // stubby tapered nub with two little finger creases
      const d = `M -7.5,0 C -11.5,${f(len * 0.4)} -11,${f(len + 1)} 0,${f(len + 6)} C 11,${f(len + 1)} 11.5,${f(len * 0.4)} 7.5,0 Z`;
      return `<g data-part="arm${side > 0 ? 'R' : 'L'}" data-pivot="${f(side * sx)},${f(sy)}"><g transform="translate(${f(side * sx)},${f(sy)})">` +
        `<path d="${d}" fill="url(#${id}-limb)" ${stroke(2.8)}/>` +
        `<path d="M -2.2,${f(len + 1)} L -2.2,${f(len + 4.5)} M 2.2,${f(len + 1)} L 2.2,${f(len + 4.5)}" stroke="${OL}" stroke-width="1.5" stroke-linecap="round" opacity="0.6"/>` +
        `<g data-part="${slot}Anchor" transform="translate(0,${f(len)})">${handItem(slot, side)}</g>` +
        `</g></g>`;
    };

    const face = av.currentExpression;
    const blink = this.animator.blinking();
    this._faceKey = faceKey(face, this._faceOpts(blink));

    this.svg.innerHTML = `${defs}
      <ellipse data-part="shadow" cx="0" cy="0" rx="${f(L.rx * 1.0)}" ry="9" fill="#1d2a33" opacity="0.16"/>
      <g data-part="root"><g data-part="tilt">
        <g transform="translate(0,${f(L.cy)})">${itemSvg('back')}</g>
        ${tail}${ridge}${gill(-1)}${gill(1)}
        <path d="${body}" fill="url(#${id}-skin)"/>
        <g clip-path="url(#${id}-clip)">${spots}${belly}${mud}${shine}</g>
        <path d="${body}" fill="none" ${stroke(3.4)}/>
        ${tuft}
        ${foot(-1)}${foot(1)}
        <g transform="translate(0,${f(L.cy)})">${itemSvg('back', 'svgFront')}</g>
        <g data-part="face" transform="translate(0,${f(L.faceY)})">${faceSVG(face, this._faceOpts(blink))}</g>
        <g transform="translate(0,${f(L.neckY)}) scale(${b.width},1)">${itemSvg('neck')}</g>
        <g transform="translate(0,${f(L.faceY - 4 * b.faceScale)}) scale(${b.faceScale * Math.min(1.15, b.eyeSpacing)},${b.faceScale})">${itemSvg('face')}</g>
        <g transform="translate(0,${f(L.top + 2)}) scale(${b.width})">${itemSvg('head')}</g>
        ${arm(-1)}${arm(1)}
      </g></g>
      <g data-part="effect"></g>`;

    this.parts = {};
    for (const el of this.svg.querySelectorAll('[data-part]')) this.parts[el.dataset.part] = el;
    this.L = L;
    this._applyViewBox();
    this._effectId = undefined;
    this._dirty = false;
  }

  frame(now = performance.now()) {
    const av = this.avatar;
    const face = av.currentExpression;
    const blink = this.animator.blinking(now);
    if (!this._dirty) {
      const key = faceKey(face, this._faceOpts(blink));
      if (key !== this._faceKey) { this._faceKey = key; this.parts.face.innerHTML = faceSVG(face, this._faceOpts(blink)); }
    }
    if (this._dirty) this.build();
    const P = this.animator.pose(now), L = this.L, s = av.body.scale, P_ = this.parts;

    // yaw: 2D fakes turning by squeezing horizontally; facing flips while walking
    const yaw = (P.turn + P.spin) * Math.PI / 180;
    let k = Math.cos(yaw);
    if (Math.abs(k) < 0.12) k = 0.12 * Math.sign(k || 1);
    const sy = P.squash, sx = (1 + (1 - P.squash) * 0.8) * k * av.facing;
    P_.root.setAttribute('transform', `translate(${f(P.x * U * s)},${f(-P.y * U * s)}) scale(${f(sx * s)},${f(sy * s)})`);
    P_.tilt.setAttribute('transform', `rotate(${f(P.tilt)},0,${f(L.cy)}) translate(0,${f(P.pitch * 0.25)})`);
    P_.shadow.setAttribute('transform', `scale(${f(s / (1 + P.y * 0.6))},${f(s)})`);

    const rot = (el, deg) => { if (el) el.setAttribute('transform', `rotate(${f(deg)},${el.dataset.pivot})`); };
    rot(P_.armR, -P.armR - 6);
    rot(P_.armL, P.armL + 6);
    rot(P_.tail, P.tail);
    rot(P_.gillR, P.gill * 10);
    rot(P_.gillL, -P.gill * 10);
    if (P_.legL) P_.legL.setAttribute('transform', `translate(0,${f(-Math.max(0, P.legL) * 0.35)})`);
    if (P_.legR) P_.legR.setAttribute('transform', `translate(0,${f(-Math.max(0, P.legR) * 0.35)})`);

    // upright hand items: undo the arm rotation so they stay vertical
    for (const [slot, a] of [['handR', -P.armR - 6], ['handL', P.armL + 6]]) {
      const el = P_[slot + 'Item']; const iid = av.equipment[slot];
      if (el && iid) el.setAttribute('transform', av.character.equipment[iid].orient === 'upright' ? `rotate(${f(-a)})` : '');
    }

    // effect bubble floats above the head (not affected by squash/flip)
    const eff = face.effect || '';
    if (eff !== this._effectId) { this._effectId = eff; P_.effect.innerHTML = eff ? effectSVG(eff, av.palette) : ''; }
    if (eff) {
      const bob = Math.sin(now / 300) * 4;
      P_.effect.setAttribute('transform', `translate(${f(L.rx * 1.05 * s)},${f((L.top - 18 + bob) * s - P.y * U * s)}) scale(${f(s)})`);
    }
  }
}
