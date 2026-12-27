#!/usr/bin/env python3
"""Orrery — the Vesper system's map of everything you learn and make.

Five nested levels, each one a folder level, with a zoom between them:
  GALAXY  (a black hole, Nyx, at the centre)  — the roots you list in the config (Studio, Projects …)
  SYSTEM  (a violet star)                     — a root's folders are its planets
  PLANET  (fly to it)                          — its sub-folders orbit it as moons
  MOON    (land on it)                         — its sub-folders are surface features: craters, mountains,
                                                 canyons, crystal fields, vents, ridges
  FEATURE (select it)                          — the side panel lists everything inside, any depth
At every level "+ NEW" makes a new folder of the next kind. Esc / right-click / scroll down goes back,
scroll up over something dives into it, ← → hop between siblings, F11 fullscreen.

Light on purpose: everything heavy (galaxy, accretion disk, planets) is pre-rendered once and cached;
30 fps while focused, 6 fps in the background, nothing while minimised.
Config: ~/.config/vesper/orrery.json      Test render:  orrery.py --shot out.png g | s:0 | s:0:1 | m:0:1:0 | m:0:1:0:2
"""
import gi, math, os, sys, json, time, random, hashlib, subprocess
gi.require_version('Gtk', '4.0'); gi.require_version('PangoCairo', '1.0'); gi.require_foreign('cairo')
from gi.repository import Gtk, Gdk, GLib, Gio, Pango, PangoCairo
import cairo

HOME = os.path.expanduser('~')
CFG = os.environ.get('ORRERY_CFG') or os.path.join(HOME, '.config/vesper/orrery.json')
DEFAULT_CFG = {
    'galaxy': 'NYX',
    'systems': [
        {'path': '~/Studio', 'role': 'LEARN', 'hue': [169, 155, 255]},
        {'path': '~/Projects', 'role': 'MAKE', 'hue': [190, 120, 255]},
    ],
    'skip': ['.venv', '.vscode', '__pycache__', '.git', 'node_modules', 'OS-Demos'],
}
TILT = 0.38
FPS_ACTIVE, FPS_IDLE = 30, 6
PANEL_W = 380

SYL_A = ['Ve', 'Ka', 'Sel', 'Tha', 'Ori', 'Ny', 'Ae', 'Lu', 'Cyr', 'Ish', 'Vo', 'Eli', 'Zar', 'Mir', 'Quel', 'Sae']
SYL_B = ['ra', 'lis', 'thea', 'mon', 'rae', 'dun', 'vos', 'nix', 'el', 'ora', 'yth', 'cei', 'lune', 'phi']
SYL_C = ['', '', 'a', 'is', 'on', ' IV', ' II', 'e', 'ia', ' Prime']
PLANET_KINDS = ['gas', 'rock', 'ice', 'ocean', 'lava', 'gas', 'ice', 'rock']
MOON_KINDS = ['rock', 'ice', 'rock', 'lava', 'ocean']
FEATURES = ['crater', 'mountains', 'canyon', 'crystals', 'vent', 'ridge']
FEATURE_WORD = {'crater': 'CRATER', 'mountains': 'MOUNTAIN RANGE', 'canyon': 'CANYON', 'crystals': 'CRYSTAL FIELD', 'vent': 'VENT', 'ridge': 'RIDGE'}
PALETTE = [(124, 92, 255), (127, 224, 192), (255, 196, 107), (255, 120, 170), (110, 170, 255), (190, 150, 255),
           (150, 230, 255), (255, 150, 110), (170, 220, 120), (230, 190, 255)]
LEVEL_WORD = ['SYSTEM', 'PLANET', 'MOON', 'FEATURE', 'PLACE']


def rng_for(s):
    return random.Random(int(hashlib.md5(s.encode()).hexdigest()[:12], 16))


def invent_name(seed):
    r = rng_for('name' + seed)
    return (r.choice(SYL_A) + r.choice(SYL_B) + r.choice(SYL_C)).strip()


def ago(t):
    d = time.time() - t
    for n, u in ((86400 * 30, 'mo'), (86400, 'd'), (3600, 'h'), (60, 'min')):
        if d >= n:
            return f'{int(d // n)} {u} ago'
    return 'just now'


def scan_dir(path, skip, depth=3, cap=3000):
    """files, newest mtime, checklist done/total (from - [x] / - [ ] lines in .md files)"""
    files, newest, done, total = 0, 0, 0, 0
    for root, dirs, fs in os.walk(path):
        dirs[:] = [d for d in dirs if not d.startswith('.') and d not in skip]
        if root[len(path):].count(os.sep) >= depth:
            dirs[:] = []
        for f in fs:
            if f.startswith('.'):
                continue
            files += 1
            p = os.path.join(root, f)
            try:
                st = os.stat(p); newest = max(newest, st.st_mtime)
                if f.endswith('.md') and st.st_size < 400_000:
                    for line in open(p, errors='ignore'):
                        s = line.lstrip()
                        if s.startswith(('- [x]', '- [X]', '* [x]')): done += 1; total += 1
                        elif s.startswith(('- [ ]', '* [ ]')): total += 1
            except OSError:
                pass
            if files >= cap:
                return files, newest, done, total
    return files, newest, done, total


def load_cfg():
    try:
        c = json.load(open(CFG))
        if 'galaxy' not in c:   # older config (one system per tab) → galaxy format
            c = dict(DEFAULT_CFG, systems=[{'path': s['path'], 'role': s.get('title', ''), 'hue': s.get('hue', [169, 155, 255])} for s in c.get('systems', [])] or DEFAULT_CFG['systems'],
                     skip=c.get('skip', DEFAULT_CFG['skip']))
            json.dump(c, open(CFG, 'w'), indent=2)
        return c
    except Exception:
        os.makedirs(os.path.dirname(CFG), exist_ok=True)
        json.dump(DEFAULT_CFG, open(CFG, 'w'), indent=2)
        return DEFAULT_CFG


class Node:
    """one folder; depth 0 = star system, 1 planet, 2 moon, 3 feature"""
    def __init__(self, path, depth, skip, parent=None, idx=0, hue=None, role=''):
        self.path = path; self.folder = os.path.basename(path.rstrip('/')) or path; self.depth = depth; self.parent = parent
        self.idx = idx; self.skip = skip; self.role = role
        self.seed = (parent.seed if parent else 'root') + '/' + self.folder
        r = rng_for(self.seed)
        self.name = invent_name(self.seed) if depth <= 1 else self.folder
        self.hue = tuple(hue) if hue else None
        if depth == 1:
            self.kind = r.choice(PLANET_KINDS); self.color = PALETTE[(idx * 3 + r.randrange(3)) % len(PALETTE)]
        elif depth == 2:
            self.kind = r.choice(MOON_KINDS); self.color = PALETTE[(idx * 2 + r.randrange(5)) % len(PALETTE)]
        else:
            self.kind = FEATURES[(idx + r.randrange(len(FEATURES))) % len(FEATURES)] if depth == 3 else 'star'
            self.color = PALETTE[r.randrange(len(PALETTE))]
        self.meta = {}
        try: self.meta = json.load(open(os.path.join(path, '.planet.json')))
        except Exception: pass
        if self.meta.get('title'): self.name = self.meta['title']
        if depth == 1 and self.meta.get('kind'): self.kind = self.meta['kind']
        self._kids = None; self.rescan()

    @property
    def tutor(self):
        return self.meta.get('tutor') if self.depth == 1 else None

    def progress(self):
        """(done, total) of this subject's roadmap steps; tutors write `Done: id, id` in ~/Studio/Team/progress.md"""
        ids = self.meta.get('roadmap') or []
        if not ids: return None
        if ids == ['hifz']:
            try:
                t = open(os.path.join(HOME, 'Studio/Team/quran/hifz.md'), encoding='utf8').read()
                got = sum(int(r.split('|')[3]) for r in t.splitlines() if r.startswith('| ') and '●' in r)
                return got, 6236
            except Exception: return 0, 6236
        try: t = open(os.path.join(HOME, 'Studio/Team/progress.md'), encoding='utf8').read()
        except Exception: t = ''
        done = set()
        for line in t.splitlines():
            if line.strip().lower().startswith(('done:', '- done:')):
                done |= {x.strip(' .`') for x in line.split(':', 1)[1].split(',')}
        return len(done & set(ids)), len(ids)

    def rescan(self):
        if os.path.isdir(self.path):
            self.files, self.newest, self.done, self.total = scan_dir(self.path, self.skip, 3, 3000 if self.depth == 0 else 1200)
        else:
            self.files, self.newest, self.done, self.total = 0, 0, 0, 0
        self._kids = None

    def kids(self):
        if self._kids is None:
            try:
                subs = sorted(d for d in os.listdir(self.path) if os.path.isdir(os.path.join(self.path, d)) and not d.startswith(('.', '_')) and d not in self.skip)
            except OSError:
                subs = []
            self._kids = [Node(os.path.join(self.path, d), self.depth + 1, self.skip, self, i) for i, d in enumerate(subs[:14])]
        return self._kids

    def system(self):
        n = self
        while n.parent:
            n = n.parent
        return n

    @property
    def activity(self):
        return max(0.0, 1 - (time.time() - self.newest) / (86400 * 14)) if self.newest else 0.0

    def label(self):
        if self.meta.get('title'): return self.name.upper()
        return f'{self.name.upper()} ({self.folder})' if self.depth <= 1 else self.folder


# ---------------------------------------------------------------- sprites
_cache = {}


def bucket(px):
    return int(min(512, max(8, 2 ** math.ceil(math.log2(max(px, 1))))))


def sphere_sprite(seed, color, kind, px):
    """pre-rendered planet surface (no lighting — that is added per frame), cached per size bucket"""
    b = bucket(px); key = (seed, b)
    if key in _cache:
        return _cache[key], b
    R = b; size = R * 2 + 4
    s = cairo.ImageSurface(cairo.FORMAT_ARGB32, size, size); cr = cairo.Context(s)
    c = size / 2; rr = rng_for('tex' + seed)
    cr.arc(c, c, R, 0, math.tau); cr.clip()
    r0, g0, b0 = [v / 255 for v in color]
    cr.set_source_rgb(r0 * .55, g0 * .55, b0 * .55); cr.paint()
    if kind == 'gas':
        y = c - R; tilt = rr.uniform(-.25, .25)
        cr.save(); cr.translate(c, c); cr.rotate(tilt); cr.translate(-c, -c)
        while y < c + R:
            h = rr.uniform(.04, .16) * R; k = rr.uniform(.45, 1.15)
            cr.set_source_rgba(min(1, r0 * k), min(1, g0 * k), min(1, b0 * k), rr.uniform(.5, .95))
            cr.move_to(c - R - 4, y)
            for xx in range(0, int(2 * R) + 9, max(2, R // 8)):
                cr.line_to(c - R - 4 + xx, y + math.sin(xx / R * rr.uniform(2, 6)) * h * .25)
            cr.line_to(c + R + 4, y + h); cr.line_to(c - R - 4, y + h); cr.close_path(); cr.fill()
            y += h
        if rr.random() < .6:   # storm eye
            cr.set_source_rgba(1, 1, 1, .25); cr.save(); cr.translate(c + rr.uniform(-.4, .4) * R, c + rr.uniform(-.3, .3) * R); cr.scale(1, .55)
            cr.arc(0, 0, R * .16, 0, math.tau); cr.fill(); cr.restore()
        cr.restore()
    else:
        base = {'rock': .75, 'ice': 1.25, 'ocean': .9, 'lava': .45}[kind]
        g = cairo.RadialGradient(c - R * .3, c - R * .3, R * .1, c, c, R)
        g.add_color_stop_rgb(0, min(1, r0 * base * 1.2), min(1, g0 * base * 1.2), min(1, b0 * base * 1.2))
        g.add_color_stop_rgb(1, r0 * base * .6, g0 * base * .6, b0 * base * .6)
        cr.set_source(g); cr.paint()
        def blot(x, y, rad, col, a):
            bg = cairo.RadialGradient(x, y, 0, x, y, rad); bg.add_color_stop_rgba(0, *col, a); bg.add_color_stop_rgba(.6, *col, a * .6); bg.add_color_stop_rgba(1, *col, 0)
            cr.set_source(bg); cr.arc(x, y, rad, 0, math.tau); cr.fill()
        land = {'rock': (0, 0, 0), 'ice': (.75, .85, 1), 'ocean': (.45, .75, .45), 'lava': (.02, .01, .02)}[kind]
        for _ in range(26):   # large soft regions (maria, continents, plains)
            blot(c + rr.uniform(-1, 1) * R, c + rr.uniform(-1, 1) * R, rr.uniform(.15, .45) * R, land, rr.uniform(.08, .22) if kind != 'ocean' else rr.uniform(.25, .45))
        for _ in range(40):   # light dust
            blot(c + rr.uniform(-1, 1) * R, c + rr.uniform(-1, 1) * R, rr.uniform(.05, .2) * R, (1, 1, 1), rr.uniform(.02, .07))
        if kind == 'lava' or kind == 'ice':   # glowing cracks / ice fractures
            cr.set_line_cap(cairo.LINE_CAP_ROUND)
            for _ in range(14):
                x, y = c + rr.uniform(-.9, .9) * R, c + rr.uniform(-.9, .9) * R; cr.move_to(x, y); a = rr.uniform(0, math.tau)
                for _k in range(rr.randrange(4, 9)):
                    a += rr.uniform(-.7, .7); x += math.cos(a) * R * .07; y += math.sin(a) * R * .07; cr.line_to(x, y)
                if kind == 'lava':
                    cr.set_source_rgba(1, .45, .12, .25); cr.set_line_width(max(1.5, R * .035)); cr.stroke_preserve()
                    cr.set_source_rgba(1, .8, .4, .7); cr.set_line_width(max(.6, R * .01)); cr.stroke()
                else:
                    cr.set_source_rgba(.6, .8, 1, .35); cr.set_line_width(max(.5, R * .008)); cr.stroke()
        if kind == 'ocean':   # cloud bands
            cr.set_line_cap(cairo.LINE_CAP_ROUND)
            for _ in range(12):
                cr.set_source_rgba(1, 1, 1, rr.uniform(.08, .22)); cr.set_line_width(rr.uniform(.02, .06) * R)
                yy = c + rr.uniform(-.9, .9) * R; x0 = c + rr.uniform(-1, .3) * R
                cr.move_to(x0, yy); cr.curve_to(x0 + R * .3, yy - R * .08, x0 + R * .6, yy + R * .08, x0 + R * rr.uniform(.7, 1.2), yy); cr.stroke()
        else:   # craters, power-law sizes, lit from the upper left
            for _ in range(70):
                rad = R * (.012 + .11 * rr.random() ** 3); x, y = c + rr.uniform(-1, 1) * R, c + rr.uniform(-1, 1) * R
                cr.set_source_rgba(0, 0, 0, .16); cr.arc(x, y, rad, 0, math.tau); cr.fill()
                cr.set_source_rgba(1, 1, 1, .14); cr.set_line_width(max(.5, rad * .22)); cr.arc(x, y, rad * .9, math.pi * .05, math.pi * .95); cr.stroke()
                cr.set_source_rgba(0, 0, 0, .18); cr.arc(x, y, rad * .9, math.pi * 1.05, math.pi * 1.95); cr.stroke()
    _cache[key] = s
    return s, b


_faces = {}
def face_sprite(path, px):
    """round head-and-shoulders crop of a tutor sprite (RGBA png), cached per size"""
    k = (path, px)
    if k in _faces: return _faces[k]
    surf = None
    try:
        im = cairo.ImageSurface.create_from_png(path); w, h = im.get_width(), im.get_height()
        cw = w * .46; cx, cy = w * .5, h * .19          # VN sprites: the head sits in the top fifth, centred
        surf = cairo.ImageSurface(cairo.FORMAT_ARGB32, px, px); c = cairo.Context(surf)
        c.arc(px / 2, px / 2, px / 2, 0, math.tau); c.clip()
        c.set_source_rgb(.09, .08, .14); c.paint()
        sc = px / cw; c.scale(sc, sc); c.set_source_surface(im, -(cx - cw / 2), -(cy - cw / 2)); c.paint()
    except Exception:
        surf = None
    _faces[k] = surf; return surf


def tutor_badge(cr, n, x, y, r, t, big=False):
    """the tutor's portrait orbiting close to their planet + the progress ring around the planet"""
    pr = n.progress()
    if pr:
        d, tot = pr; f = d / tot if tot else 0
        cr.set_line_width(3 if big else 2)
        cr.set_source_rgba(1, 1, 1, .12); cr.arc(x, y, r + 7, 0, math.tau); cr.stroke()
        if f > 0:
            cr.set_source_rgba(1, .86, .55, .95); cr.arc(x, y, r + 7, -math.pi / 2, -math.pi / 2 + math.tau * f); cr.stroke()
    a = math.pi / 4 + .25 * math.sin(t * .35 + n.idx)          # below-right, clear of the name above the planet
    fr = max(11, r * (.62 if big else .55)); fx, fy = x + math.cos(a) * (r + fr + 6), y + math.sin(a) * (r + fr + 6)
    face = face_sprite(n.meta.get('portrait', ''), bucket(fr * 2))
    if face:
        cr.save(); cr.translate(fx - fr, fy - fr); s = fr * 2 / face.get_width(); cr.scale(s, s); cr.set_source_surface(face, 0, 0); cr.paint(); cr.restore()
    else:
        cr.set_source_rgba(.09, .08, .14, .95); cr.arc(fx, fy, fr, 0, math.tau); cr.fill()
        label(cr, (n.tutor or '?')[0], fx, fy + fr * .35, fr * .9, .95, (1, .86, .55))
    cr.set_line_width(1.5); cr.set_source_rgba(1, .86, .55, .9); cr.arc(fx, fy, fr, 0, math.tau); cr.stroke()
    label(cr, n.tutor.upper(), fx, fy + fr + 12, 9 if not big else 11, .9, (1, .86, .55), 'Rajdhani', 600, 2)
    return fx, fy, fr


def glow_sprite(hue):
    key = ('glow', hue)
    if key in _cache:
        return _cache[key], 16
    b = 16; size = b * 8; s = cairo.ImageSurface(cairo.FORMAT_ARGB32, size, size); cr = cairo.Context(s); c = size / 2
    r, g, bb = [v / 255 for v in hue]
    gl = cairo.RadialGradient(c, c, b * .6, c, c, b * 4)
    gl.add_color_stop_rgba(0, r, g, bb, .55); gl.add_color_stop_rgba(.25, r * .8, g * .6, bb, .18); gl.add_color_stop_rgba(1, r * .5, g * .3, bb, 0)
    cr.set_source(gl); cr.paint(); _cache[key] = s
    return s, b


def star_sprite(hue, px):
    b = bucket(px); key = ('star', hue, b)
    if key in _cache:
        return _cache[key], b
    size = b * 2 + 4; s = cairo.ImageSurface(cairo.FORMAT_ARGB32, size, size); cr = cairo.Context(s); c = size / 2
    r, g, bb = [v / 255 for v in hue]
    core = cairo.RadialGradient(c - b * .25, c - b * .25, b * .05, c, c, b)
    core.add_color_stop_rgb(0, 1, .97, 1); core.add_color_stop_rgb(.35, min(1, r * 1.25), min(1, g * 1.15), 1); core.add_color_stop_rgb(1, r * .55, g * .35, bb * .85)
    cr.set_source(core); cr.arc(c, c, b, 0, math.tau); cr.fill()
    rr = rng_for('granules')
    for _ in range(int(b * 1.5)):   # surface granulation
        a, d = rr.uniform(0, math.tau), rr.uniform(0, .95) * b
        cr.set_source_rgba(1, 1, 1, rr.uniform(.03, .1)); cr.arc(c + math.cos(a) * d, c + math.sin(a) * d, rr.uniform(.03, .09) * b, 0, math.tau); cr.fill()
    _cache[key] = s
    return s, b


def corona_sprite(hue, px):
    b = min(64, bucket(px)); key = ('corona', hue, b)
    if key in _cache:
        return _cache[key], b
    size = b * 6; s = cairo.ImageSurface(cairo.FORMAT_ARGB32, size, size); cr = cairo.Context(s); c = size / 2
    r, g, bb = [v / 255 for v in hue]; rr = rng_for('corona')
    for i in range(26):
        a = i / 26 * math.tau + rr.uniform(-.12, .12); L = b * rr.uniform(1.4, 2.6); w = rr.uniform(.05, .14)
        gr = cairo.RadialGradient(c, c, b * .9, c, c, L)
        gr.add_color_stop_rgba(0, min(1, r * 1.2), min(1, g * 1.1), 1, .16); gr.add_color_stop_rgba(1, r, g, bb, 0)
        cr.set_source(gr); cr.move_to(c, c); cr.arc(c, c, L, a - w, a + w); cr.close_path(); cr.fill()
    _cache[key] = s
    return s, b


def blit(cr, surf, b, x, y, px, alpha=1.0, rot=0.0, extent=1.0):
    """draw a sprite whose body radius is b (sprite units) so the body has radius px at (x, y)"""
    k = px / b; w = surf.get_width()
    cr.save(); cr.translate(x, y)
    if rot:
        cr.rotate(rot)
    cr.scale(k, k); cr.set_source_surface(surf, -w / 2, -w / 2); cr.get_source().set_filter(cairo.FILTER_GOOD if k < .9 else cairo.FILTER_BILINEAR)
    cr.paint_with_alpha(alpha) if alpha < 1 else cr.paint(); cr.restore()



def arm_point(d, arm, wind=1.35):
    """position (in galaxy-radius units) on a logarithmic spiral arm"""
    a = arm * math.pi + math.log(max(d, .06) / .06) * wind
    return math.cos(a) * d, math.sin(a) * d


def galaxy_sprite():
    key = 'galaxy'
    if key in _cache:
        return _cache[key]
    N = 1400; s = cairo.ImageSurface(cairo.FORMAT_ARGB32, N, N); cr = cairo.Context(s); c = N / 2; R = c * .96
    rr = rng_for('galaxy')
    g = cairo.RadialGradient(c, c, 0, c, c, R)
    g.add_color_stop_rgba(0, 1, .9, .8, .75); g.add_color_stop_rgba(.08, 1, .75, .7, .4); g.add_color_stop_rgba(.22, .75, .55, 1, .2); g.add_color_stop_rgba(.55, .4, .3, .85, .08); g.add_color_stop_rgba(1, .2, .15, .5, 0)
    cr.set_source(g); cr.paint()
    for _ in range(260):   # nebula along the arms
        d = .1 + .85 * rr.random() ** .9; x, y = arm_point(d, rr.randrange(2)); x += rr.gauss(0, .06); y += rr.gauss(0, .06)
        col = rr.choice([(.62, .45, 1), (1, .45, .75), (.4, .85, .9), (.75, .55, 1)]); rad = R * rr.uniform(.02, .075)
        ng = cairo.RadialGradient(c + x * R, c + y * R, 0, c + x * R, c + y * R, rad); ng.add_color_stop_rgba(0, *col, rr.uniform(.06, .16)); ng.add_color_stop_rgba(1, *col, 0)
        cr.set_source(ng); cr.arc(c + x * R, c + y * R, rad, 0, math.tau); cr.fill()
    for i in range(16000):   # stars
        if i < 2500:
            r = abs(rr.gauss(0, .16)); a = rr.uniform(0, math.tau); x, y = math.cos(a) * r, math.sin(a) * r * .9
        else:
            d = .06 + .94 * rr.random() ** .75; x, y = arm_point(d, i % 2); sc = .04 + .09 * d
            x += rr.gauss(0, sc); y += rr.gauss(0, sc)
        dd = math.hypot(x, y)
        col = (1, .88, .72) if dd < .25 else rr.choice([(.8, .85, 1), (.85, .75, 1), (1, 1, 1), (.7, .8, 1)])
        sz = rr.random() ** 4 * 2.4 + .6; cr.set_source_rgba(*col, .25 + .65 * rr.random()); cr.rectangle(c + x * R, c + y * R, sz, sz); cr.fill()
    _cache[key] = s
    return s


def disk_sprite():
    key = 'disk'
    if key in _cache:
        return _cache[key]
    N = 640; c = N / 2; s = cairo.ImageSurface(cairo.FORMAT_ARGB32, N, N); cr = cairo.Context(s); rr = rng_for('disk')
    g = cairo.RadialGradient(c, c, c * .34, c, c, c)
    g.add_color_stop_rgba(0, 1, 1, 1, 0); g.add_color_stop_rgba(.03, 1, .97, .9, 1); g.add_color_stop_rgba(.16, 1, .78, .5, .9)
    g.add_color_stop_rgba(.42, .9, .45, .85, .55); g.add_color_stop_rgba(.75, .5, .3, .95, .22); g.add_color_stop_rgba(1, .3, .2, .8, 0)
    cr.set_source(g); cr.arc(c, c, c, 0, math.tau); cr.fill()
    cr.set_line_cap(cairo.LINE_CAP_ROUND)
    for _ in range(260):   # swirl streaks
        r = c * rr.uniform(.37, .95); a = rr.uniform(0, math.tau); span = rr.uniform(.2, 1.3)
        hot = r < c * .55
        cr.set_source_rgba(1, .95 if hot else .8, .85 if hot else 1, rr.uniform(.04, .22)); cr.set_line_width(rr.uniform(.6, 2.6))
        cr.arc(c, c, r, a, a + span); cr.stroke()
    _cache[key] = s
    return s


def feature_shape(cr, kind, s, col, t, hot):
    """a little drawn landform centred at 0,0, about s in size; light comes from the upper left"""
    r, g, b = [v / 255 for v in col]
    if kind == 'crater':
        gr = cairo.RadialGradient(s * .12, s * .12, s * .1, 0, 0, s)
        gr.add_color_stop_rgba(0, 0, 0, 0, .55); gr.add_color_stop_rgba(.75, 0, 0, 0, .35); gr.add_color_stop_rgba(1, 0, 0, 0, 0)
        cr.set_source(gr); cr.arc(0, 0, s, 0, math.tau); cr.fill()
        cr.set_line_width(s * .14); cr.set_source_rgba(1, 1, 1, .32); cr.arc(0, 0, s * .82, math.pi * .1, math.pi * 1.0); cr.stroke()
        cr.set_source_rgba(0, 0, 0, .45); cr.arc(0, 0, s * .82, math.pi * 1.05, math.pi * 2.05); cr.stroke()
        cr.set_source_rgba(1, 1, 1, .12); cr.arc(s * .1, s * .1, s * .18, 0, math.tau); cr.fill()   # central peak
    elif kind == 'mountains':
        for dx, hgt, w in ((-.55, .9, .55), (.05, 1.25, .7), (.6, .75, .5)):
            x0 = dx * s; top = -hgt * s * .8; base = s * .35; half = w * s * .7
            cr.move_to(x0 - half, base); cr.line_to(x0, top); cr.line_to(x0, base); cr.close_path(); cr.set_source_rgba(min(1, r * .5 + .45), min(1, g * .5 + .45), min(1, b * .5 + .5), .85); cr.fill()
            cr.move_to(x0, top); cr.line_to(x0 + half, base); cr.line_to(x0, base); cr.close_path(); cr.set_source_rgba(r * .25, g * .2, b * .3, .9); cr.fill()
            cr.move_to(x0 - half * .28, top + hgt * s * .26); cr.line_to(x0, top); cr.line_to(x0 + half * .28, top + hgt * s * .26); cr.close_path(); cr.set_source_rgba(1, 1, 1, .85); cr.fill()
        cr.set_source_rgba(0, 0, 0, .25); cr.save(); cr.scale(1, .25); cr.arc(0, s * 1.5, s * 1.1, 0, math.tau); cr.restore(); cr.fill()
    elif kind == 'canyon':
        rr = rng_for('canyon%d' % int(s)); pts = [(-s * 1.2 + k * s * .3, rr.uniform(-.25, .25) * s) for k in range(9)]
        for wdt, colr in ((s * .34, (0, 0, 0, .55)), (s * .16, (.02, 0, .05, .8))):
            cr.new_path(); [cr.line_to(x, y) for x, y in pts]; cr.set_line_width(wdt); cr.set_source_rgba(*colr); cr.set_line_join(cairo.LINE_JOIN_ROUND); cr.stroke()
        cr.new_path(); [cr.line_to(x, y - s * .16) for x, y in pts]; cr.set_line_width(s * .05); cr.set_source_rgba(1, 1, 1, .3); cr.stroke()
    elif kind == 'crystals':
        rr = rng_for('cr%d' % int(s))
        gl = cairo.RadialGradient(0, 0, 0, 0, 0, s * 1.3); gl.add_color_stop_rgba(0, r, g, b, .35 + (.25 if hot else 0)); gl.add_color_stop_rgba(1, r, g, b, 0)
        cr.set_source(gl); cr.arc(0, 0, s * 1.3, 0, math.tau); cr.fill()
        for k in range(6):
            x0 = rr.uniform(-.7, .7) * s; hgt = rr.uniform(.6, 1.3) * s; w = s * rr.uniform(.1, .18); lean = rr.uniform(-.3, .3)
            cr.save(); cr.translate(x0, s * .3); cr.rotate(lean)
            cr.move_to(0, -hgt); cr.line_to(w, -hgt * .75); cr.line_to(w, 0); cr.line_to(-w, 0); cr.line_to(-w, -hgt * .75); cr.close_path()
            sh = .55 + .45 * math.sin(t * 1.5 + k)
            cr.set_source_rgba(min(1, r + .35), min(1, g + .35), min(1, b + .35), .55 + .3 * sh); cr.fill_preserve(); cr.set_source_rgba(1, 1, 1, .5); cr.set_line_width(.8); cr.stroke(); cr.restore()
    elif kind == 'vent':
        cr.set_source_rgba(0, 0, 0, .6); cr.save(); cr.scale(1, .6); cr.arc(0, 0, s * .45, 0, math.tau); cr.restore(); cr.fill()
        cr.set_source_rgba(r, g, b, .9); cr.save(); cr.scale(1, .6); cr.arc(0, 0, s * .22, 0, math.tau); cr.restore(); cr.fill()
        for k in range(7):   # rising plume
            ph = (t * .35 + k / 7) % 1; y = -ph * s * 2.2; x = math.sin(ph * 6 + k) * s * .25 * ph
            cr.set_source_rgba(min(1, r + .4), min(1, g + .4), min(1, b + .4), .45 * (1 - ph)); cr.arc(x, y, s * (.12 + ph * .35), 0, math.tau); cr.fill()
    else:   # ridge
        for k in range(4):
            rad = s * (.5 + k * .22); cr.set_line_width(s * .1)
            cr.set_source_rgba(1, 1, 1, .26 - k * .04); cr.arc(0, s * .6, rad, math.pi * 1.15, math.pi * 1.55); cr.stroke()
            cr.set_source_rgba(0, 0, 0, .4 - k * .06); cr.arc(0, s * .6, rad, math.pi * 1.55, math.pi * 1.85); cr.stroke()


def ease(p):
    p = max(0.0, min(1.0, p)); return p * p * (3 - 2 * p)


# ---------------------------------------------------------------- drawing helpers
def label(cr, text, x, y, size=11, alpha=1.0, color=(1, 1, 1), font='Orbitron', weight=600, spacing=2.5, align='center'):
    lay = PangoCairo.create_layout(cr)
    fd = Pango.FontDescription.from_string(f'{font} {size}'); fd.set_weight(weight); lay.set_font_description(fd)
    attrs = Pango.AttrList(); attrs.insert(Pango.attr_letter_spacing_new(int(spacing * Pango.SCALE))); lay.set_attributes(attrs)
    lay.set_text(text, -1); w, h = lay.get_pixel_size()
    if align == 'center':
        x -= w / 2
    elif align == 'right':
        x -= w
    cr.set_source_rgba(0, 0, 0, alpha * .5); cr.move_to(x + 1, y - h / 2 + 1); PangoCairo.show_layout(cr, lay)
    cr.set_source_rgba(*color, alpha); cr.move_to(x, y - h / 2); PangoCairo.show_layout(cr, lay); cr.new_path()
    return w, h


def lit(cr, x, y, r, sx, sy, glow_col=None, glow=0.0):
    """night side + rim light, pointing away from the light at sx, sy"""
    dx, dy = x - sx, y - sy; d = math.hypot(dx, dy) or 1; ux, uy = dx / d, dy / d
    g = cairo.LinearGradient(x - ux * r, y - uy * r, x + ux * r, y + uy * r)
    g.add_color_stop_rgba(0, 1, .95, 1, .18); g.add_color_stop_rgba(.42, 0, 0, 0, 0); g.add_color_stop_rgba(.72, .01, 0, .04, .55); g.add_color_stop_rgba(1, .01, 0, .03, .85)
    cr.arc(x, y, r, 0, math.tau); cr.set_source(g); cr.fill()
    if glow_col:
        cr.set_source_rgba(*[v / 255 for v in glow_col], .35 + glow * .5); cr.set_line_width(1.4); cr.arc(x, y, r + .7, 0, math.tau); cr.stroke()


def planet(cr, n, x, y, r, sx, sy, hot=False, ring=False):
    if n.activity > .05:
        gs, gb = glow_sprite(n.color); blit(cr, gs, gb, x, y, r * .75, min(1, .75 * n.activity))
    if ring:
        ring_draw(cr, x, y, r, n.color, True)
    sp, b = sphere_sprite(n.seed, n.color, n.kind, r); blit(cr, sp, b, x, y, r)
    lit(cr, x, y, r, sx, sy, n.color if n.depth == 1 else ((255, 220, 160) if hot else None), 1.0 if hot else 0)
    if ring:
        ring_draw(cr, x, y, r, n.color, False)
    if n.total:   # checklist progress
        cr.set_line_width(2.5); cr.set_source_rgba(.5, .9, .75, .9); cr.arc(x, y, r + 6, -math.pi / 2, -math.pi / 2 + math.tau * n.done / n.total); cr.stroke()


def ring_draw(cr, x, y, r, color, back):
    cr.save(); cr.translate(x, y); cr.rotate(-.35); cr.scale(1, .28)
    cr.rectangle(-r * 3, -r * 3 if back else 0, r * 6, r * 3); cr.clip()
    col = [v / 255 for v in color]
    for a, w in ((1.45, 3), (1.7, 5), (1.95, 2)):
        cr.set_source_rgba(min(1, col[0] + .3), min(1, col[1] + .3), min(1, col[2] + .3), .35 if back else .55)
        cr.set_line_width(w / .5); cr.arc(0, 0, r * a, 0, math.tau); cr.stroke()
    cr.restore()


# ---------------------------------------------------------------- levels
class Level:
    entry_pt = None
    sel = None

    def __init__(self, sc):
        self.sc = sc

    def back(self):
        return False

    def target(self):
        return None

    def siblings(self):
        return []


class GalaxyLevel(Level):
    def __init__(self, sc, systems, name):
        super().__init__(sc); self.systems = systems; self.name = name; self.rot = 0.0

    def geom(self):
        W, H = self.sc.W, self.sc.H
        return W / 2, H * .53, min(W * .46, H * .86)

    def sys_pos(self, i):
        n = max(1, len(self.systems)); d = .3 + .5 * (i + .5) / n; x, y = arm_point(d, i % 2)
        cx, cy, Rg = self.geom(); a = self.rot; xr = x * math.cos(a) - y * math.sin(a); yr = x * math.sin(a) + y * math.cos(a)
        return cx + xr * Rg, cy + yr * Rg * .5

    def draw(self, cr):
        sc = self.sc; cx, cy, Rg = self.geom(); self.rot = sc.t * .006
        gs = galaxy_sprite(); N = gs.get_width()
        cr.save(); cr.translate(cx, cy); cr.scale(1, .5); cr.rotate(self.rot); cr.scale(2 * Rg / N / .96, 2 * Rg / N / .96)
        cr.set_source_surface(gs, -N / 2, -N / 2); cr.get_source().set_filter(cairo.FILTER_BILINEAR); cr.paint(); cr.restore()
        self.black_hole(cr, cx, cy, Rg * .05)
        label(cr, self.name, cx, cy + Rg * .05 * 4.2, 9, .75, (1, .9, .8), spacing=5)
        for i, S in enumerate(self.systems):
            x, y = self.sys_pos(i); hot = S is sc.hover; r = 11 * (1.35 if hot else 1)
            g, gb = glow_sprite(S.hue); blit(cr, g, gb, x, y, r * 1.6 * (1 + .08 * math.sin(sc.t * 2 + i)))
            st, sb = star_sprite(S.hue, r); blit(cr, st, sb, x, y, r)
            cr.set_source_rgba(1, 1, 1, .5 if hot else .25); cr.set_line_width(1); cr.arc(x, y, r * 2.6, 0, math.tau); cr.stroke()
            cr.move_to(x + r * 2.6, y - r * 1.2); cr.line_to(x + r * 5, y - r * 3.4); cr.line_to(x + r * 5 + 70, y - r * 3.4); cr.stroke()
            label(cr, S.name.upper(), x + r * 5 + 4, y - r * 3.4 - 11, 12 if hot else 11, 1, (1, 1, 1), align='left', spacing=3)
            label(cr, f'{S.role} · {S.folder} · {len(S.kids())} worlds', x + r * 5 + 4, y - r * 3.4 + 10, 9.5, .7, (.85, .8, 1), 'Rajdhani', 600, 1.5, 'left')
            sc.hits.append((S, x, y, 26))
        files = sum(S.files for S in self.systems)
        label(cr, f'{len(self.systems)} SYSTEMS · {sum(len(S.kids()) for S in self.systems)} WORLDS · {files} FILES', sc.W / 2, sc.H - 50, 8.5, .45, (.8, .8, .9), spacing=3)

    def black_hole(self, cr, x, y, bh):
        t = self.sc.t; ds = disk_sprite(); N = ds.get_width(); D = bh * 3.6
        def disk(front):
            cr.save(); cr.rectangle(x - D * 1.2, y if front else y - D, D * 2.4, D); cr.clip()
            cr.translate(x, y); cr.scale(1, .24); cr.rotate(t * .35); cr.scale(2 * D / N, 2 * D / N)
            cr.set_source_surface(ds, -N / 2, -N / 2); cr.get_source().set_filter(cairo.FILTER_BILINEAR); cr.paint(); cr.restore()
        disk(False)
        h = cairo.RadialGradient(x, y, bh * .9, x, y, bh * 2.6); h.add_color_stop_rgba(0, 1, .85, 1, .5); h.add_color_stop_rgba(.3, .7, .5, 1, .16); h.add_color_stop_rgba(1, .4, .3, .9, 0)
        cr.set_source(h); cr.arc(x, y, bh * 2.6, 0, math.tau); cr.fill()
        # the disk's far side, bent over the top by gravity
        cr.save(); cr.translate(x, y); cr.scale(1, .82)
        lg = cairo.LinearGradient(-bh * 1.5, 0, bh * 1.5, 0); lg.add_color_stop_rgba(0, 1, .7, .5, .1); lg.add_color_stop_rgba(.5, 1, .92, .85, .8); lg.add_color_stop_rgba(1, .8, .5, 1, .1)
        cr.set_source(lg); cr.set_line_width(bh * .32); cr.arc(0, 0, bh * 1.42, math.pi * 1.04, math.pi * 1.96); cr.stroke(); cr.restore()
        cr.set_source_rgb(0, 0, 0); cr.arc(x, y, bh, 0, math.tau); cr.fill()
        cr.set_source_rgba(1, .95, .9, .9); cr.set_line_width(1.4); cr.arc(x, y, bh * 1.04, 0, math.tau); cr.stroke()
        disk(True)

    def pick(self, x, y):
        return next((o for o, hx, hy, hr in reversed(self.sc.hits) if math.hypot(x - hx, y - hy) < hr), None)

    def activate(self, S, pt):
        self.sc.enter(SystemLevel(self.sc, S), pt)


class SystemLevel(Level):
    def __init__(self, sc, S):
        super().__init__(sc); self.S = S; self.focus = None
        self.cam = [0.0, 0.0, 1.0]; self.tg = [0.0, 0.0, 1.0]

    def props(self, p):
        r = rng_for('orb' + p.seed)
        if not hasattr(p, 'r'):
            p.r = 15 + r.random() * 13 + (6 if p.kind == 'gas' else 0); p.phase = r.random() * math.tau
            p.speed = .06 / (1 + p.idx * .55); p.ring = p.kind == 'gas' and r.random() < .6
        return p

    def orbit_r(self, p):
        W, H = self.sc.W, self.sc.H; n = max(1, len(self.S.kids()))
        return (.16 + .31 * (p.idx + .5) / n) * W / (1 if W / H < 1.9 else 1.15)

    def world(self, p):
        p = self.props(p); a = p.phase + self.sc.t * p.speed; R = self.orbit_r(p)
        return math.cos(a) * R, math.sin(a) * R * TILT

    def size(self, p):
        return self.props(p).r * min(1.4, max(.7, self.sc.H / 900))

    def moon_world(self, p, j):
        px, py = self.world(p); n = len(p.kids()); a = j / max(1, n) * math.tau + self.sc.t * .1; R = self.size(p) * 3.4
        return px + math.cos(a) * R, py + math.sin(a) * R * .55, math.sin(a) > 0

    def scr(self, x, y):
        c = self.cam; return (x - c[0]) * c[2] + self.sc.W / 2, (y - c[1]) * c[2] + self.sc.H * .53

    def focus_on(self, p):
        self.focus = p; self.sel = p; self.tg[2] = min(self.sc.W, self.sc.H) * .40 / (self.size(p) * 4.2); self.sc.changed()
        R = min((self.sc.W - PANEL_W) * .33, self.sc.H * .36); todo = list(p.kids())
        def warm():   # pre-build the big moon surfaces while you look at the planet, one per idle slot
            if todo:
                m = todo.pop(0); sphere_sprite(m.seed, m.color, m.kind, R)
            return bool(todo)
        GLib.idle_add(warm)

    def back(self):
        if self.focus:
            self.focus = None; self.sel = None; self.tg = [0.0, 0.0, 1.0]; self.sc.changed(); return True
        return False

    def target(self):
        return self.focus

    def siblings(self):
        return self.S.kids()

    def draw(self, cr):
        sc = self.sc; W, H = sc.W, sc.H; c, tg = self.cam, self.tg
        if self.focus:
            fx, fy = self.world(self.focus); tg[0] = fx + (PANEL_W / 2) / max(tg[2], .01); tg[1] = fy
        for i in range(3):
            c[i] += (tg[i] - c[i]) * .11
        S = self.S; sx, sy = self.scr(0, 0); s = c[2]; star_px = 48 * min(1.3, max(.75, H / 900)) * s
        edge = max(0, max(abs(sx - W / 2) - W / 2, abs(sy - H / 2) - H / 2))
        if edge < star_px * 4:
            gs, gb = glow_sprite(S.hue); blit(cr, gs, gb, sx, sy, star_px)
        if edge < star_px * 2.7 and not self.focus:
            cor, cb = corona_sprite(S.hue, star_px); blit(cr, cor, cb, sx, sy, star_px * (1 + .04 * math.sin(sc.t * .9)), .75, sc.t * .02)
            blit(cr, cor, cb, sx, sy, star_px * 1.1, .4, -sc.t * .013 + 1.3)
        if edge < star_px:
            st, sb = star_sprite(S.hue, star_px); blit(cr, st, sb, sx, sy, star_px * (1 + .015 * math.sin(sc.t * 1.7)))
        if not self.focus and s < 1.6:
            label(cr, S.name.upper(), sx, sy + star_px + 22, 10, .85, (.92, .88, 1), spacing=4)
        cr.set_line_width(1)
        for p in S.kids():
            R = self.orbit_r(p) * s; a = .3 if p is sc.hover and not self.focus else (.05 if self.focus else .09)
            cr.set_source_rgba(.75, .7, 1, a); cr.save(); cr.translate(sx, sy); cr.scale(1, TILT); cr.arc(0, 0, R, 0, math.tau); cr.restore(); cr.stroke()
        for p in sorted(S.kids(), key=lambda p: self.world(p)[1]):
            x, y = self.scr(*self.world(p)); foc = p is self.focus; r = self.size(p) * s * (1.12 if p is sc.hover and not self.focus else 1)
            if x < -r * 6 or x > W + r * 6 or y < -r * 6 or y > H + r * 6:
                continue
            if foc:
                self.moons(cr, p, sx, sy, back=True)
                cr.set_source_rgba(.8, .75, 1, .12); cr.save(); cr.translate(x, y); cr.scale(1, .55); cr.arc(0, 0, self.size(p) * 3.4 * s, 0, math.tau); cr.restore(); cr.stroke()
            planet(cr, p, x, y, r, sx, sy, p is sc.hover, p.ring)
            if p.tutor: tutor_badge(cr, p, x, y, r, sc.t, foc)
            sc.hits.append((p, x, y, r + 10))
            if not self.focus or foc:
                dy = r * 2.6 + 10 if foc else 18
                label(cr, p.name.upper(), x, y - r - dy, 14 if foc else 10, 1 if (foc or p is sc.hover) else .85, spacing=3)
                if not p.meta.get('title'): label(cr, p.folder, x, y - r - dy + (17 if foc else 13), 11 if foc else 9.5, .75, (.82, .8, .95), 'Rajdhani', 600, 1)
            if foc:
                self.moons(cr, p, sx, sy, back=False)
        if not S.kids():
            label(cr, 'no worlds yet — press + PLANET', W / 2, H * .53 + 90, 11, .6, (.85, .85, .95), 'Rajdhani', 500, 1)

    def moons(self, cr, p, sx, sy, back):
        sc = self.sc; s = self.cam[2]
        for j, m in enumerate(p.kids()):
            wx, wy, front = self.moon_world(p, j)
            if front == back:
                continue
            x, y = self.scr(wx, wy); hot = m is sc.hover
            r = (6 + min(5, math.log1p(m.files))) * min(2.6, s / 1.3) * (1.25 if hot else 1)
            planet(cr, m, x, y, r, sx, sy, hot)
            label(cr, m.name, x, y + r + 15, 10.5, 1 if hot else .85, (1, .86, .55) if hot else (.9, .92, 1), 'Rajdhani', 600, 1.5)
            sc.hits.append((m, x, y, r + 12))
        if not back and not p.kids():
            x, y = self.scr(*self.world(p))
            label(cr, 'no moons yet — press + MOON', x, y + self.size(p) * s + 40, 10.5, .65, (.85, .85, .95), 'Rajdhani', 500, 1)

    def pick(self, x, y):
        hits = self.sc.hits
        for o, hx, hy, hr in reversed(hits):
            if o.depth == 2 and math.hypot(x - hx, y - hy) < hr:
                return o
        return next((o for o, hx, hy, hr in reversed(hits) if math.hypot(x - hx, y - hy) < hr), None)

    def activate(self, o, pt):
        if o.depth == 1:
            if o is not self.focus:
                self.focus_on(o)
        elif o.depth == 2:
            self.sc.enter(MoonLevel(self.sc, o), pt)


class MoonLevel(Level):
    def __init__(self, sc, m):
        super().__init__(sc); self.m = m; self.sel = None

    def geom(self):
        W, H = self.sc.W, self.sc.H; R = min((W - PANEL_W) * .33, H * .36)
        return (W - PANEL_W) / 2, H * .55, R

    def spots(self):
        cx, cy, R = self.geom(); ks = self.m.kids(); n = len(ks); out = []
        off = rng_for(self.m.seed).uniform(0, math.tau)
        for j, f in enumerate(ks):
            rho = .74 * math.sqrt((j + .6) / max(n, 1)); phi = j * 2.39996 + off
            dx, dy = rho * math.cos(phi), rho * math.sin(phi); z = math.sqrt(max(.05, 1 - dx * dx - dy * dy))
            size = R * (.12 + .05 * min(1, math.log1p(f.files) / 4))
            out.append((f, cx + dx * R, cy + dy * R, phi, z, size))
        return out

    def back(self):
        if self.sel:
            self.sel = None; self.sc.changed(); return True
        return False

    def target(self):
        return self.sel or self.m

    def siblings(self):
        return self.m.kids()

    def draw(self, cr):
        sc = self.sc; cx, cy, R = self.geom(); lx, ly = cx - sc.W * .9, cy - sc.H * .8
        P = self.m.parent   # the planet this moon circles hangs huge in the sky
        if P:
            px, py, pr = cx + R * 1.75, cy - R * 1.3, R * .62
            sp, b = sphere_sprite(P.seed, P.color, P.kind, pr); blit(cr, sp, b, px, py, pr, .9); lit(cr, px, py, pr, lx, ly)
            cr.set_source_rgba(0, 0, 0, .35); cr.arc(px, py, pr + 1, 0, math.tau); cr.fill()
        gs, gb = glow_sprite(self.m.color); blit(cr, gs, gb, cx, cy, R * .3, .55)
        sp, b = sphere_sprite(self.m.seed, self.m.color, self.m.kind, R); blit(cr, sp, b, cx, cy, R)
        cr.save(); cr.arc(cx, cy, R, 0, math.tau); cr.clip()
        spots = self.spots()
        for f, x, y, phi, z, s in spots:
            cr.save(); cr.translate(x, y); cr.rotate(phi); cr.scale(z, 1); cr.rotate(-phi)
            feature_shape(cr, f.kind, s, f.color, sc.t, f is sc.hover or f is self.sel); cr.restore()
        cr.restore()
        lit(cr, cx, cy, R, lx, ly)
        cr.set_source_rgba(*[v / 255 for v in self.m.color], .55); cr.set_line_width(2); cr.arc(cx, cy, R + 1, 0, math.tau); cr.stroke()
        for f, x, y, phi, z, s in spots:
            hot = f is sc.hover or f is self.sel
            cr.save(); cr.translate(x, y); cr.rotate(math.pi / 4); d = 5 if hot else 3.5
            cr.rectangle(-d, -d, 2 * d, 2 * d); cr.set_source_rgba(1, .86, .55, 1) if hot else cr.set_source_rgba(1, 1, 1, .8); cr.fill(); cr.restore()
            if hot:
                cr.set_source_rgba(1, .86, .55, .8); cr.set_line_width(1.2); cr.arc(x, y, s * 1.3, 0, math.tau); cr.stroke()
            lx2 = x + (s * 1.1 + 14); cr.set_source_rgba(1, 1, 1, .45); cr.set_line_width(1); cr.move_to(x + 6, y); cr.line_to(lx2 - 4, y); cr.stroke()
            label(cr, f.name, lx2, y - 7, 11.5 if hot else 10.5, 1, (1, .86, .55) if hot else (1, 1, 1), 'Rajdhani', 700, 1.2, 'left')
            label(cr, f'{FEATURE_WORD[f.kind]} · {f.files} files', lx2, y + 9, 8, .65, (.85, .82, 1), 'Orbitron', 500, 1.5, 'left')
            sc.hits.append((f, x, y, max(18, s)))
        if not spots:
            label(cr, 'an empty world — press + FEATURE to mark a place here', cx, cy + R + 40, 11, .65, (.85, .85, .95), 'Rajdhani', 500, 1)
        label(cr, self.m.name.upper(), cx, cy - R - 46, 18, 1, spacing=5)
        label(cr, f'MOON OF {P.name.upper()}  ·  {self.m.files} FILES' + (f'  ·  LAST TOUCHED {ago(self.m.newest).upper()}' if self.m.newest else ''), cx, cy - R - 20, 8.5, .6, (.85, .8, 1), spacing=3)

    def pick(self, x, y):
        return next((o for o, hx, hy, hr in reversed(self.sc.hits) if math.hypot(x - hx, y - hy) < hr), None)

    def activate(self, f, pt):
        self.sel = f; self.sc.changed()


# ---------------------------------------------------------------- scene (level stack + transitions)
class Scene:
    def __init__(self):
        self.cfg = load_cfg(); self.skip = set(self.cfg.get('skip', []))
        self.t0 = time.monotonic(); self.t = 0; self.W = self.H = 0; self.bg = None
        self.hits = []; self.hover = None; self.trans = None; self.snap = None; self.on_change = lambda: None
        self.build()

    def build(self):
        self.systems = []
        for i, s in enumerate(self.cfg['systems']):
            p = os.path.expanduser(s['path'])
            if os.path.isdir(p):
                self.systems.append(Node(p, 0, self.skip, None, i, s.get('hue', [169, 155, 255]), s.get('role', '')))
        self.stack = [GalaxyLevel(self, self.systems, self.cfg.get('galaxy', 'NYX'))]

    @property
    def top(self):
        return self.stack[-1]

    def changed(self):
        self.on_change()

    def enter(self, lvl, pt):
        lvl.entry_pt = pt; self.trans = (self.top, lvl, pt, time.monotonic(), 1); self.stack.append(lvl); self.hover = None; self.changed()

    def back(self):
        if self.trans:
            return
        if self.top.back():
            return
        if len(self.stack) > 1:
            old = self.stack.pop(); self.trans = (old, self.top, old.entry_pt, time.monotonic(), -1); self.hover = None; self.changed()

    def refresh(self):
        for lvl in self.stack:
            for n in (getattr(lvl, 'S', None), getattr(lvl, 'focus', None), getattr(lvl, 'm', None)):
                if n:
                    n.rescan()
        if isinstance(self.top, SystemLevel) and self.top.focus:
            pass
        self.changed()

    def make_bg(self):
        W, H = self.W, self.H
        s = cairo.ImageSurface(cairo.FORMAT_RGB24, W, H); cr = cairo.Context(s)
        g = cairo.LinearGradient(0, 0, 0, H); g.add_color_stop_rgb(0, .03, .025, .055); g.add_color_stop_rgb(1, .015, .012, .03)
        cr.set_source(g); cr.paint(); rr = rng_for('nebula')
        for col, n in (((.45, .3, 1.0), 4), ((.3, .85, .75), 2), ((1, .45, .7), 2)):
            for _ in range(n):
                x, y, R = rr.uniform(0, W), rr.uniform(0, H), rr.uniform(.2, .45) * max(W, H)
                ng = cairo.RadialGradient(x, y, 0, x, y, R); ng.add_color_stop_rgba(0, *col, .06); ng.add_color_stop_rgba(1, *col, 0)
                cr.set_source(ng); cr.paint()
        for _ in range(int(W * H / 2600)):
            x, y = rr.uniform(0, W), rr.uniform(0, H); a = rr.random() ** 2
            cr.set_source_rgba(1, 1, 1, .12 + a * .7); sz = .6 + a * 1.4; cr.rectangle(x, y, sz, sz); cr.fill()
        self.bg = s

    def draw(self, cr, W, H):
        if (W, H) != (self.W, self.H) or self.bg is None:
            self.W, self.H = W, H; self.make_bg()
        self.t = time.monotonic() - self.t0
        cr.set_source_surface(self.bg, 0, 0); cr.paint()
        self.hits = []
        if self.trans:
            old, new, pt, t0, d = self.trans; p = ease((time.monotonic() - t0) / .75)
            cx, cy = W / 2, H / 2; pt = pt or (cx, cy)
            if self.snap is None or self.snap[0] is not old:   # freeze the level we are leaving into one image
                snap = cairo.ImageSurface(cairo.FORMAT_ARGB32, W, H); old.draw(cairo.Context(snap)); self.snap = (old, snap)
            def layer(lvl, k, about, a):
                cr.save(); cr.translate(about[0], about[1]); cr.scale(k, k); cr.translate(-about[0], -about[1])
                if lvl is old:
                    cr.set_source_surface(self.snap[1], 0, 0); cr.paint_with_alpha(a)
                else:
                    cr.push_group(); lvl.draw(cr); cr.pop_group_to_source(); cr.paint_with_alpha(a)
                cr.restore()
            if d > 0:
                layer(old, 1 + p * 5, pt, 1 - p); layer(new, .3 + .7 * p, (cx, cy), p)
            else:
                layer(old, 1 - .7 * p, (cx, cy), 1 - p); layer(new, 6 - 5 * p, pt, p)
            self.hits = []
            if p >= 1:
                self.trans = None; self.snap = None
        else:
            self.top.draw(cr)
        self.hud(cr)

    def path(self):
        out = [('GALAXY ' + self.stack[0].name, None)]
        for lvl in self.stack[1:]:
            if isinstance(lvl, SystemLevel):
                out.append((lvl.S.name.upper(), lvl))
                if lvl.focus:
                    out.append((lvl.focus.name.upper(), lvl))
            elif isinstance(lvl, MoonLevel):
                out.append((lvl.m.name, lvl))
                if lvl.sel:
                    out.append((lvl.sel.name, lvl))
        return out

    def hud(self, cr):
        top = self.top
        title = {GalaxyLevel: 'GALAXY', SystemLevel: 'STAR SYSTEM', MoonLevel: 'SURFACE'}[type(top)]
        if isinstance(top, SystemLevel) and top.focus:
            title = 'PLANET'
        label(cr, title, 34, 36, 15, .95, (.92, .88, 1), align='left', spacing=6)
        label(cr, '  /  '.join(p for p, _ in self.path()), 34, 62, 8.5, .6, (.82, .78, .95), 'Orbitron', 500, 2.5, 'left')
        hint = {GalaxyLevel: 'click a star system to fly in', SystemLevel: 'click a world · click a moon to land · Esc or scroll down to go back',
                MoonLevel: 'click a place on the surface · Esc or scroll down to leave orbit'}[type(top)]
        label(cr, hint, (self.W - (PANEL_W if self.panel_open() else 0)) / 2, self.H - 24, 9, .4, (.8, .8, .9), 'Rajdhani', 500, 1.5)

    def panel_open(self):
        return isinstance(self.top, MoonLevel) or (isinstance(self.top, SystemLevel) and self.top.focus is not None)

    def pick(self, x, y):
        return None if self.trans else self.top.pick(x, y)


# ---------------------------------------------------------------- window
CSS = b"""
window.orrery { background: #07060b; }
.panel { background: rgba(14,12,24,0.92); border-left: 1px solid rgba(169,155,255,0.35); padding: 22px 20px; }
.panel .kind { font-family: Orbitron; font-size: 10px; letter-spacing: 4px; color: #8a8698; }
.panel .ttl { font-family: Orbitron; font-weight: 600; font-size: 17px; letter-spacing: 4px; color: #efedf5; }
.panel .sub { font-family: Rajdhani; font-size: 13px; letter-spacing: 2px; color: #a99bff; }
.panel .meta { font-family: Rajdhani; font-size: 13px; color: #8a8698; }
.panel list { background: transparent; }
.panel row { padding: 6px 8px; border-radius: 0; color: #c8c5d3; font-family: Rajdhani; font-size: 14px; }
.panel row:hover { background: rgba(169,155,255,0.12); }
.panel button { font-family: Rajdhani; font-weight: 600; letter-spacing: 2px; border-radius: 0; background: transparent; border: 1px solid rgba(200,197,211,0.35); color: #efedf5; padding: 6px 10px; }
.panel button:hover { background: #efedf5; color: #0d0c12; }
.panel button.new { border-color: #a99bff; color: #a99bff; }
.fab { font-family: Rajdhani; font-weight: 600; letter-spacing: 3px; border-radius: 0; background: rgba(14,12,24,0.8); border: 1px solid #a99bff; color: #a99bff; padding: 8px 16px; }
.fab:hover { background: #a99bff; color: #0d0c12; }
"""


class Orrery(Gtk.ApplicationWindow):
    def __init__(self, app):
        super().__init__(application=app, title='Orrery'); self.add_css_class('orrery')
        self.set_default_size(1500, 900)
        prov = Gtk.CssProvider(); prov.load_from_data(CSS); Gtk.StyleContext.add_provider_for_display(Gdk.Display.get_default(), prov, 800)
        self.sc = Scene(); self.sc.on_change = self.sync_panel
        self.area = Gtk.DrawingArea(hexpand=True, vexpand=True); self.area.set_draw_func(lambda a, cr, w, h: self.sc.draw(cr, w, h))
        ov = Gtk.Overlay(); ov.set_child(self.area); self.set_child(ov)
        # floating "+ NEW" for levels without the panel (new planet in a system)
        self.fab = Gtk.Button(label='+ PLANET', css_classes=['fab'], halign=Gtk.Align.END, valign=Gtk.Align.END, margin_end=28, margin_bottom=22)
        self.fab.connect('clicked', lambda _b: self.new_child()); ov.add_overlay(self.fab)
        self.rev = Gtk.Revealer(transition_type=Gtk.RevealerTransitionType.SLIDE_LEFT, halign=Gtk.Align.END, transition_duration=260)
        self.panel = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=10, css_classes=['panel'], width_request=PANEL_W)
        self.p_kind = Gtk.Label(xalign=0, css_classes=['kind'])
        self.p_ttl = Gtk.Label(xalign=0, css_classes=['ttl'], wrap=True); self.p_sub = Gtk.Label(xalign=0, css_classes=['sub'])
        self.p_meta = Gtk.Label(xalign=0, css_classes=['meta'], wrap=True)
        acts = Gtk.Box(spacing=6)
        for lbl, fn in (('OPEN', self.open_folder), ('VS CODE', self.open_code), ('TERMINAL', self.open_term)):
            b = Gtk.Button(label=lbl); b.connect('clicked', lambda _b, fn=fn: fn()); acts.append(b)
        self.p_new = Gtk.Button(label='+ NEW', css_classes=['new']); self.p_new.connect('clicked', lambda _b: self.new_child()); acts.append(self.p_new)
        self.p_pic = Gtk.Picture(content_fit=Gtk.ContentFit.CONTAIN, height_request=300, can_shrink=True)
        self.p_talk = Gtk.Button(label='TALK', css_classes=['new'], halign=Gtk.Align.FILL); self.p_talk.connect('clicked', lambda _b: self.talk())
        self.p_dive = Gtk.Button(label='▼ LAND HERE', halign=Gtk.Align.FILL); self.p_dive.connect('clicked', lambda _b: self.dive())
        self.list = Gtk.ListBox(selection_mode=Gtk.SelectionMode.NONE); self.list.connect('row-activated', self.row_open)
        sw = Gtk.ScrolledWindow(vexpand=True); sw.set_child(self.list)
        close = Gtk.Button(label='✕  BACK', halign=Gtk.Align.START); close.connect('clicked', lambda _b: self.sc.back())
        for w in (close, self.p_kind, self.p_pic, self.p_ttl, self.p_sub, self.p_meta, self.p_talk, acts, self.p_dive, sw):
            self.panel.append(w)
        self.rev.set_child(self.panel); ov.add_overlay(self.rev)
        click = Gtk.GestureClick(button=0); click.connect('pressed', self.on_click); self.area.add_controller(click)
        mot = Gtk.EventControllerMotion(); mot.connect('motion', self.on_motion); self.area.add_controller(mot)
        scr = Gtk.EventControllerScroll(flags=Gtk.EventControllerScrollFlags.VERTICAL | Gtk.EventControllerScrollFlags.DISCRETE); scr.connect('scroll', self.on_scroll); self.area.add_controller(scr)
        key = Gtk.EventControllerKey(); key.connect('key-pressed', self.on_key); self.add_controller(key)
        self.connect('notify::is-active', lambda *a: (self.sc.refresh() if self.is_active() else None, self.schedule()))
        self._tid = 0; self._mx = self._my = 0; self.schedule(); self.sync_panel()
        if os.environ.get('ORRERY_TEST'):
            GLib.timeout_add(900, lambda: (goto(self.sc, os.environ['ORRERY_TEST'], animate=True), self.maximize(), False)[-1])

    def schedule(self):
        if self._tid:
            GLib.source_remove(self._tid); self._tid = 0
        self._tid = GLib.timeout_add(int(1000 / (FPS_ACTIVE if self.is_active() else FPS_IDLE)), self.frame)

    def frame(self):
        surf = self.get_surface()
        if surf and (surf.get_state() & Gdk.ToplevelState.MINIMIZED):
            return GLib.SOURCE_CONTINUE
        self.area.queue_draw(); return GLib.SOURCE_CONTINUE

    def on_motion(self, _c, x, y):
        self._mx, self._my = x, y; o = self.sc.pick(x, y)
        if o is not self.sc.hover:
            self.sc.hover = o; self.area.set_cursor(Gdk.Cursor.new_from_name('pointer' if o else 'default'))

    def on_click(self, g, n, x, y):
        if g.get_current_button() == 3:
            self.sc.back(); return
        o = self.sc.pick(x, y)
        if o is None:
            return
        if n == 2 and isinstance(self.sc.top, MoonLevel):
            self.launch(o.path); return
        self.sc.top.activate(o, (x, y))

    def on_scroll(self, _c, dx, dy):
        if dy > 0:
            self.sc.back()
        elif dy < 0 and self.sc.hover is not None:
            self.sc.top.activate(self.sc.hover, (self._mx, self._my))
        return True

    def on_key(self, _c, kv, kc, st):
        top = self.sc.top
        if kv == Gdk.KEY_Escape:
            self.sc.back()
        elif kv == Gdk.KEY_F11:
            self.unfullscreen() if self.is_fullscreen() else self.fullscreen()
        elif kv in (Gdk.KEY_Left, Gdk.KEY_Right) and top.siblings():
            sib = top.siblings(); cur = top.target(); i = sib.index(cur) if cur in sib else -1
            nxt = sib[(i + (1 if kv == Gdk.KEY_Right else -1)) % len(sib)]
            top.focus_on(nxt) if isinstance(top, SystemLevel) else top.activate(nxt, None)
        elif kv in (Gdk.KEY_Return, Gdk.KEY_KP_Enter):
            self.dive()
        else:
            return False
        return True

    # panel ---------------------------------------------------------
    def target(self):
        return self.sc.top.target()

    def dive(self):
        top = self.sc.top; t = top.target()
        if isinstance(top, SystemLevel) and t is not None and t.kids():
            top.activate(t.kids()[0], (self.sc.W / 2, self.sc.H / 2))

    def sync_panel(self):
        top = self.sc.top; t = top.target(); show = self.sc.panel_open() and t is not None
        self.rev.set_reveal_child(show)
        self.fab.set_visible(isinstance(top, SystemLevel) and top.focus is None)
        if not show:
            return
        word = LEVEL_WORD[min(t.depth, 4)] if t.depth != 3 else FEATURE_WORD[t.kind]
        self.p_kind.set_label(word)
        self.p_ttl.set_label(t.name.upper())
        par = t.parent
        self.p_sub.set_label((f'folder · {t.folder}' if t.depth <= 1 else f'{LEVEL_WORD[par.depth]} · {par.name}') if par else t.folder)
        meta = f'{t.files} files' + (f' · last touched {ago(t.newest)}' if t.newest else ' · untouched')
        if t.total:
            meta += f' · {t.done}/{t.total} tasks done'
        tut = getattr(t, 'tutor', None)
        if tut:
            self.p_kind.set_label('SUBJECT')
            self.p_sub.set_label(f'tutor · {tut}')
            pr = t.progress()
            prog = (f'{pr[0]} / {pr[1]} ayat memorised' if t.meta.get('roadmap') == ['hifz'] else f'{pr[0]} / {pr[1]} roadmap steps done') if pr else ''
            meta = (t.meta.get('desc', '') + '\n' + prog + '\n' + meta).strip()
            pp = t.meta.get('portrait', '')
            self.p_pic.set_filename(pp if os.path.exists(pp) else None); self.p_pic.set_visible(os.path.exists(pp))
            self.p_talk.set_label(f'💬  TALK TO {tut.upper()}'); self.p_talk.set_visible(bool(t.meta.get('channel')))
        else:
            self.p_pic.set_visible(False); self.p_talk.set_visible(False)
        self.p_meta.set_label(meta + '\n' + t.path.replace(HOME, '~'))
        nxt = {1: '+ MOON', 2: '+ FEATURE', 3: '+ FOLDER'}.get(t.depth, '+ FOLDER')
        self.p_new.set_label(nxt)
        self.p_dive.set_visible(False)
        while (row := self.list.get_row_at_index(0)) is not None:
            self.list.remove(row)
        try:
            entries = sorted(os.listdir(t.path), key=lambda e: (not os.path.isdir(os.path.join(t.path, e)), e.lower()))
        except OSError:
            entries = []
        entries = [e for e in entries if not e.startswith('.') and e not in self.sc.skip]
        for e in entries[:300]:
            p = os.path.join(t.path, e); r = Gtk.ListBoxRow(); r.path = p
            r.set_child(Gtk.Label(label=('▸  ' if os.path.isdir(p) else '    ') + e, xalign=0, ellipsize=Pango.EllipsizeMode.END)); self.list.append(r)
        if not entries:
            r = Gtk.ListBoxRow(activatable=False); r.path = None; r.set_child(Gtk.Label(label='empty — use ' + nxt + ' or drop files into the folder', xalign=0, wrap=True)); self.list.append(r)

    def talk(self):
        t = self.target(); u = t and t.meta.get('channel')
        if u: Gio.AppInfo.launch_default_for_uri(u, None)

    def row_open(self, _l, row):
        if row.path:
            self.launch(row.path)

    def launch(self, path):
        try:
            Gio.AppInfo.launch_default_for_uri(Gio.File.new_for_path(path).get_uri(), None)
        except GLib.Error as e:
            print('open failed:', e.message)

    def _dir(self):
        t = self.target()
        return t.path if t else None

    def open_folder(self):
        d = self._dir(); d and self.launch(d)

    def open_code(self):
        d = self._dir(); d and subprocess.Popen(['code', d], start_new_session=True)

    def open_term(self):
        d = self._dir(); d and subprocess.Popen(['kitty', '--directory', d], start_new_session=True)

    def new_child(self):
        top = self.sc.top
        parent = top.S if (isinstance(top, SystemLevel) and top.focus is None) else top.target()
        if parent is None:
            return
        word = {0: 'PLANET', 1: 'MOON', 2: 'FEATURE'}.get(parent.depth, 'FOLDER')
        dlg = Gtk.Window(transient_for=self, modal=True, title='New ' + word.lower(), default_width=380)
        box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=10, css_classes=['panel'])
        ent = Gtk.Entry(placeholder_text='name — this becomes a folder'); ok = Gtk.Button(label='CREATE')
        def make(*_):
            name = ent.get_text().strip().replace('/', '-')
            if name:
                os.makedirs(os.path.join(parent.path, name), exist_ok=True); parent.rescan(); self.sc.changed()
            dlg.close()
        ok.connect('clicked', make); ent.connect('activate', make)
        box.append(Gtk.Label(label=f'NEW {word} IN {parent.name.upper()}', css_classes=['sub'], xalign=0)); box.append(ent); box.append(ok)
        dlg.set_child(box); dlg.present()


class App(Gtk.Application):
    def __init__(self):
        super().__init__(application_id='io.vesper.Orrery', flags=Gio.ApplicationFlags.DEFAULT_FLAGS)

    def do_activate(self):
        w = self.props.active_window or Orrery(self); w.present()


def goto(sc, spec, animate=False):
    """spec: g | s:i | s:i:planet | m:i:planet:moon | m:i:planet:moon:feature"""
    parts = spec.split(':'); kind = parts[0]; idx = [int(x) for x in parts[1:]]
    if kind == 'g' or not sc.systems:
        return
    S = sc.systems[idx[0] % len(sc.systems)]; lvl = SystemLevel(sc, S); sc.stack.append(lvl)
    if len(idx) > 1 and S.kids():
        p = S.kids()[idx[1] % len(S.kids())]; lvl.focus_on(p)
        if kind == 'm' and len(idx) > 2 and p.kids():
            m = p.kids()[idx[2] % len(p.kids())]; ml = MoonLevel(sc, m); sc.stack.append(ml)
            if len(idx) > 3 and m.kids():
                ml.sel = m.kids()[idx[3] % len(m.kids())]
    sc.changed()


def shot(out, spec='g', W=1920, H=1080):
    sc = Scene(); surf = cairo.ImageSurface(cairo.FORMAT_ARGB32, W, H); cr = cairo.Context(surf)
    sc.draw(cr, W, H); goto(sc, spec)
    for _ in range(70):
        sc.draw(cr, W, H)
    t0 = time.monotonic()
    for _ in range(30):
        sc.draw(cr, W, H)
    print(f'{spec}: {(time.monotonic() - t0) / 30 * 1000:.1f} ms/frame')
    surf.write_to_png(out)


if __name__ == '__main__':
    if len(sys.argv) > 2 and sys.argv[1] == '--shot':
        shot(sys.argv[2], *(sys.argv[3:4] or ['g']))
    else:
        App().run([sys.argv[0]])
