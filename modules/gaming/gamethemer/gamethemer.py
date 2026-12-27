#!/usr/bin/env python3
"""Vesper game themer.

Makes every game fit the Vesper gaming screens. For each game it:
  1. downloads the Steam artwork (cover, hero, logo) once,
  2. pulls an accent palette out of the cover so the UI recolours itself,
  3. turns the cover into green-screen ASCII art for the Terminal screen,
  4. optionally asks a local LLM (any OpenAI-compatible server, e.g. LM Studio or llama.cpp) to write the in-world text
     each screen needs: radio callsign + broadcast, terminal boot lines,
     versus epithet + stats, shard mood line. Falls back to templates.

Output: ~/.local/share/vesper/games/{games.json, games.js, <appid>/...}

  gamethemer.py --scan            themes every installed Steam game (new ones only)
  gamethemer.py --add 1091500 ... adds games by Steam app id (wishlist / not installed yet)
  gamethemer.py --redo <appid>    re-themes one game
"""
import argparse, colorsys, json, os, re, sys, time, glob
import requests
from PIL import Image, ImageOps, ImageFilter

HOME = os.path.expanduser('~')
OUT = os.environ.get('VESPER_GAMES_DIR') or os.path.join(HOME, '.local/share/vesper/games')
# AI is optional: ~/.config/vesper/ai.json {"enabled": true, "url": "http://localhost:1234/v1", "model": "...", "batch_model": "..."}
try: _AI = json.load(open(os.path.join(HOME, '.config/vesper/ai.json')))
except Exception: _AI = {}
LLM = os.environ.get('VESPER_LLM') or (_AI.get('url', 'http://localhost:1234/v1') if _AI.get('enabled') else 'http://127.0.0.1:9')  # port 9 = off -> templates
MODEL = os.environ.get('VESPER_LLM_MODEL') or _AI.get('model', '')
STEAM_ROOTS = [os.path.join(HOME, p) for p in ('.steam/steam', '.local/share/Steam', '.var/app/com.valvesoftware.Steam/data/Steam')]
UA = {'User-Agent': 'vesper-gamethemer/1.0'}
LIBCACHE = [os.path.join(r, 'appcache/librarycache') for r in STEAM_ROOTS]
BATCH_MODEL = os.environ.get('VESPER_LLM_BATCH_MODEL') or _AI.get('batch_model') or MODEL
LOCAL_ART = {'cover': ['library_capsule.jpg', 'library_600x900.jpg'], 'hero': ['library_hero.jpg'], 'logo': ['logo.png'], 'header': ['library_header.jpg', 'header.jpg']}
CDN = ['https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/{id}/{f}',
       'https://cdn.akamai.steamstatic.com/steam/apps/{id}/{f}']
ART = {'cover': ['library_600x900_2x.jpg', 'library_600x900.jpg'], 'hero': ['library_hero.jpg'], 'logo': ['logo.png'], 'header': ['header.jpg']}
ASCII_RAMP = ' .:-=+*#%@'


def log(*a): print('[gamethemer]', *a, flush=True)


# ---------------------------------------------------------------- steam
def library_dirs():
    out = []
    for r in STEAM_ROOTS:
        vdf = os.path.join(r, 'steamapps/libraryfolders.vdf')
        if os.path.exists(vdf):
            for p in re.findall(r'"path"\s+"([^"]+)"', open(vdf, errors='ignore').read()):
                out.append(os.path.join(p, 'steamapps'))
            out.append(os.path.join(r, 'steamapps'))
    return sorted(set(d for d in out if os.path.isdir(d)))


def installed():
    games = {}
    for d in library_dirs():
        for m in glob.glob(os.path.join(d, 'appmanifest_*.acf')):
            t = open(m, errors='ignore').read()
            aid = re.search(r'"appid"\s+"(\d+)"', t); name = re.search(r'"name"\s+"([^"]+)"', t)
            size = re.search(r'"SizeOnDisk"\s+"(\d+)"', t)
            if aid and name and not re.search(r'Proton|Steam Linux Runtime|Steamworks', name.group(1)):
                games[aid.group(1)] = {'name': name.group(1), 'size_gb': round(int(size.group(1)) / 1e9, 1) if size else None}
    return games


def owned():
    """your library. With a Steam Web API key (vesper-gamed writes owned.json) this is exactly what you own right now;
    otherwise every app Steam has library art cached for (incl. some DLC/tools; filtered later)."""
    ids = set()
    try: ids |= {int(x) for x in (json.load(open(os.path.join(OUT, "owned.json"))).get("owned") or {})}   # + family games from the API
    except Exception: pass
    for c in LIBCACHE:
        if os.path.isdir(c): ids |= {int(d) for d in os.listdir(c) if d.isdigit()}
    ids |= {int(x) for x in playtimes()}
    try: ids -= set(json.load(open(os.path.join(OUT, "removed.json")))["removed"])
    except Exception: pass
    return [str(i) for i in sorted(ids)]


def local_art(aid):
    found = {}
    for c in LIBCACHE:
        base = os.path.join(c, aid)
        if not os.path.isdir(base): continue
        files = {}
        for root, _, fs in os.walk(base):
            for f in fs: files.setdefault(f, os.path.join(root, f))
        for key, names in LOCAL_ART.items():
            for n in names:
                if n in files and key not in found: found[key] = files[n]
    return found


def playtimes():
    """minutes played + last played, from Steam's localconfig.vdf (any user)."""
    pt = {}
    for r in STEAM_ROOTS:
        for f in glob.glob(os.path.join(r, 'userdata/*/config/localconfig.vdf')):
            t = open(f, errors='ignore').read()
            for m in re.finditer(r'"(\d+)"\s*\{([^{}]*"Playtime"[^{}]*)\}', t):
                body = m.group(2)
                p = re.search(r'"Playtime"\s+"(\d+)"', body); l = re.search(r'"LastPlayed"\s+"(\d+)"', body)
                pt[m.group(1)] = {'minutes': int(p.group(1)) if p else 0, 'last': int(l.group(1)) if l else 0}
    return pt


_last = [0.0]
def store_details(aid):
    for attempt in range(6):
        wait = 1.6 - (time.time() - _last[0])
        if wait > 0: time.sleep(wait)
        _last[0] = time.time()
        try:
            r = requests.get(f'https://store.steampowered.com/api/appdetails?appids={aid}&l=en', headers=UA, timeout=20)
            if r.status_code == 429 or r.status_code >= 500: log('store busy, waiting'); time.sleep(60 * (attempt + 1)); continue
            j = (r.json() or {}).get(str(aid)) or {}
            return j['data'] if j.get('success') else {}
        except Exception as e:
            log('store details failed', aid, e); time.sleep(5)
    return {}


def _old_store_details(aid):
    try:
        j = requests.get(f'https://store.steampowered.com/api/appdetails?appids={aid}&l=en', headers=UA, timeout=20).json()[str(aid)]
        return j['data'] if j.get('success') else {}
    except Exception as e:
        log('store details failed', aid, e); return {}


def fetch_art(aid, folder, details):
    got = {}
    import shutil
    for key, src in local_art(aid).items():
        dst = os.path.join(folder, key + os.path.splitext(src)[1])
        if not os.path.exists(dst): shutil.copyfile(src, dst)
        got[key] = dst
    for key, names in ART.items():
        if key in got: continue
        dst = os.path.join(folder, key + os.path.splitext(names[0])[1])
        if os.path.exists(dst) and os.path.getsize(dst) > 2000:
            got[key] = dst; continue
        urls = [c.format(id=aid, f=n) for n in names for c in CDN]
        if key == 'header' and details.get('header_image'): urls.insert(0, details['header_image'])
        if key == 'hero' and details.get('background_raw'): urls.append(details['background_raw'])
        for u in urls:
            try:
                r = requests.get(u, headers=UA, timeout=30)
                if r.ok and len(r.content) > 2000 and r.headers.get('content-type', '').startswith('image'):
                    open(dst, 'wb').write(r.content); got[key] = dst; break
            except Exception:
                pass
    if 'cover' not in got and 'header' in got:        # no portrait art: build one from the header
        im = Image.open(got['header']).convert('RGB'); cov = ImageOps.fit(im, (600, 900), centering=(.5, .5))
        cov.save(os.path.join(folder, 'cover.jpg'), quality=90); got['cover'] = os.path.join(folder, 'cover.jpg')
    if 'hero' not in got and 'header' in got:
        got['hero'] = got['header']
    return got


# ---------------------------------------------------------------- look
def palette(path):
    im = Image.open(path).convert('RGB'); im.thumbnail((160, 160))
    q = im.quantize(colors=12, method=Image.Quantize.MEDIANCUT)
    pal = q.getpalette()[:36]; counts = sorted(q.getcolors(), reverse=True)
    cols = []
    for n, idx in counts:
        r, g, b = pal[idx * 3:idx * 3 + 3]; h, l, s = colorsys.rgb_to_hls(r / 255, g / 255, b / 255)
        cols.append({'rgb': (r, g, b), 'n': n, 'h': h, 'l': l, 's': s})
    total = sum(c['n'] for c in cols)
    # accent: vivid and not tiny; pushed to a UI-friendly lightness
    best = max(cols, key=lambda c: (c['s'] ** 1.2) * (1 - abs(c['l'] - .5) * 1.4) * (min(c['n'] / total, .12) + .03))
    h, s = best['h'], max(.55, min(.95, best['s'] * 1.15))
    hexc = lambda h, l, s: '#%02x%02x%02x' % tuple(int(v * 255) for v in colorsys.hls_to_rgb(h, l, s))
    dark = min(cols, key=lambda c: c['l'])
    return {'accent': hexc(h, .64, s), 'accent_deep': hexc(h, .36, s), 'glow': hexc(h, .78, s * .8),
            'bg': hexc(dark['h'], .07, min(.5, dark['s'])), 'swatches': ['#%02x%02x%02x' % c['rgb'] for c in cols[:6]]}


def dominant(path):
    """the colour that covers the most of the cover (ignoring near-black / near-white), plus a UI-visible version of it."""
    im = Image.open(path).convert('RGB'); im.thumbnail((96, 96))
    q = im.quantize(colors=10, method=Image.Quantize.MEDIANCUT); pal = q.getpalette()
    best = None
    for n, idx in sorted(q.getcolors(), reverse=True):
        r, g, b = pal[idx * 3:idx * 3 + 3]; h, l, s = colorsys.rgb_to_hls(r / 255, g / 255, b / 255)
        if .1 < l < .93 and s > .08: best = (r, g, b, h, l, s); break
    if not best:
        n, idx = max(q.getcolors()); r, g, b = pal[idx * 3:idx * 3 + 3]; h, l, s = colorsys.rgb_to_hls(r / 255, g / 255, b / 255); best = (r, g, b, h, l, s)
    r, g, b, h, l, s = best
    ui = colorsys.hls_to_rgb(h, min(.78, max(.55, l)), min(1, s * 1.1 if s > .15 else s))
    return {'dominant': '#%02x%02x%02x' % (r, g, b), 'dominant_ui': '#%02x%02x%02x' % tuple(int(v * 255) for v in ui)}


def write_colors(db):
    cols = {}
    for aid, g in db['games'].items():
        c = os.path.join(OUT, g.get('art', {}).get('cover', '-'))
        if os.path.exists(c):
            try: cols[aid] = dominant(c)
            except Exception as e: log('colour failed', aid, e)
    open(os.path.join(OUT, 'colors.js'), 'w').write('window.VESPER_COLORS = ' + json.dumps(cols) + ';\n')
    log('colours for', len(cols), 'games')


def ascii_art(path, w=52, h=38):
    im = Image.open(path).convert('L').resize((w * 4, h * 4))
    im = ImageOps.equalize(im).filter(ImageFilter.UnsharpMask(3, 160)).resize((w, h), Image.LANCZOS)
    px = im.load(); ramp = ASCII_RAMP
    return '\n'.join(''.join(ramp[int(px[x, y] / 256 * len(ramp))] for x in range(w)) for y in range(h))


# ---------------------------------------------------------------- words
PROMPT = """You write in-world UI text for a personal gaming launcher called VESPER.
Game: {name}
Store description: {desc}
Genres: {genres}. Developer: {dev}.

Return ONLY a JSON object, no prose, with exactly these keys:
{{
 "tagline": "one evocative line about the game, max 70 chars, no game title",
 "class": "2-3 word genre label in caps, e.g. ACTION RPG",
 "signal": {{"callsign": "4 capital letters inspired by the game", "freq": a number between 88.1 and 107.9 with one decimal,
             "broadcast": "a short in-world radio transmission from inside the game's world, max 80 chars"}},
 "terminal": {{"codename": "short operation codename in caps", "boot": ["4 short lowercase console boot lines themed to the game, each max 38 chars, no trailing dots"]}},
 "versus": {{"epithet": "fighting-game style title for the game, max 4 words, caps", "stats": {{"ACTION": 1-10, "STORY": 1-10, "WORLD": 1-10, "CHAOS": 1-10}}}},
 "shard": {{"mood": "three mood words separated by ' · ' in caps"}}
}}"""


def words(name, details):
    desc = re.sub('<[^>]+>', ' ', details.get('short_description', ''))[:600]
    genres = ', '.join(g['description'] for g in details.get('genres', [])) or 'unknown'
    dev = ', '.join(details.get('developers', [])) or 'unknown'
    try:
        r = requests.post(f'{LLM}/chat/completions', timeout=600, json={
            'model': MODEL, 'temperature': .8, 'max_tokens': 4000,
            'messages': [{'role': 'system', 'content': 'You output strict JSON only. /no_think'},
                         {'role': 'user', 'content': PROMPT.format(name=name, desc=desc, genres=genres, dev=dev)}]})
        m = r.json()['choices'][0]['message']; txt = (m.get('content') or '') if '{' in (m.get('content') or '') else (m.get('content') or '') + (m.get('reasoning_content') or '')
        txt = re.sub(r'<think>.*?</think>', '', txt, flags=re.S)
        j = json.loads(txt[txt.index('{'):txt.rindex('}') + 1])
        j['signal']['freq'] = round(min(107.9, max(88.1, float(j['signal']['freq']))), 1)
        j['terminal']['boot'] = [b.strip().rstrip('.')[:40] for b in j['terminal']['boot']][:4]
        j['versus']['stats'] = {k: max(1, min(10, int(v))) for k, v in j['versus']['stats'].items()}
        j['source'] = 'llm:' + MODEL
        return j
    except Exception as e:
        if 'port=9' not in str(e): log('LLM failed, using template for', name, '-', e)
        cs = ''.join(w[0] for w in re.findall(r'[A-Za-z]+', name)).upper()[:4].ljust(4, 'X')
        return {'tagline': desc[:70] or name, 'class': (genres.split(',')[0] or 'GAME').upper(),
                'signal': {'callsign': cs, 'freq': round(88.1 + (sum(map(ord, name)) % 198) / 10, 1), 'broadcast': 'signal clear · ' + name.lower()},
                'terminal': {'codename': cs, 'boot': ['loading world data', 'checking save slots', 'warming shader cache', 'ready']},
                'versus': {'epithet': 'THE CHALLENGER', 'stats': {'ACTION': 6, 'STORY': 6, 'WORLD': 6, 'CHAOS': 6}},
                'shard': {'mood': 'BOLD · BRIGHT · NEW'}, 'source': 'template'}


def template_words(name, details):
    old = LLM; globals()['LLM'] = 'http://127.0.0.1:9'   # unreachable -> template path, instantly
    try: return words(name, details)
    finally: globals()['LLM'] = old


BATCH_PROMPT = """You write in-world UI text for a personal gaming launcher called VESPER.
For EACH game below return an entry in one JSON object keyed by the game's id.
Each value: {{"tagline": max 70 chars, no title; "class": 2-3 word genre in caps; "callsign": 4 capital letters;
"broadcast": short in-world radio transmission from the game's world, max 80 chars; "codename": short op codename in caps;
"boot": 4 short lowercase console boot lines themed to the game (max 38 chars each); "epithet": fighting-game title, max 4 words, caps;
"stats": {{"ACTION":1-10,"STORY":1-10,"WORLD":1-10,"CHAOS":1-10}}; "mood": three caps mood words joined by ' · '}}
Return ONLY the JSON object.

{games}"""


def words_batch(items):
    txt = '\n'.join(f'id {g["appid"]}: {g["name"]} — {", ".join(g.get("genres", []))} — {g.get("description", "")[:260]}' for g in items)
    r = requests.post(f'{LLM}/chat/completions', timeout=900, json={'model': BATCH_MODEL, 'temperature': .8, 'max_tokens': 900 * len(items) + 1500,
        'messages': [{'role': 'system', 'content': 'You output strict JSON only. /no_think'}, {'role': 'user', 'content': BATCH_PROMPT.format(games=txt)}]})
    m = r.json()['choices'][0]['message']; t = re.sub(r'<think>.*?</think>', '', m.get('content') or '', flags=re.S)
    j = json.loads(t[t.index('{'):t.rindex('}') + 1]); out = {}
    for g in items:
        e = j.get(g['appid']) or j.get(str(g['appid'])) or j.get(g['name'])
        if not e: continue
        try:
            out[g['appid']] = {'tagline': e['tagline'][:90], 'class': e['class'][:24].upper(),
                'signal': {'callsign': re.sub('[^A-Z]', '', e['callsign'].upper())[:4].ljust(4, 'X'), 'freq': g['ui']['signal']['freq'], 'broadcast': e['broadcast'][:100]},
                'terminal': {'codename': e['codename'][:22].upper(), 'boot': [b.strip().rstrip('.')[:40] for b in e['boot']][:4]},
                'versus': {'epithet': e['epithet'][:32].upper(), 'stats': {k: max(1, min(10, int(v))) for k, v in e['stats'].items()}},
                'shard': {'mood': e['mood'][:40].upper()}, 'source': 'llm:' + BATCH_MODEL}
        except Exception as ex:
            log('bad entry', g['name'], ex)
    return out


def fill_words(db, size=4):
    todo = [g for g in sorted(db['games'].values(), key=lambda g: -(g.get('playtime_min') or 0)) if g.get('ui', {}).get('source') == 'template']
    log(len(todo), 'games need LLM text')
    for i in range(0, len(todo), size):
        chunk = todo[i:i + size]
        try:
            res = words_batch(chunk)
        except Exception as e:
            log('batch failed', e); continue
        for aid, ui in res.items(): db['games'][aid]['ui'] = ui
        save(db); log(f'words {min(i + size, len(todo))}/{len(todo)}')


# ---------------------------------------------------------------- main
def load():
    p = os.path.join(OUT, 'games.json')
    return json.load(open(p)) if os.path.exists(p) else {'games': {}}


def save(db):
    os.makedirs(OUT, exist_ok=True)
    db['updated'] = int(time.time())
    json.dump(db, open(os.path.join(OUT, 'games.json'), 'w'), indent=1)
    open(os.path.join(OUT, 'games.js'), 'w').write('window.VESPER_GAMES = ' + json.dumps(db) + ';\n')


def theme(aid, db, name=None, force=False, fast=False):
    g = db['games'].get(aid, {})
    if (g.get('themed') and not force) or aid in db.get('skipped', {}): return False
    d = store_details(aid)
    if d and d.get('type') != 'game' or (not d and fast):
        db.setdefault('skipped', {})[aid] = d.get('type', 'unknown') if d else 'no store page'
        db['games'].pop(aid, None); return False
    folder = os.path.join(OUT, aid); os.makedirs(folder, exist_ok=True)
    name = name or d.get('name') or g.get('name') or aid
    log('theming', aid, name)
    art = fetch_art(aid, folder, d)
    g.update({'appid': aid, 'name': re.sub(r'[™®]', '', name).strip(), 'art': {k: os.path.relpath(v, OUT) for k, v in art.items()},
              'developer': ', '.join(d.get('developers', [])), 'release': d.get('release_date', {}).get('date', ''),
              'description': re.sub('<[^>]+>', ' ', d.get('short_description', '')).strip()})
    if 'cover' in art:
        g['palette'] = palette(art['cover']); g['ascii'] = ascii_art(art['cover'])
    g['genres'] = [x['description'] for x in d.get('genres', [])]
    g['ui'] = template_words(g['name'], d) if fast else words(g['name'], d)
    g['themed'] = int(time.time())
    db['games'][aid] = g
    if not fast: save(db)
    return True


def refresh_install_state(db):
    inst, pt = installed(), playtimes()
    for aid, g in db['games'].items():
        g['installed'] = aid in inst
        if aid in inst and inst[aid]['size_gb']: g['size_gb'] = inst[aid]['size_gb']
        if aid in pt: g['playtime_min'], g['last_played'] = pt[aid]['minutes'], pt[aid]['last']
    return inst


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--scan', action='store_true'); ap.add_argument('--add', nargs='*', default=[])
    ap.add_argument('--redo', nargs='*', default=[])
    ap.add_argument('--owned', action='store_true', help='theme the whole Steam library (fast: art + colours first)')
    ap.add_argument('--words', action='store_true', help='fill LLM text for games that only have template text')
    ap.add_argument('--colors', action='store_true', help='only rewrite colors.js (dominant cover colours)')
    ap.add_argument('--look', action='store_true', help='only recompute colours + ASCII art (no LLM)'); a = ap.parse_args()
    db = load(); inst = refresh_install_state(db)
    if a.colors:
        write_colors(db); return
    if a.look:
        for g in db['games'].values():
            c = os.path.join(OUT, g.get('art', {}).get('cover', '-'))
            if os.path.exists(c): g['palette'] = palette(c); g['ascii'] = ascii_art(c)
        save(db); log('looks refreshed'); return
    if a.owned:
        ids = owned(); log(len(ids), 'apps in the Steam library cache')
        for n, aid in enumerate(ids, 1):
            try:
                theme(aid, db, fast=True)
            except Exception as e:
                log('failed', aid, e)
            if n % 10 == 0: refresh_install_state(db); save(db); log(f'art {n}/{len(ids)} · {len(db["games"])} games · {len(db.get("skipped", {}))} skipped')
        refresh_install_state(db); save(db)
    if a.owned or a.words:
        fill_words(db); save(db); log('done:', len(db['games']), 'games'); return
    todo = [(x, None, False) for x in a.add] + [(x, None, True) for x in a.redo]
    if a.scan or not todo: todo += [(aid, v['name'], False) for aid, v in inst.items()]
    for aid, name, force in todo:
        db['games'].setdefault(aid, {})
        theme(aid, db, name, force)
    refresh_install_state(db); save(db); write_colors(db)
    log('done:', len(db['games']), 'games in', OUT)


if __name__ == '__main__':
    main()
