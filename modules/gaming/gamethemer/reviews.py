#!/usr/bin/env python3
"""Review score for every themed game (SteamSpy positive/negative counts, Steam's own label rules) -> reviews.js
   {appid: [label, percent, total, [top user tags]]}"""
import json, os, sys, time, requests
OUT = sys.argv[1]
db = json.load(open(os.path.join(OUT, 'games.json')))
path = os.path.join(OUT, 'reviews.js'); cur = {}
if os.path.exists(path):
    t = open(path).read(); cur = json.loads(t[t.index('{'):t.rindex('}') + 1])
def label(p, n):
    if n < 10: return ''
    if p >= 80: return 'Overwhelmingly Positive' if p >= 95 and n >= 500 else 'Very Positive' if n >= 50 else 'Positive'
    if p >= 70: return 'Mostly Positive'
    if p >= 40: return 'Mixed'
    if p >= 20: return 'Mostly Negative'
    return 'Overwhelmingly Negative' if n >= 500 else 'Very Negative' if n >= 50 else 'Negative'
ids = [a for a in db['games'] if a not in cur]
for n, aid in enumerate(ids, 1):
    for attempt in range(4):
        try:
            j = requests.get(f'https://steamspy.com/api.php?request=appdetails&appid={aid}', timeout=25).json()
            pos, neg = int(j.get('positive') or 0), int(j.get('negative') or 0); tot = pos + neg
            pct = round(100 * pos / tot) if tot else None
            tags = list(j['tags'].keys())[:5] if isinstance(j.get('tags'), dict) else []
            cur[aid] = [label(pct, tot) if tot else '', pct, tot, tags]; break
        except Exception:
            time.sleep(5)
    time.sleep(1.05)
    if n % 25 == 0 or n == len(ids):
        open(path, 'w').write('window.VESPER_REVIEWS = ' + json.dumps(cur) + ';\n'); print(f'{n}/{len(ids)}', flush=True)
open(path, 'w').write('window.VESPER_REVIEWS = ' + json.dumps(cur) + ';\n')
