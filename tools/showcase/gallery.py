# Lays docs/showcase/<name>.png (from render.mjs) out as docs/showcase/gallery.png: a labelled grid in the order of
# tools/showcase/shots.json, for the README.   python tools/showcase/gallery.py [cols]
import sys, os, json
from PIL import Image, ImageDraw, ImageFont

here = os.path.dirname(os.path.abspath(__file__))
src = os.path.join(here, '..', '..', 'docs', 'showcase')
shots = json.load(open(os.path.join(here, 'shots.json'), encoding='utf-8'))
cols = int(sys.argv[1]) if len(sys.argv) > 1 else 4
cell, label = 320, 30
try:
    font = ImageFont.truetype('arialbd.ttf', 17)
    small = ImageFont.truetype('arial.ttf', 14)
except OSError:
    font = small = ImageFont.load_default()
items = [s for s in shots if os.path.exists(os.path.join(src, s['name'] + '.png'))]
rows = (len(items) + cols - 1) // cols
sheet = Image.new('RGB', (cols * cell, rows * (cell + label)), (30, 33, 40))
d = ImageDraw.Draw(sheet)
for i, s in enumerate(items):
    x, y = (i % cols) * cell, (i // cols) * (cell + label)
    im = Image.open(os.path.join(src, s['name'] + '.png')).convert('RGB')
    w, h = im.size
    side = min(w, h)
    im = im.crop(((w - side) // 2, (h - side) // 2, (w + side) // 2, (h + side) // 2)).resize((cell, cell), Image.LANCZOS)
    sheet.paste(im, (x, y + label))
    d.text((x + 8, y + 6), s.get('title', s['name']), fill=(240, 240, 240), font=font)
    if s.get('tag'):
        tw = d.textlength(s['tag'], font=small)
        d.text((x + cell - tw - 8, y + 8), s['tag'], fill=(150, 170, 200), font=small)
out = os.path.join(src, 'gallery.png')
# a 256-colour palette keeps the npm tarball small (tools/pack-test.mjs caps it at 8 MB)
sheet.quantize(256, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.FLOYDSTEINBERG).save(out, optimize=True)
for s in items:  # the single pictures in docs/SHOWCASE.md: 420 px, same palette treatment
    f = os.path.join(src, s['name'] + '.png')
    im = Image.open(f).convert('RGB')
    if im.width > 420: im = im.resize((420, round(im.height * 420 / im.width)), Image.LANCZOS)
    im.quantize(256, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.FLOYDSTEINBERG).save(f, optimize=True)
print(out, len(items), 'tiles', sheet.size)
