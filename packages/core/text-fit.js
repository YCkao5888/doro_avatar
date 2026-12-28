// Fits item texts (signs, flags, badges) into their board: smaller letters, or two lines when
// that keeps them larger. Shared by 2D and 3D, so both follow the same rules.

const wordy = c => /[A-Za-z0-9]/.test(c);
const MAX_CHARS = 400; // every break point is tried, so a huge text from a damaged save would freeze the page

/**
 * @param {string} text  @param {number} w  @param {number} h  room  @param {number} size  wanted letter size
 * @param {(s: string) => number} measure  width at letter size 1
 * @returns {{ size: number, lines: string[] }}
 */
export function fitText(text, w, h, size, measure) {
  const all = [...text];
  if (all.length > MAX_CHARS) text = all.slice(0, MAX_CHARS - 1).join('') + '…';
  const fits = (s, n) => Math.min(size, h / (n * 1.15), w / (measure(s) || 1e-6));
  const one = fits(text, 1), chars = [...text];
  let best = { size: one, lines: [text] };
  if (one > size * 0.8) return best;
  for (let i = 1, score = one * 1.1; i < chars.length; i++) {
    const a = chars.slice(0, i).join(''), b = chars.slice(i).join(''), two = Math.min(fits(a.trimEnd(), 2), fits(b.trimStart(), 2));
    const s = two * (wordy(chars[i - 1]) && wordy(chars[i]) ? 0.6 : 1); // rather between words
    if (s > score) { score = s; best = { size: two, lines: [a, b] }; }
  }
  return best;
}

let ctx;
/** measure() for a CSS font family. */
export function textMeter(family, weight = 700) {
  ctx ||= document.createElement('canvas').getContext('2d');
  return s => { ctx.font = `${weight} 100px ${family}`; return ctx.measureText(s).width / 100; };
}
