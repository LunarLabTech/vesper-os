#!/usr/bin/env python3
"""Download high-res portrait covers (library_600x900_2x, 1200x1800) for every game -> <appid>/cover_hd.jpg + covers.js"""
import json, os, sys, requests, concurrent.futures as cf
from PIL import Image
OUT = sys.argv[1]
db = json.load(open(os.path.join(OUT, 'games.json')))
UA = {'User-Agent': 'vesper-gamethemer/1.0'}
BASES = ['https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/{a}/{f}', 'https://cdn.akamai.steamstatic.com/steam/apps/{a}/{f}', 'https://steamcdn-a.akamaihd.net/steam/apps/{a}/{f}']
def get(aid):
    dst = os.path.join(OUT, aid, 'cover_hd.jpg')
    if os.path.exists(dst): return aid, dst
    for f in ('library_600x900_2x.jpg', 'library_600x900.jpg'):
        for b in BASES:
            try:
                r = requests.get(b.format(a=aid, f=f), headers=UA, timeout=25)
                if r.ok and r.headers.get('content-type', '').startswith('image') and len(r.content) > 5000:
                    os.makedirs(os.path.dirname(dst), exist_ok=True); open(dst, 'wb').write(r.content)
                    w, h = Image.open(dst).size
                    if w >= 500 and abs(h / w - 1.5) < .05: return aid, dst
                    os.remove(dst)
            except Exception:
                pass
    return aid, None
def asset_urls(ids):
    """hashed asset names for newer games, from Steam's public store-browse API"""
    out = {}
    for i in range(0, len(ids), 40):
        q = json.dumps({'ids': [{'appid': int(a)} for a in ids[i:i + 40]], 'context': {'language': 'english', 'country_code': 'US'}, 'data_request': {'include_assets': True}})
        try:
            j = requests.get('https://api.steampowered.com/IStoreBrowseService/GetItems/v1/', params={'input_json': q}, headers=UA, timeout=30).json()
            for it in j['response'].get('store_items', []):
                a = it.get('assets') or {}; fmt = a.get('asset_url_format'); f = a.get('library_capsule_2x') or a.get('library_capsule')
                if fmt and f: out[str(it['appid'])] = 'https://shared.akamai.steamstatic.com/store_item_assets/' + fmt.replace('${FILENAME}', f)
        except Exception as e:
            print('asset api', e)
    return out
res = {}
with cf.ThreadPoolExecutor(8) as ex:
    for aid, p in ex.map(get, list(db['games'])):
        if p: res[aid] = os.path.relpath(p, OUT)
miss = [a for a in db['games'] if a not in res]
for aid, url in asset_urls(miss).items():
    dst = os.path.join(OUT, aid, 'cover_hd.jpg')
    try:
        r = requests.get(url, headers=UA, timeout=25)
        if r.ok and len(r.content) > 5000:
            open(dst, 'wb').write(r.content); w, h = Image.open(dst).size
            if w >= 500: res[aid] = os.path.relpath(dst, OUT)
            else: os.remove(dst)
    except Exception:
        pass
open(os.path.join(OUT, 'covers.js'), 'w').write('window.VESPER_COVERS = ' + json.dumps(res) + ';\n')
print(len(res), 'of', len(db['games']), 'games have HD covers')
