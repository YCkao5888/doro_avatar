// Pure helpers for the desktop pet (no Electron), so they can be unit tested
// with `npm test`.

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.glb': 'model/gltf-binary',
};
// Only what the pet page needs. In development the root is the whole repo.
const PUBLIC = ['packages/', 'character/', 'features/', ...['pet.html', 'pet.js', 'panel.html', 'panel.js', 'panel.css', 'card.html', 'card.js', 'card.css', 'food.html', 'food.js'].map(f => `apps/desktop-pet/${f}`)];

/** URL path -> absolute file inside root, or null when it is not public. */
function resolvePublic(root, urlPath) {
  let rel;
  try { rel = decodeURIComponent(urlPath); } catch { return null; }
  if (/[\0\\:]/.test(rel)) return null; // no NUL, backslash, drive letter or NTFS stream
  rel = path.posix.normalize(rel.replace(/^\/+/, ''));
  if (!PUBLIC.some(p => (p.endsWith('/') ? rel.startsWith(p) : rel === p))) return null;
  const file = path.resolve(root, rel);
  const inside = path.relative(root, file);
  return inside && !inside.startsWith('..') && !path.isAbsolute(inside) ? file : null;
}

/** Content-Security-Policy for pet.html; inline scripts (the import map) are allowed by hash. */
function pagePolicy(html) {
  const hashes = [...html.replace(/\r\n?/g, '\n').matchAll(/<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/g)]
    .map(m => `'sha256-${crypto.createHash('sha256').update(m[1]).digest('base64')}'`);
  return `default-src 'none'; script-src 'self' ${hashes.join(' ')}; style-src 'self' 'unsafe-inline'; ` +
    `img-src 'self' data: blob:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`;
}

/** Static server on 127.0.0.1 with a random port. Resolves to the port. */
function startServer(root) {
  return new Promise((resolve, reject) => {
    let host;
    const srv = http.createServer((req, res) => {
      const end = code => { res.writeHead(code); res.end(); };
      if (req.headers.host !== host) return end(403); // DNS rebinding
      if (req.method !== 'GET') return end(405);
      const file = resolvePublic(root, req.url.split(/[?#]/)[0]);
      if (!file) return end(403);
      fs.readFile(file, (err, data) => {
        if (err) return end(404);
        const ext = path.extname(file).toLowerCase();
        const headers = { 'Content-Type': MIME[ext] || 'application/octet-stream', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-cache' };
        if (ext === '.html') headers['Content-Security-Policy'] = pagePolicy(data.toString('utf8'));
        res.writeHead(200, headers);
        res.end(data);
      });
    });
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => { host = `127.0.0.1:${srv.address().port}`; resolve(srv.address().port); });
  });
}

// Layout at 100%. The character stands in the stage; the margins around it are only
// used by leaning poses, high jumps and hats (measured over every action and item).
// Positions (x, y) always mean the stage's top left corner, not the window's.
const STAGE = { width: 220, height: 250 }, MARGIN = { side: 60, top: 72 };
const DEFAULT_BODY = { left: 0.07, right: 0.93, top: 0.29, bottom: 0.96 }; // share of the stage, until the page has measured it

// The speech bubble's text does not shrink with the pet, so a small pet needs relatively more room around it (test/bubble.js).
// Below the feet there is room too, for when the pet stands at the top of the screen.
const BUBBLE = { width: 420, top: 240, below: 240 };

/** Window rectangle for a stage position. The stage stands in the middle, BUBBLE.below above the window's bottom. */
function windowRect(x, y, size) {
  const width = Math.round(STAGE.width * size);
  const side = Math.max(Math.round(MARGIN.side * size), Math.ceil((BUBBLE.width - width) / 2)), top = Math.max(Math.round(MARGIN.top * size), BUBBLE.top);
  return {
    x: Math.round(x) - side, y: Math.round(y) - top,
    width: width + 2 * side, height: Math.round(STAGE.height * size) + top + BUBBLE.below,
  };
}

function cleanBody(b) {
  const ok = isObj(b) && ['left', 'right', 'top', 'bottom'].every(k => Number.isFinite(b[k]) && b[k] >= 0 && b[k] <= 1);
  return ok && b.right - b.left > 0.1 && b.bottom - b.top > 0.1 ? { left: b.left, right: b.right, top: b.top, bottom: b.bottom } : DEFAULT_BODY;
}

/** Nearest stage position that keeps the character's body on the display closest to it. */
function clampToDisplays(x, y, size, body, workAreas) {
  const W = STAGE.width * size, H = STAGE.height * size;
  const left = body.left * W, top = body.top * H, w = body.right * W - left, h = body.bottom * H - top;
  const cx = x + left + w / 2, cy = y + top + h / 2;
  const dist = a => Math.hypot(Math.max(a.x - cx, 0, cx - a.x - a.width), Math.max(a.y - cy, 0, cy - a.y - a.height));
  const a = workAreas.reduce((best, r) => (dist(r) < dist(best) ? r : best));
  const lim = (v, lo, hi) => Math.round(Math.max(lo, Math.min(Math.max(lo, hi), v)));
  return [lim(x, a.x - left, a.x + a.width - w - left), lim(y, a.y - top, a.y + a.height - h - top)];
}

/**
 * One step to the side. On a vehicle `reach` { left, right } (share of the stage) is wider than the body: its front stops at the edge,
 * but a tail that is still outside after turning round is not pushed back in. -> { x, y, edge }
 */
function walkStep(x, y, dx, size, body, reach, workAreas) {
  const ok = isObj(reach) && [reach.left, reach.right].every(v => Number.isFinite(v) && v > -2 && v < 3) && reach.right > reach.left;
  const to = x + dx, [cx, cy] = clampToDisplays(to, y, size, ok ? { ...body, left: reach.left, right: reach.right } : body, workAreas);
  const nx = !ok ? cx : Math.round(dx > 0 ? Math.max(x, Math.min(to, cx)) : Math.min(x, Math.max(to, cx)));
  return { x: nx, y: cy, edge: nx !== Math.round(to) };
}

/** The character's body on the screen, for a pet { x, y, size, body }. */
function bodyRect({ x, y, size, body }) {
  const W = STAGE.width * size, H = STAGE.height * size;
  return { x: x + body.left * W, y: y + body.top * H, width: (body.right - body.left) * W, height: (body.bottom - body.top) * H };
}
/** Distance from a point to a rectangle, 0 inside it. */
const besideGap = (r, p) => Math.hypot(Math.max(r.x - p.x, 0, p.x - r.x - r.width), Math.max(r.y - p.y, 0, p.y - r.y - r.height));

/**
 * Stage position with the body next to a point, `gap` px away: on the side where the pet already is,
 * on the other one when the edge of the display leaves no room there.
 */
function goalBeside(pet, point, gap, workAreas) {
  const { x, y, size, body } = pet, r = bodyRect(pet), side = r.x + r.width / 2 >= point.x ? 1 : -1;
  // the display the point is on, so that the pet follows to another one
  const inside = workAreas.filter(a => point.x >= a.x && point.x < a.x + a.width && point.y >= a.y - 100 && point.y < a.y + a.height + 100);
  const spot = s => {
    const [gx, gy] = clampToDisplays(x + (s > 0 ? point.x + gap : point.x - gap - r.width) - r.x, y + point.y - r.height / 2 - r.y, size, body, inside.length ? inside : workAreas);
    return { x: gx, y: gy, gap: besideGap(bodyRect({ x: gx, y: gy, size, body }), point) };
  };
  const a = spot(side);
  if (a.gap >= gap - 1.5) return a;
  const b = spot(-side);
  return b.gap > a.gap ? b : a;
}

const BALL = { gravity: 1900, fastest: 2400, wall: 0.72, floor: 0.6, roll: 1.1 };
/** How fast the mouse was going when it let go: [{ x, y, t (ms) }], the last tenth of a second counts. */
function throwSpeed(track) {
  const last = track.at(-1), first = track.find(p => last.t - p.t <= 110), dt = last ? (last.t - first.t) / 1000 : 0;
  if (!(dt > 0.01)) return { vx: 0, vy: 0 };
  const vx = (last.x - first.x) / dt, vy = (last.y - first.y) / dt, k = Math.min(1, BALL.fastest / (Math.hypot(vx, vy) || 1));
  return { vx: vx * k, vy: vy * k };
}
/** Moves a ball { x, y, vx, vy, r, turn } on for dt seconds inside a display; true while it still moves. */
function rollBall(b, dt, area) {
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

const isObj = o => !!o && typeof o === 'object' && !Array.isArray(o);

/** Keep only well-formed snapshot fields, so a broken file cannot break the pet on every launch. */
function cleanSnapshot(s) {
  if (!isObj(s) || !['body', 'palette', 'features', 'equipment', 'expression'].some(k => k in s)) return null;
  const keep = (o, ok) => Object.fromEntries(Object.entries(isObj(o) ? o : {}).filter(([, v]) => ok(v)));
  const out = {
    body: keep(s.body, v => Number.isFinite(v) && v >= 0 && v <= 5),
    palette: keep(s.palette, v => typeof v === 'string' && /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(v)),
    features: keep(s.features, v => typeof v === 'boolean'),
  };
  for (const k of ['character', 'version', 'expression']) if (typeof s[k] === 'string') out[k] = s[k];
  if (isObj(s.equipment)) out.equipment = keep(s.equipment, v => v === null || typeof v === 'string');
  if (isObj(s.itemParams)) out.itemParams = keep(s.itemParams, isObj);
  return out;
}

function cleanSettings(raw) {
  const s = isObj(raw) ? raw : {}, num = v => (Number.isFinite(v) ? Math.round(v) : null);
  return {
    mode: s.mode === '3d' ? '3d' : '2d',
    size: Number.isFinite(s.size) ? Math.max(0.5, Math.min(2.5, s.size)) : 1,
    walk: s.walk !== false,
    hobbies: s.hobbies !== false,
    gaze: s.gaze !== false,
    passThrough: s.passThrough === true,
    x: num(s.x), y: num(s.y),
    body: cleanBody(s.body),
    snapshot: cleanSnapshot(s.snapshot),
  };
}

/**
 * Reads app.getLoginItemSettings(). On Windows its openAtLogin only looks at an entry named
 * after the AppUserModelID; ours has its own name, which is listed in launchItems
 * (enabled is false when the user switched it off in Task Manager).
 */
function isLoginItemOn(info, winName) {
  if (!winName) return !!info.openAtLogin;
  return (info.launchItems || []).some(i => i.name === winName && i.scope === 'user' && i.enabled);
}

const OLD_AGE = 10 * 60 * 1000;

/**
 * The portable .exe unpacks into <temp>\ns*.tmp\app and removes that folder when the pet closes, but not
 * when everything is killed. Deletes such leftovers; whatever is in doubt stays. Never throws.
 * @param {{tmp:string, exec:string, now?:number, fs?:object}} o  exec: our own running .exe;
 *   fs: promise API (in Electron pass original-fs, the patched one treats app.asar as a folder)
 * @returns {Promise<string[]>} names of the deleted folders
 */
async function cleanOldUnpacks({ tmp, exec, now = Date.now(), fs: f = fs.promises }) {
  const gone = [], name = path.basename(exec);
  try {
    const own = (await f.realpath(path.dirname(path.dirname(exec)))).toLowerCase(), root = await f.realpath(tmp);
    for (const entry of await f.readdir(root)) {
      if (!/^ns.*\.tmp$/i.test(entry)) continue;
      try {
        const dir = path.join(root, entry), app = path.join(dir, 'app'), exe = path.join(app, name), res = path.join(app, 'resources');
        if ((await f.realpath(dir)).toLowerCase() === own) continue;
        const stats = []; // lstat: links and junctions are not directories
        for (const p of [dir, app, res, exe]) stats.push(await f.lstat(p));
        if (!stats.slice(0, 3).every(s => s.isDirectory()) || !stats[3].isFile()) continue;
        if (stats.some(s => now - Math.max(s.mtimeMs, s.ctimeMs, s.birthtimeMs) < OLD_AGE)) continue;
        await (await f.open(exe, 'r+')).close(); // refused while it runs
        // refused while any file inside is open; the new name still matches, so an interrupted run is finished later
        const to = path.join(root, /\.old\.tmp$/i.test(entry) ? entry.replace(/\.old\.tmp$/i, '.tmp') : entry.replace(/\.tmp$/i, '.old.tmp'));
        await f.rename(dir, to);
        const rm = p => f.rm(p, { recursive: true, force: true, maxRetries: 2, retryDelay: 200 });
        const inside = async (p, keep) => { for (const e of await f.readdir(p)) if (!keep.includes(e.toLowerCase())) await rm(path.join(p, e)); };
        // what identifies the folder goes last
        await inside(path.join(to, 'app', 'resources'), []);
        await inside(path.join(to, 'app'), ['resources', name.toLowerCase()]);
        await inside(to, ['app']);
        await rm(to);
        gone.push(entry);
      } catch { /* not ours, in use or not allowed: leave it */ }
    }
  } catch { /* no access to the temp folder */ }
  return gone;
}

module.exports = { walkStep, cleanOldUnpacks, isLoginItemOn, resolvePublic, pagePolicy, startServer, clampToDisplays, cleanSnapshot, cleanSettings, cleanBody, windowRect, bodyRect, besideGap, goalBeside, throwSpeed, rollBall, STAGE, MARGIN, BUBBLE };
