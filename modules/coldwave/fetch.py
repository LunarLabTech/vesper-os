#!/usr/bin/env python3
"""Coldwave installer helper: downloads Electron (pinned, sha256-checked) and the free demo songs
(Wikimedia Commons, sha1-checked against demo-songs.json). One download at a time; resumes cleanly.

  fetch.py DEST            DEST = the installed Coldwave folder (it holds app/)
  fetch.py DEST --no-songs Electron only
"""
import hashlib, json, os, shutil, sys, time, urllib.request, zipfile
from pathlib import Path

ELECTRON = "45.2.3"
ELECTRON_SHA256 = "a87fe741f6d121285117e574da6c9a2e65210d410123bbc04713b099add0263b"
UA = "VesperColdwaveInstaller/1.0 (https://github.com/LunarLabTech/vesper-os)"

def get(url, dst, tries=6):
    for k in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=60) as r, open(str(dst) + ".part", "wb") as f: shutil.copyfileobj(r, f, 1 << 20)
            os.replace(str(dst) + ".part", dst); return True
        except Exception as e:
            wait = 20 * (k + 1); print(f"   {e}; again in {wait} s", flush=True); time.sleep(wait)
    return False

def digest(p, algo):
    h = hashlib.new(algo)
    with open(p, "rb") as f:
        for b in iter(lambda: f.read(1 << 20), b""): h.update(b)
    return h.hexdigest()

def electron(dest):
    out = dest / "electron"
    if (out / "electron").exists() and (out / "version").read_text().strip() == ELECTRON: print("✦ Electron already there"); return
    z = dest / f"electron-v{ELECTRON}.zip"
    print(f"✦ downloading Electron {ELECTRON} (~110 MB)", flush=True)
    if not get(f"https://github.com/electron/electron/releases/download/v{ELECTRON}/electron-v{ELECTRON}-linux-x64.zip", z): sys.exit("Electron download failed")
    if digest(z, "sha256") != ELECTRON_SHA256: z.unlink(); sys.exit("Electron download has the wrong checksum: removed it, nothing installed")
    shutil.rmtree(out, ignore_errors=True)
    with zipfile.ZipFile(z) as zf:
        for m in zf.infolist():
            zf.extract(m, out); mode = (m.external_attr >> 16) & 0o777
            if mode: os.chmod(out / m.filename, mode)
    z.unlink(); print("✦ Electron ready")

def songs(dest):
    lst = json.loads((dest / "app/demo-songs.json").read_text()); ok = 0
    for i, s in enumerate(lst, 1):
        p = dest / "app" / s["file"]; p.parent.mkdir(parents=True, exist_ok=True)
        if p.exists() and digest(p, "sha1") == s["sha1"]: ok += 1; continue
        print(f"✦ song {i}/{len(lst)}  {s['title']}  ({s['size'] / 1e6:.1f} MB, {s['license']})", flush=True)
        if get(s["url"], p) and digest(p, "sha1") == s["sha1"]: ok += 1
        else: p.unlink(missing_ok=True); print("   skipped (download failed or checksum differs); run the installer again later to retry")
        time.sleep(3)                                    # be gentle with Wikimedia
    print(f"✦ {ok} of {len(lst)} demo songs ready")

if __name__ == "__main__":
    dest = Path(sys.argv[1]).expanduser().resolve()
    electron(dest)
    if "--no-songs" not in sys.argv: songs(dest)
