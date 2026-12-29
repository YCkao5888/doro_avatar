// Playing on the desktop: following the mouse, and food that is put down somewhere for the pet to fetch.
// Moves the pet's window; the page only hears which way it walks (go, arrive) and what it eats.

const { goalBeside, besideGap, bodyRect } = require('./lib.js');

const FOLLOW_MS = 10 * 60000, FOOD_MS = 30000;
const NEAR = 110; // following: how far the mouse may move away before the pet gets up, px

/**
 * @param {{pet: () => {x:number, y:number, size:number, body:object}, move: (x:number, y:number) => void,
 *   areas: () => Electron.Rectangle[], cursor: () => {x:number, y:number}, send: (cmd:object) => void,
 *   held: () => boolean, onChange: () => void, onIdle: () => void,
 *   openFood: (id:string, at:{x:number, y:number}) => {move: (p:object) => void, drop: () => void, close: () => void}}} o
 *   move: puts the stage there; held: true while the pet must stay where it is (dragged, card open);
 *   onIdle: the pet has stopped, whatever the reason; openFood: shows the food in a small window at the mouse
 */
function createPlay({ pet, move, areas, cursor, send, held, onChange, onIdle, openFood }) {
  let following = 0, food = null, timer = null, last = 0, moving = false, dir = 0, told = 0, exact = null;

  function halt() {
    if (!moving) return;
    moving = false; exact = null; send({ type: 'arrive' }); onIdle();
  }
  function removeFood() { food?.window.close(); food = null; }
  function follow(on) {
    following = on ? Date.now() + FOLLOW_MS : 0;
    if (on) removeFood();
    halt(); send({ type: 'follow', on: !!on }); onChange(); run();
  }
  /** The food hangs on the mouse until it is put down. */
  function carry(id) {
    if (following) follow(false);
    removeFood(); halt();
    food = { id, until: Date.now() + FOOD_MS, at: null, window: openFood(id, cursor()) };
    run();
  }
  /** Put down where the mouse is; ok = false: thrown away. */
  function drop(ok = true) {
    if (!food || food.at) return;
    if (!ok) return removeFood();
    food.at = cursor(); food.until = Date.now() + FOOD_MS; food.window.move(food.at); food.window.drop();
    send({ type: 'spot', id: food.id });
  }
  function give() { const { id } = food; removeFood(); halt(); send({ type: 'eat', id }); }

  /** Where the stage should go now, or null to stay. */
  function goal(now) {
    const p = pet();
    if (food?.at) {
      if (besideGap(bodyRect(p), food.at) <= 12) { give(); return null; } // dropped on the pet, or it is there
      return goalBeside(p, food.at, 2, areas());
    }
    if (!following) return null;
    const c = cursor();
    if (!moving && besideGap(bodyRect(p), c) < NEAR) return null;
    return goalBeside(p, c, 40, areas());
  }
  function tick() {
    const now = Date.now(), dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (following && now > following) return follow(false);
    if (food && now > food.until) { removeFood(); halt(); }
    if (food && !food.at) food.window.move(cursor());
    if (held()) return halt();
    const to = goal(now);
    if (!to) return halt();
    const p = pet();
    exact ??= { x: p.x, y: p.y };
    const dx = to.x - exact.x, dy = to.y - exact.y, far = Math.hypot(dx, dy);
    if (far < 3) { if (food?.at) give(); return halt(); }
    const step = Math.min(far, Math.max(130, Math.min(460, far * 1.2)) * dt);
    if (!moving) moving = true;
    const d = Math.abs(dx) > 4 ? Math.sign(dx) : dir;
    if (d !== dir || now - told > 400) { dir = d; told = now; send({ type: 'go', dir }); }
    exact.x += dx / far * step; exact.y += dy / far * step;
    move(exact.x, exact.y);
  }
  /** Runs only while there is something to do; the mouse is not read otherwise. */
  function run() {
    clearTimeout(timer); timer = null;
    if (!following && !food) return;
    timer = setTimeout(() => { tick(); run(); }, moving || food ? 16 : 100);
  }
  return {
    follow, carry, drop,
    get following() { return !!following; },
    get carrying() { return !!food && !food.at; },
    get moving() { return moving; },
    stop() { if (following) follow(false); removeFood(); halt(); run(); },
  };
}

module.exports = { createPlay };
