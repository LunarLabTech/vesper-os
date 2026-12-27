# Porting to other GNOME versions

Vesper's shell extension targets **GNOME Shell 50** (Ubuntu 26.04). Everything outside the extension (themes for apps,
game library, Orrery, study system) works on any recent GNOME.

To try another shell version:
1. Add the version to `"shell-version"` in `modules/shell/vesper@vesper-os/metadata.json`.
2. Log in and watch for errors: `journalctl --user -f -o cat /usr/bin/gnome-shell | grep -i vesper`.
3. Usual breakages between versions: renamed `St`/`Clutter` properties (e.g. `vertical` → `orientation`), panel/dash internals
   used by `gamerail.js` and `railstatus.js`, and quick-settings internals. Each part fails safely: if the rail cannot start,
   the normal dock and top bar stay.
4. Ask an AI assistant with `AI_GUIDE.md` and the error log; most fixes are a few lines.
