# Run once by hand: the icons of the installed app, the drawing of public/icon.svg as PNG files.
# iOS and Android cut the corners themselves, so those files are full squares. Needs numpy and pillow.
#   python scripts/prepare-app-icons.py public/icons
import os, sys
import numpy as np
from PIL import Image

out = sys.argv[1]
os.makedirs(out, exist_ok=True)
S = 2048
y, x = (np.mgrid[0:S, 0:S] + 0.5) * 512 / S
rgb = lambda h: np.array([int(h[i:i + 2], 16) for i in (1, 3, 5)], float)
smooth = lambda d: np.clip(d * S / 512 + 0.5, 0, 1)[..., None]

img = np.ones((S, S, 3)) * rgb('#030407')
# The planet: a radial gradient in the box of the circle.
t = np.hypot((x - 86) / 340 - 0.72, (y - 86) / 340 - 0.38) / 0.75
stops, colours = [0, 0.22, 0.6, 1], np.array([rgb(c) for c in ('#ffe2b0', '#4a7fbf', '#0d1a33', '#03050a')])
ball = np.dstack([np.interp(t, stops, colours[:, k]) for k in range(3)])
r = np.hypot(x - 256, y - 256)
img += (ball - img) * smooth(170 - r)
# The lit edge.
img += (rgb('#ffd9a0') - img) * smooth(3 - np.abs(r - 170)) * smooth(x - 256) * 0.7

# The browser's own corners, for the systems that show the icon as it is.
q = np.hypot(np.maximum(np.abs(x - 256) - 144, 0), np.maximum(np.abs(y - 256) - 144, 0))
square = Image.fromarray(img.round().astype(np.uint8), 'RGB')
round_ = Image.fromarray(np.dstack([img, smooth(112 - q) * 255]).round().astype(np.uint8), 'RGBA')
for name, src, size in (('apple-touch-icon', square, 180), ('icon-192', round_, 192), ('icon-512', round_, 512), ('icon-maskable-512', square, 512)):
    src.resize((size, size), Image.LANCZOS).save(f'{out}/{name}.png', optimize=True)
