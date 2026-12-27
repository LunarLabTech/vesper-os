#!/usr/bin/env python3
"""Fetch Steam play modes (single-player / co-op / PvP / MMO) for every themed game -> players.js"""
import json, os, re, sys, time, requests
OUT = sys.argv[1]
db = json.load(open(os.path.join(OUT, 'games.json')))
path = os.path.join(OUT, 'players.js'); cur = {}
if os.path.exists(path):
    t = open(path).read(); cur = json.loads(t[t.index('{'):t.rindex('}') + 1])
MAP = [('MMO', 'MMO'), ('Online PvP', 'PVP'), ('PvP', 'PVP'), ('Online Co-op', 'CO-OP'), ('Co-op', 'CO-OP'), ('Multi-player', 'MULTIPLAYER'), ('Single-player', 'SINGLE-PLAYER')]
def modes(cats):
    out = []
    for key, tag in MAP:
        if any(key == c for c in cats) and tag not in out: out.append(tag)
    order = ['SINGLE-PLAYER', 'CO-OP', 'PVP', 'MULTIPLAYER', 'MMO']
    out = sorted(out, key=order.index)
    if 'CO-OP' in out or 'PVP' in out or 'MMO' in out: out = [m for m in out if m != 'MULTIPLAYER']
    return out[:3]
ids = [a for a in db['games'] if a not in cur]
for n, aid in enumerate(ids, 1):
    for attempt in range(5):
        try:
            r = requests.get(f'https://store.steampowered.com/api/appdetails?appids={aid}&filters=categories', timeout=20)
            if r.status_code == 429: time.sleep(60 * (attempt + 1)); continue
            j = (r.json() or {}).get(aid) or {}
            cats = [c['description'] for c in ((j.get('data') or {}).get('categories') or [])] if j.get('success') else []
            cur[aid] = modes(cats); break
        except Exception:
            time.sleep(5)
    time.sleep(1.5)
    if n % 20 == 0 or n == len(ids):
        open(path, 'w').write('window.VESPER_PLAYERS = ' + json.dumps(cur) + ';\n'); print(f'{n}/{len(ids)}', flush=True)
open(path, 'w').write('window.VESPER_PLAYERS = ' + json.dumps(cur) + ';\n')
