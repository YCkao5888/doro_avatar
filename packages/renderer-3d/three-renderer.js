// 3D renderer: procedural Three.js model built from the same silhouette
// (core/body-shape.js), actions and equipment data as the 2D renderer.
// - Look: matte plush / clay skin, soft key light and a thin colored outline.
// - Face: the shared SVG from core/face.js, projected from the front onto a
//   shell over the body, so every 2D expression works in 3D.
// - Equipment: built from the item's "mesh" primitive list.
// Units: 1 = one body radius. Origin at the feet, +y up, +z towards the viewer.

import * as THREE from 'three';
import { U, FACE_BOX, faceSVG, faceKey, effectSVG, FOOD_Y, foodScale } from '../core/face.js';
import { svgDocument, svgToImage } from '../core/svg-image.js';
import { applyTemplate, itemVars } from '../core/character.js';
import { fitText, textMeter } from '../core/text-fit.js';
import { shade, mix } from '../core/color.js';
import { AirScale, Animator, airRoom, samplePose } from '../core/animation.js';
import { Avatar } from '../core/avatar.js';
import { handsAt, feetAt, riseOf, passengerPalette } from '../core/scene.js';
import { propModel } from './prop-mesh.js';
import { FrameLoop } from '../core/frame-loop.js';
import {
  bodyLayout, MARK_THETA, surfacePoint, surfaceNormal, surfaceAt, bodyWidth, bodyDepth, NECK_YN,
  gillProfile, gillFingers, armProfile, tailRings, solveArm, effectAnchor, GLASSES_X, SPOTS, SHINE, TOES, TILT_PIVOT, footLean, headScale, headSink, HOLD_MIN, HAT_SWAY, HAT_PIVOT, itemSway, smoothstep,
} from '../core/body-shape.js';

const DEG = Math.PI / 180;

// ---------- look: every material and light value in one place ----------
const WALK_YAW = 40; // turned towards where it walks
const LOOK = {
  skin: { roughness: 0.62, sheen: 0.08, sheenRoughness: 0.8, sheenTint: 0.35 }, // sheen only in high quality
  mudRoughness: 0.8,
  hemi: { sky: '#FFFDFA', ground: 0.16, high: 2.60, low: 2.74 }, // ground: share of the skin color in the light from below
  key: { color: '#FFFFFF', intensity: 0.22, low: 0.38, pos: [-3, 5, 4] },
  fill: { color: '#FFFFFF', intensity: 0.15, pos: [3, 1, 4] },
  rim: { color: '#FFFAF0', intensity: 0.25, pos: [3, 3, -4] },
  environment: 0.06,
  edge: 0.20,                                           // soft light along the contour, only in high quality
  crease: { shoulder: [0.14, 0.20], foot: [0.26, 0.24], tail: [0.18, 0.30], gill: [0.16, 0.24], onFoot: [0.26, 0.16] }, // [darkness, reach] where parts meet
  shadow: { tint: 0.35, body: [1.25, 0.95, 0.42], foot: [0.44, 0.46, 0.34] }, // [width, depth, opacity]
  // width: thinner on top, heavier below. lift: how far a contour is kept in front of the body it sinks into
  outline: { body: 0.046, part: 0.036, item: 0.034, top: 0.80, bottom: 1.15, max: 0.05, armLift: 0.36, armLiftHolding: 0.06, footLift: 0.6, taper: 0.18 },
};

export const layout3D = bodyLayout;

// ---------- geometry ----------
/** Triangle indices for a grid of rows x cols vertices (counter-clockwise from outside). */
function gridIndex(rows, cols) {
  const ix = [];
  for (let i = 0; i < rows - 1; i++) for (let j = 0; j < cols - 1; j++) {
    const a = i * cols + j, b = a + cols;
    ix.push(a, b, a + 1, b, b + 1, a + 1);
  }
  return ix;
}

/** Outline width for a surface looking up (ny = 1) or down (-1). */
const outlineWidth = (w, ny) => Math.min(LOOK.outline.max, w * THREE.MathUtils.lerp(LOOK.outline.top, LOOK.outline.bottom, smoothstep(0.6, -0.8, ny)));

/** Part of the body surface, pushed out by `offset`. uv(theta, phi, point) maps the texture. */
function surfaceGeometry(L, { theta = [0, Math.PI], phi = [-Math.PI, Math.PI], rows = 65, cols = 97, offset = 0, uv }) {
  const pos = [], nor = [], tex = [];
  for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) {
    const th = THREE.MathUtils.lerp(theta[0], theta[1], i / (rows - 1)), ph = THREE.MathUtils.lerp(phi[0], phi[1], j / (cols - 1));
    const p = surfacePoint(L, th, ph), n = surfaceNormal(L, th, ph);
    const o = typeof offset === 'function' ? offset(n[1]) : offset;
    pos.push(p[0] + n[0] * o, p[1] + n[1] * o, p[2] + n[2] * o);
    nor.push(...n); tex.push(...uv(th, ph, p));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(tex, 2));
  g.setIndex(gridIndex(rows, cols));
  return g;
}

const bodyUV = (th, ph) => [0.5 + ph / (2 * Math.PI), 1 - th / Math.PI];

/** Shell over the front of the body; the face drawing is projected straight from the front, as in 2D. */
function faceGeometry(L) {
  const [bx, by, bw, bh] = FACE_BOX;
  return surfaceGeometry(L, {
    theta: [0, Math.acos(-0.4)], phi: [-1.5, 1.5], rows: 49, cols: 65, offset: 0.004,
    uv: (th, ph, [x, y]) => [(U * x - bx) / bw, 1 + (U * (y - L.faceY) + by) / bh],
  });
}

/**
 * Solid of revolution along -y from a list of [distance, radius] (see
 * armProfile / gillProfile). `update` rewrites it in place, e.g. for a longer arm.
 */
class Revolved {
  constructor(profile, { cols = 21, flat = 1, offset = 0, taper = 0 } = {}) {
    this.cols = cols; this.flat = flat; this.width = offset; this.taper = taper; // taper: the offset grows from 0 over this length
    this.geometry = new THREE.BufferGeometry();
    for (const k of ['position', 'normal']) this.geometry.setAttribute(k, new THREE.BufferAttribute(new Float32Array(profile.length * cols * 3), 3));
    this.geometry.setIndex(gridIndex(profile.length, cols));
    this.update(profile);
  }
  update(profile) {
    const { position, normal } = this.geometry.attributes, { cols, flat, width, taper } = this, n = profile.length;
    for (let i = 0; i < n; i++) {
      const [s, r] = profile[i], a = profile[Math.max(0, i - 1)], b = profile[Math.min(n - 1, i + 1)];
      const ds = b[0] - a[0], dr = b[1] - a[1], offset = taper ? width * smoothstep(0, taper, s) : width;
      for (let j = 0; j < cols; j++) {
        const w = j / (cols - 1) * Math.PI * 2, sin = Math.sin(w), cos = Math.cos(w);
        let nx = ds * sin, ny = dr, nz = ds * cos / flat;
        const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
        const k = i * cols + j;
        normal.setXYZ(k, nx, ny, nz);
        position.setXYZ(k, r * sin + nx * offset, -s + ny * offset, r * cos * flat + nz * offset);
      }
    }
    position.needsUpdate = normal.needsUpdate = true;
  }
}

/** Tube with round end through tailRings(). */
function tailGeometry(rings, origin, cols = 21) {
  const pos = [];
  for (const { c, t, r } of rings) {
    const up = new THREE.Vector3(-t[1], t[0], 0).normalize(), side = new THREE.Vector3().crossVectors(up, new THREE.Vector3(...t)).normalize();
    for (let j = 0; j < cols; j++) {
      const w = j / (cols - 1) * Math.PI * 2, s = Math.sin(w) * r, k = Math.cos(w) * r;
      pos.push(c[0] - origin[0] + side.x * s + up.x * k, c[1] - origin[1] + side.y * s + up.y * k, c[2] - origin[2] + side.z * s + up.z * k);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(gridIndex(rings.length, cols));
  g.computeVertexNormals();
  g.setAttribute('normal', smoothNormals(g));
  return g;
}

/** Normals averaged over vertices that share a position (hides seams, keeps outlines closed at hard edges). */
function smoothNormals(geo) {
  const pos = geo.attributes.position, nor = geo.attributes.normal, sums = new Map(), keys = [];
  for (let i = 0; i < pos.count; i++) {
    const key = [pos.getX(i), pos.getY(i), pos.getZ(i)].map(v => Math.round(v * 1e4)).join();
    keys.push(key);
    const n = new THREE.Vector3().fromBufferAttribute(nor, i), s = sums.get(key) || sums.set(key, { sum: new THREE.Vector3(), seen: [] }).get(key);
    if (!s.seen.some(o => o.distanceToSquared(n) < 1e-4)) { s.seen.push(n); s.sum.add(n); } // count each face direction once
  }
  for (const s of sums.values()) s.sum.normalize();
  const out = new THREE.BufferAttribute(new Float32Array(pos.count * 3), 3);
  keys.forEach((k, i) => { const v = sums.get(k).sum; out.setXYZ(i, v.x, v.y, v.z); });
  return out;
}

const outlineMesh = (geometry, color) => {
  const o = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color, side: THREE.BackSide }));
  o.userData.outline = true;
  return o;
};

/**
 * Pull an outline (or skin) towards the viewer in depth only (units), so its contour stays whole
 * where it would sink into the body. `weight` (GLSL) limits it to a part of the mesh.
 * Returns the uniform.
 */
function liftOutline(material, value = 0, weight = '1.0') {
  const lift = { value }, before = material.onBeforeCompile, key = material.customProgramCacheKey();
  material.onBeforeCompile = s => {
    before(s);
    s.uniforms.lift = lift;
    s.vertexShader = 'uniform float lift;\n' + s.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
      vec4 near = projectionMatrix * (mvPosition + vec4(0.0, 0.0, lift * ${weight}, 0.0));
      gl_Position.z = near.z / near.w * gl_Position.w;`);
  };
  material.customProgramCacheKey = () => key + 'lift' + weight;
  return lift;
}

/**
 * Keep a limb's outline outside the limb's own silhouette, so a lifted contour has the same
 * width all around. The skin marks its pixels (also where it sinks into the body), the
 * outline is drawn afterwards and skips them. `bit`: one stencil bit per limb.
 */
function outsideOnly(mesh, o, bit) {
  Object.assign(mesh.material, { stencilWrite: true, stencilWriteMask: bit, stencilRef: bit, stencilZFail: THREE.ReplaceStencilOp, stencilZPass: THREE.ReplaceStencilOp });
  o.renderOrder = 0.5;
  Object.assign(o.material, { stencilWrite: true, stencilWriteMask: 0, stencilRef: 0, stencilFuncMask: bit, stencilFunc: THREE.EqualStencilFunc });
}

/** Outline that lies on the body without gaps: front faces only, slightly lifted, never over its own part. */
function closeOutline(mesh, bit, lift, weight) {
  const o = mesh.children[0];
  o.material.side = THREE.FrontSide;
  liftOutline(o.material, lift, weight); outsideOnly(mesh, o, bit);
}

const ARM_LIFT = 'smoothstep(0.0, 0.16, -position.y)'; // not at the shoulder, where the arm grows out of the body

/**
 * Make the shoulder grow out of the body: near the root the arm is lit like the skin around it
 * and gets the same crease tone. Returns the uniform with that skin's normal (arm space).
 */
function blendRoot(material, tone) {
  const rootNormal = { value: new THREE.Vector3(0, 1, 0) }, before = material.onBeforeCompile, key = material.customProgramCacheKey();
  material.onBeforeCompile = s => {
    before(s);
    Object.assign(s.uniforms, { rootNormal, rootTone: { value: new THREE.Vector3(...tone) } });
    s.vertexShader = 'uniform vec3 rootNormal;\nvarying float vRoot;\n' + s.vertexShader.replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
      vRoot = 1.0 - smoothstep(-0.06, 0.18, -position.y);
      objectNormal = normalize(mix(objectNormal, rootNormal, vRoot));`);
    s.fragmentShader = 'uniform vec3 rootTone;\nvarying float vRoot;\n' + s.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      diffuseColor.rgb *= mix(vec3(1.0), rootTone, vRoot);`);
  };
  material.customProgramCacheKey = () => key + 'root';
  return rootNormal;
}

const FOOT_LIFT = 'smoothstep(-0.7, -0.1, normalize(modelViewMatrix[2].xyz).z)'; // not from behind, where the body hides the feet

/** Soft light along the contour, tinted by the skin itself. */
function edgeLight(material) {
  material.onBeforeCompile = s => {
    s.fragmentShader = s.fragmentShader.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      reflectedLight.indirectDiffuse += diffuseColor.rgb * ${LOOK.edge.toFixed(3)} * pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 3.0);`);
  };
  material.customProgramCacheKey = () => 'edge';
  return material;
}

/** Channel factors for a crease of strength a: a deeper tone of the color, never grey. */
function creaseTone(c, a) {
  const m = Math.max(c.r, c.g, c.b, 1e-3);
  return [c.r, c.g, c.b].map(v => Math.max(0, 1 - a * (1 + 0.9 * (1 - v / m))));
}

/** Vertex colors that darken a mesh where dark(x, y, z) > 0: a deeper tone of `hex`, never grey. */
function paintCreases(geometry, hex, dark) {
  const c = new THREE.Color(hex), P = geometry.attributes.position, out = new Float32Array(P.count * 3);
  for (let i = 0; i < P.count; i++) {
    out.set(creaseTone(c, dark(P.getX(i), P.getY(i), P.getZ(i))), i * 3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(out, 3));
}
/** Profile with more steps, for painted details. */
const finer = (profile, n) => Array.from({ length: n }, (_, i) => profileAt(profile, i / (n - 1) * (profile.length - 1)));
function profileAt(profile, k) {
  const i = Math.min(profile.length - 2, Math.floor(k)), t = k - i;
  return profile[i].map((v, c) => v + (profile[i + 1][c] - v) * t);
}

/** Paint a thin line where revolved parts of one group meet each other; it fades out towards their common root. */
function paintSeams(parts, flat, hex, line) {
  const base = new THREE.Color(hex), ink = new THREE.Color(line), v = new THREE.Vector3();
  for (const m of parts) m.updateMatrix();
  for (const m of parts) {
    const P = m.geometry.attributes.position, out = new Float32Array(P.count * 3).fill(1);
    const others = parts.filter(o => o !== m).map(o => [o.matrix.clone().invert().multiply(m.matrix), o.userData.profile]);
    for (let i = 0; i < P.count; i++) {
      let near = 1;
      for (const [to, pr] of others) {
        v.fromBufferAttribute(P, i).applyMatrix4(to);
        const k = pr.findIndex(q => q[0] >= -v.y);
        if (k > 0) near = Math.min(near, Math.abs(Math.hypot(v.x, v.z / flat) - profileAt(pr, k - 1 + (-v.y - pr[k - 1][0]) / (pr[k][0] - pr[k - 1][0] || 1))[1]));
      }
      const a = smoothstep(0.034, 0.018, near) * smoothstep(0.08, 0.2, -P.getY(i));
      ['r', 'g', 'b'].forEach((c, k) => { out[i * 3 + k] = 1 + (ink[c] / Math.max(base[c], 0.02) - 1) * a; });
    }
    m.geometry.setAttribute('color', new THREE.BufferAttribute(out, 3));
  }
}
const falloff = ([strength, reach], d) => strength * Math.exp(-((Math.max(0, d) / reach) ** 2));

/** Outline: a copy of the mesh pushed out along its normals. `width` is a number or (normal, position) => number. */
function addOutline(mesh, color, width) {
  const from = mesh.geometry.userData.contour || mesh.geometry; // e.g. the same shape without twisted stripes
  const g = new THREE.BufferGeometry(), src = from.attributes.position, n = smoothNormals(from);
  const pos = new Float32Array(src.count * 3), s = mesh.scale;
  for (let i = 0; i < src.count; i++) {
    // the mesh may be scaled unevenly: work out the true normal, then undo the scale
    const v = new THREE.Vector3(n.getX(i) / s.x, n.getY(i) / s.y, n.getZ(i) / s.z).normalize();
    v.multiplyScalar(typeof width === 'function' ? width(v, new THREE.Vector3().fromBufferAttribute(src, i)) : width);
    pos.set([src.getX(i) + v.x / s.x, src.getY(i) + v.y / s.y, src.getZ(i) + v.z / s.z], i * 3);
  }
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(from.index?.clone() ?? null);
  mesh.add(outlineMesh(g, color));
  return mesh;
}

/** 'auto' -> 'low' on software renderers (SwiftShader, llvmpipe...), else 'high'. ?quality= overrides. */
function resolveQuality(q, renderer) {
  const url = new URLSearchParams(location.search).get('quality');
  if (url === 'high' || url === 'low') return url;
  if (q === 'high' || q === 'low') return q;
  try {
    const gl = renderer.getContext(), ext = gl.getExtension('WEBGL_debug_renderer_info');
    const name = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    if (/swiftshader|llvmpipe|software|basic render/i.test(name)) return 'low';
  } catch { /* ignore */ }
  return 'high';
}

let _blank;
const blankTexture = () => {
  if (!_blank) { _blank = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1); _blank.needsUpdate = true; }
  return _blank;
};

const plainMat = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.7, ...extra });

function textTexture(text, w, h, color, bg, fontSize = h * 0.55) {
  const cw = 1024, ch = Math.round(1024 * h / w);
  const c = document.createElement('canvas'); c.width = cw; c.height = ch;
  const ctx = c.getContext('2d');
  if (bg !== 'none') { ctx.fillStyle = bg || '#fff'; ctx.fillRect(0, 0, cw, ch); }
  const family = '"Noto Sans TC", "Microsoft JhengHei", sans-serif', { size, lines } = fitText(text, cw * 0.95, ch * 0.96, ch * fontSize / h, textMeter(family));
  ctx.font = `700 ${size}px ${family}`;
  ctx.fillStyle = color || '#000'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  lines.forEach((line, i) => ctx.fillText(line.trim(), cw / 2, ch / 2 + size * 1.15 * (i - (lines.length - 1) / 2)));
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

function shadowTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const ctx = c.getContext('2d'), g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (let i = 0; i <= 8; i++) g.addColorStop(i / 8, `rgba(255,255,255,${(1 - smoothstep(0.3, 1, i / 8)).toFixed(3)})`);
  ctx.fillStyle = g; ctx.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

/** Points of an SVG path (absolute M L Q C Z, one line) in units, y up: items share the drawing of their 2D version. */
function pathPoints(d) {
  const num = d.match(/[MLQCZ]|-?\d*\.?\d+/g) || [], out = [], mix2 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  let cmd = 'M', at = null;
  while (num.length) {
    if (/[A-Z]/.test(num[0])) { cmd = num.shift(); continue; }
    const p = Array.from({ length: { M: 1, L: 1, Q: 2, C: 3 }[cmd] || 1 }, () => [+num.shift(), +num.shift()]);
    if (cmd !== 'M') p.unshift(at);
    const n = p.length > 2 ? 12 : 1;
    for (let i = 1; i <= n; i++) { // de Casteljau
      let q = p;
      while (q.length > 1) q = q.slice(1).map((b, k) => mix2(q[k], b, i / n));
      out.push(new THREE.Vector2(q[0][0] / U, -q[0][1] / U));
    }
    at = p[p.length - 1];
  }
  return out.filter((p, i) => !i || p.distanceTo(out[i - 1]) > 1e-3);
}

function roundedRect(w, h, r) {
  const out = [];
  r = Math.min(r, w / 2, h / 2);
  [[1, 1], [-1, 1], [-1, -1], [1, -1]].forEach(([x, y], q) => {
    for (let i = 0; i <= 8; i++) { const a = (q + i / 8) * Math.PI / 2; out.push(new THREE.Vector2(x * (w / 2 - r) + Math.cos(a) * r, y * (h / 2 - r) + Math.sin(a) * r)); }
  });
  return out;
}

function gridGeometry(pos, rows, cols) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(gridIndex(rows, cols));
  g.computeVertexNormals(); g.setAttribute('normal', smoothNormals(g));
  return g;
}

/**
 * Plate with rounded edges around a closed contour, centered on z = 0. The contour is the outer silhouette
 * and must be visible as a whole from its middle. `puff`: how much the faces bulge.
 */
function plateGeometry(contour, depth, { bevel = 0.05, puff = 0 } = {}) {
  const line = contour[0].distanceTo(contour[contour.length - 1]) < 1e-3 ? contour : [...contour, contour[0].clone()];
  if (THREE.ShapeUtils.area(line) < 0) line.reverse();
  // even steps along the contour
  const run = [0]; line.forEach((p, i) => { if (i) run.push(run[i - 1] + p.distanceTo(line[i - 1])); });
  const cols = 73, len = run[run.length - 1], pts = [];
  for (let j = 0, k = 1; j < cols; j++) {
    const s = len * j / (cols - 1); while (k < run.length - 1 && run[k] < s) k++;
    pts.push(line[k - 1].clone().lerp(line[k], (s - run[k - 1]) / (run[k] - run[k - 1] || 1)));
  }
  const box = new THREE.Box2().setFromPoints(pts), mid = box.getCenter(new THREE.Vector2()), half = depth / 2, b = Math.min(bevel, half);
  // the inset line: from each point towards the middle until it is `b` away from the contour (never crosses itself)
  const gap = (x, y) => {
    let d = 9;
    for (let k = 1; k < cols; k++) {
      const a = pts[k - 1], u = pts[k].x - a.x, v = pts[k].y - a.y, t = Math.max(0, Math.min(1, ((x - a.x) * u + (y - a.y) * v) / (u * u + v * v || 1)));
      d = Math.min(d, Math.hypot(x - a.x - t * u, y - a.y - t * v));
    }
    return d;
  };
  const inner = pts.map(p => {
    let lo = 0, hi = 0.05;
    while (hi < 0.9 && gap(p.x + (mid.x - p.x) * hi, p.y + (mid.y - p.y) * hi) < b) { lo = hi; hi += 0.05; }
    for (let i = 0; i < 7; i++) { const m = (lo + hi) / 2; if (gap(p.x + (mid.x - p.x) * m, p.y + (mid.y - p.y) * m) < b) lo = m; else hi = m; }
    return p.clone().lerp(mid, hi);
  });
  const rows = [], face = [0, 0.3, 0.6, 0.85, 1];
  const cap = side => face.map(s => inner.map(p => [mid.x + (p.x - mid.x) * s, mid.y + (p.y - mid.y) * s, side * (half + puff * (1 - s * s))]));
  const edge = side => [1, 2, 3, 4].map(i => { const a = i * Math.PI / 8; return inner.map((p, j) => [p.x + (pts[j].x - p.x) * Math.sin(a), p.y + (pts[j].y - p.y) * Math.sin(a), side * (half - b + b * Math.cos(a))]); });
  rows.push(...cap(1), ...edge(1), ...edge(-1).reverse(), ...cap(-1).reverse());
  return gridGeometry(rows.flat(2), rows.length, cols);
}

/** Rope with round ends along a path. */
function ropeGeometry(points, r) {
  const curve = new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(p.x, p.y, 0)), false, 'centripetal');
  const n = Math.max(8, Math.min(90, points.length * 2)), cols = 13, rings = [], pos = [], z = new THREE.Vector3(0, 0, 1);
  const ring = (t, along, k) => { const T = curve.getTangentAt(t); rings.push({ p: curve.getPointAt(t).addScaledVector(T, along * r), side: new THREE.Vector3().crossVectors(z, T), r: r * Math.max(1e-3, k) }); };
  const end = [0, 1, 2, 3].map(k => [Math.cos(k * Math.PI / 8), Math.sin(k * Math.PI / 8)]);
  for (const [a, k] of end) ring(0, -a, k);
  for (let i = 0; i <= n; i++) ring(i / n, 0, 1);
  for (const [a, k] of end.reverse()) ring(1, a, k);
  for (const { p, side, r } of rings) for (let j = 0; j < cols; j++) {
    const w = j / (cols - 1) * Math.PI * 2;
    pos.push(...p.clone().addScaledVector(side, Math.cos(w) * r).addScaledVector(z, -Math.sin(w) * r));
  }
  return gridGeometry(pos, rings.length, cols);
}

/**
 * Turned shape: points [radius, y, weight = 0] from the top down the outside (and back up the inside).
 * wave [count, dr, dy, power = 1]: between `count` corners the rim moves by dr / dy where weight = 1.
 * stripes: second color for every other section; twist: turns of the sections from the top to the lowest point.
 */
function latheGeometry({ points, wave: [count, dr, dy, power = 1] = [8, 0, 0], twist = 0 }, color, stripe) {
  const curve = new THREE.CatmullRomCurve3(points.map(([r, y, w = 0]) => new THREE.Vector3(r, y, w)), false, 'centripetal');
  const sub = Math.max(6, Math.ceil((twist ? 96 : 48) / count)), rows = Math.max(16, points.length * 5, Math.ceil(Math.abs(twist) * 48) + 1), at = [], pos = [], col = [], cs = [color, stripe || color].map(c => new THREE.Color(c));
  for (let k = 0; k < count; k++) for (let i = 0; i <= sub; i++) at.push([(k + i / sub) / count, Math.sin(i / sub * Math.PI) ** power, cs[k % 2]]); // corners twice: clean color edges
  const y0 = points[0][1], y1 = Math.min(...points.map(p => p[1]));
  for (let i = 0; i < rows; i++) {
    const p = curve.getPoint(i / (rows - 1)), w = Math.max(0, p.z), turn = twist * (y0 - p.y) / (y0 - y1);
    for (const [t, f, c] of at) {
      const r = Math.max(0, p.x + dr * f * w), a = (t + turn) * Math.PI * 2;
      pos.push(Math.sin(a) * r, p.y + dy * f * w, Math.cos(a) * r); col.push(c.r, c.g, c.b);
    }
  }
  const g = gridGeometry(pos, rows, at.length);
  if (stripe) g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  if (twist) g.userData.contour = latheGeometry({ points, wave: [count, 0, 0] }, color);
  return g;
}

/** Bend a geometry around an upright cylinder of this radius, so it follows the body or the face. */
function bendGeometry(g, R) {
  const P = g.attributes.position, N = g.attributes.normal;
  for (let i = 0; i < P.count; i++) {
    const a = P.getX(i) / R, s = Math.sin(a), c = Math.cos(a), z = P.getZ(i) + R, nx = N.getX(i), nz = N.getZ(i);
    P.setXYZ(i, z * s, P.getY(i), z * c - R); N.setXYZ(i, nx * c + nz * s, N.getY(i), nz * c - nx * s);
  }
}

/** Build one equipment primitive. See docs/EXTENDING.md for the format. */
export function buildPrimitive(pr, vars) {
  const a = pr.args || [];
  let geo, mat;
  const color = applyTemplate(pr.color || '#cccccc', vars);
  const side = pr.doubleSide ? THREE.DoubleSide : THREE.FrontSide;
  switch (pr.type) {
    case 'sphere': geo = new THREE.SphereGeometry(...a); break;
    case 'box': geo = new THREE.BoxGeometry(...a); break;
    case 'cylinder': geo = new THREE.CylinderGeometry(...a); break;
    case 'cone': geo = new THREE.ConeGeometry(...a); break;
    case 'torus': geo = new THREE.TorusGeometry(...a); break;
    case 'capsule': geo = new THREE.CapsuleGeometry(...a); break;
    case 'plane': geo = new THREE.PlaneGeometry(...a); break;
    case 'shape': geo = plateGeometry(pathPoints(pr.path), pr.depth ?? 0.1, pr); break;
    case 'rbox': geo = plateGeometry(roundedRect(a[0], a[1], pr.radius ?? 0.1), a[2], pr); break;
    case 'tube': geo = ropeGeometry(pathPoints(pr.path), pr.radius ?? 0.04); break;
    case 'lathe': {
      const stripe = pr.stripes && applyTemplate(pr.stripes, vars);
      geo = latheGeometry(pr, color, stripe);
      if (stripe) mat = plainMat('#ffffff', { side, vertexColors: true });
      break;
    }
    case 'text': {
      const [w, h] = pr.size || [1, 0.5], bg = applyTemplate(pr.bg || '#fff', vars);
      geo = new THREE.PlaneGeometry(w, h, 12, 1);
      mat = new THREE.MeshBasicMaterial({ map: textTexture(applyTemplate(pr.text, vars), w, h, applyTemplate(pr.color || '#000', vars), bg, pr.fontSize), ...(bg === 'none' && { transparent: true, depthWrite: false }) });
      break;
    }
    default: console.warn('unknown primitive', pr.type); return new THREE.Group();
  }
  mat ||= plainMat(color, { side, transparent: pr.opacity < 1, opacity: pr.opacity ?? 1 });
  if (pr.bend) bendGeometry(geo, pr.bend);
  const m = new THREE.Mesh(geo, mat);
  if (pr.pos) m.position.fromArray(pr.pos);
  if (pr.rot) m.rotation.set(pr.rot[0] * DEG, pr.rot[1] * DEG, pr.rot[2] * DEG);
  if (pr.scale) m.scale.fromArray(pr.scale);
  return m;
}

/** GLSL weight for "outlineLift": one depth for the whole outline, or [upper half, lower half]. */
function liftWeight(lift, mesh) {
  const [up, low] = [].concat(lift, lift), n = v => v.toFixed(4);
  const y = new THREE.Vector3(0, 1, 0).applyQuaternion(mesh.quaternion.clone().invert());
  return `mix(${n(low)}, ${n(up)}, smoothstep(-0.02, 0.02, dot(position, vec3(${n(y.x)}, ${n(y.y)}, ${n(y.z)}))))`;
}

/** Item part marked "rise": moved up with a tall body, or ("stretch") a pole made longer. */
function raised(pr, by) {
  const [x, y, z] = pr.pos || [0, 0, 0];
  if (pr.rise !== 'stretch') return { ...pr, pos: [x, y + by, z] };
  const args = [...pr.args]; args[2] += by; // cylinder height
  return { ...pr, args, pos: [x, y + by / 2, z] };
}

/** Padded band with round ends, stretched over the front of the body like a real strap: points [x, y] from the body center, as in the 2D drawing. */
function strapMesh(L, body, pr, vars) {
  const curve = new THREE.CatmullRomCurve3(pr.points.map(([x, y]) => new THREE.Vector3(x * body.width, y * body.height, 0)));
  const rows = 41, cols = 17, r = pr.width / 2, len = curve.getLength(), at = [], pos = [];
  for (let i = 0; i < rows; i++) { // every step sits on the skin
    const { x, y } = curve.getPointAt(i / (rows - 1)), [th, ph] = surfaceAt(L, x, y);
    at.push({ p: new THREE.Vector3(...surfacePoint(L, th, ph)), n: new THREE.Vector3(...surfaceNormal(L, th, ph)) });
  }
  const skin = at.map(a => a.p.z), taut = skin.map((z, i) => { // pulled tight: straight across hollows such as the neck
    for (let a = 0; a < i; a++) for (let b = i + 1; b < rows; b++) z = Math.max(z, skin[a] + (skin[b] - skin[a]) * (i - a) / (b - a));
    return z;
  });
  const soft = (get, set) => { for (let k = 0; k < 12; k++) at.map((a, i) => get(at[Math.max(0, i - 1)]).clone().add(get(at[Math.min(rows - 1, i + 1)])).add(get(a).clone().multiplyScalar(2)).divideScalar(4)).forEach((v, i) => set(at[i], v)); };
  at.forEach((a, i) => { a.p.z = taut[i]; });
  soft(a => a.n, (a, v) => { a.n = v.normalize(); });
  at.forEach(({ p, n }, i) => {
    const end = Math.min(i, rows - 1 - i) / (rows - 1) * len, k = end < r ? Math.sqrt(Math.max(1e-6, 1 - (1 - end / r) ** 2)) : 1;
    const side = new THREE.Vector3().crossVectors(at[Math.min(rows - 1, i + 1)].p.clone().sub(at[Math.max(0, i - 1)].p), n).normalize();
    for (let j = 0; j < cols; j++) {
      const w = j / (cols - 1) * Math.PI * 2;
      pos.push(...p.clone().addScaledVector(side, Math.cos(w) * r * k).addScaledVector(n, Math.sin(w) * r * 0.55 * k + 0.04));
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(gridIndex(rows, cols));
  g.computeVertexNormals(); g.setAttribute('normal', smoothNormals(g));
  return new THREE.Mesh(g, plainMat(applyTemplate(pr.color, vars)));
}

export class ThreeRenderer {
  /**
   * @param {HTMLElement} container
   * @param {Avatar} avatar
   * @param {Animator} animator
   * @param {{fit?:'contain'|'world', controls?:boolean, background?:string|null, quality?:'auto'|'high'|'low', maxFps?:number, pixelRatioCap?:number, bleed?:{top?:number, side?:number, hold?:boolean}, shadowColor?:string}} opts
   *   maxFps: power saving, see core/frame-loop.js (default: every screen refresh)
   *   shadowColor: floor shadow; default is a dark tone of the skin (for light pages)
   *   bleed: how far the canvas reaches outside the container, as a share of its height / width
   */
  constructor(container, avatar, animator, { fit = 'contain', controls = false, background = null, quality = 'auto', maxFps, pixelRatioCap = 2, bleed, shadowColor, host } = {}) {
    this.shadowColor = shadowColor;
    this.bleed = controls ? {} : bleed || {};
    this.container = container; this.avatar = avatar; this.animator = animator; this.fit = fit; this.airScale = new AirScale(animator);
    this.rig = new THREE.Group(); this.riders = []; // character, prop and shadow: made smaller together when a prop needs the room
    if (host) { this._initPassenger(host); return; }
    this.renderer = new THREE.WebGLRenderer({ antialias: true, stencil: true, alpha: background == null, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(pixelRatioCap, window.devicePixelRatio || 1));
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.domElement.className = 'avatar-3d';
    this.renderer.domElement.style.cssText = 'width:100%;height:100%;display:block';
    container.appendChild(this.renderer.domElement);
    this.quality = resolveQuality(quality, this.renderer);
    this.stencil = !!this.renderer.getContext().getContextAttributes()?.stencil; // without it: plain outlines

    this.scene = new THREE.Scene(); this.scene.add(this.rig);
    if (background) this.scene.background = new THREE.Color(background);
    this.camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
    const { hemi } = LOOK;
    this.hemi = new THREE.HemisphereLight(hemi.sky, '#fff', this.quality === 'low' ? hemi.low : hemi.high);
    this.scene.add(this.hemi);
    for (const l of [LOOK.key, LOOK.fill, LOOK.rim]) {
      const d = new THREE.DirectionalLight(l.color, (this.quality === 'low' && l.low) || l.intensity); d.position.set(...l.pos); this.scene.add(d);
    }
    this._envReady = this.quality === 'low' ? Promise.resolve() : this._initEnvironment();

    // contact shadows: one under the body, one under each foot
    this.shadow = new THREE.Group();
    const spot = shadowTexture();
    this.shadows = [0, 1, 2].map(i => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.MeshBasicMaterial({
        map: spot, transparent: true, depthWrite: false, stencilWrite: true, stencilWriteMask: 0, stencilRef: 0, stencilFuncMask: 16, stencilFunc: THREE.EqualStencilFunc,
      }));
      m.rotation.x = -Math.PI / 2; m.position.y = 0.002 + 0.001 * i;
      this.shadow.add(m);
      return m;
    });
    this.rig.add(this.shadow);

    this.bodyCanvas = document.createElement('canvas');
    this.bodyCanvas.width = 2048; this.bodyCanvas.height = 1024;
    this.bodyTexture = new THREE.CanvasTexture(this.bodyCanvas);
    this.bodyTexture.colorSpace = THREE.SRGBColorSpace;
    this.bodyTexture.anisotropy = 8;

    this.effectTextures = new Map();
    this.faceTextures = new Map();
    this._dirty = true;
    this._yaw = 0;
    this._onChange = e => { if (['body', 'equipment'].includes(e.detail.type)) this._dirty = true; };
    avatar.addEventListener('change', this._onChange);

    this._ro = new ResizeObserver(() => this._resize());
    this._ro.observe(container);
    this._resize();
    if (controls) this._initControls();
    // start rendering once the environment is ready (or after 1.5s), so shaders
    // compile once instead of twice — matters on slow GPUs and kiosk PCs
    Promise.race([this._envReady, new Promise(r => setTimeout(r, 1500))])
      .then(() => {
        if (this._disposed) return;
        if (maxFps) this.loop = new FrameLoop(t => this.frame(t), { maxFps, avatar, animator });
        else this.renderer.setAnimationLoop(t => this.frame(t));
        if (this.paused) this.loop?.setPaused(true);
      });
  }

  /** Soft  light for the skin (optional: needs the three/addons import map entry). */
  async _initEnvironment() {
    try {
      const { RoomEnvironment } = await import('three/addons/environments/RoomEnvironment.js');
      if (this._disposed) return; // switched back to 2D while loading
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      this.scene.environmentIntensity = LOOK.environment;
      pmrem.dispose();
    } catch { /* lights alone still look fine */ }
  }

  async _initControls() {
    const { OrbitControls } = await import('three/addons/controls/OrbitControls.js');
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.enablePan = false;
    this.controls.addEventListener('start', () => { this._userMoved = true; });
    this._frameCamera();
  }

  /** A passenger: a model of its own inside `group`, drawn and lit by the renderer it belongs to. */
  _initPassenger({ group, quality }) {
    Object.assign(this, { host: true, quality, stencil: false, scene: this.rig, hemi: null, shadows: [], shadow: new THREE.Group(), effectTextures: new Map(), faceTextures: new Map(), _dirty: true, _yaw: 0 });
    group.add(this.rig);
    this.bodyCanvas = document.createElement('canvas'); this.bodyCanvas.width = 1024; this.bodyCanvas.height = 512;
  }

  _dropScene() {
    for (const r of this.riders) { r.renderer.dispose(); r.avatar.dispose(); }
    this.riders = [];
    this.prop?.node.traverse(o => { o.geometry?.dispose(); o.material?.dispose(); });
    this.prop?.node.removeFromParent(); this.prop = null;
  }

  dispose() {
    this._disposed = true;
    this._dropScene();
    if (this.host) {
      this._disposeModel(); this.bodyTexture?.dispose();
      for (const t of this.faceTextures.values()) t.dispose();
      this.rig.removeFromParent(); return;
    }
    this.renderer.setAnimationLoop(null);
    this.loop?.dispose();
    this._ro.disconnect();
    this.avatar.removeEventListener('change', this._onChange);
    this._disposeModel();
    this.controls?.dispose();
    this.scene.environment?.dispose();
    this.bodyTexture?.dispose();
    for (const t of this.faceTextures.values()) t.dispose();
    for (const t of this.effectTextures.values()) t.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss(); // free the GPU memory now; browsers keep up to 16 dropped contexts alive
    this.renderer.domElement.remove();
  }

  _disposeModel() {
    if (!this.model) return;
    this.rig.remove(this.model);
    this.model.traverse(o => {
      if (o.isSprite) { o.material.dispose(); return; }
      if (o === this.faceMesh) { o.geometry.dispose(); o.material.dispose(); return; } // face textures stay cached
      o.geometry?.dispose();
      if (o.material && o.material.map !== this.bodyTexture) { o.material.map?.dispose(); o.material.dispose(); }
    });
  }

  _resize() {
    const w = this.container.clientWidth || 300, h = this.container.clientHeight || 300;
    // the canvas may be larger than the container: same view, just less cropped
    const top = Math.round(h * (this.bleed.top || 0)), side = Math.round(w * (this.bleed.side || 0));
    this.renderer.setSize(w + 2 * side, h + top, false);
    if (top || side) {
      this.renderer.domElement.style.cssText = `position:absolute;left:${-side}px;top:${-top}px;width:${w + 2 * side}px;height:${h + top}px;display:block;pointer-events:none`;
      this.camera.setViewOffset(w, h, -side, -top, w + 2 * side, h + top);
    }
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this._frameCamera();
  }

  /** Where the arm that points starts, in page coordinates (like clientX / clientY), standing still. */
  shoulder() {
    const { body, facing } = this.avatar, L = layout3D(body), r = this.renderer.domElement.getBoundingClientRect();
    const v = new THREE.Vector3(facing * L.shoulder[0], L.cy + L.shoulder[1], L.shoulder[2]).multiplyScalar(body.scale).project(this.camera);
    return [r.left + (v.x + 1) / 2 * r.width, r.top + (1 - v.y) / 2 * r.height];
  }

  /** Highest visible point above the character, in units: the top of the canvas or of the window. */
  _airLimit() {
    if (!this._view) return Infinity;
    const box = this.container.getBoundingClientRect(), up = Math.min(box.height * (this.bleed.top || 0), Math.max(0, box.top));
    const { pos, look } = this._view, d = pos.z, down = Math.atan2(pos.y - look.y, d), t = Math.tan(this.camera.fov * DEG / 2);
    const edge = Math.atan(t * (1 + 2 * up / (box.height || 1))) - down; // view angle of that edge
    return (pos.y + Math.tan(edge) * (d - 0.35)) / this.avatar.body.scale - 0.08;
  }

  /** Points of the held items in every pose of every action (world units), jumps at their lowest height. */
  _heldReach() {
    const av = this.avatar, held = [this.parts.handLItem, this.parts.handRItem].filter(Boolean), points = [], out = [], tops = this._heldTops = {}, v = new THREE.Vector3();
    for (const o of held) o.traverse(m => {
      if (!m.isMesh || m.userData.outline) return;
      const at = m.geometry.attributes.position;
      const far = new Set(); // the outermost points in 26 directions
      for (let d = 0; d < 27; d++) {
        const x = d % 3 - 1, y = Math.floor(d / 3) % 3 - 1, z = Math.floor(d / 9) - 1; let best = -Infinity, k = 0;
        for (let i = 0; i < at.count; i++) { const r = at.getX(i) * x + at.getY(i) * y + at.getZ(i) * z; if (r > best) { best = r; k = i; } }
        far.add(k);
      }
      for (const k of far) points.push([m, new THREE.Vector3().fromBufferAttribute(at, k)]);
    });
    for (const [id, act] of Object.entries(av.character.actions)) {
      if (act.prop) continue; // both hands are on the prop, the items put away
      const low = airRoom(act, 0, -Infinity); let top = 0; // highest point apart from the jump itself
      for (let i = 0; i < 12; i++) for (const yaw of act.move && !act.prop ? [-WALK_YAW, WALK_YAW] : [0]) {
        const P = samplePose(act, i / 12 * act.duration);
        this._placeBody(P, P.y * low, P.squash > 1 ? 1 + (P.squash - 1) * low : P.squash, yaw);
        this.parts.root.updateMatrixWorld(true);
        for (const [m, c] of points) { out.push(...v.copy(c).applyMatrix4(m.matrixWorld).toArray()); top = Math.max(top, v.y / av.body.scale - P.y * low); }
      }
      tops[id] = top;
    }
    return out;
  }

  _frameCamera() {
    if (this.host) return;
    this._fitKey = null;
    this.airScale.key = NaN; // look the room up again
    const b = this.avatar.body, L = layout3D(b);
    let h, w, s = b.scale, shift = 0, bare; // bare: [height, width] without held items
    if (this.fit === 'world') { h = 6.6; w = 6; s = 1; }
    else {
      // fit the real model (incl. held items) measured at rest in build(), plus room for effects
      const eq = this.avatar.equipment, held = eq.handL || eq.handR;
      const size = (bb, swing) => {
        const top = Math.max(bb ? bb.max.y + swing : 0, L.top + 0.5) + 0.12;
        const half = Math.max(bb ? Math.max(-bb.min.x, bb.max.x) : 0, L.headHalf + 0.3) + 0.12 + (swing && 0.1);
        return [top * s, 2 * half * s];
      };
      [h, w] = size(this._bounds, held ? 0.55 : 0); // tall held items swing with the body
      if (held && this._boundsBare && this.bleed.hold !== false && (this.bleed.top || this.bleed.side)) bare = size(this._boundsBare, 0);
    }
    const t = Math.tan(this.camera.fov * DEG / 2);
    const distFor = (h, w) => Math.max((h / 2) / t, (w / 2) / t / this.camera.aspect) * 1.12;
    let dist = distFor(h, w);
    if (bare) { // held items may use the free space around the container, so the character stays large
      const near = distFor(...bare), { top = 0, side = 0 } = this.bleed, k = Math.hypot(1, 0.12), pts = this._reach ||= this._heldReach();
      const tx = t * this.camera.aspect * (1 + 2 * side) * 0.91, ty = t * (1 + 2 * top) * 0.96;
      // step back until every pose fits; what is still missing sideways is made up by a small step to the side
      for (let z = 1; ; z -= 0.02) {
        dist = near / z; h = bare[0] / z; // the floor stays where it is without the item
        let lo = -Infinity, hi = Infinity, high = 0;
        for (let i = 0; i < pts.length; i += 3) {
          const y = pts[i + 1] - h * 0.44 - dist * 0.12, q = dist - pts[i + 2], depth = (q - y * 0.12) / k;
          lo = Math.max(lo, pts[i] - tx * depth); hi = Math.min(hi, pts[i] + tx * depth); high = Math.max(high, (y + q * 0.12) / k / depth);
        }
        shift = lo > hi ? (lo + hi) / 2 : Math.max(lo, Math.min(hi, 0));
        if (z < HOLD_MIN + 0.04 || (Math.abs(shift) < 0.3 && lo <= hi && high <= ty)) break;
      }
    }
    const cy = this.fit === 'world' ? h * 0.42 : h * 0.44;
    this._view = { pos: new THREE.Vector3(shift, cy + dist * 0.12, dist), look: new THREE.Vector3(shift, cy, 0) };
    if (this.controls) {
      this.controls.target.set(0, cy, 0);
      if (!this._userMoved) this.camera.position.set(0, cy + dist * 0.12, dist);
      // keep auto-framing until the user drags the view
      this.controls.update();
    } else {
      // eased in frame() so equipment changes don't make the camera jump
      this._camGoal = this._view;
      if (!this._camLook) { this._camLook = this._camGoal.look.clone(); this.camera.position.copy(this._camGoal.pos); }
    }
  }

  // ---------- model ----------
  build() {
    this._disposeModel(); this._dropScene(); this._sceneDef = null;
    const av = this.avatar, b = av.body, p = av.palette, F = av.features, L = layout3D(b);
    const high = this.quality !== 'low', ol = F.outline ? p.outline : null, exact = ol && this.stencil;
    const outline = (m, w = LOOK.outline.part) => (ol ? addOutline(m, ol, w) : m);
    // high: cloth-like sheen; low: plain standard material (fast shader compile)
    const skinMat = (extra = {}, tint = p.primary) => {
      const { roughness, sheen, sheenRoughness, sheenTint } = LOOK.skin;
      if (!high) return new THREE.MeshStandardMaterial({ roughness, ...extra });
      return edgeLight(new THREE.MeshPhysicalMaterial({ roughness, sheen, sheenRoughness, sheenColor: shade(tint, sheenTint), ...extra }));
    };
    this.hemi?.groundColor.set(mix('#FFFFFF', p.primary, LOOK.hemi.ground));
    for (const m of this.shadows) m.material.color.set(this.shadowColor || mix(p.outline, p.primary, LOOK.shadow.tint));

    const root = new THREE.Group();
    const tilt = new THREE.Group(); tilt.position.y = L.cy; root.add(tilt); // origin = body center
    const feet = new THREE.Group(); root.add(feet); // stays on the floor while the body leans
    const parts = { root, tilt, feet };

    // body (texture painted once per build: base, chin shade, belly)
    const rings = F.tail ? tailRings(L, b, true) : null, K = LOOK.crease;
    const footAt = { x: L.foot.x, y: L.foot.y - L.cy, z: L.foot.z }, [fw, fh, fd] = L.foot.size;
    const bodyGeo = surfaceGeometry(L, { uv: bodyUV, rows: 97, cols: 129 });
    paintCreases(bodyGeo, p.primary, (x, y, z) => {
      const ax = Math.abs(x), to = q => Math.hypot(ax - q[0], y - q[1], z - q[2]);
      let a = falloff(K.shoulder, to(L.shoulder)) + falloff(K.foot, (Math.hypot((ax - footAt.x) / fw, (y - footAt.y) / fh, (z - footAt.z) / fd) - 1) * fh * 1.6);
      if (F.gills) a += falloff(K.gill, to(L.gill));
      if (rings) a += falloff(K.tail, Math.hypot(x - rings[3].c[0], y - rings[3].c[1], z - rings[3].c[2]) - rings[3].r);
      return Math.min(0.4, a);
    });
    const body = new THREE.Mesh(bodyGeo, skinMat({ map: this._paintBody(L), vertexColors: true }));
    if (ol) body.add(outlineMesh(surfaceGeometry(L, { offset: ny => outlineWidth(LOOK.outline.body, ny), uv: bodyUV }), ol));
    body.traverse(o => { o.renderOrder = -4; }); // before the feet, see there
    tilt.add(body);

    // face shell. Each expression / blink state gets its own cached texture, so
    // nothing is re-uploaded in place.
    const faceMesh = new THREE.Mesh(faceGeometry(L), new THREE.MeshStandardMaterial({
      map: blankTexture(), roughness: 1, transparent: true, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    }));
    faceMesh.renderOrder = 1;
    tilt.add(faceMesh);
    this.faceMesh = faceMesh;

    // gills: three soft fingers behind each end of the head
    if (F.gills) for (const s of [1, -1]) {
      const g = new THREE.Group();
      g.position.set(s * L.gill[0], L.gill[1], L.gill[2]);
      g.rotation.y = s * 0.25; // swept back, so the fan also reads from the side
      gillFingers(b).forEach(([up, len, r], i) => {
        const profile = gillProfile(len, r), m = new THREE.Mesh(new Revolved(finer(profile, high ? 72 : 36), { flat: 0.75, cols: high ? 97 : 49 }).geometry, skinMat({ color: p.accent, vertexColors: true }, p.accent));
        m.rotation.order = 'YZX'; m.rotation.set(0, s * 0.2 * i, s * (90 + up) * DEG); // fanned backwards, so the three also read from the side
        if (ol) { // starts at the root with no width, where the finger leaves the head
          m.add(outlineMesh(new Revolved(profile, { flat: 0.75, offset: LOOK.outline.part, taper: LOOK.outline.taper }).geometry, ol));
          if (exact) closeOutline(m, 32, 0.12); // one contour around all three; the lines between them are painted
        }
        m.userData.profile = profile;
        g.add(m);
      });
      paintSeams(g.children, 0.75, p.accent, ol || shade(p.accent, -0.35));
      tilt.add(g); parts[s > 0 ? 'gillR' : 'gillL'] = g;
    }

    // arms (+ hand anchors); position, angle and length come from solveArm() in frame()
    for (const s of [1, -1]) {
      const arm = new THREE.Group(); arm.rotation.order = 'ZYX';
      const profile = armProfile(b.armLength), skin = new Revolved(profile), shapes = [skin];

      const m = new THREE.Mesh(skin.geometry, skinMat({ color: p.primary })); m.frustumCulled = false;
      arm.userData.rootNormal = blendRoot(m.material, creaseTone(new THREE.Color(p.primary), K.shoulder[0]));
      if (ol) {
        const o = new Revolved(profile, { offset: LOOK.outline.part, taper: LOOK.outline.taper }), om = outlineMesh(o.geometry, ol); if (exact) arm.userData.lift = liftOutline(om.material, 0, ARM_LIFT);
        om.frustumCulled = false; shapes.push(o); m.add(om); if (exact) outsideOnly(m, om, s > 0 ? 1 : 2);
      }
      arm.add(m);
      const hand = new THREE.Group(); arm.add(hand);
      tilt.add(arm);
      arm.userData = { ...arm.userData, shapes, len: 0, side: s };
      parts[s > 0 ? 'armR' : 'armL'] = arm;
      parts[s > 0 ? 'handR' : 'handL'] = hand;
    }

    // feet
    for (const s of [1, -1]) {
      const leg = new THREE.Group(), { x, y, z, size } = L.foot;
      const footCol = F.mud ? p.mud || '#65493A' : p.primary;
      const footMat = skinMat({ color: footCol, vertexColors: true, ...(F.mud ? { roughness: LOOK.mudRoughness } : {}) }, footCol);
      const foot = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 28), footMat);
      // darker where it meets the belly
      paintCreases(foot.geometry, footCol, (px, py, pz) => {
        const X = px * size[0] + x, Y = py * size[1] + y - L.cy, Z = pz * size[2] + z, yn = Y / L.ry;
        const w = yn > -1 ? bodyWidth(L, yn) : 0, d = yn > -1 ? bodyDepth(L, yn) : 0;
        return falloff(K.onFoot, w > 0.05 ? (Math.hypot(X / w, Z / d) - 1) * Math.min(w, d) : 9);
      });
      foot.scale.set(...size);
      foot.position.set(s * x, y, z);
      leg.add(outline(foot, n => outlineWidth(LOOK.outline.part, n.y)));

      // The foot is a whole oval in front of the belly, as in 2D: a second skin pass, right after the body and
      // without writing depth, so hands and items drawn later still pass in front of the real foot.
      const over = new THREE.Mesh(foot.geometry, skinMat({ color: footCol, vertexColors: true, depthWrite: false, ...(F.mud ? { roughness: LOOK.mudRoughness } : {}) }, footCol));
      liftOutline(over.material, LOOK.outline.footLift, FOOT_LIFT); foot.add(over);
      foot.renderOrder = -4; over.renderOrder = -2;
      if (exact) {
        const line = outlineMesh(foot.children[0].geometry.clone(), ol);
        Object.assign(line.material, { side: THREE.FrontSide, depthWrite: false }); // front faces: the rim lies as near as the foot itself
        liftOutline(line.material, LOOK.outline.footLift, FOOT_LIFT); outsideOnly(foot, line, s > 0 ? 4 : 8);
        Object.assign(line.material, { stencilRef: 16, stencilWriteMask: 16, stencilZPass: THREE.ReplaceStencilOp }); // the floor shadow skips these pixels
        line.renderOrder = -1; foot.add(line);
      }
      if (!F.mud) for (const k of [-1, 1]) { // toe lines over the front of the foot
        const w = Math.sqrt(1 - TOES.x ** 2), pts = [28, 8, -12].map(a => new THREE.Vector3(k * TOES.x, Math.sin(a * DEG) * w, Math.cos(a * DEG) * w).multiply(foot.scale).add(foot.position));
        leg.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 8, 0.016, 6), new THREE.MeshBasicMaterial({ color: ol || shade(p.primary, -0.2) })));
      }
      if (b.legLength > 0.38) {
        const c = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, L.legH + 0.2, 18), skinMat({ color: footCol }, footCol));
        c.position.set(s * x, y + (L.legH + 0.2) / 2, z * 0.5);
        leg.add(outline(c));
      }
      feet.add(leg); parts[s > 0 ? 'legR' : 'legL'] = leg;
      // leg between belly and pedal, only while there are pedals
      const limb = new THREE.Mesh(new THREE.CylinderGeometry(0.135, 0.135, 1, 16), skinMat({ color: footCol }, footCol));
      if (ol) { const o = outlineMesh(new THREE.CylinderGeometry(0.135 + LOOK.outline.part, 0.135 + LOOK.outline.part, 1, 16, 1, true), ol); limb.add(o); }
      limb.visible = false; feet.add(limb); parts[s > 0 ? 'limbR' : 'limbL'] = limb;
    }

    // tail: short round stub to the character's side
    if (F.tail) {
      const tail = new THREE.Group(), o = rings[0].c;
      tail.position.set(...o);
      const out = (x, y, z) => { // how far a point is outside the body, and where on the skin
        const th = Math.acos(THREE.MathUtils.clamp((y + o[1]) / L.ry, -1, 1)), ph = Math.atan2(x + o[0], z + o[2]), q = surfacePoint(L, th, ph);
        return [Math.hypot(x + o[0], z + o[2]) - Math.hypot(q[0], q[2]), th, ph];
      };
      const m = new THREE.Mesh(tailGeometry(rings, o), skinMat({ color: p.primary, vertexColors: true }));
      outline(m, (n, v) => LOOK.outline.part * smoothstep(0, LOOK.outline.taper, out(v.x, v.y, v.z)[0]));
      if (exact) closeOutline(m, 128, 0.06);
      paintCreases(m.geometry, p.primary, (x, y, z) => falloff(K.tail, out(x, y, z)[0]));
      const P = m.geometry.attributes.position, N = m.geometry.attributes.normal; // lit like the skin around it near the root
      for (let i = 0; i < P.count; i++) {
        const [d, th, ph] = out(P.getX(i), P.getY(i), P.getZ(i)), n = new THREE.Vector3(...surfaceNormal(L, th, ph)).lerp(new THREE.Vector3().fromBufferAttribute(N, i), smoothstep(0, 0.18, d)).normalize();
        N.setXYZ(i, n.x, n.y, n.z);
      }
      tail.add(m);
      tilt.add(tail); parts.tail = tail;
    }

    // soft ridge bumps along the back (hidden from the front, so the head outline stays clean)
    if (F.backSpikes) for (const [yn, h] of [[0.62, 0.13], [0.30, 0.16], [-0.04, 0.13]]) {
      const th = Math.acos(yn), at = surfacePoint(L, th, Math.PI), n = new THREE.Vector3(...surfaceNormal(L, th, Math.PI));
      const m = new THREE.Mesh(new THREE.SphereGeometry(1, 18, 12), skinMat({ color: p.spike }, p.spike));
      m.scale.set(0.11, h, 0.11);
      m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), n);
      m.position.set(...at).addScaledVector(n, -h * 0.25);
      tilt.add(outline(m));
    }

    // hair tuft (tucked away under anything worn on the head)
    for (let i = 0, n = av.equipment.head ? 0 : Math.round(b.tuft); i < n; i++) {
      const t = n === 1 ? 0 : i / (n - 1) - 0.5, x = t * 0.28;
      const curve = new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(x, L.ry - 0.05, 0), new THREE.Vector3(x + t * 0.3 - 0.06, L.ry + 0.38, 0), new THREE.Vector3(x + t * 0.5 + 0.14, L.ry + 0.45, 0));
      tilt.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 12, 0.028, 6), plainMat(p.outline)));
    }

    // equipment anchors
    const anchors = {}, fs = b.faceScale;
    for (const k of ['head', 'face', 'neck', 'back', 'mouth']) { anchors[k] = new THREE.Group(); tilt.add(anchors[k]); }
    const [hw, hh] = headScale(b, av.character.equipment[av.equipment.head]);
    anchors.head.position.set(0, L.ry - 0.04 * hh - headSink(L, b, av.character.equipment[av.equipment.head]), 0); anchors.head.scale.set(hw, hh, hw);
    anchors.face.position.set(0, L.eye[1], bodyDepth(L, L.eye[1] / L.ry));
    anchors.face.scale.set(L.eye[0] / GLASSES_X, fs, fs); // lenses always sit on the eyes
    const foodY = L.faceY - FOOD_Y * fs / U;
    anchors.mouth.position.set(0, foodY, bodyDepth(L, foodY / L.ry)); anchors.mouth.scale.setScalar(fs * foodScale(av.itemParams.mouth));
    anchors.neck.position.set(0, L.neckY, 0);
    anchors.neck.scale.set(bodyWidth(L, NECK_YN), 1, bodyDepth(L, NECK_YN));
    anchors.back.position.set(0, 0, -bodyDepth(L, 0)); anchors.back.scale.setScalar(b.width);
    anchors.handR = parts.handR; anchors.handL = parts.handL;
    this._hat = { at: anchors.head.position.clone(), node: anchors.head };

    for (const [slot, id] of Object.entries(av.equipment)) {
      const it = id && av.character.equipment[id];
      if (!it?.mesh) continue;
      const vars = itemVars(it, p, av.itemParams[slot]);
      const g = new THREE.Group();
      let target = g;
      if (slot === 'handL' || slot === 'handR') {
        // left hand flips the tilt but does not mirror the item (keeps text readable)
        target = new THREE.Group(); target.rotation.z = -(it.rotate || 0) * (slot === 'handL' ? -1 : 1) * DEG;
        g.add(target);
        g.userData.upright = it.orient === 'upright';
        parts[slot + 'Item'] = g;
      }
      const holder = target;
      for (let pr of it.mesh) {
        if (pr.type === 'strap') {
          const band = outline(strapMesh(L, b, pr, vars), 0.022);
          if (exact) closeOutline(band, 64, 0.04);
          tilt.add(band); continue;
        }
        if (pr.rise) pr = raised(pr, L.itemRise);
        const m = buildPrimitive(pr, vars);
        if (pr.snap) { // lies on the head where the anchor puts it, turned along the surface
          const a = anchors[slot], [x, y, out] = m.position.toArray(), [th, ph] = surfaceAt(L, a.position.x + x * a.scale.x, a.position.y + y * a.scale.y);
          const q = surfacePoint(L, th, ph), n = surfaceNormal(L, th, ph), yaw = Math.atan2(n[0], n[2]);
          m.scale.multiply(a.scale); m.rotation.y += yaw;
          m.position.set(q[0] + Math.sin(yaw) * out, q[1], q[2] + Math.cos(yaw) * out);
          target = new THREE.Group(); tilt.add(target);
        } else target = holder;
        target.add(m.isMesh && pr.type !== 'text' && pr.type !== 'plane' && !(pr.opacity < 1) && pr.outline !== 0 ? outline(m, pr.outline ?? LOOK.outline.item) : m);
        if (pr.hug && exact) { // shares the bit of the straps or gills: whichever never crosses it
          closeOutline(m, slot === 'head' ? 64 : 32, 1, liftWeight(pr.hug === true ? 0.3 : pr.hug, m));
          if (slot === 'head') m.material.stencilZFail = THREE.KeepStencilOp; // parts hidden in the head must not cut the line in front of them
        } else if (pr.outlineLift && ol) liftOutline(m.children[0].material, 1, liftWeight(pr.outlineLift, m));
      }
      anchors[slot].add(g);
    }

    // effect sprite (lives in root space, not tilted)
    this.effectSprite = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthTest: false }));
    this.effectSprite.scale.setScalar(1.05);
    this.effectSprite.visible = false;
    root.add(this.effectSprite);

    this.model = root; this.parts = parts; this.L = L;
    this._poseArms({ armL: 0, armR: 0, holdL: 0, holdR: 0 });
    this.rig.add(root); // measured without the size and place a prop asks for
    const at0 = root.parent; at0.remove(root); root.updateMatrixWorld(true);
    this._bounds = new THREE.Box3().setFromObject(tilt);
    this._boundsBare = this._reach = null;
    const held = [parts.handLItem, parts.handRItem].filter(Boolean);
    if (held.length) { // the same without held items, see _frameCamera()
      const at = held.map(o => o.parent);
      held.forEach(o => o.removeFromParent());
      this._boundsBare = new THREE.Box3().setFromObject(tilt);
      held.forEach((o, i) => at[i].add(o));
    }
    at0.add(root);
    this._faceWanted = null;
    this._effectId = undefined;
    this._frameCamera();
    this._dirty = false;
  }

  /** Place both arms and keep held items upright and in front of the hand. */
  _poseArms(P) {
    const av = this.avatar;
    for (const k of ['R', 'L']) {
      const arm = this.parts['arm' + k], d = arm.userData, slot = 'hand' + k, id = !P.at && av.equipment[slot]; // hands on a prop have put everything else away
      const A = solveArm(this.L, av.body, P['arm' + k], P['hold' + k], id && av.character.equipment[id], d.side, P);

      if (!d.skinNormal) d.skinNormal = new THREE.Vector3(...surfaceNormal(this.L, Math.acos(this.L.shoulder[1] / this.L.ry), d.side * Math.atan2(this.L.shoulder[0], this.L.shoulder[2])));
      arm.position.set(d.side * A.shoulder[0], A.shoulder[1], A.shoulder[2]);
      arm.rotation.set(-A.lean * DEG, 0, d.side * A.angle * DEG);
      d.rootNormal.value.copy(d.skinNormal).applyQuaternion(arm.quaternion.clone().invert());
      if (Math.abs(A.len - d.len) > 1e-4) {
        d.len = A.len;
        const profile = armProfile(A.len);
        for (const s of d.shapes) s.update(profile);
        this.parts[slot].position.y = -A.len;
      }
      const it = this.parts[slot + 'Item']; if (it) it.visible = !P.at;
      if (d.lift) d.lift.value = it ? LOOK.outline.armLiftHolding : LOOK.outline.armLift; // stay behind a held item
      if (it) {
        const back = arm.quaternion.clone().invert();
        it.position.set(0, 0, 0.17).applyQuaternion(back);
        it.quaternion.setFromAxisAngle(new THREE.Vector3(0, 0, 1), -itemSway(P.sway || 0, d.side) * DEG);
        if (it.userData.upright) it.quaternion.premultiply(back);
      }
    }
  }

  /** Paint the body texture (longitude x latitude); returns a fresh texture. */
  _paintBody(L) {
    const av = this.avatar, p = av.palette, F = av.features;
    const c = this.bodyCanvas, ctx = c.getContext('2d'), W = c.width, H = c.height;
    const X = phi => W * (0.5 + phi / (2 * Math.PI)), Y = theta => theta / Math.PI * H;
    /** Ellipse as seen from the front, center (x, y) in units, wrapped onto the surface. */
    const frontEllipse = (x, y, rx, ry) => {
      ctx.beginPath();
      for (let i = 0; i <= 60; i++) {
        const a = i / 60 * Math.PI * 2, [th, ph] = surfaceAt(L, x + rx * Math.cos(a), y + ry * Math.sin(a));
        ctx[i ? 'lineTo' : 'moveTo'](X(ph), Y(th));
      }
      ctx.closePath();
    };

    ctx.globalAlpha = 1;
    ctx.fillStyle = p.primary; ctx.fillRect(0, 0, W, H);

    if (F.backMark) for (const [x, y, r] of [[-0.24, 0.47, 0.19], [0.12, 0.31, 0.145], [0.36, 0.06, 0.1]]) { // three soft dots on the back of the head
      const w = r / bodyWidth(L, y) / (2 * Math.PI) * W, h = r / L.ry / Math.PI * H, col = p.spot || shade(p.primary, -0.25);
      for (const side of [0, W]) { // the back is where the texture meets itself
        const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
        g.addColorStop(0, col + 'CC'); g.addColorStop(0.78, col + 'CC'); g.addColorStop(1, col + '00');
        ctx.save(); ctx.translate(side - x / bodyWidth(L, y) / (2 * Math.PI) * W, Y(Math.acos(y))); ctx.scale(w, h);
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, 1, 0, Math.PI * 2); ctx.fill(); ctx.restore();
      }
    }

    // shade under the head, so head and body read as two shapes
    const chin = shade(p.primary, -0.25), half = 12 * DEG, sh = ctx.createLinearGradient(0, Y(Math.acos(NECK_YN) - half), 0, Y(Math.acos(NECK_YN) + half));
    const rgba = a => chin + Math.round(a * 255).toString(16).padStart(2, '0');
    sh.addColorStop(0, rgba(0)); sh.addColorStop(0.5, rgba(0.06)); sh.addColorStop(1, rgba(0));
    ctx.fillStyle = sh; ctx.fillRect(0, Y(Math.acos(NECK_YN) - half), W, Y(2 * half));

    // belly: soft edge, a touch lighter in the middle
    const { y, rx, ry } = L.belly, N = 24;
    ctx.fillStyle = p.secondary;
    for (let i = 1; i <= N; i++) {
      const k = 1 - 0.08 * (i - 1) / (N - 1);
      ctx.globalAlpha = 1 / (N - i + 1);
      frontEllipse(0, y, rx * k, ry * k); ctx.fill();
    }
    ctx.fillStyle = '#fff'; ctx.globalAlpha = 0.06 / 6;
    for (let i = 1; i <= 6; i++) { frontEllipse(0, y, rx * 0.7 * i / 6, ry * 0.7 * i / 6); ctx.fill(); }

    if (F.spots) {
      ctx.fillStyle = p.spot || shade(p.primary, -0.15); ctx.globalAlpha = 0.8;
      for (const [x, y0, r] of SPOTS) { frontEllipse(x * L.rx, y0 * L.ry, r, r * 0.8); ctx.fill(); }
      // and on the back, half a turn away
      for (const [x, y0, r] of SPOTS) for (const o of [W / 2, -W / 2]) { ctx.save(); ctx.translate(o, 0); frontEllipse(-x * L.rx, (y0 - 0.25) * L.ry, r * 1.3, r); ctx.fill(); ctx.restore(); }
    }
    if (F.shine) {
      ctx.globalAlpha = 0.45; ctx.strokeStyle = '#fff'; ctx.lineWidth = 14; ctx.lineCap = 'round'; ctx.beginPath();
      SHINE.forEach(([x, y0], i) => { const [th, ph] = surfaceAt(L, x * L.rx, y0 * L.ry); ctx[i ? 'lineTo' : 'moveTo'](X(ph), Y(th)); });
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // A fresh texture per paint: re-uploading a CanvasTexture in place can leave
    // stale mipmap levels on some drivers.
    this.bodyTexture?.dispose();
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = THREE.RepeatWrapping; // continuous across the back
    t.anisotropy = 8;
    this.bodyTexture = t;
    return t;
  }

  _updateFace(now) {
    const av = this.avatar, b = av.body, p = av.palette, F = av.features;
    const expr = av.currentExpression, lids = this.animator.blinking(now);
    const blink = this.quality === 'low' ? lids && lids.includes(2) : lids; // low: two pictures per face are enough
    const opts = { palette: p, body: b, features: F, blink };
    const fk = faceKey(expr, opts);
    if (fk === this._faceWanted) return;
    this._faceWanted = fk;
    const cached = this.faceTextures.get(fk);
    if (cached) { this.faceMesh.material.map = cached; this.faceTextures.delete(fk); this.faceTextures.set(fk, cached); return; } // newest last
    const [, , bw, bh] = FACE_BOX;
    svgToImage(svgDocument(faceSVG(expr, opts), FACE_BOX, bw * 4, bh * 4), 'face3d' + fk)
      .then(img => {
        let tex = this.faceTextures.get(fk);
        if (!tex) {
          tex = new THREE.Texture(img);
          tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8; tex.needsUpdate = true;
          this.faceTextures.set(fk, tex);
          if (this.faceTextures.size > 12) { // drop the oldest unused face
            const [k, t] = this.faceTextures.entries().next().value;
            if (t !== this.faceMesh?.material.map) { t.dispose(); this.faceTextures.delete(k); }
          }
        }
        if (this._faceWanted === fk && this.faceMesh) this.faceMesh.material.map = tex;
      })
      .catch(e => console.warn('face render failed', e));
  }

  _updateEffect(now, up, sy) {
    const eff = this.avatar.currentExpression.effect || '';
    const sp = this.effectSprite;
    if (eff !== this._effectId) {
      this._effectId = eff;
      sp.visible = false;
      if (eff) {
        let tex = this.effectTextures.get(eff);
        if (!tex) {
          tex = new THREE.Texture(); tex.colorSpace = THREE.SRGBColorSpace;
          this.effectTextures.set(eff, tex);
          svgToImage(svgDocument(effectSVG(eff, this.avatar.palette), [-35, -35, 70, 70], 256, 256), 'fx' + eff)
            .then(img => { tex.image = img; tex.needsUpdate = true; });
        }
        sp.material.map = tex; sp.material.needsUpdate = true; sp.visible = true;
      }
    }
    if (eff) {
      const [x, y] = effectAnchor(this.L, this.avatar.equipment);
      sp.position.set(x, Math.min(y + Math.sin(now / 300) * 0.08, (this._limit - up) / sy - 0.45), 0.2);
    }
  }

  /** Body, head item, feet and arms of a pose; y and sy: height and stretch as shown. */
  _placeBody(P, y, sy, yaw) {
    if (P.lean) P = { ...P, pitch: P.pitch + P.lean };
    const Pt = this.parts, s = this.avatar.body.scale, sx = 1 + (1 - sy) * 0.8;
    Pt.root.position.set(P.x * s, (y + P.lift) * s, 0);
    Pt.root.scale.set(sx * s, sy * s, sx * s);
    Pt.root.rotation.y = (P.turn + P.spin + yaw) * DEG;
    const pivot = new THREE.Vector3(0, TILT_PIVOT, 0);
    Pt.tilt.rotation.set((P.pitch - P.lookY * 5) * DEG, P.lookX * 10 * DEG, -P.tilt * DEG); // the feet stay when it looks around
    const hat = this._hat, mid = new THREE.Vector3(0, HAT_PIVOT * this.L.ry, 0);
    hat.node.rotation.z = -P.sway * HAT_SWAY * DEG;
    hat.node.position.copy(hat.at).sub(mid).applyQuaternion(hat.node.quaternion).add(mid);
    Pt.tilt.position.set(0, this.L.cy - TILT_PIVOT, 0).applyQuaternion(Pt.tilt.quaternion).add(pivot);
    Pt.feet.quaternion.identity().slerp(Pt.tilt.quaternion, footLean(y));
    Pt.feet.position.copy(pivot).applyQuaternion(Pt.feet.quaternion).negate().add(pivot);

    this._poseArms(this._scene ? { ...P, at: this._reachFor(P, sx, sy) } : P);
  }

  /** Model of what the action brings along, with its passengers; null puts it away. */
  _setScene(S) {
    this._dropScene(); this._scene = S; this._sceneDef = S?.def; this._fitKey = null;
    const av = this.avatar, p = av.palette, ol = av.features.outline ? p.outline : null;
    for (const k of ['limbL', 'limbR']) this.parts[k].visible = !!S?.def.crank;
    if (!S) { this.rig.scale.setScalar(1); this.rig.position.set(0, 0, 0); this.rig.rotation.x = 0; return; }
    const kit = { build: pr => buildPrimitive(pr, p), outline: (m, w = LOOK.outline.item) => (ol && w ? addOutline(m, ol, w) : m) };
    const node = new THREE.Group(), side = new THREE.Group(), prop = propModel(S.def, kit, p, riseOf(S, this._bounds.max.y), S.grip);
    if (S.side) side.rotation.y = -Math.PI / 2;
    side.add(prop.group); node.add(side); this.rig.add(node);
    this.prop = { node, ...prop };
    (S.def.riders || []).forEach((r, i) => {
      const group = new THREE.Group(); group.position.x = r.at / U; if (S.side) group.rotation.y = Math.PI / 2;
      side.add(group);
      const who = new Avatar(av.character);
      Object.assign(who, { body: { ...av.character.body, scale: r.scale }, palette: passengerPalette(av.character, p, i + 1), features: { ...av.features }, equipment: {}, itemParams: {} });
      who.play(av.action, { loop: true }); who.actionStartedAt = av.actionStartedAt - r.delay * 1000;
      const animator = new Animator(who, { physics: this.animator.physics, rider: i + 1, blendMs: 1 });
      this.riders.push({ avatar: who, renderer: new ThreeRenderer(null, who, animator, { host: { group, quality: this.quality } }) });
    });
  }

  /** Direction of the vehicle, and how far the body is turned away from it (radians). */
  _course() {
    const S = this._scene, body = S.yaw - S.twist, side = body ? this._yaw / body : 0;
    return this.host ? [0, -this._yaw * DEG] : [side * S.yaw * DEG, side * S.twist * DEG];
  }

  /** Places of the hands, from the middle of the turned and leaning body. */
  _reachFor(P, sx, sy) {
    const S = this._scene, body = this.avatar.body, hands = handsAt(S, P, body, false), at = {}, [, off] = this._course(), back = this.parts.tilt.quaternion.clone().invert();
    for (const k of ['R', 'L']) {
      const [a, h, b] = hands[k], v = S.side ? new THREE.Vector3(b, h, a) : new THREE.Vector3(a, h, b);
      v.applyAxisAngle(new THREE.Vector3(0, 1, 0), off).setY((h - P.lift) / sy); v.x /= sx; v.z /= sx;
      v.y -= TILT_PIVOT; v.applyQuaternion(back); v.y -= this.L.cy - TILT_PIVOT;
      at[k] = v.toArray();
    }
    return at;
  }

  /** Prop, feet and passengers of a pose. */
  _placeScene(P, y, sx, sy, now) {
    const S = this._scene, { body } = this.avatar, s = body.scale, size = S.rider ? 1 : S.size * s, [course, off] = this._course(), Pt = this.parts, { node, turning, ink, held } = this.prop;
    node.position.set(P.x * s, y * s, S.push / U * s); node.rotation.y = course; node.scale.setScalar(Math.max(0.01, size * P.prop));
    const deg = { pedal: -P.pedal, roll: -P.roll, level: P.pedal };
    for (const t of turning) t.g.rotation.z = deg[t.by] % 360 * DEG;
    ink.forEach((m, i) => { const n = m.geometry.index.count; m.geometry.setDrawRange(0, Math.floor(n / 6 * Math.max(0, Math.min(1, P.ink - i))) * 6); });
    if (held.length) { const hands = handsAt(S, P, body, false), k = U / S.size / U; for (const { g, hand, w } of held) g.position.set(hands[hand][0] * k, hands[hand][1] * k, (hands[hand][2] - S.push / U) * k + w); }
    const feet = feetAt(S, P, body, false), { foot } = this.L;
    if (feet) for (const [k, side] of [['R', 1], ['L', -1]]) {
      const [a, h, b] = feet[k], v = new THREE.Vector3(b, 0, a).applyAxisAngle(new THREE.Vector3(0, 1, 0), off), leg = Pt['leg' + k], limb = Pt['limb' + k];
      leg.position.lerp(new THREE.Vector3(v.x / sx - side * foot.x, (h - P.lift) / sy - foot.y, v.z / sx - foot.z), P.prop);
      const end = new THREE.Vector3(side * foot.x, foot.y, foot.z - 0.12).add(leg.position), hip = new THREE.Vector3(side * 0.36 * this.L.rx, this.L.legH + 0.3, 0.12), d = end.clone().sub(hip);
      limb.position.copy(hip).addScaledVector(d, 0.5); limb.scale.set(1, d.length(), 1); limb.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
      limb.visible = P.prop > 0.3;
    }
    const dir = this.host ? 1 : Math.sign(course) || 1;
    for (const r of this.riders) { r.renderer._yaw = -S.twist * dir * (this.host ? 1 : Math.abs(course) / (S.yaw * DEG || 1)); r.renderer.frame(now); }
  }

  /** Page position of the upper right edge of the head as drawn right now, whichever way it is turned; null when not shown. */
  headEdge() {
    const c = this.renderer.domElement.getBoundingClientRect(), v = new THREE.Vector3(); if (!this.parts?.tilt || !c.width) return null;
    let best = null;
    for (let i = 0; i < 24; i++) {
      v.set(...surfacePoint(this.L, MARK_THETA, i / 12 * Math.PI)).applyMatrix4(this.parts.tilt.matrixWorld).project(this.camera);
      if (!best || v.x > best[0]) best = [v.x, v.y];
    }
    return [c.x + (best[0] + 1) / 2 * c.width, c.y + (1 - best[1]) / 2 * c.height];
  }

  /** On a vehicle: page px of one unit of the way (the wheels turn for it) and how far it reaches to a side; else null. */
  rideSpan() {
    const S = this._scene, h = this.container.clientHeight; if (!S?.side || !this._view || !h) return null;
    const px = h / (2 * Math.tan(this.camera.fov * DEG / 2) * this._view.pos.z), [k, dx] = this._fit || [1, 0], unit = px * this.avatar.body.scale * S.size * k * Math.sin(S.yaw * DEG);
    return { unit, half: (Math.max(-S.def.box[0], S.def.box[1]) / U + 0.35) * unit + Math.abs(dx) * px };
  }

  /** Size and sideways shift that keep prop and character inside the canvas; asked once per action and size. */
  _fitRig() {
    const av = this.avatar, S = this._scene, key = `${av.actionStartedAt},${av.facing}`;
    if (key !== this._fitKey) {
      this._fitKey = key; this._fit = [1, 0, 0];
      if (this._view && this.fit !== 'world') {
        const { node } = this.prop, was = [node.rotation.y, node.scale.x, this._yaw], pts = [], box = new THREE.Box3(), v = new THREE.Vector3(), up = this.rig, s = av.body.scale;
        const corners = (b, m) => { for (let i = 0; i < 8; i++) { v.set(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z); if (m) v.applyMatrix4(m); pts.push(v.toArray()); } };
        node.rotation.y = av.facing * S.yaw * DEG; node.scale.setScalar(S.size * s); node.position.z = S.push / U * s;
        up.scale.setScalar(1); up.position.set(0, 0, 0); up.rotation.x = S.tip * DEG; up.updateMatrixWorld(true);
        node.traverse(m => { if (!m.isMesh || m.userData.outline) return; m.geometry.computeBoundingBox(); corners(m.geometry.boundingBox, m.matrixWorld); });
        box.copy(this._bounds); for (const e of [box.min, box.max]) { e.y += S.lift; e.z = Math.max(-0.5, Math.min(0.5, e.z)); e.multiplyScalar(s); } corners(box, up.matrixWorld);
        node.rotation.y = was[0]; node.scale.setScalar(was[1]);
        const { pos } = this._view, t = Math.tan(this.camera.fov * DEG / 2), { top = 0, side = 0 } = this.bleed.hold === false ? {} : this.bleed, n = Math.hypot(1, 0.12);
        const tx = t * this.camera.aspect * (1 + 2 * side) * 0.97, ty = t * (1 + 2 * top) * 0.96;
        for (let k = 1; k > 0.3; k -= 0.02) {
          let lo = -Infinity, hi = Infinity, high = 0, low = 0;
          for (const [px, py, pz] of pts) {
            const Y = py * k - pos.y, q = pos.z - pz * k, depth = (q - Y * 0.12) / n;
            lo = Math.max(lo, px * k - tx * depth); hi = Math.min(hi, px * k + tx * depth); high = Math.max(high, (Y + q * 0.12) / n / depth);
            low = Math.max(low, -(Y + q * 0.12) / n - t * 0.97 * depth); // near things reach below the picture: everything a little higher
          }
          this._fit = [k, -Math.max(lo, Math.min(hi, 0)), low];
          if (lo <= hi && high + low / pos.z <= ty) break;
          if (lo > hi) this._fit[1] = -(lo + hi) / 2;
        }
      }
    }
    return this._fit;
  }

  frame(now = performance.now()) {
    if (this._dirty) this.build();
    // easing by elapsed time, so it looks the same at any frame rate
    const steps = this._last == null ? 1 : Math.max(0, Math.min(15, (now - this._last) * 0.06)); this._last = now;
    const follow = k => 1 - (1 - k) ** steps;
    const av = this.avatar, P = { ...this.animator.pose(now) }, Pt = this.parts, s = av.body.scale;
    this._updateFace(now);
    // 2D mirrors the drawing; here the arm on the side it faces points
    const point = P.pointR;
    this._side = point > 0.02 && this._side != null ? this._side + (av.facing - this._side) * follow(0.12) : av.facing;
    P.pointR = point * (1 + this._side) / 2; P.pointL = Math.max(P.pointL, point * (1 - this._side) / 2);

    const [y, sy] = this.airScale.apply(P, av.actionStartedAt, () => { // once per action
      this._limit = this._airLimit();
      const holding = av.equipment.handL || av.equipment.handR, rest = this._bounds.max.y; // a raised arm lifts the item, too
      const top = !holding ? rest : this._reach ? Math.max(rest, this._heldTops[av.action] || 0) : rest + 0.38;
      return this._air = airRoom(av.character.actions[av.action], top, this._limit);
    }, now);
    const sx = 1 + (1 - sy) * 0.8;
    this._updateEffect(now, y + P.lift, sy);
    const S = this.animator.scene;
    if (S?.def !== this._sceneDef) this._setScene(S);
    if (S) this._scene = S;
    const act = av.character.actions[av.action], wantYaw = act?.move && !act.prop ? av.facing * WALK_YAW : S ? av.facing * (S.yaw - S.twist) : 0;
    if (!this.host) this._yaw += (wantYaw - this._yaw) * follow(0.12); // passengers are turned with the vehicle
    this._placeBody(P, y, sy, this._yaw);
    // a lifted foot also moves forward, so it stays visible under the belly
    for (const k of ['legL', 'legR']) { const up = Math.max(0, P[k]); Pt[k].position.set(0, up * 0.005, up * 0.009); }
    if (S) this._placeScene(P, y, sx, sy, now);
    if (Pt.tail) Pt.tail.rotation.y = P.tail * DEG;
    if (Pt.gillR) Pt.gillR.rotation.z = -P.gill * 10 * DEG;
    if (Pt.gillL) Pt.gillL.rotation.z = P.gill * 10 * DEG;

    if (this.host) return;
    if (S) { const [k, dx, dy] = this._fitRig(); this.rig.scale.setScalar(1 + (k - 1) * P.prop); this.rig.position.set(dx * P.prop, dy * P.prop, 0); this.rig.rotation.x = S.tip * DEG * P.prop; }

    const L = this.L;
    const D = LOOK.shadow, air = Math.max(0.15, 1 - y / 1.2);
    this.shadow.position.x = P.x * s;
    this.shadow.rotation.y = S?.side ? this.prop.node.rotation.y : Pt.root.rotation.y;
    const way = S?.side ? P.prop : 0, long = way && (S.def.box[1] - S.def.box[0]) / 2 / U * S.size, mid = way && (S.def.box[1] + S.def.box[0]) / 2 / U * S.size; // under the whole vehicle
    this.shadow.scale.set(sx * s, 1, sx * s);
    this.shadows.forEach((m, i) => {
      const [w, d, o] = i ? D.foot : D.body, lift = i ? Math.max(0, P[i > 1 ? 'legR' : 'legL']) : 0;
      m.scale.set(w * L.rx, i ? d * L.rx : d * L.rx * (1 - way) + long * way, 1);
      m.position.x = i ? (i > 1 ? 1 : -1) * L.foot.x : 0; m.position.z = i ? L.foot.z + lift * 0.009 : 0.05 + mid * way;
      m.material.opacity = o * air * Math.max(0.3, 1 - lift / 40) * (i ? 1 - way : 1);
    });

    if (this.controls) this.controls.update();
    else if (this._camGoal) {
      this.camera.position.lerp(this._camGoal.pos, follow(0.08));
      this._camLook.lerp(this._camGoal.look, follow(0.08));
      this.camera.lookAt(this._camLook);
    }
    this.renderer.render(this.scene, this.camera);
  }

  /** PNG data URL of the current frame. */
  snapshot() { return this.renderer.domElement.toDataURL('image/png'); }
}
