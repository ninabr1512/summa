"""Render app icons from the pup grid, pixel-perfect. Run: python3 tools/icons.py BG_HEX OUT_DIR"""
import json, os, sys
from PIL import Image, ImageDraw
HERE = os.path.dirname(os.path.abspath(__file__))
C = {'K':'#16141a','X':'#34313b','W':'#f7f5f2','S':'#55505e','P':'#ecb7bd','E':'#0e0d11','N':'#2a2630',
     'T':'#ef7f8c','R':'#c94f60','C':'#3b2fb5','G':'#f2c94c','D':'#7cc6f2','L':'#c9c4d0'}
grid = json.load(open(os.path.join(HERE, 'pup.json')))['idle']

def icon(size, bg, fill=0.72):
    gw, gh = len(grid[0]), len(grid)
    px = int(size * fill / gw)
    im = Image.new('RGB', (size, size), bg); d = ImageDraw.Draw(im)
    ox = (size - gw * px) // 2; oy = (size - gh * px) // 2 + px // 2
    for y, r in enumerate(grid):
        for x, c in enumerate(r):
            if c != '.': d.rectangle([ox + x*px, oy + y*px, ox + x*px + px - 1, oy + y*px + px - 1], fill=C[c])
    return im

if __name__ == '__main__':
    bg = sys.argv[1]; out = sys.argv[2]; os.makedirs(out, exist_ok=True)
    icon(180, bg).save(os.path.join(out, 'apple-touch-icon.png'))
    icon(192, bg).save(os.path.join(out, 'icon-192.png'))
    icon(512, bg).save(os.path.join(out, 'icon-512.png'))
    icon(512, bg, fill=0.56).save(os.path.join(out, 'icon-maskable-512.png'))   # safe zone for Android masks
