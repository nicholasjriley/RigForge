# Lay the per-base renders in sheets/*.png out as labelled grids: sheets/_sheet_<n>.png (cols x rows each).
#   python stitch.py [cols] [rows]
import sys, os, glob
from PIL import Image, ImageDraw, ImageFont

here = os.path.dirname(os.path.abspath(__file__))
src = os.path.join(here, '..', '..', 'data', 'base-sheets')
cols = int(sys.argv[1]) if len(sys.argv) > 1 else 6
rows = int(sys.argv[2]) if len(sys.argv) > 2 else 4
files = sorted(f for f in glob.glob(os.path.join(src, '*.png')) if not os.path.basename(f).startswith('_'))
for old in glob.glob(os.path.join(src, '_sheet_*.png')):
    os.remove(old)
cell, label = 240, 26
try:
    font = ImageFont.truetype('arial.ttf', 18)
except OSError:
    font = ImageFont.load_default()
per = cols * rows
for n in range(0, len(files), per):
    chunk = files[n:n + per]
    sheet = Image.new('RGB', (cols * cell, rows * (cell + label)), (30, 33, 40))
    d = ImageDraw.Draw(sheet)
    for i, f in enumerate(chunk):
        x, y = (i % cols) * cell, (i // cols) * (cell + label)
        im = Image.open(f).convert('RGB').resize((cell, cell))
        sheet.paste(im, (x, y + label))
        d.text((x + 6, y + 4), os.path.basename(f)[:-4], fill=(235, 235, 235), font=font)
    out = os.path.join(src, f'_sheet_{n // per + 1}.png')
    sheet.save(out)
    print(out, len(chunk))
