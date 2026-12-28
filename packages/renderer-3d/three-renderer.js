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
import { shade } from '../core/color.js';
import {
  bodyLayout, surfacePoint, surfaceNormal, surfaceAt, bodyWidth, bodyDepth, NECK_YN,
  gillProfile, gillFingers, armProfile, tailRings, solveArm, effectAnchor, GLASSES_X, SPOTS, SHINE, TOES,
} from '../core/body-shape.js';

const DEG = Math.PI / 180;

// ---------- look: every material and light value in one place ----------
const LOOK = {
  skin: { roughness: 0.62, sheen: 0.08, sheenRoughness: 0.8, sheenTint: 0.35 }, // sheen only in high quality
  mudRoughness: 0.8,
  hemi: { sky: '#FBFCFF', ground: '#EFEDE8', high: 2.52, low: 2.72 },
  key: { color: '#FFFFFF', intensity: 0.55, pos: [-3, 5, 4] },
  fill: { color: '#FFFFFF', intensity: 0.25, pos: [3, 1, 4] },
  rim: { color: '#FFFAF0', intensity: 0.25, pos: [3, 3, -4] },
  environment: 0.06,
  outline: { body: 0.034, part: 0.028, holdLift: 0.2 },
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

/** Part of the body surface, pushed out by `offset`. uv(theta, phi, point) maps the texture. */
function surfaceGeometry(L, { theta = [0, Math.PI], phi = [-Math.PI, Math.PI], rows = 65, cols = 97, offset = 0, uv }) {
  const pos = [], nor = [], tex = [];
  for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) {
    const th = THREE.MathUtils.lerp(theta[0], theta[1], i / (rows - 1)), ph = THREE.MathUtils.lerp(phi[0], phi[1], j / (cols - 1));
    const p = surfacePoint(L, th, ph), n = surfaceNormal(L, th, ph);
    pos.push(p[0] + n[0] * offset, p[1] + n[1] * offset, p[2] + n[2] * offset);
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
  constructor(profile, { cols = 21, flat = 1, offset = 0 } = {}) {
    this.cols = cols; this.flat = flat; this.offset = offset;
    this.geometry = new THREE.BufferGeometry();
    for (const k of ['position', 'normal']) this.geometry.setAttribute(k, new THREE.BufferAttribute(new Float32Array(profile.length * cols * 3), 3));
    this.geometry.setIndex(gridIndex(profile.length, cols));
    this.update(profile);
  }
  update(profile) {
    const { position, normal } = this.geometry.attributes, { cols, flat, offset } = this, n = profile.length;
    for (let i = 0; i < n; i++) {
      const [s, r] = profile[i], a = profile[Math.max(0, i - 1)], b = profile[Math.min(n - 1, i + 1)];
      const ds = b[0] - a[0], dr = b[1] - a[1];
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
 * Pull an outline towards the viewer in depth only (units), so its contour stays whole
 * where it would sink into the body. `weight` (GLSL) limits it to a part of the mesh.
 * Returns the uniform.
 */
function liftOutline(material, value = 0, weight = '1.0') {
  const lift = { value };
  material.onBeforeCompile = s => {
    s.uniforms.lift = lift;
    s.vertexShader = 'uniform float lift;\n' + s.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
      vec4 near = projectionMatrix * (mvPosition + vec4(0.0, 0.0, lift * ${weight}, 0.0));
      gl_Position.z = near.z / near.w * gl_Position.w;`);
  };
  material.customProgramCacheKey = () => 'lift' + weight;
  return lift;
}

const ARM_LIFT = 'smoothstep(0.1, 0.3, -position.y)'; // hand and forearm, not the shoulder

/** Outline: a copy of the mesh pushed out along its normals by a constant width. */
function addOutline(mesh, color, width) {
  const g = new THREE.BufferGeometry(), src = mesh.geometry.attributes.position, n = smoothNormals(mesh.geometry);
  const pos = new Float32Array(src.count * 3), s = mesh.scale;
  for (let i = 0; i < src.count; i++) {
    // the mesh may be scaled unevenly: work out the true normal, then undo the scale
    const v = new THREE.Vector3(n.getX(i) / s.x, n.getY(i) / s.y, n.getZ(i) / s.z).normalize().multiplyScalar(width);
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
  g.addColorStop(0, 'rgba(20,35,45,0.42)'); g.addColorStop(0.55, 'rgba(20,35,45,0.2)'); g.addColorStop(1, 'rgba(20,35,45,0)');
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

/** Band lying on the front of the body: points [x, y] from the body center, as in the 2D drawing. */
function strapMesh(L, pr, vars) {
  const pts = pr.points.map(([x, y]) => {
    const [th, ph] = surfaceAt(L, x, y);
    return new THREE.Vector3(...surfacePoint(L, th, ph)).addScaledVector(new THREE.Vector3(...surfaceNormal(L, th, ph)), 0.01);
  });
  return new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 20, pr.width / 2, 10), plainMat(applyTemplate(pr.color, vars)));
}

export class ThreeRenderer {
  /**
   * @param {HTMLElement} container
   * @param {Avatar} avatar
   * @param {Animator} animator
   * @param {{fit?:'contain'|'world', controls?:boolean, background?:string|null, quality?:'auto'|'high'|'low'}} opts
   */
  constructor(container, avatar, animator, { fit = 'contain', controls = false, background = null, quality = 'auto' } = {}) {
    this.container = container; this.avatar = avatar; this.animator = animator; this.fit = fit;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: background == null, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.domElement.className = 'avatar-3d';
    this.renderer.domElement.style.cssText = 'width:100%;height:100%;display:block';
    container.appendChild(this.renderer.domElement);
    this.quality = resolveQuality(quality, this.renderer);

    this.scene = new THREE.Scene();
    if (background) this.scene.background = new THREE.Color(background);
    this.camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
    const { hemi } = LOOK;
    this.scene.add(new THREE.HemisphereLight(hemi.sky, hemi.ground, this.quality === 'low' ? hemi.low : hemi.high));
    for (const l of [LOOK.key, LOOK.fill, LOOK.rim]) {
      const d = new THREE.DirectionalLight(l.color, l.intensity); d.position.set(...l.pos); this.scene.add(d);
    }
    this._envReady = this.quality === 'low' ? Promise.resolve() : this._initEnvironment();

    this.shadow = new THREE.Mesh(new THREE.PlaneGeometry(2, 2),
      new THREE.MeshBasicMaterial({ map: shadowTexture(), transparent: true, depthWrite: false }));
    this.shadow.rotation.x = -Math.PI / 2; this.shadow.position.y = 0.002;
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
      .then(() => { if (!this._disposed) this.renderer.setAnimationLoop(t => this.frame(t)); });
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
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this._frameCamera();
  }

  _frameCamera() {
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
    if (this.controls) {
      this.controls.target.set(0, cy, 0);
      if (!this._userMoved) this.camera.position.set(0, cy + dist * 0.12, dist);
      // keep auto-framing until the user drags the view
      this.controls.update();
    } else {
      // eased in frame() so equipment changes don't make the camera jump
      this._camGoal = { pos: new THREE.Vector3(0, cy + dist * 0.12, dist), look: new THREE.Vector3(0, cy, 0) };
      if (!this._camLook) { this._camLook = this._camGoal.look.clone(); this.camera.position.copy(this._camGoal.pos); }
    }
  }

  // ---------- model ----------
  build() {
    this._disposeModel();
    const av = this.avatar, b = av.body, p = av.palette, F = av.features, L = layout3D(b);
    const high = this.quality !== 'low', ol = F.outline ? p.outline : null;
    const outline = (m, w = LOOK.outline.part) => (ol ? addOutline(m, ol, w) : m);
    // high: cloth-like sheen; low: plain standard material (fast shader compile)
    const skinMat = (extra = {}, tint = p.primary) => {
      const { roughness, sheen, sheenRoughness, sheenTint } = LOOK.skin;
      if (!high) return new THREE.MeshStandardMaterial({ roughness, ...extra });
      return new THREE.MeshPhysicalMaterial({ roughness, sheen, sheenRoughness, sheenColor: shade(tint, sheenTint), ...extra });
    };

    const root = new THREE.Group();
    const tilt = new THREE.Group(); tilt.position.y = L.cy; root.add(tilt); // origin = body center
    const parts = { root, tilt };

    // body (texture painted once per build: base, chin shade, belly)
    const body = new THREE.Mesh(surfaceGeometry(L, { uv: bodyUV }), skinMat({ map: this._paintBody(L) }));
    if (ol) body.add(outlineMesh(surfaceGeometry(L, { offset: LOOK.outline.body, uv: bodyUV }), ol));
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
        const m = new THREE.Mesh(new Revolved(gillProfile(len, r), { flat: 0.75 }).geometry, skinMat({ color: p.accent }, p.accent));
        m.rotation.z = s * (90 + up) * DEG;
        m.position.z = -0.05 * i;
        g.add(outline(m));
      });
      tilt.add(g); parts[s > 0 ? 'gillR' : 'gillL'] = g;
    }

    // arms (+ hand anchors); position, angle and length come from solveArm() in frame()
    for (const s of [1, -1]) {
      const arm = new THREE.Group(); arm.rotation.order = 'ZYX';
      const profile = armProfile(b.armLength), skin = new Revolved(profile), shapes = [skin];
      let lift = null;
      const m = new THREE.Mesh(skin.geometry, skinMat({ color: p.primary })); m.frustumCulled = false;
      if (ol) {
        const o = new Revolved(profile, { offset: LOOK.outline.part }), om = outlineMesh(o.geometry, ol); lift = liftOutline(om.material, 0, ARM_LIFT);
        om.frustumCulled = false; shapes.push(o); m.add(om);
      }
      arm.add(m);
      const hand = new THREE.Group(); arm.add(hand);
      tilt.add(arm);
      arm.userData = { shapes, len: 0, side: s, lift };
      parts[s > 0 ? 'armR' : 'armL'] = arm;
      parts[s > 0 ? 'handR' : 'handL'] = hand;
    }

    // feet
    for (const s of [1, -1]) {
      const leg = new THREE.Group(), { x, y, z, size } = L.foot;
      const footMat = F.mud ? skinMat({ color: p.mud || '#65493A', roughness: LOOK.mudRoughness }, p.mud || '#65493A') : skinMat({ color: p.primary });
      const foot = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 20), footMat);
      foot.scale.set(...size);
      foot.position.set(s * x, y - L.cy, z);
      leg.add(outline(foot));
      if (!F.mud) for (const k of [-1, 1]) { // toe lines over the front of the foot
        const w = Math.sqrt(1 - TOES.x ** 2), pts = [28, 8, -12].map(a => new THREE.Vector3(k * TOES.x, Math.sin(a * DEG) * w, Math.cos(a * DEG) * w).multiply(foot.scale).add(foot.position));
        leg.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 8, 0.016, 6), new THREE.MeshBasicMaterial({ color: ol || shade(p.primary, -0.2) })));
      }
      if (b.legLength > 0.38) {
        const c = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, L.legH + 0.2, 18), footMat);
        c.position.set(s * x, y - L.cy + (L.legH + 0.2) / 2, z * 0.5);
        leg.add(outline(c));
      }
      tilt.add(leg); parts[s > 0 ? 'legR' : 'legL'] = leg;
    }

    // tail: short round stub to the character's side
    if (F.tail) {
      const tail = new THREE.Group(), rings = tailRings(L, b), o = rings[0].c;
      tail.position.set(...o);
      tail.add(outline(new THREE.Mesh(tailGeometry(rings, o), skinMat({ color: p.primary }))));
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
    anchors.head.position.set(0, L.ry - 0.04, 0); anchors.head.scale.setScalar(b.width);
    anchors.face.position.set(0, L.eye[1], bodyDepth(L, L.eye[1] / L.ry));
    anchors.face.scale.set(L.eye[0] / GLASSES_X, fs, fs); // lenses always sit on the eyes
    anchors.neck.position.set(0, L.neckY, 0);
    anchors.neck.scale.set(bodyWidth(L, NECK_YN), 1, bodyDepth(L, NECK_YN));
    anchors.back.position.set(0, 0, -bodyDepth(L, 0)); anchors.back.scale.setScalar(b.width);
    anchors.handR = parts.handR; anchors.handL = parts.handL;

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
        if (pr.type === 'strap') { tilt.add(outline(strapMesh(L, pr, vars), 0.02)); continue; }
        if (pr.rise) pr = raised(pr, L.itemRise);
        const m = buildPrimitive(pr, vars);
        target.add(m.isMesh && pr.type !== 'text' && pr.type !== 'plane' && !(pr.opacity < 1) ? outline(m) : m);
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
      if (d.lift) d.lift.value = P['hold' + k] > 0 && !id ? LOOK.outline.holdLift * Math.min(1, P['hold' + k]) : 0;
      arm.position.set(d.side * A.shoulder[0], A.shoulder[1], A.shoulder[2]);
      arm.rotation.set(-A.lean * DEG, 0, d.side * A.angle * DEG);
      if (Math.abs(A.len - d.len) > 1e-4) {
        d.len = A.len;
        const profile = armProfile(A.len);
        for (const s of d.shapes) s.update(profile);
        this.parts[slot].position.y = -A.len;
      }
      const it = this.parts[slot + 'Item'];
      if (it) {
        const back = arm.quaternion.clone().invert();
        it.position.set(0, 0, 0.17).applyQuaternion(back);
        if (it.userData.upright) it.quaternion.copy(back); else it.quaternion.identity();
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
    sh.addColorStop(0, rgba(0)); sh.addColorStop(0.5, rgba(0.10)); sh.addColorStop(1, rgba(0));
    ctx.fillStyle = sh; ctx.fillRect(0, Y(Math.acos(NECK_YN) - half), W, Y(2 * half));

    // belly, with a slightly soft edge
    const { y, rx, ry } = L.belly, N = 24;
    ctx.fillStyle = p.secondary;
    for (let i = 1; i <= N; i++) {
      const k = 1 - 0.05 * (i - 1) / (N - 1);
      ctx.globalAlpha = 1 / (N - i + 1);
      frontEllipse(0, y, rx * k, ry * k); ctx.fill();
    }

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
    const expr = av.currentExpression, blink = this.animator.blinking(now);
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

  _updateEffect(now) {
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
      sp.position.set(x, y + Math.sin(now / 300) * 0.08, 0.2);
    }
  }

  frame(now = performance.now()) {
    if (this._dirty) this.build();
    const av = this.avatar, P = this.animator.pose(now), Pt = this.parts, s = av.body.scale;
    this._updateFace(now);
    this._updateEffect(now);

    const sx = 1 + (1 - P.squash) * 0.8, sy = P.squash;
    Pt.root.position.set(P.x * s, P.y * s, 0);
    Pt.root.scale.set(sx * s, sy * s, sx * s);
    const wantYaw = av.action === 'walk' ? av.facing * 40 : 0;
    this._yaw += (wantYaw - this._yaw) * 0.12;
    Pt.root.rotation.y = (P.turn + P.spin + this._yaw) * DEG;
    Pt.tilt.rotation.z = -P.tilt * DEG;
    Pt.tilt.rotation.x = P.pitch * DEG;

    this._poseArms(P);
    // a lifted foot also moves forward, so it stays visible under the belly
    for (const k of ['legL', 'legR']) { const up = Math.max(0, P[k]); Pt[k].position.set(0, up * 0.005, up * 0.009); }
    if (Pt.tail) Pt.tail.rotation.y = P.tail * DEG;
    if (Pt.gillR) Pt.gillR.rotation.z = -P.gill * 10 * DEG;
    if (Pt.gillL) Pt.gillL.rotation.z = P.gill * 10 * DEG;

    const L = this.L;
    this.shadow.scale.setScalar(L.rx * 1.25 * s / (1 + P.y * 0.6));
    this.shadow.position.x = P.x * s;

    if (this.controls) this.controls.update();
    else if (this._camGoal) {
      this.camera.position.lerp(this._camGoal.pos, 0.08);
      this._camLook.lerp(this._camGoal.look, 0.08);
      this.camera.lookAt(this._camLook);
    }
    this.renderer.render(this.scene, this.camera);
  }

  /** PNG data URL of the current frame. */
  snapshot() { return this.renderer.domElement.toDataURL('image/png'); }
}
