#!/usr/bin/env python3
"""tiny pre-blurred copies of each game's hero art (<appid>/hero_s.jpg) so the UI never runs a live CSS blur"""
import os, sys, glob
from PIL import Image, ImageFilter
OUT = sys.argv[1]; n = 0
for f in glob.glob(os.path.join(OUT, '*', 'hero.*')):
    d = os.path.join(os.path.dirname(f), 'hero_s.jpg')
    if os.path.exists(d): continue
    try:
        im = Image.open(f).convert('RGB'); im.thumbnail((240, 240)); im = im.filter(ImageFilter.GaussianBlur(4))
        im.save(d, quality=80); n += 1
    except Exception as e: print(f, e)
print(n, 'blurred heroes')
