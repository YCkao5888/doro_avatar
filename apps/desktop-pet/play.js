// Playing on the desktop: following the mouse, food that is put down somewhere, and a ball to fetch.
// Moves the pet's window; the page only hears which way it walks (go, arrive), what it eats and
// what it carries (take, give, let-go).

const { goalBeside, besideGap, bodyRect, throwSpeed, rollBall } = require('./lib.js');

const FOLLOW_MS = 10 * 60000, FOOD_MS = 30000, BALL_MS = 15000;
const NEAR = 110; // following: how far the mouse may move away before the pet gets up, px

/**
 * @param {{pet: () => {x:number, y:number, size:number, body:object}, move: (x:number, y:number) => void,
 *   areas: () => Electron.Rectangle[], cursor: () => {x:number, y:number}, send: (cmd:object) => void,
 *   held: () => boolean, onChange: () => void, onIdle: () => void,
 *   openThing: (id:string, at:{x:number, y:number}) => {radius: number, move: (p:object) => void, drop: () => void, catchable: () => void, turn: (deg:number) => void, show: (on:boolean) => void, close: () => void}}} o
 *   move: puts the stage there; held: true while the pet must stay where it is (dragged, card open);
 *   onIdle: the pet has stopped, whatever the reason; openThing: shows food or a toy in a small window;
 *   drop: from now on clicks go through it, catchable: it takes them again
 */
function createPlay({ pet, move, areas, cursor, send, held, onChange, onIdle, openThing }) {
  // ball.phase: 'hand' on the mouse, 'fly' thrown, 'mouth' being brought back, 'rest' at the pet's feet, to be thrown again
  let following = 0, food = null, ball = null, timer = null, last = 0, moving = false, dir = 0, told = 0, exact = null;

  function halt() {
    if (!moving) return;
    moving = false; exact = null; send({ type: 'arrive' }); onIdle();
  }
  function removeFood() {
    food?.window.close(); food = null;
    if (ball?.phase === 'mouth') send({ type: 'let-go' });
    ball?.window.close(); ball = null;
  }
  function follow(on) {
    following = on ? Date.now() + FOLLOW_MS : 0;
    if (on) removeFood();
    halt(); send({ type: 'follow', on: !!on }); onChange(); run();
  }
  /** The food hangs on the mouse until it is put down. */
  function carry(id) {
    if (following) follow(false);
    removeFood(); halt();
    food = { id, until: Date.now() + FOOD_MS, at: null, window: openThing(id, cursor()) };
    run();
  }
  /** Put down where the mouse is; ok = false: thrown away. */
  function drop(ok = true) {
    if (!food || food.at) return;
    if (!ok) return removeFood();
    food.at = cursor(); food.until = Date.now() + FOOD_MS; food.window.move(food.at); food.window.drop();
    send({ type: 'spot', id: food.id });
  }
  function throwable(id) {
    if (following) follow(false);
    removeFood(); halt();
    ball = { id, phase: 'hand', until: Date.now() + FOOD_MS, track: [], window: openThing(id, cursor()) };
    run();
  }
  /** What the mouse does with the ball: 'down', 'up', or 'away' to put it away. */
  function handle(what) {
    if (!ball) return;
    if (what === 'away') { if (ball.phase === 'hand' || ball.phase === 'rest') removeFood(); return; }
    if (what === 'down' && ball.phase === 'rest') { Object.assign(ball, { phase: 'hand', until: Date.now() + FOOD_MS, track: [] }); run(); }
    if (what !== 'up' || ball.phase !== 'hand') return;
    const at = cursor(), now = Date.now();
    ball.track.push({ ...at, t: now });
    const near = a => Math.hypot(Math.max(a.x - at.x, 0, at.x - a.x - a.width), Math.max(a.y - at.y, 0, at.y - a.y - a.height));
    // it stays on the display it was thrown on
    Object.assign(ball, { phase: 'fly', until: now + FOOD_MS, thrown: now, r: ball.window.radius, turn: 0, ...at, ...throwSpeed(ball.track), area: areas().reduce((a, b) => (near(b) < near(a) ? b : a)) });
    ball.window.drop(); send({ type: 'thrown' });
  }
  function moveBall(now, dt) {
    if (ball.phase === 'hand') {
      const at = cursor(); ball.window.move(at);
      ball.track.push({ ...at, t: now }); if (ball.track.length > 40) ball.track.shift();
    } else if (ball.phase === 'fly' && rollBall(ball, dt, ball.area)) { ball.window.move(ball); ball.window.turn(ball.turn); }
  }
  function bringBack() {
    halt(); send({ type: 'give' });
    const r = bodyRect(pet()), left = cursor().x < r.x + r.width / 2, x = left ? r.x - ball.r - 4 : r.x + r.width + ball.r + 4;
    Object.assign(ball, { phase: 'rest', until: Date.now() + BALL_MS });
    ball.window.move({ x, y: r.y + r.height - ball.r }); ball.window.turn(0); ball.window.catchable(); ball.window.show(true);
  }
  function ballGoal(now) {
    const p = pet();
    if (ball.phase === 'fly') {
      if (now - ball.thrown < 350) return null;
      if (besideGap(bodyRect(p), ball) <= ball.r + 6) { ball.phase = 'mouth'; ball.until = now + FOOD_MS; ball.window.show(false); send({ type: 'take', id: ball.id }); return null; }
      return goalBeside(p, { x: ball.x, y: ball.area.y + ball.area.height }, 2, [ball.area]); // it waits below, not in the air
    }
    if (ball.phase !== 'mouth') return null;
    if (besideGap(bodyRect(p), cursor()) <= 46) { bringBack(); return null; }
    return goalBeside(p, cursor(), 40, areas());
  }

  function give() { const { id } = food; removeFood(); halt(); send({ type: 'eat', id }); }

  /** Where the stage should go now, or null to stay. */
  function goal(now) {
    const p = pet();
    if (ball) return ballGoal(now);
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
    if (ball && now > ball.until) { removeFood(); halt(); }
    if (ball) moveBall(now, dt);
    if (food && !food.at) food.window.move(cursor());
    if (held()) return halt();
    const to = goal(now);
    if (!to) return halt();
    const p = pet();
    exact ??= { x: p.x, y: p.y };
    const dx = to.x - exact.x, dy = to.y - exact.y, far = Math.hypot(dx, dy);
    if (far < 3) { if (food?.at) give(); else if (ball?.phase === 'mouth') bringBack(); return halt(); }
    const step = Math.min(far, Math.max(130, Math.min(460, far * 1.2)) * (ball?.phase === 'fly' ? 1.5 : 1) * dt);
    if (!moving) moving = true;
    const d = Math.abs(dx) > 4 ? Math.sign(dx) : dir;
    if (d !== dir || now - told > 400) { dir = d; told = now; send({ type: 'go', dir }); }
    exact.x += dx / far * step; exact.y += dy / far * step;
    move(exact.x, exact.y);
  }
  /** Runs only while there is something to do; the mouse is not read otherwise. */
  function run() {
    clearTimeout(timer); timer = null;
    if (!following && !food && !ball) return;
    timer = setTimeout(() => { tick(); run(); }, moving || food || (ball && ball.phase !== 'rest') ? 16 : 100);
  }
  return {
    follow, carry, drop, throwable, handle,
    get ball() { return ball?.phase ?? null; },
    get following() { return !!following; },
    get carrying() { return !!food && !food.at; },
    get moving() { return moving; },
    stop() { if (following) follow(false); removeFood(); halt(); run(); },
  };
}

module.exports = { createPlay };
