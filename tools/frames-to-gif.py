"""Frames of apps/desktop-pet/scripts/make-readme-media.js -> docs/media/*.gif. Needs Pillow."""
import sys
from pathlib import Path
from PIL import Image

STEP = 80  # ms, as in make-readme-media.js
out = Path(__file__).resolve().parent.parent / 'docs' / 'media'
out.mkdir(exist_ok=True)
for name in ('hero', 'card'):
    frames = [Image.open(f).convert('RGB') for f in sorted((Path(sys.argv[1]) / name).glob('*.png'))]
    # one palette for the whole film, so that colours do not flicker
    some = frames[:: max(1, len(frames) // 12)]
    sheet = Image.new('RGB', (some[0].width, some[0].height * len(some)))
    for i, f in enumerate(some):
        sheet.paste(f, (0, i * f.height))
    # most colours for the soft shading, some for small bright spots such as the light bulb
    soft, bright = sheet.quantize(176, method=Image.Quantize.MEDIANCUT), sheet.quantize(80, method=Image.Quantize.MAXCOVERAGE)
    palette = Image.new('P', (1, 1))
    palette.putpalette(soft.getpalette()[:176 * 3] + bright.getpalette()[:80 * 3])
    small = [f.quantize(palette=palette, dither=Image.Dither.NONE) for f in frames]
    times = [STEP] * len(small)
    times[-1] = 1200  # a rest before it starts again
    small[0].save(out / f'{name}.gif', save_all=True, append_images=small[1:], duration=times, loop=0, optimize=True)
    print(name, len(frames), round((out / f'{name}.gif').stat().st_size / 1e6, 2), 'MB')
