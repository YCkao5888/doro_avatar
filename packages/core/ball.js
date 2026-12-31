// How a thrown ball flies, bounces and rolls, for pets on a web page. Lengths in px, y down.
// apps/desktop-pet/lib.js has the same for its main process, which cannot load this file; a test keeps them alike.

const BALL = { gravity: 1900, fastest: 2400, wall: 0.72, floor: 0.6, roll: 1.1 };

/** How fast the pointer was going when it let go: [{ x, y, t (ms) }], the last tenth of a second counts. */
export function throwSpeed(track) {
  const last = track.at(-1), first = track.find(p => last.t - p.t <= 110), dt = last ? (last.t - first.t) / 1000 : 0;
  if (!(dt > 0.01)) return { vx: 0, vy: 0 };
  const vx = (last.x - first.x) / dt, vy = (last.y - first.y) / dt, k = Math.min(1, BALL.fastest / (Math.hypot(vx, vy) || 1));
  return { vx: vx * k, vy: vy * k };
}

/** Moves a ball { x, y, vx, vy, r, turn } on for dt seconds inside an area { x, y, width, height }; true while it still moves. */
export function rollBall(b, dt, area) {
  const lo = { x: area.x + b.r, y: area.y + b.r }, hi = { x: area.x + area.width - b.r, y: area.y + area.height - b.r };
  for (let left = dt; left > 1e-6; left -= 0.008) {
    const h = Math.min(left, 0.008), x = b.x;
    b.vy += BALL.gravity * h; b.x += b.vx * h; b.y += b.vy * h;
    if (b.x < lo.x) { b.x = lo.x; b.vx = Math.abs(b.vx) * BALL.wall; } else if (b.x > hi.x) { b.x = hi.x; b.vx = -Math.abs(b.vx) * BALL.wall; }
    if (b.y < lo.y) { b.y = lo.y; b.vy = Math.abs(b.vy) * BALL.wall; }
    if (b.y >= hi.y) {
      b.y = hi.y; b.vy = b.vy > 90 ? -b.vy * BALL.floor : 0;
      b.vx *= Math.exp(-BALL.roll * h);
      if (!b.vy && Math.abs(b.vx) < 22) b.vx = 0;
    }
    b.turn += (b.x - x) / b.r * 180 / Math.PI;
  }
  return b.y < hi.y || !!b.vx || !!b.vy;
}
