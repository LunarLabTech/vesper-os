// Desktop HUD: live widgets drawn on the wallpaper layer (behind every window).
// Clock block, vitals (CPU/GPU/MEM/TEMP/DISK/NET), background jobs, and the companion's typed line.
import GObject from 'gi://GObject';
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import Pango from 'gi://Pango';
import GLib from 'gi://GLib';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {loadShellConfig} from './home.js';
const _off = (o, id) => { if (!o || !id) return; try { if (!(o instanceof GObject.Object) || GObject.signal_handler_is_connected(o, id)) o.disconnect(id); } catch (e) {} };   // never disconnect twice (plain JS signal objects: just disconnect)

const dec = new TextDecoder();
const read = p => { try { const [ok, d] = GLib.file_get_contents(p); return ok ? dec.decode(d) : ''; } catch (e) { return ''; } };

// Background services shown on the desktop HUD: ~/.config/vesper/shell.json {"watch": [["LABEL", "unit.service"], ...]}
const JOBS = () => loadShellConfig().watch || [];

function findHwmon(name) {
    for (let i = 0; i < 12; i++) if (read(`/sys/class/hwmon/hwmon${i}/name`).trim() === name) return `/sys/class/hwmon/hwmon${i}`;
    return null;
}

export class DesktopHud {
    constructor(ext, wall) {
        this._ext = ext; this._wall = wall;
        this._cpuPrev = null; this._netPrev = null;
        this._cpuTemp = findHwmon('k10temp');
        const text = JSON.parse(dec.decode(ext.dir.get_child('text.json').load_contents(null)[1]));
        this._lines = text.companion_lines || ['Standing by, operator.'];
        this._unit = text.unit || 'UNIT-01';
        this._lineIdx = 0;
        this._build();
        this._sig = Main.layoutManager.connect('monitors-changed', () => this._build());
        this._fastId = GLib.timeout_add_seconds(GLib.PRIORITY_LOW, 2, () => { this._tick(); return GLib.SOURCE_CONTINUE; });
        this._jobsId = GLib.timeout_add_seconds(GLib.PRIORITY_LOW, 15, () => { this._jobs(); return GLib.SOURCE_CONTINUE; });
        this._sayId = GLib.timeout_add_seconds(GLib.PRIORITY_LOW, 40, () => { this._nextLine(); return GLib.SOURCE_CONTINUE; });
        this._tick(); this._jobs(); this._nextLine();
    }

    _label(text, cls) { const l = new St.Label({text, style_class: cls}); l.clutter_text.ellipsize = Pango.EllipsizeMode.NONE; return l; }

    _panel(title, idx) {
        const box = new St.BoxLayout({style_class: 'hud-panel', orientation: Clutter.Orientation.VERTICAL});
        const head = new St.BoxLayout({style_class: 'hud-panel-head'});
        head.add_child(this._label(idx, 'hud-idx'));
        head.add_child(this._label(title, 'hud-title'));
        box.add_child(head);
        return box;
    }

    _meter(parent, name) {
        const row = new St.BoxLayout({style_class: 'hud-row'});
        row.add_child(this._label(name, 'hud-key'));
        const track = new St.Widget({style_class: 'hud-track', y_align: Clutter.ActorAlign.CENTER, x_expand: true});
        const fill = new St.Widget({style_class: 'hud-fill'});
        track.add_child(fill);
        row.add_child(track);
        const val = this._label('--', 'hud-val');
        row.add_child(val);
        parent.add_child(row);
        return {fill, val, track};
    }

    _build() {
        this._root?.destroy();
        const m = Main.layoutManager.primaryMonitor;
        if (!m) return;
        this._root = new St.Widget({x: m.x, y: m.y, width: m.width, height: m.height, reactive: false});
        Main.layoutManager._backgroundGroup.add_child(this._root);

        // clock block, top left
        const clock = new St.BoxLayout({style_class: 'hud-clock', orientation: Clutter.Orientation.VERTICAL, x: 180, y: 86});
        clock.add_child(this._label(`\u2726  ${this._unit}  //  OPERATOR`, 'hud-micro'));
        this._time = this._label('00:00', 'hud-time');
        clock.add_child(this._time);
        this._date = this._label('', 'hud-date');
        clock.add_child(this._date);
        this._root.add_child(clock);

        // vitals + jobs, right column
        const col = new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL, style_class: 'hud-col', x: m.width - 64 - 340, y: 86, width: 340});
        const vit = this._panel('SYSTEM', '01');
        this._m = {};
        for (const [k, n] of [['cpu', 'CPU'], ['gpu', 'GPU'], ['mem', 'RAM'], ['temp', 'TEMP'], ['disk', 'DISK']]) this._m[k] = this._meter(vit, n);
        const net = new St.BoxLayout({style_class: 'hud-row'});
        net.add_child(this._label('NET', 'hud-key'));
        this._net = this._label('\u2193 0 KB/s   \u2191 0 KB/s', 'hud-val-wide');
        net.add_child(this._net);
        vit.add_child(net);
        col.add_child(vit);
        this._watch = JOBS();
        const jobs = this._watch.length ? this._panel('BACKGROUND JOBS', '02') : null;
        this._jobRows = this._watch.map(([name]) => {
            const row = new St.BoxLayout({style_class: 'hud-row'});
            const dot = this._label('\u25C7', 'hud-dot');
            row.add_child(dot);
            row.add_child(this._label(name, 'hud-key-wide'));
            const st = this._label('--', 'hud-state');
            row.add_child(st);
            jobs?.add_child(row);
            return {dot, st};
        });
        if (jobs) col.add_child(jobs);
        this._root.add_child(col);

        // companion line, bottom left
        const comp = new St.BoxLayout({style_class: 'hud-comp', orientation: Clutter.Orientation.VERTICAL, x: 180, y: m.height - 170, width: 620});
        comp.add_child(this._label(`\u25C6  ${this._unit}  //  LOG`, 'hud-micro'));
        this._say = this._label('', 'hud-say');
        this._say.clutter_text.line_wrap = true;
        comp.add_child(this._say);
        this._root.add_child(comp);
    }

    _covered() { return this._wall?.state?.paused?.[0] ?? false; }

    _set(k, frac, text) {
        const mtr = this._m?.[k]; if (!mtr) return;
        frac = Math.max(0, Math.min(1, frac));
        const w = mtr.track.width || 150;
        mtr.fill.set_width(Math.round(w * frac));
        mtr.val.text = text;
        mtr.fill.style_class = frac > 0.85 ? 'hud-fill hud-hot' : 'hud-fill';
    }

    _tick() {
        const now = GLib.DateTime.new_now_local();
        if (this._time) {
            this._time.text = now.format('%H:%M');
            this._date.text = now.format('%a %d %b %Y').toUpperCase() + `   \u00B7   CYCLE ${now.get_day_of_year()}`;
        }
        if (this._covered()) return;
        // CPU
        const f = read('/proc/stat').split('\n')[0].trim().split(/\s+/).slice(1).map(Number);
        const idle = f[3] + f[4], total = f.reduce((a, b) => a + b, 0);
        if (this._cpuPrev) { const dt = total - this._cpuPrev[1], di = idle - this._cpuPrev[0]; const u = dt > 0 ? 1 - di / dt : 0; this._set('cpu', u, `${Math.round(u * 100)}%`); }
        this._cpuPrev = [idle, total];
        // GPU
        let g = 0; for (const c of ['card0', 'card1', 'card2']) { const s = read(`/sys/class/drm/${c}/device/gpu_busy_percent`); if (s) { g = parseInt(s); break; } }
        this._set('gpu', g / 100, `${g}%`);
        // memory
        const mi = {}; for (const l of read('/proc/meminfo').split('\n')) { const [k, v] = l.split(':'); if (v) mi[k] = parseInt(v); }
        const used = (mi.MemTotal - mi.MemAvailable) / 1048576;
        this._set('mem', used / (mi.MemTotal / 1048576), `${used.toFixed(0)} GB`);
        // temperature
        if (this._cpuTemp) { const tc = parseInt(read(`${this._cpuTemp}/temp1_input`)) / 1000; this._set('temp', (tc - 30) / 65, `${tc.toFixed(0)}\u00B0C`); }
        // disk (home)
        try {
            const info = Gio.File.new_for_path(GLib.get_home_dir()).query_filesystem_info('filesystem::size,filesystem::free', null);
            const size = info.get_attribute_uint64('filesystem::size'), free = info.get_attribute_uint64('filesystem::free');
            this._set('disk', 1 - free / size, `${(free / 1e12).toFixed(2)} TB`);
        } catch (e) {}
        // network
        let rx = 0, tx = 0;
        for (const l of read('/proc/net/dev').split('\n').slice(2)) { const p = l.trim().split(/[:\s]+/); if (p.length > 9 && p[0] !== 'lo') { rx += +p[1]; tx += +p[9]; } }
        const tnow = GLib.get_monotonic_time() / 1e6;
        if (this._netPrev) { const dt = tnow - this._netPrev[2]; const fmt = b => b > 1048576 ? `${(b / 1048576).toFixed(1)} MB/s` : `${(b / 1024).toFixed(0)} KB/s`;
            this._net.text = `\u2193 ${fmt((rx - this._netPrev[0]) / dt)}   \u2191 ${fmt((tx - this._netPrev[1]) / dt)}`; }
        this._netPrev = [rx, tx, tnow];
    }

    _jobs() {
        if (!this._jobRows?.length) return;
        try {
            const p = Gio.Subprocess.new(['systemctl', '--user', 'is-active', ...this._watch.map(j => j[1])], Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_SILENCE);
            p.communicate_utf8_async(null, null, (o, res) => {
                try {
                    const [, out] = o.communicate_utf8_finish(res);
                    out.trim().split('\n').forEach((s, i) => {
                        const r = this._jobRows?.[i]; if (!r) return;
                        const on = s === 'active';
                        r.st.text = on ? 'RUNNING' : s === 'inactive' ? 'OFF' : s === 'failed' ? 'FAILED' : s.toUpperCase();
                        r.st.style_class = on ? 'hud-state hud-on' : 'hud-state';
                        r.dot.text = on ? '\u25C6' : '\u25C7';
                        r.dot.style_class = on ? 'hud-dot hud-on' : 'hud-dot';
                    });
                } catch (e) {}
            });
        } catch (e) {}
    }

    _nextLine() {
        if (!this._say || this._covered()) return;
        const s = this._lines[this._lineIdx++ % this._lines.length];
        if (this._typeId) GLib.source_remove(this._typeId);
        let n = 0;
        this._typeId = GLib.timeout_add(GLib.PRIORITY_LOW, 32, () => {
            if (!this._say) { this._typeId = 0; return GLib.SOURCE_REMOVE; }
            this._say.text = s.slice(0, ++n) + (n < s.length ? '_' : '');
            // a soft digital tick for every other letter (not for spaces): the desktop types like a game terminal
            if (n % 2 === 0 && s[n - 1] !== ' ') this._ext._sounds?.variant('type_tick', 4, 40);
            if (n >= s.length) { this._typeId = 0; return GLib.SOURCE_REMOVE; }
            return GLib.SOURCE_CONTINUE;
        });
    }

    destroy() {
        for (const id of [this._fastId, this._jobsId, this._sayId, this._typeId]) if (id) GLib.source_remove(id);
        _off(Main.layoutManager, this._sig);
        this._root?.destroy();
        this._root = this._say = this._time = this._jobRows = this._m = null;
    }
}
