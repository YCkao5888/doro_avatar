// 3D renderer: procedural Three.js model built from the same silhouette
// (core/body-shape.js), actions and equipment data as the 2D renderer.
// - Look: matte plush / clay skin, soft key light and a thin colored outline.
// - Face: the shared SVG from core/face.js, projected from the front onto a
//   shell over the body, so every 2D expression works in 3D.
// - Equipment: built from the item's "mesh" primitive list.
// Units: 1 = one body radius. Origin at the feet, +y up, +z towards the viewer.

import * as THREE from 'three';
import { U, FACE_BOX, faceSVG, faceKey, effectSVG } from '../core/face.js';
import { svgDocument, svgToImage } from '../core/svg-image.js';
import { applyTemplate, itemVars } from '../core/character.js';
import { shade, mix } from '../core/color.js';
import { airRoom } from '../core/animation.js';
import { FrameLoop } from '../core/frame-loop.js';
import {
  bodyLayout, surfacePoint, surfaceNormal, surfaceAt, bodyWidth, bodyDepth, NECK_YN,
  gillProfile, gillFingers, armProfile, tailRings, solveArm, effectAnchor, GLASSES_X, SPOTS, SHINE, TOES, TILT_PIVOT, footLean, headScale, HAT_SWAY, HAT_PIVOT, itemSway, smoothstep,
} from '../core/body-shape.js';

const DEG = Math.PI / 180;

// ---------- look: every material and light value in one place ----------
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
  outline: { body: 0.046, part: 0.036, item: 0.028, top: 0.80, bottom: 1.15, max: 0.05, armLift: 0.36, armLiftHolding: 0.06, footLift: 0.6, taper: 0.18 },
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
function closeOutline(mesh, bit, lift) {
  const o = mesh.children[0];
  o.material.side = THREE.FrontSide;
  liftOutline(o.material, lift); outsideOnly(mesh, o, bit);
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
const falloff = ([strength, reach], d) => strength * Math.exp(-((Math.max(0, d) / reach) ** 2));

/** Outline: a copy of the mesh pushed out along its normals. `width` is a number or (normal, position) => number. */
function addOutline(mesh, color, width) {
  const g = new THREE.BufferGeometry(), src = mesh.geometry.attributes.position, n = smoothNormals(mesh.geometry);
  const pos = new Float32Array(src.count * 3), s = mesh.scale;
  for (let i = 0; i < src.count; i++) {
    // the mesh may be scaled unevenly: work out the true normal, then undo the scale
    const v = new THREE.Vector3(n.getX(i) / s.x, n.getY(i) / s.y, n.getZ(i) / s.z).normalize();
    v.multiplyScalar(typeof width === 'function' ? width(v, new THREE.Vector3().fromBufferAttribute(src, i)) : width);
    pos.set([src.getX(i) + v.x / s.x, src.getY(i) + v.y / s.y, src.getZ(i) + v.z / s.z], i * 3);
  }
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(mesh.geometry.index?.clone() ?? null);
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

function textTexture(text, w, h, color, bg) {
  const cw = 512, ch = Math.round(512 * h / w);
  const c = document.createElement('canvas'); c.width = cw; c.height = ch;
  const ctx = c.getContext('2d');
  ctx.fillStyle = bg || '#fff'; ctx.fillRect(0, 0, cw, ch);
  let size = ch * 0.55;
  const font = s => `900 ${s}px "Noto Sans TC", "Microsoft JhengHei", sans-serif`;
  ctx.font = font(size);
  while (ctx.measureText(text).width > cw * 0.9 && size > 8) ctx.font = font(size -= 2);
  ctx.fillStyle = color || '#000'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(text, cw / 2, ch / 2);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function shadowTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const ctx = c.getContext('2d'), g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (let i = 0; i <= 8; i++) g.addColorStop(i / 8, `rgba(255,255,255,${(1 - smoothstep(0.3, 1, i / 8)).toFixed(3)})`);
  ctx.fillStyle = g; ctx.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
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
    case 'text': {
      const [w, h] = pr.size || [1, 0.5];
      geo = new THREE.PlaneGeometry(w, h);
      mat = new THREE.MeshBasicMaterial({ map: textTexture(applyTemplate(pr.text, vars), w, h, applyTemplate(pr.color || '#000', vars), applyTemplate(pr.bg || '#fff', vars)) });
      break;
    }
    default: console.warn('unknown primitive', pr.type); return new THREE.Group();
  }
  mat ||= plainMat(color, { side, transparent: pr.opacity < 1, opacity: pr.opacity ?? 1 });
  const m = new THREE.Mesh(geo, mat);
  if (pr.pos) m.position.fromArray(pr.pos);
  if (pr.rot) m.rotation.set(pr.rot[0] * DEG, pr.rot[1] * DEG, pr.rot[2] * DEG);
  if (pr.scale) m.scale.fromArray(pr.scale);
  return m;
}

/** GLSL weight for "outlineLift": one depth for the whole outline, or [upper half, lower half]. */
function liftWeight(pr, mesh) {
  const [up, low] = [].concat(pr.outlineLift, pr.outlineLift), n = v => v.toFixed(4);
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

/** Padded band with round ends lying on the front of the body: points [x, y] from the body center, as in the 2D drawing. */
function strapMesh(L, body, pr, vars) {
  const curve = new THREE.CatmullRomCurve3(pr.points.map(([x, y]) => new THREE.Vector3(x * body.width, y * body.height, 0)));
  const rows = 41, cols = 17, r = pr.width / 2, len = curve.getLength(), at = [], pos = [];
  for (let i = 0; i < rows; i++) { // every step sits on the skin
    const { x, y } = curve.getPointAt(i / (rows - 1)), [th, ph] = surfaceAt(L, x, y);
    at.push({ p: new THREE.Vector3(...surfacePoint(L, th, ph)), n: new THREE.Vector3(...surfaceNormal(L, th, ph)) });
  }
  at.forEach(({ p, n }, i) => {
    const end = Math.min(i, rows - 1 - i) / (rows - 1) * len, k = end < r ? Math.sqrt(Math.max(1e-6, 1 - (1 - end / r) ** 2)) : 1;
    const side = new THREE.Vector3().crossVectors(at[Math.min(rows - 1, i + 1)].p.clone().sub(at[Math.max(0, i - 1)].p), n).normalize();
    for (let j = 0; j < cols; j++) {
      const w = j / (cols - 1) * Math.PI * 2;
      pos.push(...p.clone().addScaledVector(side, Math.cos(w) * r * k).addScaledVector(n, Math.sin(w) * r * 0.55 * k + 0.012));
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
   * @param {{fit?:'contain'|'world', controls?:boolean, background?:string|null, quality?:'auto'|'high'|'low', maxFps?:number, pixelRatioCap?:number, bleed?:{top?:number, side?:number}, shadowColor?:string}} opts
   *   maxFps: power saving, see core/frame-loop.js (default: every screen refresh)
   *   shadowColor: floor shadow; default is a dark tone of the skin (for light pages)
   *   bleed: how far the canvas reaches outside the container, as a share of its height / width
   */
  constructor(container, avatar, animator, { fit = 'contain', controls = false, background = null, quality = 'auto', maxFps, pixelRatioCap = 2, bleed, shadowColor } = {}) {
    this.shadowColor = shadowColor;
    this.bleed = controls ? {} : bleed || {};
    this.container = container; this.avatar = avatar; this.animator = animator; this.fit = fit;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, stencil: true, alpha: background == null, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(pixelRatioCap, window.devicePixelRatio || 1));
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.domElement.className = 'avatar-3d';
    this.renderer.domElement.style.cssText = 'width:100%;height:100%;display:block';
    container.appendChild(this.renderer.domElement);
    this.quality = resolveQuality(quality, this.renderer);
    this.stencil = !!this.renderer.getContext().getContextAttributes()?.stencil; // without it: plain outlines

    this.scene = new THREE.Scene();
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
    this.scene.add(this.shadow);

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

  dispose() {
    this._disposed = true;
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
    this.renderer.domElement.remove();
  }

  _disposeModel() {
    if (!this.model) return;
    this.scene.remove(this.model);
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

  /** Highest visible point above the character, in units: the top of the canvas or of the window. */
  _airLimit() {
    if (!this._view) return Infinity;
    const box = this.container.getBoundingClientRect(), up = Math.min(box.height * (this.bleed.top || 0), Math.max(0, box.top));
    const { pos, look } = this._view, d = pos.z, down = Math.atan2(pos.y - look.y, d), t = Math.tan(this.camera.fov * DEG / 2);
    const edge = Math.atan(t * (1 + 2 * up / (box.height || 1))) - down; // view angle of that edge
    return (pos.y + Math.tan(edge) * (d - 0.35)) / this.avatar.body.scale - 0.08;
  }

  _frameCamera() {
    this._airFor = null;
    const b = this.avatar.body, L = layout3D(b);
    let h, w, s = b.scale;
    if (this.fit === 'world') { h = 6.6; w = 6; s = 1; }
    else {
      // fit the real model (incl. held items) measured at rest in build(), plus room for effects
      const bb = this._bounds;
      const eq = this.avatar.equipment, swing = eq.handL || eq.handR ? 0.55 : 0; // tall held items swing with the body
      const top = Math.max(bb ? bb.max.y + swing : 0, L.top + 0.5) + 0.12;
      const half = Math.max(bb ? Math.max(-bb.min.x, bb.max.x) : 0, L.headHalf + 0.3) + 0.12;
      h = top * s; w = 2 * half * s;
    }
    const t = Math.tan(this.camera.fov * DEG / 2);
    const dist = Math.max((h / 2) / t, (w / 2) / t / this.camera.aspect) * 1.12;
    const cy = this.fit === 'world' ? h * 0.42 : h * 0.44;
    this._view = { pos: new THREE.Vector3(0, cy + dist * 0.12, dist), look: new THREE.Vector3(0, cy, 0) };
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
    this._disposeModel();
    const av = this.avatar, b = av.body, p = av.palette, F = av.features, L = layout3D(b);
    const high = this.quality !== 'low', ol = F.outline ? p.outline : null, exact = ol && this.stencil;
    const outline = (m, w = LOOK.outline.part) => (ol ? addOutline(m, ol, w) : m);
    // high: cloth-like sheen; low: plain standard material (fast shader compile)
    const skinMat = (extra = {}, tint = p.primary) => {
      const { roughness, sheen, sheenRoughness, sheenTint } = LOOK.skin;
      if (!high) return new THREE.MeshStandardMaterial({ roughness, ...extra });
      return edgeLight(new THREE.MeshPhysicalMaterial({ roughness, sheen, sheenRoughness, sheenColor: shade(tint, sheenTint), ...extra }));
    };
    this.hemi.groundColor.set(mix('#FFFFFF', p.primary, LOOK.hemi.ground));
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
        const profile = gillProfile(len, r), m = new THREE.Mesh(new Revolved(profile, { flat: 0.75 }).geometry, skinMat({ color: p.accent }, p.accent));
        m.rotation.z = s * (90 + up) * DEG;
        m.position.z = -0.05 * i;
        if (ol) { // starts at the root with no width, where the finger leaves the head
          m.add(outlineMesh(new Revolved(profile, { flat: 0.75, offset: LOOK.outline.part, taper: LOOK.outline.taper }).geometry, ol));
          if (exact) closeOutline(m, 32, 0.12); // one contour around all three
        }
        g.add(m);
      });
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
    for (const k of ['head', 'face', 'neck', 'back']) { anchors[k] = new THREE.Group(); tilt.add(anchors[k]); }
    const [hw, hh] = headScale(b, av.character.equipment[av.equipment.head]);
    anchors.head.position.set(0, L.ry - 0.04 * hh, 0); anchors.head.scale.set(hw, hh, hw);
    anchors.face.position.set(0, L.eye[1], bodyDepth(L, L.eye[1] / L.ry));
    anchors.face.scale.set(L.eye[0] / GLASSES_X, fs, fs); // lenses always sit on the eyes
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
      for (let pr of it.mesh) {
        if (pr.type === 'strap') {           const band = outline(strapMesh(L, b, pr, vars), 0.022);
          if (exact) closeOutline(band, 64, 0.04);
          tilt.add(band); continue;
        }
        if (pr.rise) pr = raised(pr, L.itemRise);
        const m = buildPrimitive(pr, vars);
        target.add(m.isMesh && pr.type !== 'text' && pr.type !== 'plane' && !(pr.opacity < 1) ? outline(m, pr.outline ?? LOOK.outline.item) : m);
        if (pr.outlineLift && ol) liftOutline(m.children[0].material, 1, liftWeight(pr, m));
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
    this.scene.add(root);
    root.updateMatrixWorld(true);
    this._bounds = new THREE.Box3().setFromObject(tilt);
    this._faceWanted = null;
    this._effectId = undefined;
    this._frameCamera();
    this._dirty = false;
  }

  /** Place both arms and keep held items upright and in front of the hand. */
  _poseArms(P) {
    const av = this.avatar;
    for (const k of ['R', 'L']) {
      const arm = this.parts['arm' + k], d = arm.userData, slot = 'hand' + k, id = av.equipment[slot];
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
      const it = this.parts[slot + 'Item'];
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
    if (cached) { this.faceMesh.material.map = cached; return; }
    const [, , bw, bh] = FACE_BOX;
    svgToImage(svgDocument(faceSVG(expr, opts), FACE_BOX, bw * 4, bh * 4), 'face3d' + fk)
      .then(img => {
        let tex = this.faceTextures.get(fk);
        if (!tex) {
          tex = new THREE.Texture(img);
          tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4; tex.needsUpdate = true;
          this.faceTextures.set(fk, tex);
          if (this.faceTextures.size > 32) { // drop the oldest unused face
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

  frame(now = performance.now()) {
    if (this._dirty) this.build();
    // easing by elapsed time, so it looks the same at any frame rate
    const steps = this._last == null ? 1 : Math.max(0, Math.min(15, (now - this._last) * 0.06)); this._last = now;
    const follow = k => 1 - (1 - k) ** steps;
    const av = this.avatar, P = this.animator.pose(now), Pt = this.parts, s = av.body.scale;
    this._updateFace(now);

    if (this._airFor !== av.actionStartedAt) { // once per action
      this._airFor = av.actionStartedAt;
      this._limit = this._airLimit();
      const holding = av.equipment.handL || av.equipment.handR; // a raised arm lifts the item, too
      this._air = airRoom(av.character.actions[av.action], this._bounds.max.y + (holding ? 0.3 : 0), this._limit);
    }
    const y = P.y * this._air, sy = P.squash > 1 ? 1 + (P.squash - 1) * this._air : P.squash, sx = 1 + (1 - sy) * 0.8;
    Pt.root.position.set(P.x * s, y * s, 0);
    this._updateEffect(now, y, sy);
    Pt.root.scale.set(sx * s, sy * s, sx * s);
    const wantYaw = av.action === 'walk' ? av.facing * 40 : 0;
    this._yaw += (wantYaw - this._yaw) * follow(0.12);
    Pt.root.rotation.y = (P.turn + P.spin + this._yaw) * DEG;
    const pivot = new THREE.Vector3(0, TILT_PIVOT, 0);
    Pt.tilt.rotation.set((P.pitch - P.lookY * 5) * DEG, P.lookX * 10 * DEG, -P.tilt * DEG); // the feet stay when it looks around
    const hat = this._hat, mid = new THREE.Vector3(0, HAT_PIVOT * this.L.ry, 0);
    hat.node.rotation.z = -P.sway * HAT_SWAY * DEG;
    hat.node.position.copy(hat.at).sub(mid).applyQuaternion(hat.node.quaternion).add(mid);
    Pt.tilt.position.set(0, this.L.cy - TILT_PIVOT, 0).applyQuaternion(Pt.tilt.quaternion).add(pivot);
    Pt.feet.quaternion.identity().slerp(Pt.tilt.quaternion, footLean(y));
    Pt.feet.position.copy(pivot).applyQuaternion(Pt.feet.quaternion).negate().add(pivot);

    this._poseArms(P);
    // a lifted foot also moves forward, so it stays visible under the belly
    for (const k of ['legL', 'legR']) { const up = Math.max(0, P[k]); Pt[k].position.set(0, up * 0.005, up * 0.009); }
    if (Pt.tail) Pt.tail.rotation.y = P.tail * DEG;
    if (Pt.gillR) Pt.gillR.rotation.z = -P.gill * 10 * DEG;
    if (Pt.gillL) Pt.gillL.rotation.z = P.gill * 10 * DEG;

    const L = this.L;
    const S = LOOK.shadow, air = Math.max(0.15, 1 - y / 1.2);
    this.shadow.position.x = P.x * s;
    this.shadow.rotation.y = Pt.root.rotation.y;
    this.shadow.scale.set(sx * s, 1, sx * s);
    this.shadows.forEach((m, i) => {
      const [w, d, o] = i ? S.foot : S.body, lift = i ? Math.max(0, P[i > 1 ? 'legR' : 'legL']) : 0;
      m.scale.set(w * L.rx, d * L.rx, 1);
      m.position.x = i ? (i > 1 ? 1 : -1) * L.foot.x : 0; m.position.z = i ? L.foot.z + lift * 0.009 : 0.05;
      m.material.opacity = o * air * Math.max(0.3, 1 - lift / 40);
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
