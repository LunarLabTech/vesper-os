#!/usr/bin/env python3
"""Replace revealing store art with clean official screenshots (chosen by hand in <lib>/overrides/spec.json).
Runs after every library sync so re-downloaded art never comes back."""
import json, os, sys
from PIL import Image, ImageDraw, ImageFilter, ImageFont
L = sys.argv[1] if len(sys.argv) > 1 else os.environ.get('VESPER_GAMES_DIR', os.path.expanduser('~/.local/share/vesper/games')); O = f'{L}/overrides'
FONT = os.path.expanduser('~/.local/share/fonts/vesper/Rajdhani-Medium.ttf')
def fit(im, w, h, fx=.5):
    s = max(w / im.width, h / im.height); im = im.resize((round(im.width * s), round(im.height * s)), Image.LANCZOS)
    x = round((im.width - w) * fx); y = (im.height - h) // 2; return im.crop((x, y, x + w, y + h))
def title(im, a, name, where):
    lg = f'{O}/{a}/logo.png'
    im = im.convert('RGBA'); w, h = im.size
    sh = Image.new('RGBA', im.size, (0, 0, 0, 0)); d = ImageDraw.Draw(sh)
    for i in range(h // 2): d.line([(0, h - i), (w, h - i)], fill=(0, 0, 0, int(170 * (1 - i / (h / 2)))))
    im = Image.alpha_composite(im, sh)
    if os.path.exists(lg):
        g = Image.open(lg).convert('RGBA'); g.thumbnail((int(w * .8), int(h * (.28 if where == 'cover' else .45))))
        im.alpha_composite(g, ((w - g.width) // 2, h - g.height - int(h * .05)))
    else:
        sz = int(w * (.11 if where == 'cover' else .075)); f = ImageFont.truetype(FONT, sz); d = ImageDraw.Draw(im)
        tw = d.textlength(name.upper(), font=f)
        while tw > w * .9: sz -= 2; f = ImageFont.truetype(FONT, sz); tw = d.textlength(name.upper(), font=f)
        d.text(((w - tw) / 2, h - sz * 1.6), name.upper(), font=f, fill=(245, 245, 250, 255), stroke_width=2, stroke_fill=(0, 0, 0, 160))
    return im.convert('RGB')
spec = json.load(open(f'{O}/spec.json')); n = 0
for a, s in spec.items():
    os.makedirs(f'{L}/{a}', exist_ok=True)
    if s.get('hero'):
        im = Image.open(f"{O}/{s['hero']}").convert('RGB'); hero = fit(im, 1920, 620)
        hero.save(f'{L}/{a}/hero.jpg', quality=90); hero.resize((240, 78)).filter(ImageFilter.GaussianBlur(6)).save(f'{L}/{a}/hero_s.jpg', quality=80); n += 1
    if s.get('header'):
        title(fit(Image.open(f"{O}/{s['header']}").convert('RGB'), 920, 430), a, s['name'], 'header').save(f'{L}/{a}/header.jpg', quality=90); n += 1
    if s.get('cover'):
        c = title(fit(Image.open(f"{O}/{s['cover']}").convert('RGB'), 1200, 1800, s.get('focus', .5)), a, s['name'], 'cover')
        c.save(f'{L}/{a}/cover_hd.jpg', quality=90); c.resize((600, 900), Image.LANCZOS).save(f'{L}/{a}/cover.jpg', quality=90); n += 1
print(n, 'clean art overrides applied')
