// Actions that bring something along: a desk, a bicycle, passengers (packages/core/scene.js).
import test from 'node:test';
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { normalizeCharacter } from '../packages/core/character.js';
import { Avatar } from '../packages/core/avatar.js';
import { Animator, samplePose } from '../packages/core/animation.js';
import { bodyLayout } from '../packages/core/body-shape.js';
import { feetAt, fitScene, handsAt, passengerPalette, sceneOf } from '../packages/core/scene.js';

const ROOT = path.resolve(import.meta.dirname, '../character/doro');
const json = f => JSON.parse(readFileSync(path.join(ROOT, f), 'utf8').replace(/^\uFEFF/, ''));
const def = json('character.json'), packs = Object.fromEntries(Object.entries(def.packs).map(([k, list]) => [k, Object.assign({}, ...list.map(json))]));
const character = normalizeCharacter(def, packs), { actions, props } = character;
const users = Object.keys(actions).filter(a => actions[a].prop);
const numbers = v => typeof v === 'number' ? [v] : v && typeof v === 'object' ? Object.values(v).flatMap(numbers) : [];

test('the six actions are there and every prop is used', () => {
  assert.deepEqual(users.sort(), ['rideBike', 'rideEbike', 'rideEbikeDuo', 'rideQuad', 'type', 'write']);
  assert.deepEqual([...new Set(users.map(a => actions[a].prop))].sort(), Object.keys(props).sort());
  for (const a of users.filter(a => a.startsWith('ride'))) assert.ok(props[actions[a].prop].crank, `${a}: 要有踏板`);
  assert.equal(props.ebikeDuo.riders.length, 2, '雙人車：另一個大人和一個小孩');
  assert.ok(Math.min(...props.ebikeDuo.riders.map(r => r.scale)) < 0.8, '小孩比較小');
});
test('hands and feet have a place for every body, below the eyes', () => {
  for (const a of users) for (const width of [0.7, 1, 1.5]) for (const height of [0.7, 1, 1.3]) for (const flat of [true, false]) {
    const body = { ...character.body, width, height }, S = sceneOf(character, a, body), L = bodyLayout(body), P = samplePose(actions[a], 300, true);
    const hands = handsAt(S, P, body, flat), feet = feetAt(S, P, body, flat), all = [...numbers(hands), ...numbers(feet), S.lift, S.grip, S.push];
    assert.ok(all.every(Number.isFinite), `${a} ${width}x${height}`);
    for (const k of ['R', 'L']) assert.ok(hands[k][1] > 0 && hands[k][1] < S.lift + L.cy + L.eye[1], `${a} ${width}x${height}: 手擋到眼睛`);
    assert.equal(!!feet, !!S.def.crank);
  }
});
test('at a desk the arms come down in front of the body and never cross', () => {
  for (const a of ['type', 'write']) for (const flat of [true, false]) for (let t = 0; t < 1; t += 0.02) {
    const body = character.body, S = sceneOf(character, a, body), L = bodyLayout(body), h = handsAt(S, samplePose(actions[a], t * actions[a].duration, true), body, flat);
    assert.ok(h.L[0] < h.R[0], `${a} ${t}: 手交叉`);
    for (const k of ['R', 'L']) assert.ok(h[k][1] < S.lift + L.cy + L.shoulder[1], `${a} ${t}: 手要低於肩膀`);
  }
});
test('the loops close and the wheels turn evenly', () => {
  for (const a of users) {
    const d = actions[a], from = samplePose(d, 0, true), end = samplePose(d, d.duration * 0.999999, true);
    for (const k of Object.keys(from)) if (!['pedal', 'roll', 'ink'].includes(k) && typeof from[k] === 'number') assert.ok(Math.abs(from[k] - end[k]) < 0.01, `${a}.${k}`);
    if (d.turns) assert.ok(Math.abs(samplePose(d, d.duration / 2, true).pedal * 2 - end.pedal) < 0.01, a);
  }
});
test('the prop goes away with the action, and dressing is untouched', () => {
  const av = new Avatar(character), an = new Animator(av, { physics: false });
  av.equip('handL', 'umbrella'); const before = JSON.stringify(av.snapshot().equipment);
  av.play('rideQuad', { loop: true }); let t = av.actionStartedAt;
  an.pose(t += 1000); assert.equal(an.scene.id, 'quad');
  av.play('type', { loop: true }); t = av.actionStartedAt; an.pose(t += 1000); assert.equal(an.scene.id, 'keyboard');
  av.play('idle', { loop: true }); t = av.actionStartedAt; an.pose(t += 3000); assert.ok(!an.scene);
  assert.equal(JSON.stringify(av.snapshot().equipment), before);
});
test('passengers differ from the rider in every theme', () => {
  for (const t of Object.values(character.themes)) {
    const own = { ...character.palette, ...t.palette }, all = [own, passengerPalette(character, own, 1), passengerPalette(character, own, 2)].map(p => p.primary.toLowerCase());
    assert.equal(new Set(all).size, 3, t.name);
  }
});
test('a wide prop shrinks into the room there is, a small one stays', () => {
  assert.deepEqual(fitScene([-1, 1, 2], [-2, 2, 3]), [1, 0]);
  const [k, dx] = fitScene([-4, 2, 2], [-2, 2, 3]); assert.ok(-4 * k + dx >= -2 - 1e-9 && 2 * k + dx <= 2 + 1e-9);
});
test('wheels turn as fast as the vehicle moves', () => {
  for (const a of users.filter(a => a.startsWith('ride'))) {
    const { turns, duration, move, prop } = actions[a], r = props[prop].parts.find(p => p.type === 'wheel' && p.only !== '2d').r, way = turns[1] * 2 * Math.PI * r / 50 / duration;
    assert.ok(Math.abs(way / move - 1) < 0.02, `${a}: ${way} / ${move}`);
  }
});
