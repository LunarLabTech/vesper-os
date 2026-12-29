#!/usr/bin/env python3
"""Coldwave icon: Tidehouse's moon over the sea, the lighthouse beam, one cold wave. Vector (pycairo) -> SVG + PNG sizes + ICO."""
import cairo, math, sys, io
from pathlib import Path
OUT = Path(sys.argv[1] if len(sys.argv) > 1 else "out"); OUT.mkdir(parents=True, exist_ok=True)
ACC, ACC2, HI = (0.663, 0.608, 1.0), (0.486, 0.361, 1.0), (0.94, 0.92, 1.0)

def squircle(c, x, y, w, h, r):
    c.new_sub_path()
    for cx, cy, a in ((x + w - r, y + r, -90), (x + w - r, y + h - r, 0), (x + r, y + h - r, 90), (x + r, y + r, 180)):
        c.arc(cx, cy, r, math.radians(a), math.radians(a + 90))
    c.close_path()

def draw(c, S, small=False):
    c.scale(S / 512, S / 512)
    m = 16 if not small else 8
    squircle(c, m, m, 512 - 2 * m, 512 - 2 * m, 116); c.save(); c.clip_preserve()
    g = cairo.LinearGradient(0, m, 0, 512 - m); g.add_color_stop_rgb(0, .16, .11, .32); g.add_color_stop_rgb(.6, .07, .06, .15); g.add_color_stop_rgb(1, .035, .03, .08)
    c.set_source(g); c.fill()
    HZ = 322
    # stars
    if not small:
        for x, y, r in ((92, 96, 3.2), (160, 150, 2.2), (410, 84, 2.6), (446, 196, 2), (220, 72, 2), (70, 210, 1.8)):
            c.arc(x, y, r, 0, 2 * math.pi); c.set_source_rgba(*HI, .75); c.fill()
    # lighthouse beam (soft wedge to the right)
    lx, ly = 128, 196
    if not small:
        bg = cairo.LinearGradient(lx, ly, 500, ly - 40); bg.add_color_stop_rgba(0, 1, .93, .78, .55); bg.add_color_stop_rgba(1, 1, .93, .78, 0)
        c.move_to(lx, ly); c.line_to(520, ly - 92); c.line_to(520, ly + 8); c.close_path(); c.set_source(bg); c.fill()
    # moon with synthwave cuts
    mx, my, mr = 318, 196, 96 if not small else 112
    mg = cairo.LinearGradient(0, my - mr, 0, my + mr); mg.add_color_stop_rgb(0, *HI); mg.add_color_stop_rgb(1, .78, .72, 1.0)
    c.save(); c.arc(mx, my, mr, 0, 2 * math.pi); c.clip()
    c.set_source(mg); c.paint()
    if not small:
        for i, (yy, hh) in enumerate(((my + 18, 7), (my + 40, 10), (my + 64, 13))):
            c.rectangle(mx - mr, yy, 2 * mr, hh); c.set_source_rgba(.09, .07, .19, 1); c.fill()
    c.restore()
    # glow around the moon
    rg = cairo.RadialGradient(mx, my, mr * .9, mx, my, mr * 1.7); rg.add_color_stop_rgba(0, *ACC, .28); rg.add_color_stop_rgba(1, *ACC, 0)
    c.arc(mx, my, mr * 1.7, 0, 2 * math.pi); c.set_source(rg); c.fill()
    # sea
    sg = cairo.LinearGradient(0, HZ, 0, 512); sg.add_color_stop_rgb(0, .10, .08, .22); sg.add_color_stop_rgb(1, .03, .025, .07)
    c.rectangle(0, HZ, 512, 512 - HZ); c.set_source(sg); c.fill()
    # lighthouse
    if not small:
        c.move_to(lx - 17, HZ); c.line_to(lx - 9, ly + 14); c.line_to(lx + 9, ly + 14); c.line_to(lx + 17, HZ); c.close_path()
        c.set_source_rgb(.05, .045, .1); c.fill()
        c.rectangle(lx - 12, ly - 2, 24, 16); c.set_source_rgb(.05, .045, .1); c.fill()
        lg = cairo.RadialGradient(lx, ly + 5, 1, lx, ly + 5, 26); lg.add_color_stop_rgba(0, 1, .95, .82, 1); lg.add_color_stop_rgba(1, 1, .9, .7, 0)
        c.arc(lx, ly + 5, 26, 0, 2 * math.pi); c.set_source(lg); c.fill()
        c.rectangle(lx - 7, ly + 1, 14, 9); c.set_source_rgb(1, .95, .84); c.fill()
    # moon glitter path: dashes on the water
    if not small:
        for k in range(7):
            y = HZ + 12 + k * 14; w = 80 - k * 6 - (k % 2) * 14; a = .85 - k * .09
            c.set_line_width(4 + k * .5); c.set_line_cap(cairo.LINE_CAP_ROUND)
            c.move_to(mx - w / 2 + (k % 3 - 1) * 8, y); c.line_to(mx + w / 2 + (k % 3 - 1) * 8, y); c.set_source_rgba(*HI, a); c.stroke()
    # the cold wave
    wy = 404 if not small else 380
    wg = cairo.LinearGradient(m, 0, 512 - m, 0); wg.add_color_stop_rgb(0, *ACC2); wg.add_color_stop_rgb(.55, *ACC); wg.add_color_stop_rgb(1, .55, .9, 1.0)
    c.move_to(m - 10, wy)
    n, amp, per = 4, 22 if not small else 30, (512 + 20) / 2.5
    for i in range(0, 201):
        x = m - 10 + i / 200 * (532 - 2 * m); c.line_to(x, wy - amp * math.sin((x - m) / per * 2 * math.pi + .6))
    c.set_line_width(26 if not small else 44); c.set_line_cap(cairo.LINE_CAP_ROUND); c.set_line_join(cairo.LINE_JOIN_ROUND); c.set_source(wg); c.stroke()
    c.restore()
    # rim
    squircle(c, m + 1.5, m + 1.5, 512 - 2 * m - 3, 512 - 2 * m - 3, 115); c.set_line_width(3 if not small else 6); c.set_source_rgba(*ACC, .5); c.stroke()

pngs = {}
for S in (16, 24, 32, 48, 64, 128, 256, 512, 1024):
    sf = cairo.ImageSurface(cairo.FORMAT_ARGB32, S, S); draw(cairo.Context(sf), S, small=S <= 32)
    sf.write_to_png(str(OUT / f"icon-{S}.png")); pngs[S] = OUT / f"icon-{S}.png"
sv = cairo.SVGSurface(str(OUT / "coldwave.svg"), 512, 512); draw(cairo.Context(sv), 512); sv.finish()
print("ok", OUT)
