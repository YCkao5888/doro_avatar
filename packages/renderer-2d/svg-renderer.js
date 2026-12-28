// 2D renderer: parametric SVG. Static markup is rebuilt only when body,
// palette, equipment or face change; each frame just updates transforms.
//
// Coordinate system: origin at the feet, y down (SVG), 50px = 1 body radius.

import { U, faceSVG, faceKey, effectSVG } from '../core/face.js';
import { applyTemplate, itemVars } from '../core/character.js';

const f = n => +n.toFixed(2);

/** Geometry shared by build() and frame(); everything in px. */
export function layout2D(body) {
  const rx = U * body.width, ry = U * 1.1 * body.height;
  const legH = body.legLength * U * 0.6;
  const cy = -(ry + legH);              // body center
  const top = cy - ry, bot = cy + ry;
  const faceY = cy - 0.35 * ry;
  return {
    rx, ry, cy, top, bot, legH, faceY,
    shoulder: [0.9 * rx, cy + 0.05 * ry],
    armLen: body.armLength * U,
    neckY: faceY + 0.55 * U * body.faceScale + 6,
    headTop: top,
    totalH: -top,
  };
}

function eggPath(rx, ry, cy) {
  const top = cy - ry, bot = cy + ry, ym = cy + 0.1 * ry, k = 0.56, rt = rx * 0.9;
  return `M 0,${f(top)} C ${f(k * rt)},${f(top)} ${f(rx)},${f(ym - k * (ym - top))} ${f(rx)},${f(ym)} ` +
    `C ${f(rx)},${f(ym + k * (bot - ym))} ${f(k * rx)},${f(bot)} 0,${f(bot)} ` +
    `C ${f(-k * rx)},${f(bot)} ${f(-rx)},${f(ym + k * (bot - ym))} ${f(-rx)},${f(ym)} ` +
    `C ${f(-rx)},${f(ym - k * (ym - top))} ${f(-k * rt)},${f(top)} 0,${f(top)} Z`;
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

  build() {
    const av = this.avatar, b = av.body, p = av.palette, F = av.features;
    const L = layout2D(b);
    const ol = F.outline ? `stroke="${p.outline}" stroke-width="3" stroke-linejoin="round"` : '';
    const olThin = F.outline ? `stroke="${p.outline}" stroke-width="2.4"` : '';

    const item = slot => {
      const id = av.equipment[slot]; const it = id && av.character.equipment[id];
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

    // --- parts ---
    const tail = F.tail ? (() => {
      const len = b.tailLength * U, bx = -0.55 * L.rx, by = L.cy + 0.62 * L.ry;
      return `<g data-part="tail" data-pivot="${f(bx)},${f(by)}"><path d="M ${f(bx + 8)},${f(by - 16)} Q ${f(bx - len * 0.6)},${f(by - 10)} ${f(bx - len)},${f(by + 8)} Q ${f(bx - len * 0.5)},${f(by + 16)} ${f(bx + 8)},${f(by + 14)} Z" fill="${p.primary}" ${ol}/></g>`;
    })() : '';

    const spikes = F.backSpikes ? [-0.45, 0, 0.45].map((t, i) => {
      const x = t * L.rx * 0.8, y = L.top + Math.abs(t) * 18 + 4, h = i === 1 ? 20 : 15;
      return `<path d="M ${f(x - 9)},${f(y + 6)} L ${f(x + t * 10)},${f(y - h)} L ${f(x + 9)},${f(y + 6)} Z" fill="${p.spike}" ${ol}/>`;
    }).join('') : '';

    const gill = side => {
      if (!F.gills) return '';
      const gx = side * 0.8 * L.rx, gy = L.cy - 0.5 * L.ry, g = b.gillSize;
      const fronds = [-38, 0, 38].map(a => {
        const ang = side > 0 ? -a : 180 + a;
        return `<ellipse cx="${f(15 * g)}" cy="0" rx="${f(15 * g)}" ry="${f(5.5 * g)}" transform="rotate(${ang})" fill="${p.accent}" ${olThin}/>`;
      }).join('');
      return `<g data-part="gill${side > 0 ? 'R' : 'L'}" data-pivot="${f(gx)},${f(gy)}"><g transform="translate(${f(gx)},${f(gy)})">${fronds}</g></g>`;
    };

    const tuft = b.tuft > 0 ? (() => {
      let s = '';
      const n = Math.round(b.tuft);
      for (let i = 0; i < n; i++) {
        const t = n === 1 ? 0 : i / (n - 1) - 0.5, x = t * 14;
        s += `<path d="M ${f(x)},${f(L.top + 3)} Q ${f(x + t * 18 - 4)},${f(L.top - 20)} ${f(x + t * 26 + 6)},${f(L.top - 24)}" stroke="${p.outline}" stroke-width="2.6" fill="none" stroke-linecap="round"/>`;
      }
      return s;
    })() : '';

    const belly = `<ellipse cx="0" cy="${f(L.cy + 0.3 * L.ry)}" rx="${f(0.62 * L.rx * b.bellySize)}" ry="${f(0.55 * L.ry * b.bellySize)}" fill="${p.secondary}"/>`;

    const foot = side => `<g data-part="leg${side > 0 ? 'R' : 'L'}"><ellipse cx="${f(side * 0.45 * L.rx)}" cy="${f(-7)}" rx="${f(15 * b.width)}" ry="8" fill="${p.primary}" ${ol}/>` +
      (b.legLength > 0.38 ? `<rect x="${f(side * 0.45 * L.rx - 9)}" y="${f(-L.legH - 4)}" width="18" height="${f(L.legH)}" fill="${p.primary}"/>` : '') + `</g>`;

    const arm = side => {
      const [sx, sy] = L.shoulder;
      const slot = side > 0 ? 'handR' : 'handL';
      return `<g data-part="arm${side > 0 ? 'R' : 'L'}" data-pivot="${f(side * sx)},${f(sy)}"><g transform="translate(${f(side * sx)},${f(sy)})">` +
        `<ellipse cx="0" cy="${f(L.armLen / 2)}" rx="${f(8.5)}" ry="${f(L.armLen / 2 + 5)}" fill="${p.primary}" ${ol}/>` +
        `<g data-part="${slot}Anchor" transform="translate(0,${f(L.armLen)})">${handItem(slot, side)}</g>` +
        `</g></g>`;
    };

    const face = av.currentExpression;
    const blink = this.animator.blinking();
    this._faceKey = faceKey(face, { palette: p, body: b, blink });

    this.svg.innerHTML = `
      <ellipse data-part="shadow" cx="0" cy="0" rx="${f(L.rx * 0.95)}" ry="9" fill="#000" opacity="0.14"/>
      <g data-part="root"><g data-part="tilt">
        <g transform="translate(0,${f(L.cy)})">${itemSvg('back')}</g>
        ${tail}${spikes}${gill(-1)}${gill(1)}
        <path d="${eggPath(L.rx, L.ry, L.cy)}" fill="${p.primary}" ${ol}/>
        ${belly}${tuft}
        ${foot(-1)}${foot(1)}
        <g transform="translate(0,${f(L.cy)})">${itemSvg('back', 'svgFront')}</g>
        <g data-part="face" transform="translate(0,${f(L.faceY)})">${faceSVG(face, { palette: p, body: b, blink })}</g>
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
    if (!this._dirty && faceKey(face, { palette: av.palette, body: av.body, blink }) !== this._faceKey) {
      this._faceKey = faceKey(face, { palette: av.palette, body: av.body, blink });
      this.parts.face.innerHTML = faceSVG(face, { palette: av.palette, body: av.body, blink });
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
    for (const [slot, side, a] of [['handR', 1, -P.armR - 6], ['handL', -1, P.armL + 6]]) {
      const el = P_[slot + 'Item']; const id = av.equipment[slot];
      if (el && id) el.setAttribute('transform', av.character.equipment[id].orient === 'upright' ? `rotate(${f(-a)})` : '');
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
