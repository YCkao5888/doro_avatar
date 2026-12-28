// Small color helpers shared by both renderers (hex in, hex out).

function parse(hex) {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.replace(/./g, c => c + c) : h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
const toHex = rgb => '#' + rgb.map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');

/** amt > 0 lightens towards white, amt < 0 darkens towards black (-1..1). */
export function shade(hex, amt) {
  const c = parse(hex);
  return toHex(c.map(v => (amt >= 0 ? v + (255 - v) * amt : v * (1 + amt))));
}

/** True for skins with more blue than red. */
export function isCool(hex) { const [r, , b] = parse(hex); return b > r; }

export function mix(a, b, t) {
  const A = parse(a), B = parse(b);
  return toHex(A.map((v, i) => v + (B[i] - v) * t));
}
