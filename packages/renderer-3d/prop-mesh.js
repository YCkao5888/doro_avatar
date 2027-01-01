// 3D models of what an action brings along: the same parts as renderer-2d/prop-svg.js, see core/scene.js.
// Seen from the side, x of the drawing is forward and `w` the way towards the viewer.
import * as THREE from 'three';
import { U } from '../core/face.js';
import { applyTemplate } from '../core/character.js';
import { fitted } from '../core/scene.js';
import { scribble } from '../renderer-2d/prop-svg.js';

/**
 * @param {object} def      prop (or passenger) definition
 * @param {object} kit      { build(primitive), outline(mesh, width) } of the renderer
 * @returns {{ group: THREE.Group, turning: object[], ink: THREE.Mesh[], held: object[] }}
 */
export function propModel(def, kit, vars, rise = 0, grip = 0) {
  const group = new THREE.Group(), turning = [], ink = [], held = [], u = v => v / U;
  const dark = '#3A3F47', color = c => applyTemplate(c || '#cccccc', vars), solid = (pr, w = 0.026) => { const m = kit.build(pr); return w ? kit.outline(m, w) : m; };
  const add = (to, p, make) => { for (const w of Array.isArray(p.w) && p.type !== 'bar' ? p.w : [p.w || 0]) { const m = make(); m.position.z += u(w); to.add(m); } };
  /** Round bar across, from w0 to w1. */
  const across = (x, y, w0, w1, r, c, w) => { const m = solid({ type: 'cylinder', args: [u(r), u(r), u(w1 - w0), 14], color: c, rot: [90, 0, 0] }, w); m.position.set(u(x), -u(y), u((w0 + w1) / 2)); return m; };
  const draw = (q, to) => {
    if (q.only === '2d') return;
    const p = fitted(q, rise, grip), w = p.outline ?? undefined, { path } = p;
    switch (p.type) {
      case 'line': add(to, p, () => solid({ type: 'tube', path, radius: u(p.width / 2), color: p.color }, w)); break;
      case 'shape': add(to, p, () => solid({ type: 'shape', path, depth: u(p.depth), bevel: Math.min(0.05, u(p.depth) / 2.2), color: p.color }, w)); break;
      case 'bar': to.add(across(...p.at, ...p.w, p.r, p.color, w)); break;
      case 'group': {
        const g = new THREE.Group(); g.rotation.x = -(p.rot || 0) * Math.PI / 180;
        g.position.set(u(p.at[0]), -u(p.at[1]), u(p.w || 0)); to.add(g);
        for (const q of p.parts) draw(q, g);
        if (p.on) { held.push({ g, hand: p.on.slice(4), w: u(p.w || 0) }); }
        break;
      }
      case 'keys': {
        const [kw, kh] = p.size, n = p.cols * p.rows, m = new THREE.InstancedMesh(new THREE.BoxGeometry(u(kw), u(kh), 0.05), new THREE.MeshStandardMaterial({ color: color(p.color), roughness: 0.7 }), n), at = new THREE.Matrix4();
        for (let i = 0; i < n; i++) m.setMatrixAt(i, at.makeTranslation(u(p.at[0] + (i % p.cols - (p.cols - 1) / 2) * (kw + p.gap)), -u(p.at[1] + (Math.floor(i / p.cols) - (p.rows - 1) / 2) * (kh + p.gap)), u(p.w || 0)));
        to.add(m); break;
      }
      case 'ink': for (const l of p.lines) { const m = solid({ type: 'tube', path: scribble(...l), radius: 0.018, color: p.color }, 0); m.position.z = u(p.w || 0); to.add(m); ink.push(m); } break;
      case 'wheel': add(to, p, () => {
        const g = new THREE.Group(), t = u(p.fat ? 8 : 5.5) / 2, r = u(p.r) - t, spin = new THREE.Group();
        g.position.set(u(p.at[0]), -u(p.at[1]), 0);
        g.add(solid({ type: 'torus', args: [r, t, 12, 40], color: p.tire }), solid({ type: 'torus', args: [r - t - 0.01, 0.026, 8, 36], color: p.color }, 0));
        for (let i = 0; i < 4; i++) spin.add(solid({ type: 'cylinder', args: [0.017, 0.017, 2 * (r - t), 6], color: p.color, rot: [0, 0, i * 45] }, 0));
        g.add(across(0, 0, -3.4, 3.4, 4, p.color, 0), spin); turning.push({ g: spin, by: 'roll' });
        return g;
      }); break;
      case 'crank': {
        const { at, r, apart } = p.at ? p : def.crank, g = new THREE.Group(); g.position.set(u(at[0]), -u(at[1]), 0);
        g.add(across(0, 0, 7, 10, 6.5, p.color, 0.022), across(0, 0, -12, 12, 2.4, p.color, 0));
        for (const s of [1, -1]) { // the foot on the right of the picture is away from the viewer: w = -apart
          const arm = solid({ type: 'cylinder', args: [0.035, 0.035, u(r), 8], color: '#D9DEE3', rot: [0, 0, 90] }, 0); arm.position.set(s * u(r) / 2, 0, -s * 0.24); g.add(arm);
          const pedal = new THREE.Group(), plate = solid({ type: 'box', args: [0.26, 0.07, u(apart) - 0.24 + 0.2], color: dark }, 0.02);
          pedal.position.set(s * u(r), 0, 0); plate.position.z = -s * (0.24 + u(apart) + 0.2) / 2; pedal.add(plate); g.add(pedal); turning.push({ g: pedal, by: 'level' });
        }
        to.add(g); turning.push({ g, by: 'pedal' }); break;
      }
    }
  };
  for (const p of def.parts) draw(p, group);
  return { group, turning, ink, held };
}
