// 2D renderer: parametric SVG. Static markup is rebuilt only when body,
// palette, equipment or face change; each frame just updates transforms
// (and the arm outline while an arm is stretching).
//
// Coordinate system: origin at the feet, y down (SVG), 50px = 1 body radius.
// The silhouette, limbs and arm poses come from core/body-shape.js, shared with 3D.

import { U, faceSVG, faceKey, effectSVG, FOOD_Y, foodScale } from '../core/face.js';
import { applyTemplate, itemVars } from '../core/character.js';
import { fitText, textMeter } from '../core/text-fit.js';
import { shade } from '../core/color.js';
import { AirScale, Animator, airRoom } from '../core/animation.js';
import { Avatar } from '../core/avatar.js';
import { handsAt, feetAt, riseOf, fitScene, passengerPalette } from '../core/scene.js';
import { propSVG } from './prop-svg.js';
import { FrameLoop } from '../core/frame-loop.js';
import {
  bodyLayout, MARK_THETA, surfacePoint, outlinePoints, smoothPath, bodyWidth, NECK_YN, gillProfile, gillFingers, armProfile, tailRings,
  solveArm, effectAnchor, GLASSES_X, SPOTS, SHINE, TOES, TILT_PIVOT, footLean, headScale, headSink, HOLD_MIN, HAT_SWAY, HAT_PIVOT, itemSway,
} from '../core/body-shape.js';

const f = n => +n.toFixed(2);
let uidCounter = 0;

/** Geometry shared by build() and frame(): px values, `units` is the raw shared layout. */
export function layout2D(body) {
  const units = bodyLayout(body);
  const rx = U * units.rx, ry = U * units.ry, cy = -U * units.cy; // body center
  return {
    units, rx, ry, cy, top: cy - ry, bot: cy + ry, legH: U * units.legH,
    headHalf: U * units.headHalf,
    faceY: cy - U * units.faceY,
    neckY: cy - U * units.neckY,
    headTop: cy - ry,
    totalH: ry - cy,
  };
}

/** Both sides of a [distance, radius] profile as one outline, along +y in SVG. */
const profileOutline = pts => [...pts.map(([s, r]) => [-r, -s]), ...pts.slice(0, -1).reverse().map(([s, r]) => [r, -s])];
/** Arm outline: filled shape, and the stroke that leaves the shoulder open. */
/** On a vehicle the character is seen half from the side, like in 3D: how far things move over the body, in body radii. */
const SIDE = { face: 0.24, belly: 0.22, near: -0.62, far: -0.12, gill: 0.22, hip: 0.06 };

const armPaths = len => {
  const p = armProfile(len);
  return [smoothPath(profileOutline(p)), smoothPath(profileOutline(p.slice(6)))];
};

export class SvgRenderer {
  /**
   * @param {HTMLElement} container
   * @param {Avatar} avatar
   * @param {Animator} animator
   * @param {{fit?: 'contain'|'world', maxFps?: number, shadowColor?: string}} opts  contain: always fit the character; world: fixed frame so size changes are visible.
   *   maxFps: power saving, see core/frame-loop.js (default: every screen refresh)
   */
  constructor(container, avatar, animator, { fit = 'contain', maxFps, shadowColor, bleed, host } = {}) {
    this.bleed = bleed;
    this.shadowColor = shadowColor;
    this.container = container; this.avatar = avatar; this.animator = animator; this.fit = fit; this.airScale = new AirScale(animator);
    this.uid = 'av' + (++uidCounter);
    this._dirty = true;
    if (host) { this.host = true; this.svg = host; return; } // a passenger inside the drawing of another one, which calls frame()
    this.svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    this.svg.setAttribute('class', 'avatar-2d');
    this.svg.style.cssText = 'width:100%;height:100%;display:block;overflow:visible';
    container.appendChild(this.svg);
    this._onChange = e => {
      if (['body', 'equipment'].includes(e.detail.type)) this._dirty = true;
    };
    avatar.addEventListener('change', this._onChange);
    if (maxFps) this.loop = new FrameLoop(t => this.frame(t), { maxFps, avatar, animator });
    else this._raf = requestAnimationFrame(t => this._loop(t));
  }

  dispose() {
    cancelAnimationFrame(this._raf);
    this.loop?.dispose();
    this._dropRiders();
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
    const h = (L.totalH + 70) * s, w = Math.max(L.headHalf * 2 + 60, 220) * s;
    return { w, h };
  }

  /** Where the arm that points starts, in page coordinates (like clientX / clientY), standing still. */
  shoulder() {
    const r = this.svg.getBoundingClientRect(), [x, y, w, h] = (this.svg.getAttribute('viewBox') || '0 0 1 1').split(' ').map(Number), k = Math.min(r.width / w, r.height / h);
    const s = this.avatar.body.scale * U, L = bodyLayout(this.avatar.body);
    return [r.left + r.width / 2 + (this.avatar.facing * L.shoulder[0] * s - x - w / 2) * k, r.top + r.height / 2 + (-(L.cy + L.shoulder[1]) * s - y - h / 2) * k];
  }

  /**
   * What is drawn right now, in page coordinates: top of the head, its hat or what the hands hold up,
   * middle of the head, lowest point of body and feet; rest: that top when standing still, half: how far it then reaches to a side;
   * unit: px on the page of one px of the drawing.
   * Read from the outlines themselves: the box around a leaning shape would be too large.
   */
  extent() {
    const P = this.parts, r = this.svg.getBoundingClientRect(), k = r.width / (this.svg.clientWidth || r.width || 1);
    this._outline ??= [P.body, P.tuft, P.headItem, P.feet, P.handLItem, P.handRItem].flatMap(g => (g ? [g, ...g.querySelectorAll('*')] : [])).filter(el => el.getPointAtLength && !el.closest('defs,clipPath,mask,pattern')).map(el => {
      const len = el.getTotalLength(), n = 32, css = getComputedStyle(el);
      return { el, low: el === P.body || P.feet.contains(el), line: css.stroke === 'none' ? 0 : parseFloat(css.strokeWidth) / 2 || 0, points: Array.from({ length: n + 1 }, (_, i) => { const q = el.getPointAtLength(len * i / n); return [q.x, q.y]; }) };
    });
    const tilt = P.tilt.getCTM();
    let top = Infinity, bottom = -Infinity;
    for (const { el, low, line, points } of this._outline) {
      const m = el.getCTM(); if (!m) continue;
      const edge = line * Math.hypot(m.b, m.d);
      for (const [x, y] of points) {
        const v = m.b * x + m.d * y + m.f;
        top = Math.min(top, v - edge); if (low) bottom = Math.max(bottom, v + edge);
      }
    }
    const [, vy, vw, vh] = this.svg.getAttribute('viewBox').split(' ').map(Number), unit = Math.min(r.width / vw, r.height / vh);
    return {
      top: r.top + top * k, bottom: r.top + bottom * k, middle: r.left + (tilt.c * this.L.top + tilt.e) * k,
      rest: r.top + r.height / 2 + (-(this._rest.top * U + 1.5) * this.avatar.body.scale - vy - vh / 2) * unit,
      half: this._rest.half * U * this.avatar.body.scale * unit, unit: unit * this.avatar.body.scale,
    };
  }

  /** Letters stay on their board: <text data-fit="width height"> (px), centered where one line would be. */
  _fitTexts() {
    for (const el of this.svg.querySelectorAll('text[data-fit]')) {
      const [w, h] = el.dataset.fit.split(' ').map(Number), size = +el.getAttribute('font-size'), text = el.textContent;
      const fit = fitText(text, w, h, size, textMeter(el.getAttribute('font-family') || 'sans-serif')), n = fit.lines.length;
      if (n === 1 && fit.size === size) continue;
      const mid = +el.getAttribute('y') - size * 0.35;
      el.setAttribute('font-size', f(fit.size)); el.textContent = '';
      fit.lines.forEach((line, i) => {
        const t = document.createElementNS('http://www.w3.org/2000/svg', 'tspan');
        t.setAttribute('x', el.getAttribute('x')); t.setAttribute('y', f(mid + fit.size * (0.35 + 1.15 * (i - (n - 1) / 2))));
        t.textContent = line; el.append(t);
      });
    }
  }

  /** Held items may use the free space around the container (bleed), so the character stays large. */
  _holdBox(bb, base) {
    const cw = this.container.clientWidth, ch = this.container.clientHeight, { top = 0, side = 0 } = this.bleed;
    const [, y, w, h] = base, [, , W, H] = bb, k0 = Math.min(cw / w, ch / h);
    const k = Math.max(HOLD_MIN * k0, Math.min(k0, cw * (1 + 2 * side) / W, ch * (1 + top) / H));
    const below = (y + h) * k0 + (ch - h * k0) / 2; // px from the floor to the lower edge, as without the item
    return [-cw / k / 2, below / k - ch / k, cw / k, ch / k];
  }

  _viewBox(bb) {
    const b = this.avatar.body;
    if (this.fit === 'world') return [-175, -300, 350, 318];
    // fit the real drawing (incl. held items, measured at rest) plus room for effects
    const L = layout2D(b), s = b.scale;
    let top = L.top - 65, half = L.headHalf + 18;
    if (bb && bb.width) { top = Math.min(top, bb.y - 18); half = Math.max(half, -bb.x + 8, bb.x + bb.width + 8); }
    return [-half * s, top * s, 2 * half * s, (-top + 14) * s];
  }

  _applyViewBox() {
    let bb = null;
    try { bb = this.parts.tilt.getBBox(); } catch { /* not rendered yet */ }
    this._rest = bb?.width ? { top: -bb.y / U, half: Math.max(-bb.x, bb.x + bb.width) / U } : { top: -this.L.top / U, half: this.L.units.headHalf };
    this.airScale.key = NaN; // look the room up again
    if (this.host) return;
    let box = this._viewBox(bb);
    const held = ['handLItem', 'handRItem'].map(k => this.parts[k]).filter(Boolean);
    if (held.length && this.fit !== 'world' && this.bleed && this.bleed.hold !== false && this.container.clientWidth && this.container.clientHeight) {
      for (const el of held) el.style.display = 'none';
      try { box = this._holdBox(box, this._viewBox(this.parts.tilt.getBBox())); } catch { /* not rendered yet */ }
      for (const el of held) el.style.display = '';
    }
    const [vx, vy, vw, vh] = box;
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
    const skinDark = shade(p.primary, -0.1), skinLight = shade(p.primary, 0.1);
    const mudCol = p.mud || '#65493A';
    const bellyCol = p.secondary, chinCol = shade(p.primary, -0.25);

    const item = slot => {
      const iid = av.equipment[slot]; const it = iid && av.character.equipment[iid];
      if (!it) return null;
      return { it, vars: { ...itemVars(it, p, av.itemParams[slot], { escape: true }), rise: f(L.units.itemRise * U) } };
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
    const body = smoothPath(outlinePoints(L.units), true);
    const defs = `<defs>
      <radialGradient id="${id}-skin" cx="0.36" cy="0.22" r="0.95">
        <stop offset="0" stop-color="${skinLight}"/><stop offset="0.5" stop-color="${p.primary}"/><stop offset="1" stop-color="${skinDark}"/>
      </radialGradient>
      <linearGradient id="${id}-arm" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="${shade(p.primary, -0.04)}"/><stop offset="1" stop-color="${shade(p.primary, 0.32)}"/>
      </linearGradient>
      <linearGradient id="${id}-limb" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="${shade(p.primary, 0.06)}"/><stop offset="1" stop-color="${skinDark}"/>
      </linearGradient>
      <radialGradient id="${id}-belly">
        <stop offset="0.94" stop-color="${bellyCol}"/><stop offset="1" stop-color="${bellyCol}" stop-opacity="0"/>
      </radialGradient>
      <radialGradient id="${id}-chin">
        <stop offset="0" stop-color="${chinCol}" stop-opacity="0.2"/><stop offset="0.6" stop-color="${chinCol}" stop-opacity="0.14"/><stop offset="1" stop-color="${chinCol}" stop-opacity="0"/>
      </radialGradient>
      <linearGradient id="${id}-gill" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="${shade(p.accent, -0.1)}"/><stop offset="0.6" stop-color="${p.accent}"/><stop offset="1" stop-color="${shade(p.accent, 0.1)}"/>
      </linearGradient>
      <linearGradient id="${id}-mud" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="${shade(mudCol, 0.08)}"/><stop offset="1" stop-color="${shade(mudCol, -0.12)}"/>
      </linearGradient>
      <clipPath id="${id}-clip"><path transform="translate(0,${f(L.cy)})" d="${body}"/></clipPath>
    </defs>`;

    // ---------- parts ----------
    const tail = F.tail ? (() => {
      const rings = tailRings(L.units, b), side = k => rings.map(({ c, t, r }) => { const l = Math.hypot(t[0], t[1]); return [c[0] - t[1] / l * r * k, c[1] + t[0] / l * r * k]; });
      const d = smoothPath([...side(1), ...side(-1).reverse()]), [x, y] = rings[0].c;
      return `<g data-part="tail" data-pivot="${f(x * U)},${f(L.cy - y * U)}"><g transform="translate(0,${f(L.cy)})"><path d="${d}" fill="url(#${id}-limb)" ${stroke(2.8)}/></g></g>`;
    })() : '';

    // three soft fingers behind each end of the head
    const gill = side => {
      if (!F.gills) return '';
      const [x, y] = L.units.gill, gx = side * x * U, gy = L.cy - y * U;
      const fingers = gillFingers(b).map(([up, len, r]) =>
        `<path transform="rotate(${-side * (90 + up)})" d="${smoothPath(profileOutline(gillProfile(len, r)))}" fill="url(#${id}-gill)" ${stroke(2.8)}/>`).reverse().join('');
      return `<g data-part="gill${side > 0 ? 'R' : 'L'}" data-pivot="${f(gx)},${f(gy)}"><g transform="translate(${f(gx)},${f(gy)})">${fingers}</g></g>`;
    };

    const tuft = b.tuft > 0 && !av.equipment.head ? (() => {
      let s = '';
      const n = Math.round(b.tuft);
      for (let i = 0; i < n; i++) {
        const t = n === 1 ? 0 : i / (n - 1) - 0.5, x = t * 14;
        s += `<path d="M ${f(x)},${f(L.top + 3)} Q ${f(x + t * 18 - 4)},${f(L.top - 20)} ${f(x + t * 26 + 6)},${f(L.top - 24)}" stroke="${OL}" stroke-width="2.6" fill="none" stroke-linecap="round"/>`;
      }
      return s;
    })() : '';

    // details painted inside the body silhouette (the back ridge only shows in 3D)
    const B = L.units.belly;
    const chin = `<ellipse cx="0" cy="${f(L.neckY)}" rx="${f(0.86 * L.rx)}" ry="6" fill="url(#${id}-chin)"/>`;
    const belly = `<ellipse cx="0" cy="${f(L.cy - B.y * U)}" rx="${f(B.rx * U)}" ry="${f(B.ry * U)}" fill="url(#${id}-belly)"/>`;
    const spots = F.spots ? SPOTS.map(([x, y, r]) => `<ellipse cx="${f(x * L.rx)}" cy="${f(L.cy - y * L.ry)}" rx="${f(r * U)}" ry="${f(r * U * 0.8)}" fill="${p.spot || shade(p.primary, -0.15)}" opacity="0.8"/>`).join('') : '';
    const shine = F.shine ? `<path d="${smoothPath(SHINE.map(([x, y]) => [x * L.units.rx, y * L.units.ry]))}" transform="translate(0,${f(L.cy)})" stroke="#fff" stroke-width="3.5" fill="none" stroke-linecap="round" opacity="0.45"/>` : '';

    const toes = (cx, cy, rx, ry) => [-1, 1].map(k => `<path d="M ${f(cx + k * TOES.x * rx)},${f(cy + 0.12 * ry)} L ${f(cx + k * TOES.x * 1.08 * rx)},${f(cy + 0.72 * ry)}" stroke="${F.outline ? OL : skinDark}" stroke-width="1.9" stroke-linecap="round"/>`).join('');
    const foot = side => {
      const { x, y, size } = L.units.foot, cx = side * x * U, rf = size[0] * U, cy = -y * U, ry = size[1] * U;
      const col = F.mud ? `url(#${id}-mud)` : `url(#${id}-limb)`;
      return `<g data-part="leg${side > 0 ? 'R' : 'L'}"><ellipse cx="${f(cx)}" cy="${f(cy)}" rx="${f(rf)}" ry="${f(ry)}" fill="${col}" ${stroke(2.8)}/>${F.mud ? '' : toes(cx, cy, rf, ry)}</g>`;
    };

    // long legs start behind the belly
    const shin = side => {
      const { x, y } = L.units.foot, cx = side * x * U;
      return b.legLength > 0.38 ? `<path data-part="shin${side > 0 ? 'R' : 'L'}" d="M ${f(cx - 10)},${f(-y * U)} V ${f(-L.legH - 12)} H ${f(cx + 10)} V ${f(-y * U)}" fill="${F.mud ? mudCol : p.primary}" ${stroke(2.8)}/>` : '';
    };

    // position, angle and length are set in _poseArms()
    const arm = side => {
      const k = side > 0 ? 'R' : 'L', [fill, line] = armPaths(b.armLength);
      return `<g data-part="arm${k}"><path d="${fill}" fill="url(#${id}-arm)"/><path d="${line}" fill="none" ${stroke(3)}/>` +
        `<g data-part="hand${k}Anchor">${handItem('hand' + k, side)}</g></g>`;
    };

    const face = av.currentExpression;
    const blink = this.animator.blinking();
    this._faceKey = faceKey(face, this._faceOpts(blink));

    this.svg.innerHTML = `${defs}
      <g data-part="stage"><ellipse data-part="shadow"${this.host ? ' display="none"' : ''} cx="0" cy="0" rx="${f(L.rx * 1.0)}" ry="9" fill="${this.shadowColor || '#1d2a33'}" opacity="0.16"/>
      <g data-part="root"><g data-part="tilt"><g data-part="farLeg"></g><g data-part="propBack"></g>
        <g transform="translate(0,${f(L.cy)})">${itemSvg('back')}</g>
        ${tail}${gill(-1)}${gill(1)}<g data-part="shins">${shin(-1)}${shin(1)}</g><g data-part="limbs"></g><g data-part="farArm"></g>
        <path transform="translate(0,${f(L.cy)})" d="${body}" fill="url(#${id}-skin)"/>
        <g clip-path="url(#${id}-clip)">${chin}<g data-part="belly">${belly}</g>${spots}${shine}</g>
        <path data-part="body" transform="translate(0,${f(L.cy)})" d="${body}" fill="none" ${stroke(3)}/>
        <g data-part="tuft">${tuft}</g>
        <g data-part="feet">${foot(-1)}${foot(1)}</g>
        <g transform="translate(0,${f(L.cy)}) scale(${b.width},${b.height})">${itemSvg('back', 'svgFront')}</g>
        <g data-part="face">${faceSVG(face, this._faceOpts(blink))}</g>
        <g transform="translate(0,${f(L.neckY)}) scale(${f(bodyWidth(L.units, NECK_YN) * 1.034)},1)">${itemSvg('neck')}</g>
        <g data-part="faceItem"><g transform="translate(0,${f(L.cy - L.units.eye[1] * U)}) scale(${f(L.units.eye[0] / GLASSES_X)},${b.faceScale})">${itemSvg('face')}</g></g>
        <g data-part="mouthItem"><g transform="translate(0,${f(L.faceY + FOOD_Y * b.faceScale)}) scale(${f(b.faceScale * foodScale(av.itemParams.mouth))})">${itemSvg('mouth')}</g></g>
        <g data-part="headItem"><g transform="translate(0,${f(L.top + 2 + headSink(L.units, b, item('head')?.it) * U)}) scale(${headScale(b, item('head')?.it)})">${itemSvg('head')}</g></g>
        <g data-part="propFront"></g>${arm(-1)}${arm(1)}<g data-part="propTop"></g>
      </g></g>
      <g data-part="effect"></g></g>`;

    this.parts = {};
    for (const el of this.svg.querySelectorAll('[data-part]')) this.parts[el.dataset.part] = el;
    this.L = L; this._outline = null; this._mirrored = false; this._scene = null; this._dropRiders();
    this._fitTexts();
    this._armLen = {};
    this._poseArms({ armL: 0, armR: 0, holdL: 0, holdR: 0 });
    this._applyViewBox();
    this._effectId = undefined;
    this._dirty = false;
  }

  /** Place both arms and keep upright held items vertical. */
  _poseArms(P) {
    const av = this.avatar, L = this.L, P_ = this.parts;
    for (const [k, side] of [['R', 1], ['L', -1]]) {
      const id = !P.at && av.equipment['hand' + k], it = id && av.character.equipment[id]; // hands on a prop have put everything else away
      const A = solveArm(L.units, av.body, P['arm' + k], P['hold' + k], it, side, P), a = -side * A.angle;
      const len = A.len * Math.cos(A.lean * Math.PI / 180); // seen from the front
      P_['arm' + k].setAttribute('transform', `translate(${f(side * A.shoulder[0] * U)},${f(L.cy - A.shoulder[1] * U)}) rotate(${f(a)})`);
      if (!(Math.abs(len - this._armLen[k]) < 1e-4)) {
        this._armLen[k] = len;
        const paths = P_['arm' + k].querySelectorAll(':scope > path');
        armPaths(len).forEach((d, i) => paths[i].setAttribute('d', d));
        P_[`hand${k}Anchor`].setAttribute('transform', `translate(0,${f(len * U)})`);
      }
      P_[`hand${k}Item`]?.setAttribute('transform', `rotate(${f((it?.orient === 'upright' ? -a : 0) + itemSway(P.sway || 0, side))})`);
    }
  }

  _dropRiders() { for (const r of this.riders || []) { r.renderer.dispose(); r.avatar.dispose(); } this.riders = []; }

  /** Draw what the action brings along, with its passengers; null puts it away. */
  _setScene(S) {
    this._scene = S; this._dropRiders();
    const av = this.avatar, P_ = this.parts, line = av.features.outline ? av.palette.outline : null, rise = S ? riseOf(S, this._rest.top) : 0;
    for (const [k, layer] of [['propBack', 'back'], ['propFront', 'front'], ['propTop', 'top']]) P_[k].innerHTML = S ? propSVG(S.def, layer, av.palette, line, rise, S.grip) : '';
    for (const k of ['handLItem', 'handRItem']) if (P_[k]) P_[k].style.display = S ? 'none' : '';
    P_.feet.append(P_.legR); P_.farLeg.textContent = '';
    P_.limbs.innerHTML = S?.def.crank ? ['L', 'R'].map(k => `<path data-limb="${k}" fill="none" stroke="${av.palette.outline}" stroke-width="${line ? 19 : 0}" stroke-linecap="round"/><path data-limb="${k}" fill="none" stroke="${shade(av.palette.primary, -0.06)}" stroke-width="13.4" stroke-linecap="round"/>`).join('') : '';
    // the arm and the leg on the far side go behind the body and the frame
    const far = !!S?.side;
    if (far) { P_.farArm.append(P_.armR); if (S.def.crank) { P_.farLeg.append(...P_.limbs.querySelectorAll('[data-limb="R"]'), P_.legR); } }
    else P_.propTop.before(P_.armR);
    this._turning = [...P_.propBack.querySelectorAll('[data-turn]')]; this._ink = [...P_.propFront.querySelectorAll('[data-ink]')]; // without those of the passengers
    this._fitKey = null;
    if (!S) { P_.stage.removeAttribute('transform'); return; }
    if (!this.host) this._sceneTop = Math.max(S.lift + this._rest.top, (S.def.box[2] + rise) * S.size / U);
    (S.def.riders || []).forEach((r, i) => {
      const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      g.setAttribute('transform', `translate(${r.at},0)`); P_.propBack.append(g);
      const who = new Avatar(av.character);
      Object.assign(who, { body: { ...av.character.body, scale: r.scale }, palette: passengerPalette(av.character, av.palette, i + 1), features: { ...av.features }, equipment: {}, itemParams: {} });
      who.play(av.action, { loop: true }); who.actionStartedAt = av.actionStartedAt - r.delay * 1000;
      const animator = new Animator(who, { physics: this.animator.physics, rider: i + 1, blendMs: 1 });
      this.riders.push({ avatar: who, renderer: new SvgRenderer(g, who, animator, { host: g }) });
    });
  }

  /** Everything of the scene inside the room there is: shrinks and shifts, only while the prop is there. */
  _fitStage(P, now) {
    const S = this._scene, s = this.avatar.body.scale, f_ = this.avatar.facing, key = `${this.avatar.actionStartedAt},${f_},${this.svg.clientWidth},${this.svg.clientHeight}`;
    if (key !== this._fitKey) {
      this._fitKey = key; this._fit = [1, 0];
      const m = this.svg.getScreenCTM(), r = this.svg.getBoundingClientRect();
      if (m?.a && r.width) {
        const { top = 0, side = 0 } = this.bleed && this.bleed.hold !== false ? this.bleed : {}, k = S.size / U, u = m.a * U * s;
        const half = this._rest.half, x = [Math.min(-half, S.def.box[0] * k), Math.max(half, S.def.box[1] * k)];
        this._fit = fitScene([...(f_ < 0 ? [-x[1], -x[0]] : x), this._sceneTop], [
          (Math.max(side ? 0 : -Infinity, r.left - side * r.width) - m.e) / u + 0.05, (Math.min(side ? innerWidth : Infinity, r.right + side * r.width) - m.e) / u - 0.05,
          (m.f - Math.max(top ? 0 : -Infinity, r.top - top * r.height)) / (m.d * U * s) - 0.05]);
      }
    }
    const [k, dx] = this._fit, w = P.prop, q = 1 + (k - 1) * w;
    this.parts.stage.setAttribute('transform', `translate(${f(dx * U * s * w)},0) scale(${f(q)})`);
  }

  /** Page position of the upper right edge of the head as drawn right now; null when not shown. */
  headEdge() {
    const m = this.parts?.tilt?.getScreenCTM(); if (!m || !this.L) return null;
    const [x, y] = surfacePoint(this.L.units, MARK_THETA, Math.PI / 2), X = x * U * Math.sign(m.a || 1), Y = -(this.L.units.cy + y) * U;
    return [m.a * X + m.c * Y + m.e, m.b * X + m.d * Y + m.f];
  }

  /** On a vehicle: page px of one unit of the way (the wheels turn for it) and how far it reaches to a side; else null. */
  rideSpan() {
    const S = this._scene, m = S?.side && this.svg.getScreenCTM(); if (!m?.a) return null;
    const px = m.a * U * this.avatar.body.scale, [k, dx] = this._fit || [1, 0], unit = px * S.size * k;
    return { unit, half: Math.max(-S.def.box[0], S.def.box[1]) / U * unit + Math.abs(dx) * px };
  }

  /** Keep the prop still while the body leans, and give hands and feet their places. Returns the pose for the arms. */
  _poseScene(P, y, sx, sy, turn) {
    const S = this._scene, P_ = this.parts, L = this.L, body = this.avatar.body, s = body.scale, size = S.rider ? 1 : S.size * s, w = P.prop;
    const put = new DOMMatrix().translate(P.x * U * s, -y * U * s).scale(turn * size, size);
    const now = new DOMMatrix().translate(P.x * U * s, -(y + P.lift) * U * s).scale(sx * s, sy * s).translate(0, -TILT_PIVOT * U).rotate(P.tilt).translate(0, TILT_PIVOT * U + P.pitch * 0.25);
    const m = now.inverse().multiply(put), to = `matrix(${[m.a, m.b, m.c, m.d, m.e, m.f].map(v => v.toFixed(4))})`;
    for (const k of ['propBack', 'propFront', 'propTop']) { P_[k].setAttribute('transform', to); P_[k].setAttribute('opacity', f(w)); }
    // places above the floor -> from the middle of the leaning body
    const a = P.tilt * Math.PI / 180, c = Math.cos(a), n = Math.sin(a), wide = Math.abs(sx / turn), at = {}, hands = handsAt(S, P, body, true);
    for (const k of ['R', 'L']) {
      const x = hands[k][0] / wide, h = (hands[k][1] - P.lift) / sy - TILT_PIVOT;
      at[k] = [x * c - h * n, x * n + h * c + TILT_PIVOT + P.pitch * 0.25 / U - L.units.cy, L.units.shoulder[2]];
      for (const el of P_.propTop.querySelectorAll(`[data-on="hand${k}"]`)) el.setAttribute('transform', `translate(${f(hands[k][0] * U / S.size * (S.rider ? s : 1))},${f(-hands[k][1] * U / S.size * (S.rider ? s : 1))})`);
    }
    const feet = feetAt(S, P, body, true);
    if (feet) {
      for (const g of [P_.limbs, P_.farLeg]) { g.setAttribute('transform', P_.feet.getAttribute('transform')); g.setAttribute('opacity', f(w)); }
      for (const [k, side] of [['R', 1], ['L', -1]]) {
        const foot = L.units.foot, dx = (feet[k][0] - side * foot.x) * w * U, dy = -((feet[k][1] - P.lift) / sy - foot.y) * w * U;
        P_['leg' + k].setAttribute('transform', `translate(${f(dx)},${f(dy)})`);
        const hip = [side * (S.side ? SIDE.hip : 0.32) * L.units.rx * U, -(L.units.legH + 0.3) * U], end = [side * foot.x * U + dx, -foot.y * U + dy];
        for (const el of [...P_.limbs.children, ...P_.farLeg.children]) if (el.dataset.limb === k) el.setAttribute('d', `M ${hip.map(f)} Q ${f(Math.max(hip[0], end[0]) + (S.side ? 6 : side * 5))},${f((hip[1] + end[1]) / 2)} ${end.map(f)}`);
      }
    }
    // things that turn, and what has been written
    const deg = { pedal: P.pedal, roll: P.roll, level: -P.pedal };
    for (const el of this._turning) el.setAttribute('transform', `rotate(${f(deg[el.dataset.turn] % 360)})`);
    this._ink.forEach((el, i) => el.setAttribute('stroke-dasharray', `${f(Math.max(0, Math.min(1, P.ink - i)))} 2`));
    return { ...P, at, near: S.side ? { L: SIDE.near * L.units.rx, R: SIDE.far * L.units.rx } : null };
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
    const pose = this.animator.pose(now), P = { ...pose, tilt: pose.tilt + pose.lean }, L = this.L, s = av.body.scale, P_ = this.parts;

    // yaw: 2D fakes turning by squeezing horizontally; facing flips while walking
    const yaw = (P.turn + P.spin) * Math.PI / 180;
    let k = Math.cos(yaw);
    if (Math.abs(k) < 0.35) k = 0.35 * Math.sign(k || 1); // never as thin as a needle
    // room above the head, looked up once per action (the drawing may overflow its box, not the window)
    const [y, sy] = this.airScale.apply(P, av.actionStartedAt, () => {
      const m = this.svg.getScreenCTM(), act = av.character.actions[av.action];
      this._limit = m?.d ? m.f / m.d / U / s - 0.06 : Infinity;
      this._halfRoom = m?.a ? Math.min(m.e, window.innerWidth - m.e) / m.a / U / s - 0.04 : Infinity;
      return this._air = airRoom(act, this._rest.top, this._limit);
    }, now);
    const wide = Math.min(1 + (1 - sy) * 0.8, Math.max(1, this._halfRoom / this._rest.half)), sx = wide * k * av.facing;
    const S = this.animator.scene;
    if (S?.def !== this._scene?.def) this._setScene(S);
    if (S && !this.host) this._fitStage(P, now);
    P_.root.setAttribute('transform', `translate(${f(P.x * U * s)},${f(-(y + P.lift) * U * s)}) scale(${f(sx * s)},${f(sy * s)})`);
    if (sx < 0 !== this._mirrored) { // turned to the left the whole drawing is mirrored: letters are turned back
      this._mirrored = sx < 0;
      for (const el of this.svg.querySelectorAll('text[data-fit]')) if (sx < 0) el.setAttribute('transform', `translate(${2 * el.getAttribute('x')},0) scale(-1,1)`); else el.removeAttribute('transform');
    }
    P_.tilt.setAttribute('transform', `rotate(${f(P.tilt)},0,${-TILT_PIVOT * U}) translate(0,${f(P.pitch * 0.25)})`);
    // the feet stay flat on the floor while the body leans: undo the lean for them
    for (const el of [P_.feet, P_.shins]) el.setAttribute('transform', `translate(0,${f(-P.pitch * 0.25)}) rotate(${f(P.tilt * (footLean(P.y) - 1))},0,${-TILT_PIVOT * U})`);
    const reach = S?.side && !this.host ? [(S.def.box[0] + S.def.box[1]) / 2 * S.size * av.facing * P.prop, 1 + ((S.def.box[1] - S.def.box[0]) / 2 * S.size / L.rx * 0.8 - 1) * P.prop] : [0, 1];
    P_.shadow.setAttribute('transform', `translate(${f(reach[0] * s)},0) scale(${f(s / (1 + y * 0.6) * reach[1])},${f(s)})`);

    const rot = (el, deg) => { if (el) el.setAttribute('transform', `rotate(${f(deg)},${el.dataset.pivot})`); };
    P_.headItem.setAttribute('transform', `rotate(${f(P.sway * HAT_SWAY)},0,${f(L.cy - HAT_PIVOT * L.ry)})`);
    const half = S?.side ? P.prop : 0, turned = half ? ` scale(${f(1 - 0.08 * half)},1)` : '';
    const gx = f(P.lookX * 2.5 * av.facing + SIDE.face * L.rx * half), gy = -P.lookY * 1.8; // 2D: the face slides over the head
    P_.face.setAttribute('transform', `translate(${gx},${f(L.faceY + gy)})${turned}`);
    for (const k of ['faceItem', 'mouthItem']) P_[k].setAttribute('transform', `translate(${gx},${f(gy)})${turned}`);
    P_.belly.setAttribute('transform', `translate(${f(SIDE.belly * L.rx * half)},0)`);
    rot(P_.tail, P.tail);
    rot(P_.gillR, P.gill * 10);
    if (half && P_.gillR) P_.gillR.setAttribute('transform', `translate(${f(-SIDE.gill * L.rx * half)},0) ${P_.gillR.getAttribute('transform')}`);
    rot(P_.gillL, -P.gill * 10);
    for (const k of ['L', 'R']) for (const el of [P_['leg' + k], P_['shin' + k]])
      el?.setAttribute('transform', `translate(0,${f(-Math.max(0, P['leg' + k]) * 0.35)})`);
    this._poseArms(S ? this._poseScene(P, y, sx, sy, k * av.facing) : P);
    for (const r of this.riders) { r.avatar.actionLoop = av.actionLoop; r.renderer.frame(now); }

    // effect bubble floats above the head (not affected by squash/flip)
    const eff = face.effect || '';
    if (eff !== this._effectId) { this._effectId = eff; P_.effect.innerHTML = eff ? effectSVG(eff, av.palette) : ''; }
    if (eff) {
      const bob = Math.sin(now / 300) * 4;
      const [ex, ey0] = effectAnchor(L.units, av.equipment), ey = Math.min(ey0, this._limit - y - 0.4);
      P_.effect.setAttribute('transform', `translate(${f(ex * U * s)},${f((bob - ey * U) * s - (y + P.lift) * U * s)}) scale(${f(s * 0.75)})`);
    }
  }
}
