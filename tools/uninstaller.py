#!/usr/bin/env python3
"""Undo a Vesper-OS install exactly, from ~/.config/vesper/installed.json."""
import json, os, shutil, subprocess, sys, time
from pathlib import Path
HOME = Path.home(); CFG = HOME / '.config/vesper'; DRY = '--dry-run' in sys.argv

def _retry_writable(fn, path, _exc):
    """rmtree helper: a read-only folder (copied from a disc by an older Vesper) cannot have its files removed; make it writable and try again"""
    os.chmod(os.path.dirname(path), 0o700)
    if os.path.isdir(path) and not os.path.islink(path): os.chmod(path, 0o700)
    fn(path)


def rmtree(p):
    try: shutil.rmtree(p, onexc=_retry_writable)
    except TypeError: shutil.rmtree(p, onerror=_retry_writable)   # Python older than 3.12

def sh(*c):
    print('  ', ' '.join(map(str, c)))
    if not DRY: subprocess.run(list(map(str, c)), capture_output=True)
p = CFG / 'installed.json'
if not p.exists(): sys.exit('Nothing to uninstall (no ~/.config/vesper/installed.json).')
S = json.load(open(p))
if not DRY and input('Remove Vesper-OS and restore your previous settings? [y/N] ').lower() != 'y': sys.exit('Nothing changed.')
print('services'); [sh('systemctl', '--user', 'disable', '--now', u) for u in S.get('units', [])]
print('extensions')
V = 'vesper@vesper-os'
def ext_state(u):
    out = subprocess.run(['gnome-extensions', 'info', u], capture_output=True, text=True).stdout
    return next((l.split(':', 1)[1].strip() for l in out.splitlines() if l.strip().startswith('State:')), '')
# Vesper first, and wait until it has really stopped: while it runs, its side rail hides the Ubuntu dock again
# (switching another extension off briefly restarts every extension loaded after it, Vesper included)
sh('gnome-extensions', 'disable', V)
if not DRY:
    for _ in range(50):
        if ext_state(V) != 'ACTIVE': break
        time.sleep(0.1)
# newest first: switching off the last-loaded extension restarts nothing else (in install order, each one would restart the rest)
for e in reversed([x for x in S.get('extensions', []) if x != V]):
    sh('gnome-extensions', 'disable', e); sh('gnome-extensions', 'uninstall', e)
    d = HOME / '.local/share/gnome-shell/extensions' / e   # 'uninstall' also does nothing for one the shell has not loaded yet
    if d.is_dir() and not DRY: rmtree(d)
for e in S.get('extensions', []): sh('dconf', 'reset', '-f', f"/org/gnome/shell/extensions/{e.split('@')[0]}/")   # their own settings
print('settings')
for k, v in S.get('gsettings', {}).items():
    schema, key = k.split(' ')
    base = ['gsettings'] + (['--schemadir', v['schemadir']] if v.get('schemadir') else [])
    sh(*base, 'reset', schema, key)   # back to the system default; set the old value only if it was something else
    if v['old'] and not DRY and subprocess.run(base + ['get', schema, key], capture_output=True, text=True).stdout.strip() != v['old']:
        sh(*base, 'set', schema, key, v['old'])
print('keyboard shortcuts')
cur = subprocess.run(['gsettings', 'get', 'org.gnome.settings-daemon.plugins.media-keys', 'custom-keybindings'], capture_output=True, text=True).stdout.strip()
lst = [] if cur in ('@as []', '[]', '') else eval(cur.replace('@as ', ''))
sh('gsettings', 'set', 'org.gnome.settings-daemon.plugins.media-keys', 'custom-keybindings', str([x for x in lst if x not in S.get('keybindings', [])]))
for kb in S.get('keybindings', []): sh('dconf', 'reset', '-f', kb)          # the shortcuts' own name/command/binding
sh('dconf', 'reset', '-f', '/org/gnome/shell/extensions/vesper/')          # the Vesper extension's own settings
print('files')
for f in sorted(S.get('files', []), key=len, reverse=True):
    f = Path(f); print('   remove', f)
    if DRY: continue
    if f.is_symlink() or f.is_file(): f.unlink()
    elif f.is_dir():
        try: rmtree(f)
        except OSError as e: print('   could not remove', f, '-', e.strerror, '(delete it by hand)')
print('restoring your backups')
for orig, bak in S.get('backups', {}).items():
    print('  ', bak, '→', orig)
    if not DRY and Path(bak).exists(): Path(orig).parent.mkdir(parents=True, exist_ok=True); shutil.copy2(bak, orig)
def glist(k, txt=None):
    txt = txt if txt is not None else subprocess.run(['gsettings', 'get', 'org.gnome.shell', k], capture_output=True, text=True).stdout.strip()
    return [] if txt in ('@as []', '[]', '') else eval(txt.replace('@as ', ''))
def restore_lists():
    """take Vesper's extensions out of both lists ('disable' does nothing for one the shell has not loaded yet) and give the dock its old state"""
    gone = set(S.get('extensions', [])) | {V}
    en, dis = [x for x in glist('enabled-extensions') if x not in gone], [x for x in glist('disabled-extensions') if x not in gone]
    old = S.get('shell_lists')
    if old:
        DOCK = 'ubuntu-dock@ubuntu.com'; oe, od = glist('', old['enabled-extensions']), glist('', old['disabled-extensions'])
        if DOCK not in od: dis = [x for x in dis if x != DOCK]
        if DOCK not in oe: en = [x for x in en if x != DOCK]
        elif DOCK not in en: en.append(DOCK)
    sh('gsettings', 'set', 'org.gnome.shell', 'enabled-extensions', str(en))
    sh('gsettings', 'set', 'org.gnome.shell', 'disabled-extensions', str(dis))
print('extension lists'); restore_lists()
print('Vesper data (game library cache, downloads, backups) and empty folders it made')
if not DRY:
    for d in (HOME / '.local/share/vesper', HOME / '.cache/vesper'):
        if d.is_dir():
            try: rmtree(d)
            except OSError as e: print('   could not remove', d, '-', e.strerror, '(delete it by hand)')
    for st in (HOME / '.local/share/systemd/timers').glob('stamp-vesper-*'): st.unlink()
    # folders Vesper made (it records which did not exist before), if they are empty now; deepest first
    for d in sorted(map(Path, S.get('made_dirs', [])), key=lambda q: len(q.parts), reverse=True):
        if d.is_dir() and not any(d.iterdir()): d.rmdir()
    sh('systemctl', '--user', 'daemon-reload'); p.unlink()
print('Done. Log out and back in once. (Kept: your ~/Studio notes and your ~/.config/vesper settings; delete them by hand if you want.)')
