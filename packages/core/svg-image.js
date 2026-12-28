// SVG markup -> decoded <img>, cached by key. Used to turn shared SVG drawings
// (faces, effects, item text) into textures for the 3D renderer.

const cache = new Map();
const MAX = 96;

export function svgDocument(inner, [x, y, w, h], pxW = w, pxH = h) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x} ${y} ${w} ${h}" width="${pxW}" height="${pxH}">${inner}</svg>`;
}

export function svgToImage(svg, key = svg) {
  if (cache.has(key)) return cache.get(key);
  const img = new Image();
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  const p = img.decode().then(() => img);
  cache.set(key, p);
  p.catch(() => cache.delete(key));
  if (cache.size > MAX) cache.delete(cache.keys().next().value);
  return p;
}
