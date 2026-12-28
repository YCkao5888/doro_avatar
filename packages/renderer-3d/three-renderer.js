// 3D renderer: procedural Three.js model built from the same body parameters,
// actions and equipment data as the 2D renderer.
// - Faces: the shared SVG face is painted onto the body texture, so every 2D
//   expression works in 3D automatically.
// - Equipment: built from the item's "mesh" primitive list.
// Units: 1 = one body radius. Origin at the feet, +y up, +z towards the viewer.

import * as THREE from 'three';
import { U, FACE_BOX, faceSVG, faceKey, effectSVG } from '../core/face.js';
import { svgDocument, svgToImage } from '../core/svg-image.js';
import { applyTemplate, itemVars } from '../core/character.js';

const DEG = Math.PI / 180;
const EGG = 0.12; // how much narrower the top of the body is

export function layout3D(body) {
  const rx = body.width, ry = 1.1 * body.height, rz = 0.92 * body.width;
  const legH = body.legLength * 0.6;
  const cy = ry + legH;
  return { rx, ry, rz, legH, cy, top: cy + ry };
}

/** Radius factor of the (egg-shaped) body at normalized height yn (-1..1). */
const ringAt = yn => Math.sqrt(Math.max(0, 1 - yn * yn)) * (1 - EGG * Math.max(0, yn));

function eggGeometry() {
  const g = new THREE.SphereGeometry(1, 64, 40);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const k = 1 - EGG * Math.max(0, pos.getY(i));
    pos.setX(i, pos.getX(i) * k);
    pos.setZ(i, pos.getZ(i) * k);
  }
  return g;
}

let _gradient;
function toonGradient() {
  if (_gradient) return _gradient;
  _gradient = new THREE.DataTexture(new Uint8Array([120, 190, 255]), 3, 1, THREE.RedFormat);
  _gradient.minFilter = _gradient.magFilter = THREE.NearestFilter;
  _gradient.needsUpdate = true;
  return _gradient;
}
const toon = (color, extra = {}) => new THREE.MeshToonMaterial({ color, gradientMap: toonGradient(), ...extra });

function addOutline(mesh, color, thickness = 0.05) {
  const o = new THREE.Mesh(mesh.geometry, new THREE.MeshBasicMaterial({ color, side: THREE.BackSide }));
  o.scale.setScalar(1 + thickness);
  o.userData.outline = true;
  mesh.add(o);
  return mesh;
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
  mat ||= toon(color, { side, transparent: pr.opacity < 1, opacity: pr.opacity ?? 1 });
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
   * @param {{fit?:'contain'|'world', controls?:boolean, background?:string|null}} opts
   */
  constructor(container, avatar, animator, { fit = 'contain', controls = false, background = null } = {}) {
    this.container = container; this.avatar = avatar; this.animator = animator; this.fit = fit;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: background == null, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.domElement.className = 'avatar-3d';
    this.renderer.domElement.style.cssText = 'width:100%;height:100%;display:block';
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    if (background) this.scene.background = new THREE.Color(background);
    this.camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x8a9bb0, 1.6));
    const sun = new THREE.DirectionalLight(0xffffff, 1.8); sun.position.set(2.5, 5, 6); this.scene.add(sun);

    this.shadow = new THREE.Mesh(new THREE.CircleGeometry(1, 40),
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.15, depthWrite: false }));
    this.shadow.rotation.x = -Math.PI / 2; this.shadow.position.y = 0.002;
    this.scene.add(this.shadow);

    this.bodyCanvas = document.createElement('canvas');
    this.bodyCanvas.width = 2048; this.bodyCanvas.height = 1024;
    this.bodyTexture = new THREE.CanvasTexture(this.bodyCanvas);
    this.bodyTexture.colorSpace = THREE.SRGBColorSpace;
    this.bodyTexture.anisotropy = 4;

    this.effectTextures = new Map();
    this._dirty = true;
    this._yaw = 0;
    this._onChange = e => { if (['body', 'equipment'].includes(e.detail.type)) this._dirty = true; };
    avatar.addEventListener('change', this._onChange);

    this._ro = new ResizeObserver(() => this._resize());
    this._ro.observe(container);
    this._resize();
    if (controls) this._initControls();
    this.renderer.setAnimationLoop(t => this.frame(t));
  }

  async _initControls() {
    const { OrbitControls } = await import('three/addons/controls/OrbitControls.js');
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.enablePan = false;
    this._frameCamera();
  }

  dispose() {
    this.renderer.setAnimationLoop(null);
    this._ro.disconnect();
    this.avatar.removeEventListener('change', this._onChange);
    this._disposeModel();
    this.controls?.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  _disposeModel() {
    if (!this.model) return;
    this.scene.remove(this.model);
    this.model.traverse(o => {
      if (o.userData.outline || o.isSprite) { o.material.dispose(); return; }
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
      const top = Math.max(bb ? bb.max.y : 0, L.top + 0.9) + 0.15;
      const half = Math.max(bb ? Math.max(-bb.min.x, bb.max.x) : 0, L.rx + 0.9) + 0.15;
      h = top * s; w = 2 * half * s;
    }
    const t = Math.tan(this.camera.fov * DEG / 2);
    const dist = Math.max((h / 2) / t, (w / 2) / t / this.camera.aspect) * 1.08;
    const cy = this.fit === 'world' ? h * 0.42 : h * 0.47;
    if (this.controls) {
      this.controls.target.set(0, cy, 0);
      if (!this._camPlaced) { this.camera.position.set(0, cy + dist * 0.12, dist); this._camPlaced = true; }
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

    const root = new THREE.Group();
    const tilt = new THREE.Group(); tilt.position.y = L.cy; root.add(tilt);
    const inner = new THREE.Group(); inner.position.y = -L.cy; tilt.add(inner);
    const parts = { root, tilt };

    // body
    const body = new THREE.Mesh(eggGeometry(), toon(0xffffff, { map: this.bodyTexture }));
    body.scale.set(L.rx, L.ry, L.rz); body.position.y = L.cy;
    outline(body, 0.035);
    inner.add(body);

    // gills
    if (F.gills) for (const s of [1, -1]) {
      const g = new THREE.Group();
      g.position.set(s * 0.8 * L.rx, L.cy + 0.5 * L.ry, 0.05 * L.rz);
      const gs = b.gillSize, len = 0.3 * gs, r = 0.1 * gs;
      for (const a of [38, 0, -38]) {
        const pivot = new THREE.Group();
        pivot.rotation.z = -s * (90 - a) * DEG;
        pivot.rotation.x = -0.25;
        const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 4, 10), toon(p.accent));
        m.position.y = len / 2 + r; m.scale.z = 0.55;
        outline(m, 0.08);
        pivot.add(m); g.add(pivot);
      }
      inner.add(g); parts[s > 0 ? 'gillR' : 'gillL'] = g;
    }

    // arms (+ hand anchors)
    for (const s of [1, -1]) {
      const arm = new THREE.Group();
      arm.position.set(s * 0.88 * L.rx, L.cy - 0.05 * L.ry, 0.28 * L.rz);
      const len = b.armLength;
      const m = new THREE.Mesh(new THREE.CapsuleGeometry(0.17, Math.max(0.01, len - 0.1), 4, 10), toon(p.primary));
      m.position.y = -len / 2;
      outline(m, 0.07);
      arm.add(m);
      const hand = new THREE.Group(); hand.position.y = -len; arm.add(hand);
      inner.add(arm);
      parts[s > 0 ? 'armR' : 'armL'] = arm;
      parts[s > 0 ? 'handR' : 'handL'] = hand;
    }

    // feet / legs
    for (const s of [1, -1]) {
      const leg = new THREE.Group();
      const foot = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 12), toon(p.primary));
      foot.scale.set(0.3 * b.width, 0.16, 0.36);
      foot.position.set(s * 0.45 * L.rx, 0.15, 0.3 * L.rz);
      outline(foot, 0.08);
      leg.add(foot);
      if (b.legLength > 0.38) {
        const c = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, L.legH + 0.2, 12), toon(p.primary));
        c.position.set(s * 0.45 * L.rx, 0.15 + (L.legH + 0.2) / 2, 0.15 * L.rz);
        leg.add(c);
      }
      inner.add(leg); parts[s > 0 ? 'legR' : 'legL'] = leg;
    }

    // tail
    if (F.tail) {
      const tail = new THREE.Group();
      tail.position.set(-0.35 * L.rx, L.cy - 0.62 * L.ry, -0.55 * L.rz);
      const len = b.tailLength * 1.2;
      const m = new THREE.Mesh(new THREE.ConeGeometry(0.3 * b.width, len, 16), toon(p.primary));
      m.rotation.x = -Math.PI / 2; m.position.z = -len / 2;
      outline(m, 0.05);
      tail.add(m);
      inner.add(tail); parts.tail = tail;
    }

    // back spikes, oriented along the surface normal
    if (F.backSpikes) for (const [yn, h] of [[0.85, 0.22], [0.5, 0.3], [0.1, 0.24]]) {
      const zn = -ringAt(yn);
      const pos = new THREE.Vector3(0, L.cy + yn * L.ry, zn * L.rz);
      const normal = new THREE.Vector3(0, yn / L.ry, zn / L.rz).normalize();
      const m = new THREE.Mesh(new THREE.ConeGeometry(0.11, h, 10), toon(p.spike));
      m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), normal);
      m.position.copy(pos).addScaledVector(normal, h * 0.35);
      outline(m, 0.08);
      inner.add(m);
    }

    // hair tuft
    for (let i = 0, n = Math.round(b.tuft); i < n; i++) {
      const t = n === 1 ? 0 : i / (n - 1) - 0.5, x = t * 0.28;
      const curve = new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(x, L.top - 0.05, 0), new THREE.Vector3(x + t * 0.3 - 0.06, L.top + 0.38, 0), new THREE.Vector3(x + t * 0.5 + 0.14, L.top + 0.45, 0));
      inner.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 12, 0.028, 6), toon(p.outline)));
    }

    // equipment anchors
    const anchors = {};
    anchors.head = new THREE.Group(); anchors.head.position.set(0, L.top - 0.04, 0); anchors.head.scale.setScalar(b.width);
    const fs = b.faceScale, faceY = 0.35 + 0.08 * fs / L.ry;
    anchors.face = new THREE.Group();
    anchors.face.position.set(0, L.cy + faceY * L.ry, ringAt(faceY) * L.rz);
    anchors.face.scale.set(fs * Math.min(1.15, b.eyeSpacing), fs, fs);
    const neckYn = 0.35 - (0.55 * fs + 0.12) / L.ry, neckR = ringAt(neckYn);
    anchors.neck = new THREE.Group(); anchors.neck.position.set(0, L.cy + neckYn * L.ry, 0);
    anchors.neck.scale.set(neckR * L.rx, 1, neckR * L.rz);
    anchors.back = new THREE.Group(); anchors.back.position.set(0, L.cy, -L.rz); anchors.back.scale.setScalar(b.width);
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

  /** Repaint body texture: base color, belly and the shared 2D face. */
  _paintBody(faceImg) {
    const av = this.avatar, b = av.body, p = av.palette, L = layout3D(b);
    const c = this.bodyCanvas, ctx = c.getContext('2d'), W = c.width, H = c.height;
    const pxPerDeg = W / 360, latY = lat => (90 - lat) / 180 * H, frontX = W * 0.25;
    ctx.fillStyle = p.primary; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = p.secondary;
    ctx.beginPath();
    ctx.ellipse(frontX, latY(-22), 41 * b.bellySize * pxPerDeg, 36 * b.bellySize * pxPerDeg, 0, 0, Math.PI * 2);
    ctx.fill();
    if (faceImg) {
      const lat = Math.asin(0.35), pxPerRad = W / (2 * Math.PI);
      const sx = pxPerRad / (U * L.rx * Math.cos(lat)), sy = pxPerRad / (U * L.ry * Math.cos(lat));
      const [bx, by, bw, bh] = FACE_BOX;
      ctx.drawImage(faceImg, frontX + bx * sx, latY(lat / DEG) + by * sy, bw * sx, bh * sy);
    }
    this.bodyTexture.needsUpdate = true;
  }

  _updateFace(now) {
    const av = this.avatar, b = av.body, p = av.palette;
    const expr = av.currentExpression, blink = this.animator.blinking(now);
    const key = faceKey(expr, { palette: p, body: b, blink }) + p.primary + p.secondary + b.bellySize + b.width + b.height;
    if (key === this._faceWanted) return;
    if (this._faceWanted == null) this._paintBody(null); // immediate base color while the face loads
    this._faceWanted = key;
    const [bx, by, bw, bh] = FACE_BOX;
    svgToImage(svgDocument(faceSVG(expr, { palette: p, body: b, blink }), FACE_BOX, bw * 4, bh * 4), 'face3d' + faceKey(expr, { palette: p, body: b, blink }))
      .then(img => { if (this._faceWanted === key) this._paintBody(img); })
      .catch(e => console.warn('face render failed', e));
  }

  _updateEffect(now, P) {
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
    this._updateEffect(now, P);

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
    this.shadow.scale.setScalar(L.rx * 0.95 * s / (1 + P.y * 0.6));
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
