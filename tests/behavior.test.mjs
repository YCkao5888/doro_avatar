// What the character does when it is stroked, fed or led somewhere (packages/core/behavior.js).
import test from 'node:test';
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { normalizeCharacter } from '../packages/core/character.js';
import { Avatar } from '../packages/core/avatar.js';
import { PetBrain, StrokeSensor } from '../packages/core/behavior.js';

const ROOT = path.resolve(import.meta.dirname, '../character/doro');
const json = f => JSON.parse(readFileSync(path.join(ROOT, f), 'utf8').replace(/^\uFEFF/, ''));
function pet() {
  const def = json('character.json'), packs = Object.fromEntries(Object.entries(def.packs).map(([k, list]) => [k, Object.assign({}, ...list.map(json))]));
  const av = new Avatar(normalizeCharacter(def, packs)), said = [];
  av.addEventListener('speech', e => said.push(e.detail.text));
  return { av, brain: new PetBrain(av), said };
}
const quick = { biteMs: 10 };

test('only going back and forth counts as stroking', () => {
  const feed = (xs, step = 60) => { const s = new StrokeSensor(); return xs.map((x, i) => s.feed(x, i * step)).some(Boolean); };
  assert.equal(feed([0, 30, 60, 90, 120, 150]), false, '經過');
  assert.equal(feed([0, 3, -3, 4, -2, 3, -3, 2]), false, '手抖');
  assert.equal(feed([0, 20, 40, 20, 0, 20, 40, 20, 0]), true, '來回摸');
  assert.equal(feed([0, 40, 0, 40, 0, 40], 900), false, '太慢');
});

test('eating: bite by bite, and what it wore comes back', async () => {
  const { av, brain, said } = pet(), sizes = [];
  av.equip('handL', 'umbrella');
  const before = JSON.stringify(av.snapshot());
  av.addEventListener('equipment', () => { if (av.equipment.mouth) sizes.push(av.itemParams.mouth.left); });
  assert.equal(await brain.eat('umbrella', quick), false, '不是食物');
  const meal = brain.eat('pudding', quick);
  assert.equal(await brain.eat('watermelon', quick), false, '一次吃一個');
  assert.equal(await meal, true);
  assert.deepEqual(sizes, [1, 0.75, 0.5, 0.25]);
  assert.equal(JSON.stringify(av.snapshot()), before);
  assert.equal(av.currentExpressionId, 'love'); assert.ok(av.character.equipment.pudding.food.say.includes(said.at(-1)));
  brain.stop();
});

test('dragging takes the food away', async () => {
  const { av, brain } = pet(), meal = brain.eat('driedFish', quick);
  brain.dragStart();
  assert.equal(await meal, false); assert.equal(av.equipment.mouth, null);
  brain.dragEnd();
});

test('being led: walks, stops, does not wander off or fall asleep', () => {
  const { av, brain } = pet();
  brain.following = true;
  brain.go(-1); assert.equal(av.action, 'walk'); assert.equal(av.facing, -1);
  brain._tick(); assert.equal(av.action, 'walk');
  brain.arrive(); assert.equal(av.action, 'idle');
  brain.lastInteraction = -1e9; brain._tick(); assert.equal(av.action, 'sit'); assert.equal(brain.asleep, false);
  brain.following = false; brain.quiet = true; brain.go(1); brain.arrive(); assert.equal(av.action, 'sit');
});

test('stroking wakes it gently', () => {
  const { av, brain, said } = pet();
  brain.asleep = true; brain.stroke(); brain.stroke();
  assert.equal(av.action, 'nuzzle'); assert.equal(av.currentExpressionId, 'bliss'); assert.equal(said.length, 1);
});

test('bringing back a toy: what it had in its mouth stays, and no meal in between', async () => {
  const { av, brain, said } = pet(), before = JSON.stringify(av.snapshot());
  assert.equal(brain.take('pudding'), false); assert.equal(brain.take('ball'), true); assert.equal(brain.take('ball'), false);
  assert.equal(av.equipment.mouth, 'ball'); assert.equal(await brain.eat('pudding', quick), false);
  brain.go(1); brain.arrive(); brain.letGo(true);
  assert.equal(JSON.stringify(av.snapshot()), before); assert.equal(av.action, 'happyBounce'); assert.equal(said.length, 1);
  brain.letGo(true); assert.equal(said.length, 1);
  const { toy, svg, mesh, slots } = av.character.equipment.ball; assert.ok(toy.say.length && svg && mesh.length && slots.includes('mouth'));
});

test('every food can be eaten: drawn in 2D and 3D', () => {
  const food = Object.entries(pet().av.character.equipment).filter(([, i]) => i.food);
  assert.ok(food.length >= 3);
  for (const [id, i] of food) assert.ok(i.slots.includes('mouth') && i.svg && i.mesh?.length && i.food.say?.length, id);
});
const always = (v, f) => { const r = Math.random; Math.random = () => v; try { return f(); } finally { Math.random = r; } };
test('rides now and then instead of walking, and only when it may', () => {
  const starts = [], { av } = pet(), brain = new PetBrain(av, { onWalkStart: (...a) => starts.push(a), onWalkEnd: () => starts.push('end') });
  brain.cfg = { ...brain.cfg, idleActions: [{ action: 'walk' }] };
  always(0.1, () => brain._tick()); assert.equal(av.action, 'rideBike'); assert.deepEqual(starts, [[-1, av.character.actions.rideBike.move, true]]);
  brain._tick(); assert.equal(av.action, 'rideBike', '不被下一步打斷'); brain.bounce(); assert.equal(av.facing, 1); assert.equal(starts.at(-1)[2], true);
  brain.wake(); assert.equal(av.action, 'idle'); assert.equal(starts.at(-1), 'end'); assert.equal(brain.own, null);
  always(0.9, () => brain._tick()); assert.equal(av.action, 'walk', '多半還是用走的');
  brain._endWalk(); brain.hobbies = false; always(0.1, () => brain._tick()); assert.equal(av.action, 'walk');
  brain.hobbies = true; brain.canWalk = false; av.play('idle'); brain._endWalk(); always(0.1, () => brain._tick()); assert.equal(av.action, 'idle'); brain.stop();
});
test('a hobby does not keep it awake, and every touch ends it', () => {
  const { av, brain } = pet(), before = JSON.stringify(av.snapshot());
  brain.cfg = { ...brain.cfg, idleActions: [{ action: 'type', forMs: [9000, 9000] }, { action: 'idle', weight: 0 }] };
  brain.lastInteraction = performance.now() - 50000; const since = brain.lastInteraction;
  brain._tick(); assert.equal(av.action, 'type'); brain._tick(); assert.equal(brain.lastInteraction, since);
  brain._endOwn(); brain.lastInteraction = -1e9; brain._tick(); assert.equal(av.action, 'sleep'); brain.wake();
  for (const touch of ['poke', 'dragStart', 'stroke', 'stop']) { brain.busy = false; brain._tick(); assert.equal(av.action, 'type'); brain[touch](); assert.equal(brain.own, null, touch); assert.notEqual(av.action, 'type', touch); }
  brain.busy = false; brain.hobbies = false; brain._tick(); assert.equal(av.action, 'idle'); assert.equal(JSON.stringify(av.snapshot()), before); brain.stop();
});
test('writes something down when told, but not while it has to be quiet or is on its way', async () => {
  const { av, brain } = pet();
  assert.equal(brain.occupy('write', 30), true); assert.equal(av.action, 'write'); await new Promise(r => setTimeout(r, 60)); assert.equal(av.action, 'idle');
  for (const k of ['quiet', 'following', 'travelling', 'busy']) { brain[k] = true; assert.equal(brain.occupy('write', 30), false, k); brain[k] = false; }
  assert.equal(brain.occupy('nothing', 30), false); brain.stop();
});
setTimeout(() => process.exit(), 4000).unref();
