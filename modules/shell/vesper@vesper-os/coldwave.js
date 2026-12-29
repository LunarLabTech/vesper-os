// Coldwave on the rail: the music player as part of the desktop.
//   - a "cassette" at the bottom of the rail: cover of what's playing, a live equaliser, the Unfinished count
//       click = slide the Coldwave deck out (or back in) · middle click = play/pause · scroll = next/previous · right click = menu
//   - the deck window (Coldwave's own window) is placed next to the rail and slides in when it appears
// Coldwave runs all session (coldwave.service). It writes its state to ~/.cache/vesper/coldwave.json and takes
// commands on 127.0.0.1:<port>/__cmd?k=<key>&c=<cmd> (port + key come from that file).
// Nothing here may break the rail: every entry point is guarded.
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import St from 'gi://St';
import Cairo from 'cairo';
import Soup from 'gi://Soup?version=3.0';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import {c255} from './themecolors.js';

const E = Clutter.AnimationMode;
const STATE = GLib.build_filenamev([GLib.get_user_cache_dir(), 'vesper', 'coldwave.json']);
const LAUNCHER = GLib.build_filenamev([GLib.get_user_data_dir(), 'vesper', 'coldwave', 'coldwave']);
const W = 74, H = 128, SL = 14, COVER = 54, BARS = 9;
// the deck only: Tidehouse (the full-screen scene) is a Coldwave window too, but it must stay where it is
const isCold = w => { try { return !!w && /coldwave/i.test(w.get_wm_class() || '') && w.get_window_type() === 0 && !/tidehouse/i.test(w.get_title() || ''); } catch (e) { return false; } };
// a colour the theme doesn't define falls back to the accent, so the cassette never fails on an unusual theme
const col = k => c255(k, 'rail') || c255('acc', 'rail') || [169, 155, 255];
const tcss = (k, a = 1) => { const [r, g, b] = col(k); return `rgba(${r},${g},${b},${a})`; };
const tset = (cr, k, a) => { const [r, g, b] = col(k); cr.setSourceRGBA(r / 255, g / 255, b / 255, a); };

export class ColdwaveRail {
    constructor() {
        this._st = {}; this._sigs = []; this._timers = new Set(); this._dead = false;
        this._session = new Soup.Session({timeout: 3});

        // ---- the cassette
        this.actor = new St.Widget({reactive: true, track_hover: true, width: W + 4, height: H, layout_manager: new Clutter.FixedLayout(), name: 'coldwave-cassette'});
        this._plate = new St.DrawingArea({width: W + 4, height: H, reactive: false});
        this._plate.connect('repaint', a => this._paint(a));
        this.actor.add_child(this._plate);
        this._cover = new St.Widget({width: COVER, height: COVER, x: (W - COVER) / 2 + 2, y: SL + 6, reactive: false,
            style: this._coverStyle('')});
        this.actor.add_child(this._cover);
        this._badge = new St.Label({text: '', reactive: false, visible: false,
            style: 'font-family: "Share Tech Mono", monospace; font-size: 10px; color: #120f08; background-color: #ffc46b; padding: 0 4px; border-radius: 2px;'});
        this.actor.add_child(this._badge);
        this._bars = [];
        const bw = 4, gap = 2, bx = (W + 4 - (BARS * bw + (BARS - 1) * gap)) / 2, by = SL + 6 + COVER + 10;
        for (let i = 0; i < BARS; i++) {
            const b = new St.Widget({width: bw, height: 2, x: bx + i * (bw + gap), y: by + 18 - 2, reactive: false, style: `background-color: ${tcss('acc', .85)};`});
            b._base = by + 18; this._bars.push(b); this.actor.add_child(b);
        }
        this._glyph = new St.Label({text: '', x: 0, y: by + 24, width: W + 4, reactive: false,
            style: `font-family: Rajdhani, sans-serif; font-weight: 600; font-size: 9.5px; letter-spacing: 2px; text-align: center; color: ${tcss('muted', 1)};`});
        this.actor.add_child(this._glyph);

        this._label = new St.Label({style_class: 'vesper-rail-label', opacity: 0, visible: false});
        Main.uiGroup.add_child(this._label);

        this.actor.connect('button-press-event', (a, ev) => { this._guard(() => this._click(ev.get_button())); return Clutter.EVENT_STOP; });
        this.actor.connect('scroll-event', (a, ev) => { this._guard(() => this._scroll(ev)); return Clutter.EVENT_STOP; });
        this.actor.connect('notify::hover', () => this._guard(() => this._hover()));

        // ---- state file
        try {
            GLib.mkdir_with_parents(GLib.path_get_dirname(STATE), 0o700);
            this._mon = Gio.File.new_for_path(STATE).monitor_file(Gio.FileMonitorFlags.WATCH_MOVES, null);
            this._monId = this._mon.connect('changed', () => this._later('read', 80, () => this._read()));
        } catch (e) { logError(e, 'vesper coldwave: monitor'); }
        this._every(4000, () => this._read());           // also notices when Coldwave is gone
        this._every(170, () => this._eq());
        this._later('read', 300, () => this._read());   // first read once the cassette is on the stage

        // ---- the deck window: place it next to the rail and slide it in
        this._sigs.push([global.window_manager, global.window_manager.connect('map', (wm, actor) => this._guard(() => this._mapped(actor)))]);
    }

    // ---------- helpers ----------
    _guard(fn) { try { if (!this._dead) fn(); } catch (e) { logError(e, 'coldwave'); } }
    _every(ms, fn) { const id = GLib.timeout_add(GLib.PRIORITY_LOW, ms, () => { this._guard(fn); return GLib.SOURCE_CONTINUE; }); this._timers.add(id); }
    _later(key, ms, fn) {
        this._lt = this._lt || {}; if (this._lt[key]) { GLib.source_remove(this._lt[key]); this._timers.delete(this._lt[key]); }
        const id = GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => { this._timers.delete(id); this._lt[key] = 0; this._guard(fn); return GLib.SOURCE_REMOVE; });
        this._lt[key] = id; this._timers.add(id);
    }
    _alive() { const p = this._st.pid; return !!p && GLib.file_test(`/proc/${p}`, GLib.FileTest.EXISTS); }
    _coverStyle(path) {
        const bd = `border: 1px solid ${tcss('acc', .7)};`;
        if (!path) return `${bd} background-color: ${tcss('base', .9)};`;
        return `${bd} background-image: url("file://${path.replace(/"/g, '\\"')}"); background-size: cover; background-position: center;`;
    }

    // ---------- placement (called by the rail's layout) ----------
    place(x, y) { this.actor.set_position(x, y); }

    _paint(area) {
        const cr = area.get_context(), [w, h] = area.get_surface_size(), x0 = 1, x1 = w - 3;
        const pts = [[x0, SL + 1], [x1, 1], [x1, h - 2], [x0, h - 2]];
        const path = () => { cr.moveTo(...pts[0]); for (const p of pts.slice(1)) cr.lineTo(...p); cr.closePath(); };
        path(); const g = new Cairo.LinearGradient(0, 0, w, 0); g.addColorStopRGBA(0, 26 / 255, 23 / 255, 38 / 255, .94); g.addColorStopRGBA(1, 15 / 255, 13 / 255, 22 / 255, .94);
        cr.setSource(g); cr.fillPreserve();
        tset(cr, 'strong', this._st.visible ? 1 : .8); cr.setLineWidth(this._st.visible ? 2.4 : 1.6); cr.stroke();
        // inner line + a small ✦ notch at the top, like the blade
        cr.moveTo(x0 + 5, SL + 7); cr.lineTo(x1 - 5, 7); tset(cr, 'acc', .22); cr.setLineWidth(1); cr.stroke();
        if (this._st.playing) { tset(cr, 'acc', .9); cr.arc(x1 - 8, h - 9, 2, 0, 7); cr.fill(); }
        if (this._st.tide && this._st._alive) {         // Tidehouse is open: a 1 px waterline under the equaliser
            const wy = SL + 6 + COVER + 10 + 20.5; cr.moveTo(x0 + 8, wy); cr.lineTo(x1 - 8, wy); tset(cr, 'acchi', .8); cr.setLineWidth(1); cr.stroke();
        }
        cr.$dispose();
    }

    _read() {
        let s = {};
        try { const [ok, d] = GLib.file_get_contents(STATE); if (ok) s = JSON.parse(new TextDecoder().decode(d)); } catch (e) {}
        const was = this._st; this._st = s;
        if (was.title !== undefined && s.title && s.title !== was.title) this._pulse();   // a new song: the cover gives one small pulse
        const alive = this._alive();
        if (!alive) { s.playing = false; s.visible = false; }
        if (s.cover !== was.cover || alive !== was._alive) this._cover.style = this._coverStyle(alive && s.cover && GLib.file_test(s.cover, GLib.FileTest.EXISTS) ? s.cover : '');
        s._alive = alive;
        const n = alive ? (s.unfinished | 0) : 0;
        this._badge.text = n > 99 ? '99+' : String(n); this._badge.visible = n > 0;
        this._badge.set_position(W - 2 - Math.max(16, this._badge.width), SL + 1);
        this._glyph.text = !alive ? 'OFF' : s.playing ? 'PLAYING' : 'PAUSED';
        this._plate.queue_repaint();
        if (this._label.visible) this._hover();
    }

    _eq() {
        const on = this._st.playing && this._alive();
        for (let i = 0; i < BARS; i++) {
            const b = this._bars[i], h = on ? 3 + Math.round(Math.random() * (6 + 12 * Math.sin((i + 1) / (BARS + 1) * Math.PI))) : 2;
            b.remove_all_transitions();
            b.ease({height: h, y: b._base - h, duration: 160, mode: E.EASE_OUT_QUAD});
        }
    }

    _hover() {
        if (!this.actor.hover) { this._label.ease({opacity: 0, duration: 120, onComplete: () => { this._label.visible = false; }}); return; }
        const s = this._st, alive = this._alive();
        this._label.text = !alive ? 'COLDWAVE  //  OFF · CLICK TO START'
            : `${(s.title || 'NOTHING PLAYING').toUpperCase()}${s.artist ? '  —  ' + s.artist.toUpperCase() : ''}${s.unfinished ? `   ·   ${s.unfinished} UNFINISHED` : ''}`;
        const [x, y] = this.actor.get_transformed_position();
        this._label.visible = true; this._label.set_position(Math.round(x + W + 14), Math.round(y + H / 2 - this._label.height / 2));
        this._label.ease({opacity: 255, duration: 140});
    }

    // ---------- talking to Coldwave ----------
    _cmd(c) {
        if (!this._alive()) { if (['deck', 'show', 'unf', 'play', 'toggle'].includes(c)) this._start(c === 'unf' ? ['--cmd', 'unf'] : ['--show']); return; }
        const s = this._st, url = `http://127.0.0.1:${s.port | 0}/__cmd?k=${encodeURIComponent(s.key || '')}&c=${encodeURIComponent(c)}`;
        try {
            const msg = Soup.Message.new('GET', url);
            this._session.send_and_read_async(msg, GLib.PRIORITY_DEFAULT, null, (ss, res) => { try { ss.send_and_read_finish(res); } catch (e) { this._start(['--show']); } });
        } catch (e) { logError(e, 'vesper coldwave: cmd'); }
    }
    _start(args) {
        try { Gio.Subprocess.new([LAUNCHER, ...args], Gio.SubprocessFlags.STDOUT_SILENCE | Gio.SubprocessFlags.STDERR_SILENCE); }
        catch (e) { logError(e, 'vesper coldwave: start'); }
    }
    _click(button) {
        if (button === 1) { this._cmd(this._deckOnTop() ? 'hide' : 'show'); this._pulse(); }
        else if (button === 2) this._cmd('toggle');
        else if (button === 3) this._menu();
    }
    _scroll(ev) {
        const d = ev.get_scroll_direction();
        if (d === Clutter.ScrollDirection.SMOOTH) { const [, dy] = ev.get_scroll_delta(); this._acc = (this._acc || 0) + dy; if (Math.abs(this._acc) < 1) return; this._cmd(this._acc > 0 ? 'next' : 'prev'); this._acc = 0; return; }
        if (d === Clutter.ScrollDirection.DOWN) this._cmd('next'); else if (d === Clutter.ScrollDirection.UP) this._cmd('prev');
    }
    // is the deck the window you are looking at right now? then a click hides it, otherwise it comes forward
    _deckOnTop() {
        const w = this._deckWin(); if (!w || w.minimized || !this._st.visible) return false;
        if (Main.overview.visible) { Main.overview.hide(); return false; }
        if (global.display.focus_window === w) return true;
        const ws = global.workspace_manager.get_active_workspace();
        const top = global.display.sort_windows_by_stacking(ws.list_windows().filter(x => !x.minimized && x.showing_on_its_workspace())).pop();
        return top === w;
    }
    _deckWin() { return global.get_window_actors().map(a => a.meta_window).find(isCold) || null; }
    _pulse() { this._cover.set_pivot_point(.5, .5); this._cover.ease({scale_x: .9, scale_y: .9, duration: 80, mode: E.EASE_OUT_QUAD, onComplete: () => this._cover.ease({scale_x: 1, scale_y: 1, duration: 220, mode: E.EASE_OUT_BACK})}); }
    _menu() {
        try { this._menuObj?.destroy(); } catch (e) {}
        const s = this._st, alive = this._alive();
        const menu = new PopupMenu.PopupMenu(this.actor, 0.5, St.Side.LEFT);
        menu.actor.add_style_class_name('vesper-rail-menu');
        Main.uiGroup.add_child(menu.actor);
        const mgr = new PopupMenu.PopupMenuManager(this.actor); mgr.addMenu(menu);
        if (alive) {
            const head = new PopupMenu.PopupMenuItem(s.title ? `${s.title}${s.artist ? ' — ' + s.artist : ''}` : 'Nothing playing', {reactive: false});
            menu.addMenuItem(head);
            menu.addAction(s.playing ? 'Pause' : 'Play', () => this._cmd('toggle'));
            menu.addAction('Next song', () => this._cmd('next'));
            menu.addAction('Previous song', () => this._cmd('prev'));
            menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
            menu.addAction(s.unfinished ? `Unfinished songs  (${s.unfinished})` : 'Unfinished songs', () => this._cmd('unf'));
            menu.addAction(s.visible ? 'Hide the deck' : 'Open the deck', () => this._cmd(s.visible ? 'hide' : 'show'));
            menu.addAction(s.tide ? 'Close Tidehouse' : 'Open Tidehouse', () => this._cmd('tidehouse'));
            menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
            menu.addAction('Quit Coldwave', () => this._cmd('quit'));
        } else menu.addAction('Start Coldwave', () => this._start(['--show']));
        menu.connect('open-state-changed', (m, open) => { if (!open) GLib.idle_add(GLib.PRIORITY_DEFAULT, () => { if (this._menuObj === menu) this._menuObj = null; try { menu.destroy(); } catch (e) {} return GLib.SOURCE_REMOVE; }); });
        this._menuObj = menu; menu.open(true);
    }

    // ---------- the deck window ----------
    _mapped(actor) {
        const w = actor?.meta_window; if (!isCold(w)) return;
        const mi = w.get_monitor() >= 0 ? w.get_monitor() : Main.layoutManager.primaryIndex;
        const wa = Main.layoutManager.getWorkAreaForMonitor(mi);
        const ww = Math.min(1120, wa.width - 24), hh = wa.height - 24;
        if (w.get_maximized?.()) w.unmaximize?.(3);
        w.move_resize_frame(false, wa.x + 10, wa.y + 12, ww, hh);
        if (Main.overview.visible) Main.overview.hide();
        actor.remove_all_transitions();
        actor.opacity = 0; actor.translation_x = -56;
        actor.ease({opacity: 255, translation_x: 0, duration: 260, mode: E.EASE_OUT_CUBIC});
        this._plate.queue_repaint();
    }

    destroy() {
        this._dead = true;
        for (const id of this._timers) GLib.source_remove(id);
        this._timers.clear();
        for (const [o, id] of this._sigs) { try { o.disconnect(id); } catch (e) {} }
        this._sigs = [];
        try { if (this._mon) { this._mon.disconnect(this._monId); this._mon.cancel(); } } catch (e) {}
        try { this._menuObj?.destroy(); } catch (e) {}
        try { this._session.abort(); } catch (e) {}
        try { this._label.destroy(); } catch (e) {}
        try { this.actor.destroy(); } catch (e) {}
    }
}
