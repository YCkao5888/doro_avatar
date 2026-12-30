// Running and pointing: the pose data shared by the 2D and the 3D renderer.
import test from 'node:test';
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { normalizeCharacter } from '../packages/core/character.js';
import { Avatar } from '../packages/core/avatar.js';
import { Animator, samplePose } from '../packages/core/animation.js';
import { bodyLayout, solveArm } from '../packages/core/body-shape.js';

const read = p => JSON.parse(readFileSync(new URL(`../character/${p}`, import.meta.url), 'utf8').replace(/^\uFEFF/, ''));
const character = normalizeCharacter(read('doro/character.json'), { actions: read('packs/actions.basic.json'), expressions: read('packs/expressions.basic.json') });
const make = (action, physics = false) => { const av = new Avatar(character); av.play(action, { loop: true }); return { av, an: new Animator(av, { physics }) }; };
const settled = ({ av, an }) => an.pose(av.actionStartedAt + 12000); // past the blend, at the start of a round
const L = bodyLayout(character.body), arm = (P, side) => solveArm(L, character.body, side > 0 ? P.armR : P.armL, 0, null, side, P);

test('both loops close, and running is quicker and higher than walking', () => {
  const { run, walk, point } = character.actions;
  for (const a of [run, point]) assert.deepEqual(samplePose(a, 0, true), samplePose(a, a.duration * 0.999999, true) && samplePose(a, a.duration, true));
  for (const a of [run, point]) for (const k of Object.keys(a.keys[0])) if (k !== 't') assert.equal(a.keys.at(-1)[k], a.keys[0][k], k);
  assert.ok(run.move > walk.move && run.duration < walk.duration && samplePose(run, run.duration / 4).y > samplePose(walk, walk.duration / 4).y);
});
test('the arm follows the target on both sides, whatever the body leans', () => {
  const p = make('point');
  for (const facing of [1, -1]) for (const [x, y, want] of [[1, 0, 90], [1, 1, 135], [1, -1, 45], [0, 1, 150], [0, -1, 20], [-1, 1, 150], [-1, -1, 20]]) {
    p.av.setFacing(facing); p.an.pointAt(x * facing, y); p.an._now = -1;
    const P = settled(p); assert.ok(Math.abs(P.aim - want) < 1e-6, `${facing} ${x},${y}: ${P.aim}`);
    for (const tilt of [0, 9]) assert.ok(Math.abs(arm({ ...P, tilt }, 1).angle - tilt - want) < 1e-6);
  }
});
test('it looks where it points, and straight ahead without a target', () => {
  const p = make('point'); p.av.setFacing(-1);
  assert.equal(settled(p).lookX, -1); p.an.pointAt(0, 3); p.an._now = -1; assert.equal(settled(p).lookY, 1);
});
test('a target means nothing to other actions', () => {
  const a = make('idle'), b = make('idle'); b.an.pointAt(1, 1); b.av.actionStartedAt = a.av.actionStartedAt;
  assert.deepEqual(settled(a), settled(b)); assert.deepEqual(arm(settled(a), 1), arm(settled(b), 1));
});
test('the arm glides to a new target', () => {
  const p = make('point', true); p.an.pointAt(1, 0); let t = p.av.actionStartedAt + 1000, last;
  for (let i = 0; i < 60; i++) last = p.an.pose(t += 16).aim;
  p.an.pointAt(1, 1); let step = 0;
  for (let i = 0; i < 120; i++) { const { aim } = p.an.pose(t += 16); step = Math.max(step, Math.abs(aim - last)); last = aim; }
  assert.ok(step < 8, step); assert.ok(Math.abs(last - 135) < 1, last);
});
