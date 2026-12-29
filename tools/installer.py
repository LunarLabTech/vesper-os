#!/usr/bin/env python3
"""Vesper-OS installer. Run through ../install.sh.

  install.sh                       interactive: preset, then a checkbox screen per group (+ "Explain an option")
  install.sh --preset light --yes  non-interactive with a preset
  install.sh --only look.fonts,shell.extension --yes
  install.sh --explain gaming.helper   print everything about one option
  install.sh --list                list all options with their default state
  install.sh --dry-run ...         show what would happen, change nothing

Everything it does is recorded in ~/.config/vesper/installed.json so uninstall.sh can undo it exactly.
"""
import argparse, json, os, shutil, subprocess, sys, textwrap, time, urllib.request
from pathlib import Path

import yaml

REPO = Path(__file__).resolve().parent.parent
HOME = Path.home()
SHARE = HOME / '.local/share/vesper'
CFG = HOME / '.config/vesper'
BIN = HOME / '.local/bin'
EXT_UUID = 'vesper@vesper-os'
EXT_DIR = HOME / '.local/share/gnome-shell/extensions' / EXT_UUID
SPEC = yaml.safe_load(open(REPO / 'options.yaml'))
OPTS = {o['id']: o for g in SPEC['groups'] for o in g['options']}
DRY = False
STATE = {'options': [], 'files': [], 'backups': {}, 'gsettings': {}, 'units': [], 'extensions': [], 'keybindings': [], 'version': 1}


# ------------------------------------------------------------------ small helpers
def say(*a): print('\033[38;5;141m✦\033[0m', *a, flush=True)


def sh(*cmd, check=False, quiet=True, **kw):
    if DRY: say('[dry-run]', ' '.join(map(str, cmd))); return subprocess.CompletedProcess(cmd, 0, '', '')
    r = subprocess.run(list(map(str, cmd)), capture_output=quiet, text=True, check=check, **kw)
    if not quiet and r.returncode: PROBLEMS.append(f"{' '.join(map(str, cmd[:2]))}  (exit {r.returncode})")   # visible steps: a failure must not end in 'Done'
    return r


PROBLEMS = []


def backup(p):
    p = Path(p)
    if p.exists() and str(p) not in STATE['backups'] and str(p) not in STATE['files']:   # a file Vesper wrote on an earlier run is not yours to restore
        dst = SHARE / 'backup' / (str(p.relative_to(HOME)).replace('/', '__') + time.strftime('.%Y%m%d-%H%M%S'))
        if not DRY: dst.parent.mkdir(parents=True, exist_ok=True); shutil.copy2(p, dst)
        STATE['backups'][str(p)] = str(dst)


def _retry_writable(fn, path, _exc):
    """rmtree helper: a read-only folder (copied from a disc by an older Vesper) cannot have its files removed; make it writable and try again"""
    os.chmod(os.path.dirname(path), 0o700)
    if os.path.isdir(path) and not os.path.islink(path): os.chmod(path, 0o700)
    fn(path)


def rmtree(p):
    try: shutil.rmtree(p, onexc=_retry_writable)
    except TypeError: shutil.rmtree(p, onerror=_retry_writable)   # Python older than 3.12


def put(src, dst, link=False):
    """copy a file or folder (or symlink it) and remember it for uninstall"""
    src, dst = Path(src), Path(dst)
    if DRY: say('[dry-run] install', src, '→', dst); return
    dst.parent.mkdir(parents=True, exist_ok=True)
    if dst.is_symlink() or dst.is_file(): dst.unlink()
    elif dst.is_dir(): rmtree(dst)
    if link: dst.symlink_to(src)
    elif src.is_dir(): shutil.copytree(src, dst, ignore=shutil.ignore_patterns('__pycache__', '*.pyc'))
    else: shutil.copy2(src, dst)
    if not link: writable(dst)
    STATE['files'].append(str(dst))


def writable(p):
    """copies keep the source's modes: from a read-only disc or stick they would be read-only, and later steps could not write into them"""
    p = Path(p)
    for q in [p, *(p.rglob('*') if p.is_dir() else [])]:
        if not q.is_symlink(): q.chmod(q.stat().st_mode | 0o200)


def gset(schema, key, value, schemadir=None):
    remember(schema, key, schemadir)
    sh(*(['gsettings'] + (['--schemadir', str(schemadir)] if schemadir else [])), 'set', schema, key, value)


def remember(schema, key, schemadir=None):
    """record a setting's current value once, so uninstall.sh can put it back (also for settings vesper-theme changes)"""
    base = ['gsettings'] + (['--schemadir', str(schemadir)] if schemadir else [])
    k = f'{schema} {key}'
    if k not in STATE['gsettings']:
        old = subprocess.run(base + ['get', schema, key], capture_output=True, text=True).stdout.strip()
        STATE['gsettings'][k] = {'old': old, 'schemadir': str(schemadir) if schemadir else None}


def keybinding(name, command, binding):
    path = f'/org/gnome/settings-daemon/plugins/media-keys/custom-keybindings/vesper-{name}/'
    cur = subprocess.run(['gsettings', 'get', 'org.gnome.settings-daemon.plugins.media-keys', 'custom-keybindings'], capture_output=True, text=True).stdout.strip()
    lst = [] if cur in ('@as []', '[]', '') else eval(cur.replace('@as ', ''))
    if path not in lst: lst.append(path)
    sh('gsettings', 'set', 'org.gnome.settings-daemon.plugins.media-keys', 'custom-keybindings', str(lst))
    s = f'org.gnome.settings-daemon.plugins.media-keys.custom-keybinding:{path}'
    sh('gsettings', 'set', s, 'name', name); sh('gsettings', 'set', s, 'command', command); sh('gsettings', 'set', s, 'binding', binding)
    STATE['keybindings'].append(path)


def desktop_entry(name, title, exec_, icon, comment):
    p = HOME / '.local/share/applications' / f'{name}.desktop'
    if not DRY:
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(f'[Desktop Entry]\nType=Application\nName={title}\nComment={comment}\nExec={exec_}\nIcon={icon}\nCategories=Utility;\n')
    STATE['files'].append(str(p))


def user_unit(name, text, enable=True, now=True):
    p = HOME / '.config/systemd/user' / name
    if not DRY: p.parent.mkdir(parents=True, exist_ok=True); p.write_text(text)
    STATE['files'].append(str(p)); STATE['units'].append(name)
    sh('systemctl', '--user', 'daemon-reload')
    if enable: sh('systemctl', '--user', 'enable', *(['--now'] if now else []), name)


def ego_install(uuid):
    """install an extension from extensions.gnome.org for this shell version"""
    ver = subprocess.run(['gnome-shell', '--version'], capture_output=True, text=True).stdout.split()[-1].split('.')[0]
    if (HOME / '.local/share/gnome-shell/extensions' / uuid).exists():
        enable_ext(uuid)
        if uuid not in STATE['extensions']: say(f'{uuid} was already installed; Vesper uses it and leaves it installed on uninstall')
        return
    try:
        info = json.load(urllib.request.urlopen(f'https://extensions.gnome.org/extension-info/?uuid={uuid}&shell_version={ver}', timeout=30))
        z = SHARE / 'cache' / f'{uuid}.zip'
        if not DRY:
            z.parent.mkdir(parents=True, exist_ok=True)
            urllib.request.urlretrieve('https://extensions.gnome.org' + info['download_url'], z)
        sh('gnome-extensions', 'install', '--force', z)
        enable_ext(uuid); STATE['extensions'].append(uuid)
    except Exception as e:
        say(f'could not install {uuid} ({e}); install it later from extensions.gnome.org')


def enable_ext(uuid):
    if 'shell_lists' not in STATE:   # before Vesper turns on the first extension: the lists as they were, for uninstall.sh
        STATE['shell_lists'] = {k: subprocess.run(['gsettings', 'get', 'org.gnome.shell', k], capture_output=True, text=True).stdout.strip()
                                for k in ('enabled-extensions', 'disabled-extensions')}
    cur = subprocess.run(['gsettings', 'get', 'org.gnome.shell', 'enabled-extensions'], capture_output=True, text=True).stdout.strip()
    lst = [] if cur in ('@as []', '[]', '') else eval(cur.replace('@as ', ''))
    if uuid not in lst: lst.append(uuid); sh('gsettings', 'set', 'org.gnome.shell', 'enabled-extensions', str(lst))
    sh('gnome-extensions', 'enable', uuid)   # works now if the shell already knows it, otherwise after the next login


def jwrite(path, data, mode=None, keep=False):
    path = Path(path)
    if keep and path.exists(): return
    if DRY: say('[dry-run] write', path); return
    path.parent.mkdir(parents=True, exist_ok=True); path.write_text(json.dumps(data, indent=1, ensure_ascii=False))
    if mode: path.chmod(mode)


# ------------------------------------------------------------------ the steps, one per option (in this order)
def step_look_fonts(ctx):
    put(REPO / 'modules/gaming/library/fonts', SHARE / 'fonts')
    put(REPO / 'modules/gaming/library/fonts', HOME / '.local/share/fonts/vesper')
    sh('fc-cache', '-f', HOME / '.local/share/fonts/vesper')


def step_look_themes(ctx):
    put(REPO / 'modules/themes', SHARE / 'themes')
    put(SHARE / 'themes/vesper-theme', BIN / 'vesper-theme', link=True)
    # Theme Studio: the same themes, mixed part by part or with your own colours (GTK4 + libadwaita)
    put(SHARE / 'themes/theme-studio', BIN / 'theme-studio', link=True)
    desktop_entry('vesper-theme-studio', 'Theme Studio', BIN / 'theme-studio', 'preferences-color',
                  'Mix the Vesper themes part by part, or pick your own colours')


def step_look_wallpaper_stills(ctx):
    v = SHARE / 'venv'
    sh('python3', '-m', 'venv', v)
    sh(v / 'bin/pip', 'install', '-q', 'playwright', quiet=False)
    sh(v / 'bin/python', '-m', 'playwright', 'install', 'chromium', quiet=False)
    STATE['files'].append(str(v))


def step_look_gtk_colours(ctx):
    for d in ('gtk-3.0', 'gtk-4.0'): backup(HOME / f'.config/{d}/gtk.css'); STATE['files'].append(str(HOME / f'.config/{d}/gtk.css'))
    # vesper-theme writes those gtk.css files and sets these three
    remember('org.gnome.desktop.interface', 'gtk-theme'); remember('org.gnome.desktop.interface', 'accent-color')
    remember('org.gnome.desktop.wm.preferences', 'titlebar-font')
    gset('org.gnome.desktop.interface', 'color-scheme', 'prefer-dark')
    gset('org.gnome.desktop.interface', 'font-name', "'Inter 10.5'")
    gset('org.gnome.desktop.interface', 'monospace-font-name', "'JetBrains Mono 11'")


def step_look_icons_cursor(ctx):
    gset('org.gnome.desktop.interface', 'icon-theme', "'Papirus-Dark'")
    gset('org.gnome.desktop.interface', 'cursor-theme', "'Bibata-Modern-Classic'")


def step_look_terminal(ctx):
    backup(HOME / '.config/kitty/kitty.conf')
    put(REPO / 'modules/themes/extras/kitty.conf', HOME / '.config/kitty/kitty.conf')
    STATE['files'].append(str(HOME / '.config/kitty/vesper-theme.conf'))   # written by vesper-theme
    keybinding('terminal', 'kitty', '<Super>Return')


def step_look_blur(ctx): ego_install('blur-my-shell@aunetx')


def step_look_window_effects(ctx):
    for f in ('vesper-glitch.conf', 'vesper-glitch-open.conf'):
        put(REPO / 'modules/themes/extras' / f, HOME / '.config/burn-my-windows/profiles' / f)
    ego_install('burn-my-windows@schneegans.github.com')


def step_shell_extension(ctx):
    put(REPO / 'modules/shell' / EXT_UUID, EXT_DIR)
    sh('glib-compile-schemas', EXT_DIR / 'schemas')
    # the running extension points the normal wallpaper at a still of its scene (overview, lock screen) and hides the Ubuntu dock
    for k in ('picture-uri', 'picture-uri-dark', 'picture-options'): remember('org.gnome.desktop.background', k)
    remember('org.gnome.desktop.screensaver', 'picture-uri')
    enable_ext(EXT_UUID); STATE['extensions'].append(EXT_UUID)
    S = 'org.gnome.shell.extensions.vesper'; sd = EXT_DIR / 'schemas'
    on = lambda o: 'true' if o in ctx['on'] else 'false'
    gset(S, 'wallpaper', on('look.wallpaper-live'), sd)
    gset(S, 'desktop-widgets', on('shell.widgets'), sd)
    gset(S, 'game-rail', on('shell.side-rail'), sd)
    gset(S, 'sounds', on('shell.sounds'), sd)
    put(REPO / 'modules/shell/vesper-sound', BIN / 'vesper-sound')   # one switch for every sound effect (menu: System → Sound effects)
    put(REPO / 'modules/manual', SHARE / 'manual')                  # the illustrated manual (menu: System → Vesper manual)
    put(REPO / 'modules/manual/vesper-manual', BIN / 'vesper-manual')
    gset(S, 'startup-sound', on('shell.startup-sound'), sd)
    if 'shell.home-menu' not in ctx['on']: gset(S, 'home-menu', '[]', sd)
    # the menu: keep only items whose option is installed
    m = json.load(open(REPO / 'modules/shell' / EXT_UUID / 'menu.json'))
    ok = lambda x: not x.get('needs') or x['needs'] in ctx['on']
    m['categories'] = [dict(c, items=[i for i in c['items'] if ok(i)]) for c in m['categories'] if ok(c)]
    txt = json.dumps(m, indent=1, ensure_ascii=False).replace('{study_hall_url}', ctx.get('study_hall_url') or 'https://discord.com/app')
    menu = CFG / 'menu.json'
    if menu.exists(): backup(menu)
    if not DRY: CFG.mkdir(parents=True, exist_ok=True); menu.write_text(txt)
    STATE['files'].append(str(menu))
    watch = [['GAME HELPER', 'vesper-gamed.service']] if 'gaming.helper' in ctx['on'] else []
    jwrite(CFG / 'shell.json', {'_comment': 'watch: services shown on the desktop HUD. pause_hooks / resume_hooks: shell commands run by Pause all jobs and Game Mode.',
                                'watch': watch, 'pause_hooks': [], 'resume_hooks': []}, keep=True)
    if 'shell.gamepad' in ctx['on'] and 'input' not in subprocess.run(['id', '-nG'], capture_output=True, text=True).stdout.split():
        say('Gamepad: your user is not in the "input" group. Run:  sudo usermod -aG input $USER  (then log out and in).')


def step_gaming_library(ctx):
    put(REPO / 'modules/gaming/library', SHARE / 'library')
    put(REPO / 'modules/gaming/gamethemer', SHARE / 'gamethemer')
    if not DRY: (SHARE / 'games').mkdir(parents=True, exist_ok=True)
    put(SHARE / 'games', SHARE / 'library/data', link=True)
    # with Game Mode installed the library opens in the same full-screen window (without pausing jobs); otherwise a browser window
    lib = f'{BIN}/vesper-gamemode view' if 'gaming.gamemode' in ctx['on'] else f'firefox --new-window file://{SHARE}/library/library.html'
    desktop_entry('vesper-library', 'Game library', lib, 'applications-games', 'Your Steam games, Vesper style')
    say('Building your game library in the background (art + colours). It fills in over the next minutes.')
    sh('systemd-run', '--user', '--unit=vesper-library-first-scan', '/usr/bin/python3', SHARE / 'gamethemer/gamethemer.py', '--owned')


def step_gaming_helper(ctx):
    put(REPO / 'modules/gaming/gamemode/vesper-gamed.py', SHARE / 'bin/vesper-gamed.py')
    if ctx.get('steam_key'): jwrite(CFG / 'steam.json', {'api_key': ctx['steam_key']}, mode=0o600)
    user_unit('vesper-gamed.service', f'[Unit]\nDescription=Vesper game library helper (Play/Stop, achievements, owned games)\n\n[Service]\n'
              f'ExecStart=/usr/bin/python3 {SHARE}/bin/vesper-gamed.py\nRestart=on-failure\n\n[Install]\nWantedBy=default.target\n')


def step_gaming_art_hd(ctx):
    g, d = SHARE / 'gamethemer', SHARE / 'games'
    posts = ''.join(f'ExecStartPost=/usr/bin/python3 {g}/{s}.py {d}\n' for s in ('hdcovers', 'blurs', 'players', 'reviews', 'art_overrides'))
    user_unit('vesper-library-refresh.service', f'[Unit]\nDescription=Vesper game library refresh (new games, HD art, players, reviews)\n\n[Service]\nType=oneshot\n'
              f'ExecStart=/usr/bin/python3 {g}/gamethemer.py --owned\n{posts}ExecStartPost=/usr/bin/python3 {g}/gamethemer.py --colors\n', enable=False)
    user_unit('vesper-library-refresh.timer', '[Unit]\nDescription=Refresh the Vesper game library daily\n\n[Timer]\nOnCalendar=daily\nPersistent=true\n'
              'RandomizedDelaySec=30min\n\n[Install]\nWantedBy=timers.target\n')


def step_gaming_gamemode(ctx):
    put(REPO / 'modules/gaming/gamemode/vesper-gamemode', BIN / 'vesper-gamemode')
    keybinding('gamemode', f'{BIN}/vesper-gamemode toggle', '<Super><Shift>g')


def step_apps_orrery(ctx):
    put(REPO / 'modules/orrery', SHARE / 'orrery')
    desktop_entry('vesper-orrery', 'Orrery', f'/usr/bin/python3 {SHARE}/orrery/orrery.py', f'{SHARE}/orrery/icon.png', 'Browse your folders as a solar system')
    jwrite(CFG / 'orrery.json', {'roots': [{'path': '~/Studio', 'role': 'LEARN', 'hue': [169, 155, 255]},
                                           {'path': '~/Projects', 'role': 'MAKE', 'hue': [190, 120, 255]}]}, keep=True)


def step_apps_coldwave(ctx):
    dst = SHARE / 'coldwave'
    put(REPO / 'modules/coldwave/app', dst / 'app')
    put(REPO / 'modules/coldwave/coldwave', dst / 'coldwave')
    if not DRY: os.chmod(dst / 'coldwave', 0o755)
    sh('python3', REPO / 'modules/coldwave/fetch.py', dst, *(['--no-songs'] if ctx.get('coldwave_no_songs') else []), quiet=False, check=True)
    STATE['files'].append(str(dst / 'electron'))
    sb = dst / 'electron/chrome-sandbox'                               # Electron's sandbox helper must belong to root (Ubuntu blocks the other sandbox)
    if not DRY and sb.exists() and (sb.stat().st_uid != 0 or not sb.stat().st_mode & 0o4000):
        say('Coldwave: Electron needs its sandbox helper owned by root; sudo asks for your password once.')
        sh('sudo', 'sh', '-c', f'chown root:root "{sb}" && chmod 4755 "{sb}"', quiet=False)
    put(dst / 'coldwave', BIN / 'coldwave', link=True)
    p = HOME / '.local/share/applications/coldwave.desktop'           # the rail hides this entry: Coldwave has its own cassette there
    if not DRY:
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(f'[Desktop Entry]\nType=Application\nName=Coldwave\nComment=Music deck on the Vesper rail\nExec={dst}/coldwave --show\n'
                     f'Icon={dst}/app/icon/coldwave.svg\nStartupWMClass=coldwave\nCategories=AudioVideo;Audio;Player;\n')
    STATE['files'].append(str(p))
    user_unit('coldwave.service', f'[Unit]\nDescription=Coldwave music deck (lives on the Vesper rail)\nPartOf=graphical-session.target\nAfter=graphical-session.target\n\n'
              f'[Service]\nExecStart={dst}/coldwave --background\nRestart=on-failure\nRestartSec=4\n\n[Install]\nWantedBy=graphical-session.target\n')
    keybinding('coldwave-deck', f'{dst}/coldwave --deck', '<Super><Shift>m')
    keybinding('coldwave-tidehouse', f'{dst}/coldwave --cmd=tidehouse', '<Super><Shift>o')


def step_study_notebook(ctx):
    jwrite(CFG / 'study.json', {'student_context': ctx.get('student_context') or SPEC_STUDY['student_defaults']['student_context'],
                                'life_rules': ctx.get('life_rules') or SPEC_STUDY['student_defaults']['life_rules'],
                                'language': ctx.get('language') or 'English', 'enabled': ctx.get('tutors') or [t['id'] for t in SPEC_STUDY['tutors']],
                                'channels': {}, 'portraits': {}}, keep=True)
    put(REPO / 'modules/study', SHARE / 'study')


def step_study_tutors(ctx):
    only = ','.join(ctx.get('tutors') or [])
    sh('python3', SHARE / 'study/make_tutors.py', *(['--only', only] if only else []), *(['--hermes'] if 'study.hermes' in ctx['on'] else []), quiet=False)


def step_study_orrery(ctx):
    p = CFG / 'orrery.json'
    if DRY or not p.exists(): return
    c = json.load(open(p))
    if not any(r['path'].rstrip('/').endswith('Studio/Learn') for r in c['roots']):
        c['roots'].insert(0, {'path': '~/Studio/Learn', 'role': 'LEARN', 'hue': [169, 155, 255]}); p.write_text(json.dumps(c, indent=1))


def step_study_faith_islam(ctx): sh('sh', SHARE / 'study/faith-islam/fetch_quran.sh', quiet=False)


def step_ai_local_llm(ctx):
    jwrite(CFG / 'ai.json', {'enabled': True, 'url': ctx.get('llm_url') or 'http://localhost:1234/v1', 'model': ctx.get('llm_model') or ''})


MAYBE_MADE = ['.config/gtk-3.0', '.config/gtk-4.0', '.config/kitty', '.config/burn-my-windows/profiles', '.config/burn-my-windows',
              '.config/systemd/user', '.config/systemd', '.local/bin', '.local/share/applications', '.local/share/fonts',
              '.local/share/gnome-shell/extensions', '.local/share/gnome-shell', '.local/share/systemd/timers', '.local/share/systemd']
ORDER = ['look.fonts', 'look.themes', 'look.wallpaper-stills', 'look.gtk-colours', 'look.icons-cursor', 'look.terminal', 'look.blur', 'look.window-effects',
         'shell.extension', 'gaming.library', 'gaming.helper', 'gaming.art-hd', 'gaming.gamemode', 'apps.orrery', 'apps.coldwave',
         'study.notebook', 'study.tutors', 'study.orrery', 'study.faith-islam', 'ai.local-llm']
SPEC_STUDY = yaml.safe_load(open(REPO / 'modules/study/tutors.yaml'))


# ------------------------------------------------------------------ choosing
def resolve(on):
    """turn on everything the chosen options require; return (set, list of auto-added)"""
    on, added = set(on), []
    changed = True
    while changed:
        changed = False
        for o in list(on):
            for r in OPTS[o].get('requires', []):
                if r not in on: on.add(r); added.append((r, o)); changed = True
    return on, added


def preset(name):
    p = SPEC['presets'][name]
    if 'only' in p: return set(p['only'])
    return {o for o, d in OPTS.items() if d.get('default')} - set(p.get('disable', []))


def explain(oid):
    o = OPTS[oid]
    parts = [f"{o['title']}  [{oid}]", '', 'WHAT IT DOES', o['what'], '', 'WHAT IT CHANGES', o['changes'], '', 'WHAT IT NEEDS', o['needs'],
             '', 'HOW HEAVY', o['cost'], '', 'HOW TO UNDO', o['undo']]
    if o.get('requires'): parts += ['', 'ALSO TURNS ON', ', '.join(o['requires'])]
    if o.get('packages'): parts += ['', 'APT PACKAGES', ' '.join(o['packages'])]
    parts += ['', 'Still unsure? Paste this text into any AI assistant and ask whether you need it on your computer.']
    return '\n'.join(textwrap.fill(x, 74) if len(x) > 74 else x for x in parts)


class UI:
    """whiptail when available, plain prompts otherwise"""
    def __init__(self): self.wt = shutil.which('whiptail') and sys.stdin.isatty()

    def _wt(self, *a):
        r = subprocess.run(['whiptail', '--backtitle', 'Vesper-OS installer', *a], stderr=subprocess.PIPE, text=True)
        return r.returncode, r.stderr.strip()

    def msg(self, title, text):
        if self.wt: self._wt('--title', title, '--scrolltext', '--msgbox', text, '24', '80')
        else: print(f'\n== {title} ==\n{text}\n'); input('[Enter] ')

    def menu(self, title, text, items):
        if self.wt:
            rc, out = self._wt('--title', title, '--menu', text, '22', '80', '12', *[x for k, v in items for x in (k, v)])
            return out if rc == 0 else None
        print(f'\n== {title} ==\n{text}')
        for i, (k, v) in enumerate(items, 1): print(f'  {i}) {v}')
        a = input('> ').strip()
        return items[int(a) - 1][0] if a.isdigit() and 0 < int(a) <= len(items) else None

    def checklist(self, title, text, items):
        if self.wt:
            rc, out = self._wt('--title', title, '--separate-output', '--checklist', text, '24', '80', '14',
                               *[x for k, v, s in items for x in (k, v[:60], 'ON' if s else 'OFF')])
            return set(out.split()) if rc == 0 else None
        print(f'\n== {title} ==\n{text}')
        res = set()
        for k, v, s in items:
            a = input(f'  [{"Y/n" if s else "y/N"}] {v}  ({k}) ? ').strip().lower()
            if (a == '' and s) or a.startswith('y'): res.add(k)
        return res

    def ask(self, title, text, default=''):
        if self.wt:
            rc, out = self._wt('--title', title, '--inputbox', text, '12', '80', default)
            return out if rc == 0 else default
        a = input(f'{text} [{default}] ').strip(); return a or default

    def yes(self, title, text):
        if self.wt: return self._wt('--title', title, '--yesno', text, '16', '80')[0] == 0
        return input(f'{text} [y/N] ').strip().lower().startswith('y')


def interactive(start):
    ui, on = UI(), set(start)
    ui.msg('Welcome', 'Vesper turns Ubuntu GNOME into a game-console style desktop with a game library, a learning '
           'system and an optional AI study team.\n\nEvery part is optional. Each checkbox has a full explanation '
           '(what it does, what it changes, what it needs, how heavy it is, how to undo it): choose "Explain an option" in any group.\n\n'
           'Tip: if anything is unclear, copy the explanation into an AI assistant (ChatGPT, Claude, Gemini, a local model) and ask '
           '"should I turn this on for my computer?". The file options.yaml in the repo has all of them in one place.')
    p = ui.menu('Start from a preset', 'Pick a starting point. You can change every single box afterwards.',
                [(k, f"{v['title']} — {v['what'][:52]}") for k, v in SPEC['presets'].items()])
    if p: on = preset(p)
    for g in SPEC['groups']:
        while True:
            act = ui.menu(g['title'], f"{sum(o['id'] in on for o in g['options'])} of {len(g['options'])} options on.",
                          [('choose', 'Choose options (checkboxes)'), ('explain', 'Explain an option'), ('next', 'Next group →')])
            if act in (None, 'next'): break
            if act == 'choose':
                r = ui.checklist(g['title'], 'Space = tick/untick, Enter = done.', [(o['id'], o['title'], o['id'] in on) for o in g['options']])
                if r is not None: on = (on - {o['id'] for o in g['options']}) | r
            else:
                oid = ui.menu('Explain', 'Which option?', [(o['id'], o['title'][:70]) for o in g['options']])
                if oid: ui.msg(OPTS[oid]['title'][:60], explain(oid))
    on, added = resolve(on)
    if added: ui.msg('Also turned on', 'These are needed by options you chose:\n\n' + '\n'.join(f'• {OPTS[r]["title"]}  (for {OPTS[o]["title"][:40]})' for r, o in added))
    ctx = {'on': on}
    if 'gaming.helper' in on:
        ctx['steam_key'] = ui.ask('Steam Web API key (optional)', 'Paste a key from https://steamcommunity.com/dev/apikey to show your exact owned and family games.\n'
                                  'Leave empty to use only what Steam has on this PC. Stored only in ~/.config/vesper/steam.json.')
    if 'study.notebook' in on:
        ctx['student_context'] = ui.ask('About you (for the tutors)', 'One or two sentences: what you study and why.', SPEC_STUDY['student_defaults']['student_context'])
        ctx['language'] = ui.ask('Language', 'Which language should tutors use?', 'English')
    if 'study.tutors' in on:
        r = ui.checklist('Tutors', 'Which tutors do you want?', [(t['id'], f"{t['name']} — {t['subject']}", t['id'] != 'faith') for t in SPEC_STUDY['tutors']])
        ctx['tutors'] = sorted(r) if r else None
        ctx['study_hall_url'] = ui.ask('Lead tutor link (optional)', 'A link that opens your lead tutor chat (e.g. a Discord channel). Leave empty to skip.')
    if 'ai.local-llm' in on:
        ctx['llm_url'] = ui.ask('Local LLM server', 'OpenAI-compatible URL of your model server:', 'http://localhost:1234/v1')
        ctx['llm_model'] = ui.ask('Model name', 'Model id to use (as your server lists it):', '')
    pk = sorted({p for o in on for p in OPTS[o].get('packages', [])})
    summary = '\n'.join(f"• {OPTS[o]['title'][:70]}" for o in sorted(on, key=lambda x: list(OPTS).index(x)))
    if not ui.yes('Ready', f'{len(on)} options will be installed:\n\n{summary}\n\nAPT packages (needs your password once): {" ".join(pk) or "none"}\n\nInstall now?'):
        sys.exit('Nothing changed.')
    return ctx


# ------------------------------------------------------------------ main
def main():
    global DRY
    ap = argparse.ArgumentParser(description='Vesper-OS installer')
    ap.add_argument('--preset', choices=list(SPEC['presets'])); ap.add_argument('--only'); ap.add_argument('--yes', action='store_true')
    ap.add_argument('--explain'); ap.add_argument('--list', action='store_true'); ap.add_argument('--dry-run', action='store_true')
    a = ap.parse_args(); DRY = a.dry_run
    if a.explain: print(explain(a.explain)); return
    if a.list:
        for g in SPEC['groups']:
            print(f"\n{g['title']}")
            for o in g['options']: print(f"  [{'x' if o.get('default') else ' '}] {o['id']:24} {o['title']}")
        return
    start = set(a.only.split(',')) if a.only else preset(a.preset or 'full')
    if a.yes:
        on, added = resolve(start)
        for r, o in added: say(f'also turning on {r} (needed by {o})')
        ctx = {'on': on}
    else:
        ctx = interactive(start); on = ctx['on']
    if not shutil.which('apt-get'):   # Fedora and other non-apt systems: skip only what needs apt packages
        skip = sorted(o for o in on if OPTS[o].get('packages'))
        if skip:
            say('This PC has no apt (Vesper is made on Ubuntu). These options need apt packages and are SKIPPED:')
            for o in skip: say(f"  - {o}: {OPTS[o]['title'][:60]} (needs {' '.join(OPTS[o]['packages'])})")
            on = set(on) - set(skip); gone = set(skip)
            while True:   # an option that needs a skipped one is skipped too
                more = sorted(o for o in on if set(OPTS[o].get('requires', [])) & gone)
                if not more: break
                for o in more: say(f'  - {o}: needs a skipped option'); on.discard(o); gone.add(o)
            ctx['on'] = on
            say('Everything else installs normally.' if on else 'Nothing is left to install.')
            if not on: return
    pk = sorted({p for o in on for p in OPTS[o].get('packages', [])})
    missing = [p for p in pk if subprocess.run(['dpkg', '-s', p], capture_output=True).returncode]
    if missing:
        say('Installing packages:', *missing)
        sh('sudo', 'apt-get', 'install', '-y', *missing, quiet=False)
    prev = CFG / 'installed.json'; old = {}
    if prev.exists() and not DRY:
        old = json.load(open(prev))
        for k in ('files', 'units', 'extensions', 'keybindings'): STATE[k] = old.get(k, [])
        STATE['backups'], STATE['gsettings'] = old.get('backups', {}), old.get('gsettings', {})
        for k in ('shell_lists', 'made_dirs'):
            if k in old: STATE[k] = old[k]
    made = [HOME / d for d in MAYBE_MADE if not (HOME / d).exists()]
    done = []
    try:
        for oid in ORDER:
            if oid in on:
                say('installing', OPTS[oid]['title'])
                globals()['step_' + oid.replace('.', '_').replace('-', '_')](ctx)
                done.append(oid)
    finally:
        # always save the record, also when a step fails: it holds your old settings, which uninstall.sh puts back
        STATE['made_dirs'] = sorted(set(STATE.get('made_dirs', [])) | {str(d) for d in made if d.exists()})
        STATE['options'] = sorted(set(done) | (set(old.get('options', [])) if prev.exists() and not DRY else set()))
        STATE['files'] = sorted(set(STATE['files'])); STATE['units'] = sorted(set(STATE['units']))
        STATE['extensions'] = list(dict.fromkeys(STATE['extensions']))   # install order, uninstall goes newest first; STATE['keybindings'] = sorted(set(STATE['keybindings']))
        if not DRY: jwrite(prev, STATE)
        if len(done) < len([o for o in ORDER if o in on]):
            say('Something went wrong (see the error below). What was installed so far is recorded:')
            say('fix the problem and run ./install.sh again, or run ./uninstall.sh to undo it all.')
    if 'look.themes' in on: sh(BIN / 'vesper-theme', 'vesper', '--no-reload', quiet=False)
    STATE['options'] = sorted(on)   # vesper-theme can make folders too (~/.config/gtk-4.0): record them after it ran
    STATE['made_dirs'] = sorted(set(STATE['made_dirs']) | {str(d) for d in made if d.exists()})
    if not DRY: jwrite(prev, STATE)
    if PROBLEMS:
        say('Installed, but these parts reported a problem (see their messages above):')
        for x in PROBLEMS: say('   ', x)
        say('Fix it and run ./install.sh again (it keeps your settings), or ./uninstall.sh to undo everything.')
        sys.exit(1)
    say('Done. Log out and back in once to load the new shell.')
    say('Change anything later: rerun ./install.sh (it keeps your settings) or ./uninstall.sh to remove everything.')


if __name__ == '__main__':
    main()
