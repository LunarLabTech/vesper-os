#!/usr/bin/env python3
"""vesper-gamed: a tiny local helper so the Vesper game library can act like the Steam client.

Listens on 127.0.0.1:47631 only (nothing reachable from the network).
  GET /status                 -> {"running": appid or null, "since": unix time}
  GET /play?appid=N           -> asks Steam to start (or install) the game
  GET /stop?appid=N           -> stops the running game the way Steam's STOP does (TERM the game's process tree, KILL leftovers)
  GET /achievements?appid=N   -> the game's achievements: name, description, icon, unlocked + when, global rarity
  GET /summary                -> unlocked / total per game, for badges in the list
  GET /sync                   -> refresh the owned-games list now
Achievements come from Steam's own local files (appcache/stats), so they work offline and need no account access.
Owned games: with a Steam Web API key in ~/.config/vesper/steam.json ({"api_key": "..."}) the exact list of games you own
right now comes from Steam (removed games disappear). Without a key, games in your Steam "Hidden" collection are left out.
Writes ~/.local/share/vesper/games/owned.js for the page.
"""
import glob, json, os, signal, struct, subprocess, sys, threading, time, urllib.parse, urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HOME = os.path.expanduser('~')
STEAM = next((p for p in (f'{HOME}/.steam/steam', f'{HOME}/.local/share/Steam') if os.path.isdir(p)), f'{HOME}/.steam/steam')
LIB = os.environ.get('VESPER_GAMES_DIR', f'{HOME}/.local/share/vesper/games')
CFG = f'{HOME}/.config/vesper/steam.json'
CACHE = f'{HOME}/.cache/vesper/gamed'; os.makedirs(CACHE, exist_ok=True)
PORT = 47631
CDN_ICON = 'https://cdn.akamai.steamstatic.com/steamcommunity/public/images/apps/{app}/{icon}'
ICON = lambda u: f'http://127.0.0.1:{PORT}/icon?u=' + urllib.parse.quote(u, safe='') if u else None   # cached locally, fetched over IPv4

_g = __import__('socket').getaddrinfo                                       # IPv6 to Valve's CDN hangs on this network
__import__('socket').getaddrinfo = lambda *a, **k: [r for r in _g(*a, **k) if r[0] == 2] or _g(*a, **k)


def log(*a): print('[gamed]', *a, flush=True)


# ---------------------------------------------------------------- Steam binary KeyValues
def _kv(buf, i):
    out = {}
    while i < len(buf):
        t = buf[i]; i += 1
        if t == 8: return out, i
        e = buf.index(b'\0', i); k = buf[i:e].decode('utf8', 'replace'); i = e + 1
        if t == 0: v, i = _kv(buf, i)
        elif t == 1: e = buf.index(b'\0', i); v = buf[i:e].decode('utf8', 'replace'); i = e + 1
        elif t in (2, 3, 4, 6): v = struct.unpack_from('<i', buf, i)[0]; i += 4
        elif t in (7, 10): v = struct.unpack_from('<Q', buf, i)[0]; i += 8
        else: break
        out[k] = v
    return out, i


def read_kv(path):
    try: return _kv(open(path, 'rb').read() + b'\x08', 0)[0]
    except Exception: return {}


def account():
    """the logged-in account: (steamid64, accountid)."""
    try:
        t = open(f'{STEAM}/config/loginusers.vdf', encoding='utf8', errors='replace').read()
        import re
        users = re.findall(r'"(7656\d{13})"\s*\{([^}]*)\}', t)
        best = next((u for u in users if '"MostRecent"\t\t"1"' in u[1] or '"MostRecent"		"1"' in u[1]), users[0] if users else None)
        sid = int(best[0]); return sid, sid - 76561197960265728
    except Exception:
        d = sorted(glob.glob(f'{STEAM}/userdata/*'), key=os.path.getmtime)
        acc = int(os.path.basename(d[-1])) if d else 0
        return acc + 76561197960265728, acc


def key():
    try: return json.load(open(CFG)).get('api_key') or None
    except Exception: return None


def get_json(url, timeout=20):
    with urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'vesper-gamed/1.0'}), timeout=timeout) as r:
        return json.loads(r.read())


# ---------------------------------------------------------------- running game / play / stop
def procs():
    out = {}
    for p in os.listdir('/proc'):
        if not p.isdigit(): continue
        try:
            cmd = open(f'/proc/{p}/cmdline', 'rb').read().split(b'\0')
            ppid = int(open(f'/proc/{p}/stat').read().rsplit(')', 1)[1].split()[1])
            out[int(p)] = (ppid, [c.decode('utf8', 'replace') for c in cmd if c])
        except Exception: pass
    return out


def running():
    """Steam starts every game under its 'reaper' with 'SteamLaunch AppId=N'."""
    for pid, (ppid, cmd) in procs().items():
        if cmd and cmd[0].endswith('reaper') and 'SteamLaunch' in cmd:
            for c in cmd:
                if c.startswith('AppId='):
                    try: since = os.stat(f'/proc/{pid}').st_mtime
                    except Exception: since = time.time()
                    return int(c[6:]), pid, since
    return None, None, None


def tree(root, ps):
    kids, todo = [], [root]
    while todo:
        p = todo.pop(); c = [k for k, (pp, _) in ps.items() if pp == p]; kids += c; todo += c
    return kids


def stop(appid):
    app, reaper, _ = running()
    if not reaper or (appid and app != appid): return {'ok': False, 'why': 'not running'}
    ps = procs(); kids = tree(reaper, ps)
    for k in kids:
        try: os.kill(k, signal.SIGTERM)
        except Exception: pass
    def finish():
        time.sleep(6)
        for k in tree(reaper, procs()):
            try: os.kill(k, signal.SIGKILL)
            except Exception: pass
    threading.Thread(target=finish, daemon=True).start()
    log('stopped', app); return {'ok': True, 'stopped': app}


def play(appid):
    subprocess.Popen(['xdg-open', f'steam://rungameid/{appid}'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    return {'ok': True}


# ---------------------------------------------------------------- achievements
_rarity = {}
def rarity(app):
    """global unlock % (public Steam data, no account involved), cached for a day."""
    f = f'{CACHE}/rarity_{app}.json'
    if os.path.exists(f) and time.time() - os.path.getmtime(f) < 86400: return json.load(open(f))
    try:
        j = get_json(f'https://api.steampowered.com/ISteamUserStats/GetGlobalAchievementPercentagesForApp/v2/?gameid={app}', 10)
        r = {a['name']: float(a['percent']) for a in j.get('achievementpercentages', {}).get('achievements', [])}
        json.dump(r, open(f, 'w')); return r
    except Exception: return {}


def achievements(app, with_rarity=True):
    sid, acc = account()
    schema = read_kv(f'{STEAM}/appcache/stats/UserGameStatsSchema_{app}.bin').get(str(app), {}).get('stats', {})
    user = read_kv(f'{STEAM}/appcache/stats/UserGameStats_{acc}_{app}.bin').get('cache', {})
    out = []
    for sid_, st in schema.items():
        bits = st.get('bits') if isinstance(st, dict) else None
        if not bits: continue
        u = user.get(sid_, {}) if isinstance(user, dict) else {}
        data = u.get('data', 0) & 0xffffffff if isinstance(u, dict) else 0
        times = u.get('AchievementTimes', {}) if isinstance(u, dict) else {}
        for b, a in bits.items():
            d = a.get('display', {}); nm = d.get('name', {}); de = d.get('desc', {})
            got = bool(data >> int(b) & 1)
            out.append({'id': a.get('name'), 'name': nm.get('english') if isinstance(nm, dict) else nm,
                        'desc': de.get('english', '') if isinstance(de, dict) else de, 'hidden': bool(d.get('hidden')),
                        'icon': ICON(CDN_ICON.format(app=app, icon=d.get('icon'))) if d.get('icon') else None,
                        'icon_gray': ICON(CDN_ICON.format(app=app, icon=d.get('icon_gray'))) if d.get('icon_gray') else None,
                        'unlocked': got, 'when': times.get(b) if got else None})
    # with an API key, Steam's own record is fresher (it includes unlocks made on other PCs)
    k = key()
    if k and out:
        try:
            j = get_json(f'https://api.steampowered.com/ISteamUserStats/GetPlayerAchievements/v1/?key={k}&steamid={sid}&appid={app}', 10)
            live = {a['apiname']: a for a in j.get('playerstats', {}).get('achievements', [])}
            for a in out:
                l = live.get(a['id'])
                if l: a['unlocked'] = bool(l['achieved']); a['when'] = l.get('unlocktime') or a['when']
        except Exception as e: log('live achievements failed', app, e)
    if with_rarity and out:
        r = rarity(app)
        for a in out: a['rarity'] = r.get(a['id'])
    out.sort(key=lambda a: (not a['unlocked'], -(a['when'] or 0), -(a.get('rarity') or 0)))
    return {'appid': app, 'total': len(out), 'unlocked': sum(a['unlocked'] for a in out), 'achievements': out}


def summary():
    res = {}
    for f in glob.glob(f'{STEAM}/appcache/stats/UserGameStatsSchema_*.bin'):
        app = int(f.rsplit('_', 1)[1].split('.')[0])
        a = achievements(app, with_rarity=False)
        if a['total']: res[app] = [a['unlocked'], a['total']]
    return res


# ---------------------------------------------------------------- owned games
def hidden_collection():
    _, acc = account()
    try:
        d = json.load(open(f'{STEAM}/userdata/{acc}/config/cloudstorage/cloud-storage-namespace-1.json'))
        for k, v in d:
            if k == 'user-collections.hidden' and not v.get('is_deleted'):
                return [int(x) for x in json.loads(v['value']).get('added', [])]
    except Exception: pass
    return []


def family_members():
    import re
    _, acc = account()
    try:
        t = open(f'{STEAM}/userdata/{acc}/config/localconfig.vdf', encoding='utf8', errors='replace').read()
        i = t.index('"FamilyGroup"'); blk = t[i:i + 4000]
        return [int(a) + 76561197960265728 for a in re.findall(r'"accountid"\s+"(\d+)"', blk)]
    except Exception: return []


def sync():
    sid, _ = account(); k = key(); data = {'source': 'hidden-collection', 'time': int(time.time()), 'hidden': hidden_collection(), 'owned': None}
    if k:
        try:
            j = get_json(f'https://api.steampowered.com/IPlayerService/GetOwnedGames/v1/?key={k}&steamid={sid}&include_appinfo=1&include_played_free_games=1')
            games = j.get('response', {}).get('games', [])
            if games:
                data.update(source='steam-web-api', owned={g['appid']: {'name': g.get('name'), 'minutes': g.get('playtime_forever', 0),
                                                                         'last': g.get('rtime_last_played', 0)} for g in games})
        except Exception as e: log('owned sync failed', e); data['error'] = str(e)
        # Steam Family: everyone's shareable games show in your library too. Members with private game lists can't be read.
        fam, private = {}, []
        for m in family_members():
            if m == sid: continue
            try:
                j = get_json(f'https://api.steampowered.com/IPlayerService/GetOwnedGames/v1/?key={k}&steamid={m}&include_appinfo=1')
                gs = j.get('response', {}).get('games')
                if gs is None: private.append(m); continue
                for g in gs: fam.setdefault(g['appid'], {'name': g.get('name'), 'minutes': 0, 'last': 0, 'family': True})
            except Exception as e: log('family member failed', m, e)
        if data['owned'] is not None:
            data['mine'] = sorted(data['owned'])          # your own account only (incl. free games still in your library)
            for a, g in fam.items(): data['owned'].setdefault(a, g)
        data['family_private'] = private
    # which "Free To Play"-tagged games are really free (the genre tag is wrong for some paid games); asked once per game, cached
    try:
        fc = f'{LIB}/free_check.json'; free = json.load(open(fc)) if os.path.exists(fc) else {}
        db = json.load(open(f'{LIB}/games.json')); db = db.get('games', db); mine = set(map(str, data.get('mine') or []))
        for k_, g in db.items():
            if k_ in free or k_ in mine or 'Free To Play' not in (g.get('genres') or []): continue
            try:
                j = get_json(f'https://store.steampowered.com/api/appdetails?appids={k_}&filters=basic', 15)
                free[k_] = bool(j[k_]['data'].get('is_free')) if j[k_].get('success') else None
            except Exception: pass
            time.sleep(.4)
        json.dump(free, open(fc, 'w')); data['free'] = [int(k_) for k_, v in free.items() if v]
    except Exception as e: log('free check failed', e)
    open(f'{LIB}/owned.js', 'w').write('window.VESPER_OWNED = ' + json.dumps(data) + ';\n')
    json.dump(data, open(f'{LIB}/owned.json', 'w'))
    log('owned list:', data['source'], len(data['owned'] or {}), 'owned,', len(data['hidden']), 'hidden')
    return {k_: v for k_, v in data.items() if k_ != 'owned'} | {'owned': len(data['owned'] or {})}


# ---------------------------------------------------------------- http
class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_GET(self):
        u = urllib.parse.urlparse(self.path); q = dict(urllib.parse.parse_qsl(u.query))
        app = int(q['appid']) if q.get('appid', '').isdigit() else None
        try:
            if u.path == '/status': a, _, since = running(); r = {'running': a, 'since': since}
            elif u.path == '/play' and app: r = play(app)
            elif u.path == '/stop': r = stop(app)
            elif u.path == '/achievements' and app: r = achievements(app)
            elif u.path == '/summary': r = summary()
            elif u.path == '/sync': r = sync()
            elif u.path == '/icon' and q.get('u', '').startswith('https://cdn.akamai.steamstatic.com/'):
                f = f"{CACHE}/icons/{q['u'].rsplit('/', 2)[-2]}_{q['u'].rsplit('/', 1)[-1]}"; os.makedirs(os.path.dirname(f), exist_ok=True)
                if not os.path.exists(f):
                    with urllib.request.urlopen(urllib.request.Request(q['u'], headers={'User-Agent': 'vesper-gamed/1.0'}), timeout=15) as rr: open(f, 'wb').write(rr.read())
                body = open(f, 'rb').read(); self.send_response(200); self.send_header('Content-Type', 'image/jpeg')
                self.send_header('Access-Control-Allow-Origin', '*'); self.send_header('Cache-Control', 'max-age=31536000'); self.end_headers(); self.wfile.write(body); return
            else: self.send_response(404); self.end_headers(); return
            body = json.dumps(r).encode(); self.send_response(200)
        except Exception as e:
            body = json.dumps({'error': str(e)}).encode(); self.send_response(500)
        self.send_header('Content-Type', 'application/json'); self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Cache-Control', 'no-store'); self.end_headers(); self.wfile.write(body)


def resync_loop():
    while True:
        try: sync()
        except Exception as e: log('sync error', e)
        time.sleep(3 * 3600)


if __name__ == '__main__':
    if sys.argv[1:2] == ['--sync']: print(json.dumps(sync())); sys.exit()
    threading.Thread(target=resync_loop, daemon=True).start()
    log('listening on 127.0.0.1:%d' % PORT)
    ThreadingHTTPServer(('127.0.0.1', PORT), H).serve_forever()
