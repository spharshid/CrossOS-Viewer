"""Generates the extension icons (two overlapping app windows). Run: python3 scripts/make-icons.py"""
from PIL import Image, ImageDraw
import os
OUT = os.path.join(os.path.dirname(__file__), '..', 'public', 'icons')
def icon(size):
    s = 4  # supersample
    W = size * s
    im = Image.new('RGBA', (W, W), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    r = int(W * 0.22)
    d.rounded_rectangle([0, 0, W - 1, W - 1], r, fill=(17, 24, 39, 255))
    # back window (light)
    d.rounded_rectangle([W*0.14, W*0.18, W*0.66, W*0.62], int(W*0.07), fill=(229, 231, 235, 255))
    d.rectangle([W*0.14, W*0.18 + W*0.07, W*0.66, W*0.27], fill=(156, 163, 175, 255))
    # front window (blue)
    d.rounded_rectangle([W*0.34, W*0.38, W*0.86, W*0.82], int(W*0.07), fill=(37, 99, 235, 255))
    d.rectangle([W*0.34, W*0.38 + W*0.07, W*0.86, W*0.47], fill=(29, 78, 216, 255))
    return im.resize((size, size), Image.LANCZOS)
for n in (16, 32, 48, 128):
    icon(n).save(os.path.join(OUT, f'icon{n}.png'))
print('icons written')
