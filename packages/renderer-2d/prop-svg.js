// 2D drawing of what an action brings along (parts of character/packs/props.*.json), see core/scene.js.
import { applyTemplate } from '../core/character.js';
import { fitted } from '../core/scene.js';

const f = n => +n.toFixed(2);

/** A line written by hand, from x0 to x1. */
export const scribble = (x0, x1, y) => {
  const n = 7, w = (x1 - x0) / n;
  return `M ${x0},${y} ` + Array.from({ length: n }, (_, i) => `Q ${f(x0 + (i + 0.5) * w)},${y + (i % 2 ? 4 : -4)} ${f(x0 + (i + 1) * w)},${y}`).join(' ');
};

/** SVG of the parts in one layer: 'back' (behind the body), 'front', 'top' (in front of the hands). `outline`: color or null. */
export function propSVG(def, layer, vars, outline, rise = 0, grip = 0) {
  const color = c => applyTemplate(c || '#cccccc', vars);
  /** `flat`: lying on a desk and seen from above, further away = narrower. */
  const lay = (x, y, k) => [x * (1 + 0.004 * y), y * k];
  const laid = (d, k) => (k ? d.replace(/(-?[\d.]+),(-?[\d.]+)/g, (m, x, y) => lay(+x, +y, k).map(f).join()) : d);
  const draw = (q, flat) => {
    if (q.only === '3d') return '';
    const p = fitted(q, rise, grip);
    const line = outline && p.outline !== 0, ink = w => (line ? `stroke="${outline}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"` : '');
    const d = p.path && laid(p.path, flat);
    switch (p.type) {
      case 'line': return `${line ? `<path d="${d}" fill="none" ${ink(p.width + 4.6)}/>` : ''}<path d="${d}" fill="none" stroke="${color(p.color)}" stroke-width="${p.width}" stroke-linejoin="round" stroke-linecap="round"/>`;
      case 'shape': return `<path d="${d}" fill="${color(p.color)}" ${ink(2.6)}/>`;
      case 'group': return `<g ${p.on ? `data-on="${p.on}"` : `transform="translate(${p.at})"`}>${p.parts.map(c => draw(c, p.rot ? def.flat : 0)).join('')}</g>`;
      case 'keys': {
        const [w, h] = p.size, x0 = p.at[0] - (p.cols * (w + p.gap) - p.gap) / 2, y0 = p.at[1] - (p.rows * (h + p.gap) - p.gap) / 2;
        if (flat) return `<path d="${Array.from({ length: p.cols * p.rows }, (_, i) => { const x = x0 + i % p.cols * (w + p.gap), y = y0 + Math.floor(i / p.cols) * (h + p.gap); return `M ${[[x, y], [x + w, y], [x + w, y + h], [x, y + h]].map(c => lay(...c, flat).map(f)).join(' L ')} Z`; }).join(' ')}" fill="${color(p.color)}"/>`;
        return Array.from({ length: p.cols * p.rows }, (_, i) => `<rect x="${f(x0 + i % p.cols * (w + p.gap))}" y="${f(y0 + Math.floor(i / p.cols) * (h + p.gap))}" width="${w}" height="${h}" rx="1.2" fill="${color(p.color)}"/>`).join('');
      }
      case 'ink': return p.lines.map(l => `<path data-ink d="${laid(scribble(...l), flat)}" pathLength="1" stroke-dasharray="0 2" fill="none" stroke="${color(p.color)}" stroke-width="1.8" stroke-linecap="butt"/>`).join('');
      case 'wheel': {
        const [x, y] = p.at, t = p.fat ? 8 : 5.5, r = p.r - t / 2, spokes = [0, 1, 2, 3].map(i => { const a = i * Math.PI / 4, c = f(Math.cos(a) * r), s = f(Math.sin(a) * r); return `M ${-c},${-s} L ${c},${s}`; }).join(' ');
        return `<g transform="translate(${x},${y})"><g data-turn="roll"><path d="${spokes}" stroke="${color(p.color)}" stroke-width="1.8"/></g>${line ? `<circle r="${r}" fill="none" stroke="${outline}" stroke-width="${t + 4.6}"/>` : ''}` +
          `<circle r="${r}" fill="none" stroke="${color(p.tire)}" stroke-width="${t}"/><circle r="${f(r - t / 2 - 1)}" fill="none" stroke="${color(p.color)}" stroke-width="2"/><circle r="4" fill="${color(p.color)}" ${ink(2)}/></g>`;
      }
      case 'crank': {
        const { at: [x, y], r } = p.at ? p : def.crank;
        const pedal = k => `<g transform="translate(${k * r},0)"><g data-turn="level"><rect x="-7" y="-1.8" width="14" height="4.6" rx="2" fill="#3A3F47" ${ink(1.6)}/></g></g>`;
        return `<g transform="translate(${x},${y})"><g data-turn="pedal"><circle r="6.5" fill="${color(p.color)}" ${ink(2)}/><path d="M ${-r},0 H ${r}" stroke="#D9DEE3" stroke-width="3.4" stroke-linecap="round"/>${pedal(1)}${pedal(-1)}</g></g>`;
      }
      default: return '';
    }
  };
  return def.parts.filter(p => (p.layer || 'back') === layer).map(p => draw(p)).join('');
}
