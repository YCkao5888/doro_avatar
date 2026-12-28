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
const PUBLIC = ['packages/', 'character/', 'apps/desktop-pet/pet.html', 'apps/desktop-pet/pet.js'];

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

// The drawing leaves empty space at the window's sides, so the window may hang
// over a side edge by this share of its width while the pet stays in view.
const OVERHANG = 0.08;

/** Nearest position that keeps the pet visible on the display closest to it. */
function clampToDisplays(x, y, w, h, workAreas) {
  const cx = x + w / 2, cy = y + h / 2;
  const dist = a => Math.hypot(Math.max(a.x - cx, 0, cx - a.x - a.width), Math.max(a.y - cy, 0, cy - a.y - a.height));
  const a = workAreas.reduce((best, r) => (dist(r) < dist(best) ? r : best));
  const o = w * OVERHANG;
  const lim = (v, lo, hi) => Math.round(Math.max(lo, Math.min(Math.max(lo, hi), v)));
  return [lim(x, a.x - o, a.x + a.width - w + o), lim(y, a.y, a.y + a.height - h)];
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

const DEFAULTS = { mode: '2d', size: 1, walk: true, passThrough: false, x: null, y: null, snapshot: null };

function cleanSettings(raw) {
  const s = isObj(raw) ? raw : {}, num = v => (Number.isFinite(v) ? Math.round(v) : null);
  return {
    mode: s.mode === '3d' ? '3d' : '2d',
    size: Number.isFinite(s.size) ? Math.max(0.5, Math.min(2.5, s.size)) : DEFAULTS.size,
    walk: s.walk !== false,
    passThrough: s.passThrough === true,
    x: num(s.x), y: num(s.y),
    snapshot: cleanSnapshot(s.snapshot),
  };
}

module.exports = { resolvePublic, pagePolicy, startServer, clampToDisplays, cleanSnapshot, cleanSettings, OVERHANG };
