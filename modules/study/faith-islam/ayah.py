#!/usr/bin/env python3
"""Exact Quran text (Tanzil Uthmani) + Sahih International, never from memory.
  python3 ayah.py 2:255        one ayah
  python3 ayah.py 78:1-10      a range
  python3 ayah.py 112          a whole surah
  python3 ayah.py --audio 78:1 recitation link (Al-Husary, Muallim: slow, made for memorising)"""
import os, sys
D = os.path.dirname(os.path.abspath(__file__))
def load(f):
    t = {}
    for l in open(os.path.join(D, f), encoding='utf8'):
        p = l.rstrip('\n').split('|', 2)
        if len(p) == 3 and p[0].isdigit(): t[(int(p[0]), int(p[1]))] = p[2]
    return t
AR, EN = load('quran-uthmani.txt'), load('en.sahih.txt')
BASMALA = AR[(1, 1)]
# Tanzil prefixes the Basmala to ayah 1 of every surah except 1 (where it IS ayah 1) and 9 (none): split it off
for (s_, v_), t in list(AR.items()):
    if v_ == 1 and s_ not in (1, 9) and t.startswith(BASMALA): AR[(s_, v_)] = t[len(BASMALA):].strip()
audio = '--audio' in sys.argv; args = [a for a in sys.argv[1:] if a != '--audio']
if not args: print(__doc__); sys.exit()
for a in args:
    s, _, r = a.partition(':'); s = int(s)
    if r: lo, _, hi = r.partition('-'); lo = int(lo); hi = int(hi or lo)
    else: lo, hi = 1, max(v for (ss, v) in AR if ss == s)
    if lo == 1 and s not in (1, 9): print(f'        ({BASMALA}: said before the surah, not part of ayah 1)')
    for v in range(lo, hi + 1):
        if (s, v) not in AR: print(f'{s}:{v} does not exist'); continue
        print(f'[{s}:{v}] {AR[(s, v)]}\n        {EN.get((s, v), "")}')
        if audio: print(f'        audio: https://everyayah.com/data/Husary_Muallim_128kbps/{s:03d}{v:03d}.mp3')
