// Live GPU shader wallpaper. One actor per monitor in the background group.
// Pauses per monitor when it can't be seen (fullscreen/maximized window, overview, lock screen)
// and everywhere when the GPU is busy (games, ComfyUI) or the frame budget is set to 0.
import Clutter from 'gi://Clutter';
import Cogl from 'gi://Cogl';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
const _off = (o, id) => { if (!o || !id) return; try { if (!(o instanceof GObject.Object) || GObject.signal_handler_is_connected(o, id)) o.disconnect(id); } catch (e) {} };   // never disconnect twice (plain JS signal objects: just disconnect)

// Shell.GLSLEffect caches its pipeline per GType, so every shader gets its own class.
const CLASSES = {};

function effectClass(dir, name) {
    if (CLASSES[name]) return CLASSES[name];
    let file = dir.get_child('shaders').get_child(`${name}.glsl`);
    if (!file.query_exists(null)) file = dir.get_child('shaders').get_child('arcade.glsl');
    const txt = new TextDecoder().decode(file.load_contents(null)[1]);
    const [decl, code] = txt.split('// ---- CODE ----');
    const SRC = {decl: decl.replace('// ---- DECLARATIONS ----', ''), code};
    CLASSES[name] = GObject.registerClass({GTypeName: `VesperWall_${name.replace(/[^A-Za-z0-9]/g, '_')}`},
    class extends WallEffect {
        vfunc_build_pipeline() {
            this.add_glsl_snippet(Cogl.SnippetHook.FRAGMENT, SRC.decl, SRC.code, false);
        }
    });
    return CLASSES[name];
}

const WallEffect = GObject.registerClass({GTypeName: 'VesperWallEffect'},
class WallEffect extends Shell.GLSLEffect {
    _init() {
        super._init();
        this._tLoc = this.get_uniform_location('t');
        this._aLoc = this.get_uniform_location('aspect');
    }

    setFrame(t, aspect) {
        this.set_uniform_float(this._tLoc, 1, [t]);
        this.set_uniform_float(this._aLoc, 1, [aspect]);
        this.queue_repaint();
    }
});

function readGpuBusy() {
    for (const card of ['card0', 'card1', 'card2']) {
        try {
            const [ok, data] = GLib.file_get_contents(`/sys/class/drm/${card}/device/gpu_busy_percent`);
            if (ok) return parseInt(new TextDecoder().decode(data));
        } catch (e) {}
    }
    return 0;
}

export class LiveWallpaper {
    constructor(dir, settings) {
        this._settings = settings;
        this._dir = dir;
        this._start = GLib.get_monotonic_time() / 1e6 - 37.0;
        this._t = 0;
        this._last = this._start;
        this._actors = [];
        this._busyCount = 0;
        this._gpuPaused = false;
        this._sigs = [];
        this._sigs.push([Main.layoutManager, Main.layoutManager.connect('monitors-changed', () => this._build())]);
        this._sigs.push([settings, settings.connect('changed', (s, k) => {
            if (k === 'wallpaper' || k === 'wallpaper-scene') this._build();
            if (k === 'wallpaper-fps') this._restartTimer();
        })]);
        this._build();
        this._restartTimer();
        this._checkId = GLib.timeout_add(GLib.PRIORITY_LOW, 1000, () => { this._checkVisibility(); return GLib.SOURCE_CONTINUE; });
    }

    _setStill() {
        // overview, lock screen and login use the normal static wallpaper: point it at a still of the current scene
        const still = this._dir.get_child('stills').get_child(`${this._settings.get_string('wallpaper-scene')}.png`);
        if (!still.query_exists(null)) return;
        const bg = new Gio.Settings({schema_id: 'org.gnome.desktop.background'});
        const uri = still.get_uri();
        if (bg.get_string('picture-uri') !== uri) {
            bg.set_string('picture-uri', uri);
            bg.set_string('picture-uri-dark', uri);
            bg.set_string('picture-options', 'zoom');
        }
        const ss = new Gio.Settings({schema_id: 'org.gnome.desktop.screensaver'});
        if (ss.get_string('picture-uri') !== uri) ss.set_string('picture-uri', uri);
    }

    _build() {
        if (!GLib.getenv('GAMEOS_TEST')) this._setStill();
        for (const a of this._actors) a.actor.destroy();
        this._actors = [];
        if (!this._settings.get_boolean('wallpaper')) return;
        for (const m of Main.layoutManager.monitors) {
            const actor = new St.Widget({x: m.x, y: m.y, width: m.width, height: m.height,
                style: 'background-color: #ff66b8;', reactive: false});
            const Effect = effectClass(this._dir, this._settings.get_string('wallpaper-scene'));
            const effect = new Effect();
            actor.add_effect(effect);
            Main.layoutManager._backgroundGroup.add_child(actor);
            this._actors.push({actor, effect, monitor: m.index, aspect: m.width / m.height, paused: false});
        }
        this._frame(true);
    }

    actorFor(index) {
        return this._actors.find(a => a.monitor === index)?.actor ?? null;
    }

    setForceRun(v) {
        this._force = v;
        this._checkVisibility();
    }

    _isRemote() {
        if (this._remote !== undefined) return this._remote;
        this._remote = false;
        try {
            // the shell runs under the user manager, so ask logind for this user's display session
            const [, out] = GLib.spawn_command_line_sync('sh -c "loginctl show-session $(loginctl show-user $(id -u) -p Display --value) -p Remote --value"');
            this._remote = new TextDecoder().decode(out).trim() === 'yes';
        } catch (e) { log(`vesper: remote check failed: ${e}`); }
        return this._remote;
    }

    _restartTimer() {
        if (this._timer) GLib.source_remove(this._timer);
        this._timer = 0;
        const fps = this._settings.get_int('wallpaper-fps');
        // still image when fps is 0, or in a Remote Desktop session (every animated frame
        // would be re-encoded and streamed over RDP, which makes the whole desktop lag)
        if (fps <= 0 || (this._settings.get_boolean('remote-still') && this._isRemote())) { this._frame(true); return; }
        this._timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, Math.round(1000 / fps), () => { this._frame(false); return GLib.SOURCE_CONTINUE; });
    }

    _frame(force) {
        const now = GLib.get_monotonic_time() / 1e6;
        const dt = Math.min(now - this._last, 0.25);
        this._last = now;
        const anyRunning = this._actors.some(a => !a.paused) && !this._gpuPaused;
        if (anyRunning) this._t += dt * this._settings.get_double('wallpaper-speed');
        for (const a of this._actors) {
            if (force || (!a.paused && !this._gpuPaused)) a.effect.setFrame(this._t + 37.0, a.aspect);
        }
    }

    _coveredMonitors() {
        const covered = new Set();
        const ws = global.workspace_manager.get_active_workspace();
        for (const w of global.display.get_tab_list(Meta.TabList.NORMAL_ALL, ws)) {
            if (w.minimized) continue;
            const max = typeof w.is_maximized === 'function' ? w.is_maximized()
                : (w.get_maximized && w.get_maximized() === Meta.MaximizeFlags.BOTH);
            if (w.is_fullscreen() || max) covered.add(w.get_monitor());
        }
        return covered;
    }

    _checkVisibility() {
        const locked = Main.sessionMode.isLocked || Main.screenShield?.locked;
        const overview = Main.overview.visible;
        const covered = this._coveredMonitors();
        for (const a of this._actors) a.paused = !this._force && (locked || overview || covered.has(a.monitor));
        const limit = this._settings.get_int('pause-gpu-busy');
        const busy = limit <= 100 ? readGpuBusy() : 0;
        this._busyCount = busy > limit ? this._busyCount + 1 : 0;
        this._gpuPaused = !this._force && this._busyCount >= 3;
        this.state = {busy, gpuPaused: this._gpuPaused, paused: this._actors.map(a => a.paused)};
    }

    destroy() {
        if (this._timer) GLib.source_remove(this._timer);
        if (this._checkId) GLib.source_remove(this._checkId);
        for (const [o, id] of this._sigs) _off(o, id);
        for (const a of this._actors) a.actor.destroy();
        this._actors = [];
    }
}
