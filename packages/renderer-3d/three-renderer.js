// 3D renderer: procedural Three.js model built from the same body parameters,
// actions and equipment data as the 2D renderer.
// - Look: glossy "vinyl toy" skin (clearcoat + soft environment light) with a
//   thin cartoon outline, so it stays consistent with the 2D drawing.
// - Faces / spots / mud / belly: painted onto one body texture; the face is the
//   shared SVG from core/face.js, so every 2D expression works in 3D.
// - Equipment: built from the item's "mesh" primitive list.
// Units: 1 = one body radius. Origin at the feet, +y up, +z towards the viewer.

import * as THREE from 'three';
import { U, FACE_BOX, faceSVG, faceKey, effectSVG } from '../core/face.js';
import { svgDocument, svgToImage } from '../core/svg-image.js';
import { applyTemplate, itemVars } from '../core/character.js';
import { shade, mix } from '../core/color.js';

const DEG = Math.PI / 180;
const FLAT = -0.72;          // body is flattened below this normalized height
const FLAT_K = 0.35;
const BOTTOM = FLAT + (-1 - FLAT) * FLAT_K; // lowest normalized point after flattening

/** Width multiplier of the pear shape at normalized height yn. */
const pearK = yn => 1 - 0.17 * Math.max(0, yn) + 0.1 * Math.exp(-(((yn + 0.35) / 0.42) ** 2));
/** Surface radius (normalized) of the body at height yn (-1..1). */
const ringAt = yn => Math.sqrt(Math.max(0, 1 - yn * yn)) * pearK(yn);

export function layout3D(body) {
  const rx = body.width, ry = 1.1 * body.height, rz = 0.92 * body.width;
  const legH = body.legLength * 0.6;
  const cy = -BOTTOM * ry + legH;
  return { rx, ry, rz, legH, cy, top: cy + ry };
}

function pearGeometry() {
  // phiStart -90deg puts the UV seam at the back; front of the body is u = 0.5
  const g = new THREE.SphereGeometry(1, 72, 48, -Math.PI / 2);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i), k = pearK(y);
    pos.setX(i, pos.getX(i) * k);
    pos.setZ(i, pos.getZ(i) * k);
    if (y < FLAT) pos.setY(i, FLAT + (y - FLAT) * FLAT_K);
  }
  g.computeVertexNormals();
  return g;
}

/**
 * Front shell that carries the face. It covers exactly the angular area the
 * shared 2D face (FACE_BOX) maps to, centered at latitude asin(0.35) like the
 * 2D layout, and uses the same pear deformation as the body.
 */
function faceDecalGeometry(L) {
  const lat0 = Math.asin(0.35), [bx, by, bw, bh] = FACE_BOX;
  const kx = U * L.rx * Math.cos(lat0), ky = U * L.ry * Math.cos(lat0);
  const phiStart = Math.PI / 2 + bx / kx, phiLength = bw / kx;
  const thetaStart = Math.PI / 2 - (lat0 - by / ky), thetaLength = bh / ky;
  const t0 = Math.max(0.001, thetaStart), t1 = Math.min(Math.PI - 0.001, thetaStart + thetaLength);
  const g = new THREE.SphereGeometry(1, 64, 40, phiStart, phiLength, t0, t1 - t0);
  const pos = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    // UV from the true angles (so clamping at the pole doesn't shift the image)
    let phi = Math.atan2(z, -x);
    if (phi < phiStart - 0.2) phi += Math.PI * 2;
    const theta = Math.acos(Math.max(-1, Math.min(1, y)));
    uv.setXY(i, (phi - phiStart) / phiLength, 1 - (theta - thetaStart) / thetaLength);
    const k = pearK(y);
    pos.setX(i, x * k); pos.setZ(i, z * k);
    if (y < FLAT) pos.setY(i, FLAT + (y - FLAT) * FLAT_K);
  }
  g.computeVertexNormals();
  return g;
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

const glossyMat = (extra = {}) => new THREE.MeshPhysicalMaterial({ roughness: 0.46, clearcoat: 0.6, clearcoatRoughness: 0.28, ...extra });
const plainMat = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.6, ...extra });

function addOutline(mesh, color, thickness = 0.05) {
  const o = new THREE.Mesh(mesh.geometry, new THREE.MeshBasicMaterial({ color, side: THREE.BackSide }));
  if (Array.isArray(thickness)) o.scale.set(1 + thickness[0], 1 + thickness[1], 1 + thickness[2]);
  else o.scale.setScalar(1 + thickness);
  o.userData.outline = true;
  mesh.add(o);
  return mesh;
}

/** Vertex-color gradient along an axis, from color a (min) through b to c (max). */
function gradientColors(geo, axis, a, b, c) {
  geo.computeBoundingBox();
  const min = geo.boundingBox.min[axis], max = geo.boundingBox.max[axis];
  const pos = geo.attributes.position, cols = new Float32Array(pos.count * 3);
  const ca = new THREE.Color(a), cb = new THREE.Color(b), cc = new THREE.Color(c), tmp = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const t = (pos.getComponent(i, 'xyz'.indexOf(axis)) - min) / (max - min || 1);
    if (t < 0.6) tmp.copy(ca).lerp(cb, t / 0.6); else tmp.copy(cb).lerp(cc, (t - 0.6) / 0.4);
    cols.set([tmp.r, tmp.g, tmp.b], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  return geo;
}

/** Feather-shaped gill frond, same outline as the 2D version (units, +x = length). */
function frondGeometry(len, w) {
  const s = new THREE.Shape();
  s.moveTo(0, 0.05);
  s.bezierCurveTo(len * 0.3, w * 1.35, len * 0.8, w * 1.1, len, 0);
  s.quadraticCurveTo(len * 0.86, -w * 0.75, len * 0.7, -w * 0.55);
  s.quadraticCurveTo(len * 0.55, -w * 1.25, len * 0.38, -w * 0.8);
  s.quadraticCurveTo(len * 0.2, -w * 1.1, 0, -0.05);
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.03, bevelEnabled: true, bevelThickness: 0.018, bevelSize: 0.014, bevelSegments: 2, curveSegments: 10 });
  g.translate(0, 0, -0.015);
  g.computeVertexNormals();
  return g;
}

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
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.domElement.className = 'avatar-3d';
    this.renderer.domElement.style.cssText = 'width:100%;height:100%;display:block';
    container.appendChild(this.renderer.domElement);
    this.quality = resolveQuality(quality, this.renderer);

    this.scene = new THREE.Scene();
    if (background) this.scene.background = new THREE.Color(background);
    this.camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
    // soft studio lighting: warm key, cool rim from behind, sky/ground fill
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0xb3a58f, 1.25));
    const key = new THREE.DirectionalLight(0xfff3e6, 2.1); key.position.set(-2.5, 5, 5); this.scene.add(key);
    const rim = new THREE.DirectionalLight(0xcfe9ff, 1.7); rim.position.set(3, 3, -4); this.scene.add(rim);
    const fill = new THREE.DirectionalLight(0xffffff, 0.5); fill.position.set(3, 1, 4); this.scene.add(fill);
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

  /** Soft reflections for the glossy skin (optional: needs the three/addons import map entry). */
  async _initEnvironment() {
    try {
      const { RoomEnvironment } = await import('three/addons/environments/RoomEnvironment.js');
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      this.scene.environmentIntensity = 0.42;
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
      if (o.userData.outline || o.isSprite) { o.material.dispose(); return; }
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
      const top = Math.max(bb ? bb.max.y : 0, L.top + 0.5) + 0.12;
      const half = Math.max(bb ? Math.max(-bb.min.x, bb.max.x) : 0, L.rx + 0.6) + 0.12;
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
    const ol = F.outline ? p.outline : null;
    const outline = (m, t) => (ol ? addOutline(m, ol, t) : m);
    // high: glossy clearcoat; low: plain standard material (fast shader compile)
    const skinMat = (extra = {}) => {
      if (this.quality !== 'low') return glossyMat(extra);
      const { clearcoat, clearcoatRoughness, ...rest } = extra;
      return new THREE.MeshStandardMaterial({ roughness: 0.42, ...rest });
    };
    const limbMat = () => skinMat({ color: p.primary });
    const mudCol = p.mud || '#8b6b50';

    const root = new THREE.Group();
    const tilt = new THREE.Group(); tilt.position.y = L.cy; root.add(tilt);
    const inner = new THREE.Group(); inner.position.y = -L.cy; tilt.add(inner);
    const parts = { root, tilt };

    // body (texture painted once per build: base, spots, belly, mud)
    const body = new THREE.Mesh(pearGeometry(), skinMat({ map: this._paintBody() }));
    body.scale.set(L.rx, L.ry, L.rz); body.position.y = L.cy;
    outline(body, 0.024);
    inner.add(body);

    // face decal: transparent shell over the front of the body. Each expression /
    // blink state gets its own cached texture, so nothing is re-uploaded in place.
    const faceMesh = new THREE.Mesh(faceDecalGeometry(L), skinMat({
      map: blankTexture(), transparent: true, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    }));
    faceMesh.scale.copy(body.scale).multiplyScalar(1.004); faceMesh.position.copy(body.position);
    faceMesh.renderOrder = 1;
    inner.add(faceMesh);
    this.faceMesh = faceMesh;

    // gills: feather fronds fanned out and swept slightly back
    if (F.gills) for (const s of [1, -1]) {
      const g = new THREE.Group();
      const yn = 0.48;
      g.position.set(s * ringAt(yn) * L.rx * 0.97, L.cy + yn * L.ry, 0.02 * L.rz);
      g.rotation.y = s * 0.45;
      const gs = b.gillSize;
      for (const [up, k] of [[50, 0.95], [14, 1.12], [-22, 0.88]]) {
        const geo = gradientColors(frondGeometry(0.48 * gs * k, 0.14 * gs * k), 'x', shade(p.accent, -0.12), p.accent, shade(p.accent, 0.45));
        const m = new THREE.Mesh(geo, skinMat({ vertexColors: true, clearcoat: 0.35 }));
        m.rotation.z = (s > 0 ? up : 180 - up) * DEG;
        if (s < 0) m.scale.y = -1; // mirror (not just rotate) so the scallops stay on the lower edge
        outline(m, [0.05, 0.14, 0.9]);
        g.add(m);
      }
      inner.add(g); parts[s > 0 ? 'gillR' : 'gillL'] = g;
    }

    // arms: stubby mittens (+ hand anchors)
    for (const s of [1, -1]) {
      const arm = new THREE.Group();
      const yn = 0.06;
      arm.position.set(s * ringAt(yn) * L.rx * 0.9, L.cy - 0.12 * L.ry, 0.3 * L.rz);
      const len = b.armLength;
      const m = new THREE.Mesh(new THREE.CapsuleGeometry(0.2, Math.max(0.01, len - 0.12), 6, 14), limbMat());
      m.position.y = -len / 2; m.scale.set(1, 1, 0.82);
      outline(m, 0.07);
      arm.add(m);
      const hand = new THREE.Group(); hand.position.y = -len; arm.add(hand);
      inner.add(arm);
      parts[s > 0 ? 'armR' : 'armL'] = arm;
      parts[s > 0 ? 'handR' : 'handL'] = hand;
    }

    // feet with toes (muddy if enabled)
    for (const s of [1, -1]) {
      const leg = new THREE.Group();
      const fx = s * 0.5 * L.rx, fz = 0.28 * L.rz;
      const footMat = F.mud ? skinMat({ color: mudCol, clearcoat: 0.3, roughness: 0.7 }) : limbMat();
      const foot = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 14), footMat);
      foot.scale.set(0.34 * b.width, 0.17, 0.4);
      foot.position.set(fx, 0.15, fz);
      outline(foot, 0.07);
      leg.add(foot);
      for (const t of [-1, 0, 1]) {
        const toe = new THREE.Mesh(new THREE.SphereGeometry(0.085, 12, 8), footMat);
        toe.position.set(fx + t * 0.14 * b.width, 0.09, fz + 0.36 - Math.abs(t) * 0.05);
        toe.scale.set(1, 0.8, 1);
        outline(toe, 0.12);
        leg.add(toe);
      }
      if (b.legLength > 0.38) {
        const c = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, L.legH + 0.2, 14), footMat);
        c.position.set(fx, 0.15 + (L.legH + 0.2) / 2, 0.15 * L.rz);
        leg.add(c);
      }
      inner.add(leg); parts[s > 0 ? 'legR' : 'legL'] = leg;
    }

    // tail: thick cone curling up at the tip
    if (F.tail) {
      const tail = new THREE.Group();
      tail.position.set(-0.3 * L.rx, L.cy - 0.55 * L.ry, -0.6 * L.rz);
      const len = b.tailLength * 1.25;
      const geo = new THREE.ConeGeometry(0.34 * b.width, len, 20, 14);
      const pos = geo.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const t = (pos.getY(i) + len / 2) / len;
        pos.setZ(i, pos.getZ(i) + 0.42 * len * t * t * t);
      }
      geo.computeVertexNormals();
      gradientColors(geo, 'y', shade(p.primary, -0.08), p.primary, shade(p.primary, 0.12));
      const m = new THREE.Mesh(geo, skinMat({ vertexColors: true }));
      m.rotation.x = -Math.PI / 2; m.position.z = -len / 2;
      outline(m, 0.05);
      tail.add(m);
      inner.add(tail); parts.tail = tail;
    }

    // soft ridge bumps along the spine
    if (F.backSpikes) for (const [yn, h] of [[0.86, 0.15], [0.55, 0.19], [0.18, 0.15]]) {
      const zn = -ringAt(yn);
      const normal = new THREE.Vector3(0, yn / L.ry, zn / L.rz).normalize();
      const m = new THREE.Mesh(new THREE.SphereGeometry(1, 18, 12), skinMat({ color: p.spike }));
      m.scale.set(0.11, h, 0.11);
      m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), normal);
      m.position.set(0, L.cy + yn * L.ry, zn * L.rz).addScaledVector(normal, -h * 0.25);
      outline(m, 0.12);
      inner.add(m);
    }

    // hair tuft
    for (let i = 0, n = Math.round(b.tuft); i < n; i++) {
      const t = n === 1 ? 0 : i / (n - 1) - 0.5, x = t * 0.28;
      const curve = new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(x, L.top - 0.05, 0), new THREE.Vector3(x + t * 0.3 - 0.06, L.top + 0.38, 0), new THREE.Vector3(x + t * 0.5 + 0.14, L.top + 0.45, 0));
      inner.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 12, 0.028, 6), plainMat(p.outline)));
    }

    // equipment anchors
    const anchors = {};
    anchors.head = new THREE.Group(); anchors.head.position.set(0, L.top - 0.04, 0); anchors.head.scale.setScalar(b.width);
    const fs = b.faceScale, faceY = 0.35 + 0.08 * fs / L.ry;
    anchors.face = new THREE.Group();
    anchors.face.position.set(0, L.cy + faceY * L.ry, ringAt(faceY) * L.rz);
    anchors.face.scale.set(fs * Math.min(1.15, b.eyeSpacing), fs, fs);
    // just under the mouth (the ring has thickness, so sit a little lower than 2D's flat band)
    const neckYn = 0.35 - (0.42 * fs + 0.2) / L.ry, neckR = ringAt(neckYn);
    anchors.neck = new THREE.Group(); anchors.neck.position.set(0, L.cy + neckYn * L.ry, 0);
    anchors.neck.scale.set(neckR * L.rx, 1, neckR * L.rz);
    anchors.back = new THREE.Group(); anchors.back.position.set(0, L.cy, -L.rz * pearK(0)); anchors.back.scale.setScalar(b.width);
    for (const k of ['head', 'face', 'neck', 'back']) inner.add(anchors[k]);
    anchors.handR = parts.handR; anchors.handL = parts.handL;

    for (const [slot, id] of Object.entries(av.equipment)) {
      const it = id && av.character.equipment[id];
      if (!it?.mesh) continue;
      const vars = itemVars(it, p, av.itemParams[slot]);
      const g = new THREE.Group();
      let target = g;
      if (slot === 'handL' || slot === 'handR') {
        // left hand flips the tilt but does not mirror the item (keeps text readable)
        const rot = new THREE.Group(); rot.rotation.z = -(it.rotate || 0) * (slot === 'handL' ? -1 : 1) * DEG;
        g.add(rot); target = rot;
        g.userData.upright = it.orient === 'upright';
        parts[slot + 'Item'] = g;
      }
      for (const pr of it.mesh) target.add(buildPrimitive(pr, vars));
      anchors[slot].add(g);
    }

    // effect sprite (lives in root space, not tilted)
    this.effectSprite = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthTest: false }));
    this.effectSprite.scale.setScalar(0.75);
    this.effectSprite.visible = false;
    root.add(this.effectSprite);

    this.model = root; this.parts = parts; this.L = L;
    this.scene.add(root);
    root.updateMatrixWorld(true);
    this._bounds = new THREE.Box3().setFromObject(tilt);
    this._faceWanted = null;
    this._effectId = undefined;
    this._frameCamera();
    this._dirty = false;
  }

  /** Paint the body texture (base, spots, belly, mud socks); returns a fresh texture. */
  _paintBody() {
    const av = this.avatar, b = av.body, p = av.palette, F = av.features;
    const c = this.bodyCanvas, ctx = c.getContext('2d'), W = c.width, H = c.height;
    const ppd = W / 360;                                   // px per degree (both axes)
    const X = lon => W * 0.5 + lon * ppd;                  // lon 0 = front, + = character's left on screen right
    const Y = lat => (90 - lat) / 180 * H;
    const ellipse = (lon, lat, rLon, rLat) => {
      ctx.beginPath(); ctx.ellipse(X(lon), Y(lat), rLon * ppd / Math.max(0.3, Math.cos(lat * DEG)), rLat * ppd, 0, 0, Math.PI * 2);
    };

    // base with a slightly darker back/top for depth
    ctx.fillStyle = p.primary; ctx.fillRect(0, 0, W, H);
    const back = ctx.createLinearGradient(0, 0, W, 0);
    back.addColorStop(0, shade(p.primary, -0.12)); back.addColorStop(0.3, p.primary); back.addColorStop(0.7, p.primary); back.addColorStop(1, shade(p.primary, -0.12));
    ctx.fillStyle = back; ctx.fillRect(0, 0, W, H);

    if (F.spots) {
      ctx.fillStyle = p.spot || shade(p.primary, -0.2); ctx.globalAlpha = 0.6;
      for (const [lon, lat, r] of [[38, 62, 4.6], [56, 48, 3], [-30, 68, 2.8], [-52, 54, 2.2], [150, 42, 5], [-158, 30, 4],
        [178, 58, 3.4], [112, 22, 3], [-118, 12, 3.4], [76, 10, 3.2], [-78, 16, 2.6], [-140, 50, 2.6]]) {
        ellipse(lon, lat, r, r * 0.8); ctx.fill();
      }
      ctx.globalAlpha = 1;
    }

    // belly with soft radial shading + two throat lines
    const bLat = -20, bRx = 42 * b.bellySize, bRy = 36 * b.bellySize;
    ctx.save();
    ctx.translate(X(0), Y(bLat)); ctx.scale(bRx / bRy, 1);
    const bg = ctx.createRadialGradient(-bRy * ppd * 0.1, -bRy * ppd * 0.3, 0, 0, 0, bRy * ppd);
    bg.addColorStop(0, shade(p.secondary, 0.35)); bg.addColorStop(0.75, p.secondary); bg.addColorStop(1, mix(p.secondary, p.primary, 0.35));
    ctx.fillStyle = bg; ctx.beginPath(); ctx.arc(0, 0, bRy * ppd, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    ctx.strokeStyle = mix(p.secondary, p.primary, 0.45); ctx.lineWidth = 4; ctx.lineCap = 'round'; ctx.globalAlpha = 0.55;
    for (const [k, dy] of [[0.62, 0], [0.42, 5]]) {
      const y0 = Y(bLat + bRy * 0.62 - dy);
      ctx.beginPath(); ctx.moveTo(X(-bRx * k), y0); ctx.quadraticCurveTo(X(0), y0 + 14, X(bRx * k), y0); ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // mud socks: wavy line around the lower body with a few splashes
    if (F.mud) {
      const mudCol = p.mud || '#8b6b50';
      const edge = lon => -25 + 2.5 * Math.sin(lon * 0.11) + 2 * Math.sin(lon * 0.05 + 2) +
        7 * Math.exp(-(((lon + 40) / 14) ** 2)) + 5 * Math.exp(-(((lon - 62) / 12) ** 2)) + 6 * Math.exp(-(((lon - 160) / 16) ** 2));
      const mg = ctx.createLinearGradient(0, Y(-18), 0, H);
      mg.addColorStop(0, shade(mudCol, 0.08)); mg.addColorStop(1, shade(mudCol, -0.3));
      ctx.fillStyle = mg;
      ctx.beginPath(); ctx.moveTo(0, H);
      for (let lon = -180; lon <= 180; lon += 3) ctx.lineTo(X(lon), Y(edge(lon)));
      ctx.lineTo(W, H); ctx.closePath(); ctx.fill();
      ctx.fillStyle = mudCol;
      for (const [lon, lat, r] of [[-70, -15, 2.4], [74, -17, 2], [86, -12, 1.4], [-120, -13, 2.2], [130, -16, 1.8]]) { ellipse(lon, lat, r, r); ctx.fill(); }
    }

    // A fresh texture per paint: re-uploading a CanvasTexture in place can leave
    // stale mipmap levels on some drivers.
    this.bodyTexture?.dispose();
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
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
      const L = this.L;
      sp.position.set(L.rx * 1.05, L.top + 0.35 + Math.sin(now / 300) * 0.08, 0.2);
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

    Pt.armR.rotation.z = (P.armR + 6) * DEG;
    Pt.armL.rotation.z = -(P.armL + 6) * DEG;
    for (const [slot, arm] of [['handR', Pt.armR], ['handL', Pt.armL]]) {
      const it = Pt[slot + 'Item'];
      if (it) it.rotation.z = it.userData.upright ? -arm.rotation.z : 0;
    }
    Pt.legL.position.y = Math.max(0, P.legL) * 0.007;
    Pt.legR.position.y = Math.max(0, P.legR) * 0.007;
    if (Pt.tail) Pt.tail.rotation.y = (45 + P.tail) * DEG;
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
