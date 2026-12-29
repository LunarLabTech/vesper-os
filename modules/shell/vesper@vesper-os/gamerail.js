// Vesper blade rail — custom animated side taskbar (replaces the Ubuntu dock).
// Design "A · angled drawers" (from the user's sketch): a tall glass blade with a slanted top
// and a pointed tip; every app sits in its own slightly tilted 3D drawer that sticks out past the
// edge. Hover pulls the drawer out with a glow and slides the name out; launching an app flips the
// icon and flies it to the centre of the screen. Scrolls when there are more apps than fit.
import GObject from 'gi://GObject';
import Cairo from 'cairo';
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';
import St from 'gi://St';
import Pango from 'gi://Pango';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import * as AppFavorites from 'resource:///org/gnome/shell/ui/appFavorites.js';
import {ExtensionState} from 'resource:///org/gnome/shell/misc/extensionUtils.js';
import {c255} from './themecolors.js';
import {RailStatus} from './railstatus.js';
const _off = (o, id) => { if (!o || !id) return; try { if (!(o instanceof GObject.Object) || GObject.signal_handler_is_connected(o, id)) o.disconnect(id); } catch (e) {} };   // never disconnect twice (plain JS signal objects: just disconnect)


const E = Clutter.AnimationMode;
const DOCK = 'ubuntu-dock@ubuntu.com';
// geometry (logical px)
const BX = 22, BW = 74, SL = 22, TIP = 52;          // blade x, width, top slant, tip height
const DH = 56, PITCH = 76, DEPTH = 9, ICON = 34;      // drawer face height, spacing, end-face depth
const TILTS = [9, 7, 12, 8, 11, 6, 10, 8, 12, 7, 9, 11];
const OUTS = [12, 19, 14, 17, 12, 20, 15, 13, 18, 16, 12, 19];
const STRUT = BX + BW + 26;                           // windows stop just right of the blade
const AREA = 300;                                     // drawing room for pulled-out drawers + glow

function poly(cr, pts) { cr.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i < pts.length; i++) cr.lineTo(pts[i][0], pts[i][1]); cr.closePath(); }
function rgba(cr, r, g, b, a) { cr.setSourceRGBA(r / 255, g / 255, b / 255, a); }
const trgba = (cr, k, a) => { const [r, g, b] = c255(k, 'rail'); rgba(cr, r, g, b, a); };
function grad(x0, y0, x1, y1, stops) { const g = new Cairo.LinearGradient(x0, y0, x1, y1); for (const [o, r, gg, b, a] of stops) g.addColorStopRGBA(o, r / 255, gg / 255, b / 255, a); return g; }

export class GameRail {
    constructor(ext) {
        this._ext = ext;
        this._sigs = [];
        this._items = new Map();
        // hide the Ubuntu dock while the rail runs. On Ubuntu the session itself turns the dock on (it is not in
        // enabled-extensions), and it can load after Vesper, so check its real state now and whenever it changes.
        // A request made while the shell is still starting can be lost (the dock stays on although it is listed as
        // disabled), so do it after start-up and, if the dock still runs, take it out of the list and put it back.
        this._dockSig = Main.extensionManager.connect('extension-state-changed', (m, ext) => {
            if (ext?.uuid === DOCK && ext.state === ExtensionState.ACTIVE) this._hideDockSoon();
        });
        if (Main.layoutManager._startingUp) this._dockStart = Main.layoutManager.connect('startup-complete', () => this._hideDockSoon());
        else this._hideDockSoon();
        // in a Remote Desktop login the screen only appears after the RDP client connects
        this._mon = GLib.getenv('GAMEOS_TEST_NOMON') ? null : Main.layoutManager.primaryMonitor;
        if (!this._mon) {
            this._waitId = Main.layoutManager.connect('monitors-changed', () => {
                if (!Main.layoutManager.primaryMonitor || this._started) return;
                Main.layoutManager.disconnect(this._waitId); this._waitId = 0;
                this._mon = Main.layoutManager.primaryMonitor; this._start();
            });
            return;
        }
        this._start();
    }

    _start() {
        this._started = true;
        const m = this._mon;
        this._strut = new St.Widget({width: STRUT, height: m.height, x: m.x, y: m.y, reactive: false});
        Main.layoutManager.addChrome(this._strut, {affectsStruts: true, trackFullscreen: true});

        this._rail = new St.Widget({reactive: false, x: m.x, y: m.y, width: STRUT, height: m.height});
        Main.layoutManager.addChrome(this._rail, {trackFullscreen: true});
        this._rail.connect('destroy', () => { this._dead = true; });
        // the top bar is gone: its clock, status icons and quick settings live at the bottom of the rail
        try { this._status = new RailStatus(BW); this._status.actor.connect('notify::height', () => this._layout(false)); }
        catch (e) { logError(e, 'vesper: rail status failed, keeping the top bar'); this._status = null; }

        // the blade itself (drawn with cairo)
        this._blade = new St.DrawingArea({reactive: false});
        this._blade.connect('repaint', a => this._paintBlade(a));
        this._rail.add_child(this._blade);

        // scrolling viewport that holds the drawers; clipped to the inside of the blade but wide
        // enough for drawers that slide out
        this._view = new St.Widget({layout_manager: new Clutter.FixedLayout(), reactive: true});
        this._rail.add_child(this._view);
        this._col = new St.Widget({layout_manager: new Clutter.FixedLayout(), reactive: false});
        this._view.add_child(this._col);
        this._scroll = 0;
        this._view.connect('scroll-event', (a, ev) => this._onScroll(ev));

        // light sweep that travels down the blade now and then
        this._sweep = new St.Widget({style_class: 'vesper-blade-sweep', width: BW - 10, height: 2, opacity: 0, reactive: false});
        this._rail.add_child(this._sweep);
        this._sweepId = GLib.timeout_add_seconds(GLib.PRIORITY_LOW, 7, () => { this._doSweep(); return GLib.SOURCE_CONTINUE; });

        // ✦ in the tip opens the menu
        this._tip = new St.Button({style_class: 'vesper-blade-tip', reactive: true, track_hover: true, child: new St.Label({text: '✦', style_class: 'vesper-blade-tip-glyph'})});
        this._tip.connect('clicked', () => { this._ext._sounds?.play('select'); this._ext._home?.toggle(); });
        this._tip.connect('notify::hover', () => this._tipHover());
        this._rail.add_child(this._tip);

        // Coldwave music cassette at the bottom of the rail, only when Coldwave is installed (optional module apps.coldwave).
        // Loaded on its own: if it fails, the rail carries on without it.
        if (GLib.file_test(GLib.build_filenamev([GLib.get_user_data_dir(), 'vesper', 'coldwave', 'coldwave']), GLib.FileTest.EXISTS))
            import('./coldwave.js').then(mod => {
                if (this._dead) return;
                try { this._cw = new mod.ColdwaveRail(); this._rail.add_child(this._cw.actor); this._layout(false); }
                catch (e) { logError(e, 'vesper: coldwave cassette'); this._cw = null; }
            }).catch(e => logError(e, 'vesper: coldwave module'));

        this._more = [new St.Label({text: '▲', style_class: 'vesper-rail-more', opacity: 0}), new St.Label({text: '▼', style_class: 'vesper-rail-more', opacity: 0})];
        this._more.forEach(l => this._rail.add_child(l));

        this._label = new St.Label({style_class: 'vesper-rail-label', opacity: 0});
        this._label.clutter_text.ellipsize = Pango.EllipsizeMode.NONE;
        Main.uiGroup.add_child(this._label);

        const sys = Shell.AppSystem.get_default(), fav = AppFavorites.getAppFavorites(), tr = Shell.WindowTracker.get_default();
        this._sigs.push([sys, sys.connect('app-state-changed', (s, app) => { if (app.state === Shell.AppState.STARTING) this._launch(app); this._queue(); })]);
        this._sigs.push([fav, fav.connect('changed', () => this._queue())]);
        this._sigs.push([tr, tr.connect('notify::focus-app', () => this._syncState())]);
        this._sigs.push([global.display, global.display.connect('restacked', () => this._syncState())]);
        this._sigs.push([Main.layoutManager, Main.layoutManager.connect('monitors-changed', () => { if (Main.layoutManager.primaryMonitor) { this._mon = Main.layoutManager.primaryMonitor; this._layout(false); } })]);
        this._rebuild(true);
    }

    // ---------- drawing ----------
    _paintBlade(area) {
        const cr = area.get_context(), [, h] = area.get_surface_size();
        const x0 = 1, x1 = BW + 1, pts = [[x0, 1], [x1, SL + 1], [x1, h - TIP - 1], [(x0 + x1) / 2, h - 2], [x0, h - TIP - 1]];
        poly(cr, pts); cr.setSource(grad(0, 0, BW, 0, [[0, 26, 23, 38, 0.94], [1, 15, 13, 22, 0.94]])); cr.fillPreserve();
        trgba(cr, 'strong', 1); cr.setLineWidth(2.2); cr.stroke();
        poly(cr, [[x0 + 5, 9], [x1 - 5, SL + 6], [x1 - 5, h - TIP - 3], [(x0 + x1) / 2, h - 10], [x0 + 5, h - TIP - 3]]);
        trgba(cr, 'acc', 0.18); cr.setLineWidth(1); cr.stroke();
        cr.$dispose();
    }

    _paintDrawer(area, rec) {
        const cr = area.get_context();
        const t = rec.tilt, L = rec.len, hot = rec.hot, oy = 10;      // oy: room above for the glow
        const face = [[4, oy], [L, oy + t], [L, oy + t + DH], [4, oy + DH - 2]];
        const end = [[L, oy + t], [L + DEPTH, oy + t + 5], [L + DEPTH, oy + t + DH - 3], [L, oy + t + DH]];
        if (hot) for (let k = 4; k >= 1; k--) { poly(cr, face); trgba(cr, 'strong', 0.07 * (5 - k)); cr.setLineWidth(k * 5); cr.stroke(); }
        poly(cr, face);
        cr.setSource(hot ? grad(0, oy, 0, oy + DH + t, [[0, 90, 70, 184, 1], [0.55, 58, 44, 130, 1], [1, 36, 27, 85, 1]])
            : grad(0, oy, 0, oy + DH + t, [[0, 42, 37, 64, 1], [0.5, 28, 25, 43, 1], [1, 20, 18, 32, 1]]));
        cr.fillPreserve();
        hot ? trgba(cr, 'acchi', 1) : trgba(cr, 'acc', rec.focus ? 0.9 : 0.55); cr.setLineWidth(1.3); cr.stroke();
        poly(cr, end);
        cr.setSource(hot ? grad(L, 0, L + DEPTH, 0, [[0, 42, 31, 102, 1], [1, 169, 155, 255, 1]]) : grad(L, 0, L + DEPTH, 0, [[0, 12, 10, 20, 1], [1, 43, 36, 70, 1]]));
        cr.fillPreserve();
        hot ? trgba(cr, 'acchi', 1) : trgba(cr, 'acc', 0.45); cr.setLineWidth(1); cr.stroke();
        cr.moveTo(7, oy + 2); cr.lineTo(L - 2, oy + t + 1); rgba(cr, 255, 255, 255, hot ? 0.3 : 0.18); cr.setLineWidth(1); cr.stroke();
        if (rec.running) {   // running pip on the inner edge; longer when focused
            const ph = rec.focus ? 26 : 12, py = oy + (DH + t) / 2 - ph / 2;
            cr.rectangle(7, py, 3, ph); rec.focus || hot ? trgba(cr, 'acc', 1) : trgba(cr, 'muted', 1); cr.fill();
        }
        cr.$dispose();
    }

    // ---------- building ----------
    _apps() {
        const favs = AppFavorites.getAppFavorites().getFavorites();
        const running = Shell.AppSystem.get_default().get_running().filter(a => !favs.includes(a));
        return [...favs, ...running].filter(a => a.get_id() !== 'coldwave.desktop');   // Coldwave has its own cassette
    }

    _queue() {
        if (this._qId || this._dead) return;
        this._qId = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => { this._qId = 0; this._rebuild(false); return GLib.SOURCE_REMOVE; });
    }

    _makeDrawer(key, iconActor, name, onClick, i) {
        const rec = {key, name, tilt: TILTS[i % TILTS.length], len: BW - 8 + OUTS[i % OUTS.length], hot: false, running: false, focus: false};
        const w = new St.Widget({reactive: true, track_hover: true, width: rec.len + DEPTH + 6, height: DH + 14, layout_manager: new Clutter.FixedLayout()});
        const area = new St.DrawingArea({width: AREA, height: DH + 40, x: -4, y: -10, reactive: false});
        area.connect('repaint', a => this._paintDrawer(a, rec));
        w.add_child(area);
        const icon = new St.Widget({layout_manager: new Clutter.BinLayout(), width: ICON, height: ICON});
        icon.add_child(iconActor);
        icon.set_pivot_point(0.5, 0.5);
        icon.set_position(Math.round(rec.len / 2 - ICON / 2), Math.round(rec.tilt / 2 + DH / 2 - ICON / 2));
        icon.rotation_angle_z = rec.tilt * 0.45;
        w.add_child(icon);
        Object.assign(rec, {w, area, icon, onClick});
        w.connect('notify::hover', () => this._hover(rec));
        w.connect('button-press-event', (a, ev) => {
            const b = ev.get_button();
            if (b === 3 && rec.app) { this._menu(rec.app, w); return Clutter.EVENT_STOP; }
            if (b === 2 && rec.app) { this._pop(rec); rec.app.open_new_window(-1); return Clutter.EVENT_STOP; }
            return Clutter.EVENT_STOP;
        });
        w.connect('button-release-event', (a, ev) => { if (ev.get_button() === 1) { this._pop(rec); onClick(); } return Clutter.EVENT_STOP; });
        w.connect('destroy', () => { rec.dead = true; });
        this._col.add_child(w);
        return rec;
    }

    _rebuild(first) {
        if (this._dead) return;
        const apps = this._apps(), ids = new Set(apps.map(a => a.get_id()));
        for (const [id, it] of this._items) {
            if (ids.has(id)) continue;
            this._items.delete(id);
            if (!it.dead) it.w.ease({translation_x: -120, opacity: 0, duration: 200, mode: E.EASE_IN_QUAD, onComplete: () => { if (!it.dead) it.w.destroy(); }});
        }
        apps.forEach((app, i) => {
            const id = app.get_id();
            if (this._items.has(id)) return;
            const rec = this._makeDrawer(id, app.create_icon_texture(ICON), app.get_name(), () => this._activate(app), i);
            rec.app = app;
            this._items.set(id, rec);
            if (!first) { rec.w.translation_x = -120; rec.w.ease({translation_x: 0, duration: 340, mode: E.EASE_OUT_BACK}); }
        });
        if (!this._gridRec) this._gridRec = this._makeDrawer('grid', new St.Icon({icon_name: 'view-app-grid-symbolic', icon_size: 26, style_class: 'vesper-blade-grid'}), 'All apps',
            () => Main.overview.visible ? Main.overview.hide() : Main.overview.showApps(), 3);
        this._order = [...apps.map(a => this._items.get(a.get_id())), this._gridRec];
        this._layout(first);
        this._syncState();
    }

    _layout(first) {
        if (this._dead || !this._order) return;
        const m = this._mon;
        this._rail.set_position(m.x, m.y); this._rail.set_size(STRUT, m.height);
        this._strut.set_position(m.x, m.y); this._strut.set_size(STRUT, m.height);
        const n = this._order.length;
        const inner = n * PITCH + 4;                                  // drawers area height
        // the blade hangs from the top of the screen and grows downwards as apps are added;
        // the clock + status icons sit inside it, at the top, above the app drawers
        const top = this._status ? 14 : 40;
        const statusH = this._status ? this._status.height + 10 : 0;
        const cwH = this._cw ? this._cw.actor.height + 22 : 0;
        const maxH = m.height - top - 14 - cwH;
        if (this._cw) this._cw.place(BX - 1, m.height - this._cw.actor.height - 16);
        const bladeH = Math.min(maxH, SL + 30 + statusH + inner + TIP + 14);
        const bTop = top;
        this._blade.set_position(BX, bTop); this._blade.set_size(BW + 3, bladeH); this._blade.queue_repaint();
        if (this._status) this._status.place(m, BX + 2, bTop + SL - 6);
        // drawers live between the status block and the tip
        const vTop = bTop + SL + (this._status ? statusH - 2 : 18), vH = bladeH - (vTop - bTop) - TIP - 6;
        this._fits = inner <= vH;
        // when the apps don't all fit, show only whole drawers (no half-cut drawer at the bottom); the rest scrolls
        const vis = this._fits ? vH : Math.max(PITCH + 4, Math.floor((vH - 4) / PITCH) * PITCH + 4);
        this._view.set_position(BX + 6, vTop); this._view.set_size(BW + 40, vis);
        this._view.set_clip(-8, -6, AREA, vis + (this._fits ? 12 : 2));   // not fitting: no margin, so the next drawer doesn't peek out
        this._contentH = inner;
        this._order.forEach((r, i) => {
            const y = i * PITCH + (this._fits ? Math.round((vH - inner) / 2) : 2);
            if (first) { r.w.set_position(0, y); r.w.opacity = 0; r.w.translation_x = -90; r.w.ease({opacity: 255, translation_x: 0, delay: 70 * i, duration: 420, mode: E.EASE_OUT_BACK}); }
            else r.w.ease({x: 0, y, duration: 260, mode: E.EASE_OUT_QUAD});
        });
        this._tip.set_position(BX + BW / 2 - 18, bTop + bladeH - TIP + 6); this._tip.set_size(36, 36);
        this._more[0].set_position(BX + BW / 2 - 5, vTop - 14); this._more[1].set_position(BX + BW / 2 - 5, vTop + vis);
        this._sweepRange = [bTop + 10, bTop + bladeH - TIP];
        this._scrollTo(this._fits ? 0 : this._scroll, false);
    }

    _onScroll(ev) {
        if (this._fits) return Clutter.EVENT_PROPAGATE;
        const d = ev.get_scroll_direction();
        let delta = 0;
        if (d === Clutter.ScrollDirection.UP) delta = -PITCH;
        else if (d === Clutter.ScrollDirection.DOWN) delta = PITCH;
        else if (d === Clutter.ScrollDirection.SMOOTH) { const [, dy] = ev.get_scroll_delta(); delta = dy * 40; }
        if (delta) this._scrollTo(this._scroll + delta, true);
        return Clutter.EVENT_STOP;
    }

    _scrollTo(v, animate) {
        const max = Math.max(0, this._contentH - this._view.height);
        this._scroll = Math.max(0, Math.min(max, v));
        if (animate) this._col.ease({translation_y: -this._scroll, duration: 220, mode: E.EASE_OUT_QUAD});
        else this._col.translation_y = -this._scroll;
        this._more[0].ease({opacity: this._scroll > 2 ? 220 : 0, duration: 150, mode: E.EASE_OUT_QUAD});
        this._more[1].ease({opacity: this._scroll < max - 2 ? 220 : 0, duration: 150, mode: E.EASE_OUT_QUAD});
        if (this._label.opacity) this._label.ease({opacity: 0, duration: 100, mode: E.EASE_OUT_QUAD});
    }

    _doSweep() {
        if (this._dead || !this._sweepRange || Main.overview.visible) return;
        const [a, b] = this._sweepRange;
        this._sweep.remove_all_transitions();
        this._sweep.set_position(BX + 5, a); this._sweep.opacity = 180;
        this._sweep.ease({y: b, duration: 1500, mode: E.EASE_IN_OUT_SINE, onComplete: () => this._sweep.ease({opacity: 0, duration: 250, mode: E.EASE_OUT_QUAD})});
    }

    _syncState() {
        if (this._dead) return;
        const focus = Shell.WindowTracker.get_default().focus_app;
        for (const r of this._items.values()) {
            if (r.dead) continue;
            const run = r.app.state === Shell.AppState.RUNNING, foc = r.app === focus;
            if (run !== r.running || foc !== r.focus) { r.running = run; r.focus = foc; r.area.queue_repaint(); }
        }
    }

    // ---------- reactions ----------
    _hover(rec) {
        if (rec.dead || this._dead) return;
        const on = rec.w.hover;
        rec.hot = on; rec.area.queue_repaint();
        rec.w.ease({translation_x: on ? 26 : 0, duration: on ? 260 : 200, mode: on ? E.EASE_OUT_BACK : E.EASE_OUT_QUAD});
        rec.icon.ease({scale_x: on ? 1.18 : 1, scale_y: on ? 1.18 : 1, rotation_angle_z: on ? 0 : rec.tilt * 0.45, duration: 240, mode: E.EASE_OUT_BACK});
        // neighbours lean out a little
        const i = this._order.indexOf(rec);
        [this._order[i - 1], this._order[i + 1]].forEach(nb => { if (nb && !nb.dead && !nb.w.hover) nb.w.ease({translation_x: on ? 7 : 0, duration: 200, mode: E.EASE_OUT_QUAD}); });
        if (on) {
            this._ext._sounds?.play('move');
            const [x, y] = rec.w.get_transformed_position();
            this._label.text = rec.name.toUpperCase();
            this._label.set_position(x + rec.len + DEPTH + 26 + 14, y + rec.tilt / 2 + DH / 2 - 14);
            this._label.translation_x = -14;
            this._label.ease({opacity: 255, translation_x: 0, duration: 200, mode: E.EASE_OUT_QUAD});
        } else if (!this._order.some(o => !o.dead && o.w.hover)) {
            this._label.ease({opacity: 0, translation_x: -8, duration: 140, mode: E.EASE_OUT_QUAD});
        }
    }

    _tipHover() {
        const on = this._tip.hover;
        this._tip.set_pivot_point(0.5, 0.5);
        this._tip.ease({scale_x: on ? 1.3 : 1, scale_y: on ? 1.3 : 1, rotation_angle_z: on ? 45 : 0, duration: 260, mode: E.EASE_OUT_BACK});
        if (on) this._ext._sounds?.play('move');
    }

    _pop(rec) {
        rec.w.ease({translation_x: 8, duration: 80, mode: E.EASE_OUT_QUAD,
            onComplete: () => rec.w.ease({translation_x: rec.w.hover ? 26 : 0, duration: 300, mode: E.EASE_OUT_BACK})});
        this._ext._sounds?.play('select');
    }

    _activate(app) {
        const wins = app.get_windows().filter(w => !w.skip_taskbar);
        if (!wins.length) { app.activate(); return; }
        const focus = global.display.focus_window, cur = wins.indexOf(focus);
        if (cur >= 0) {
            if (wins.length === 1) { focus.minimize(); return; }
            Main.activateWindow(wins[(cur + 1) % wins.length]);
        } else {
            Main.activateWindow(wins[0]);
        }
    }

    _menu(app, actor) {
        try { this._menuObj?.destroy(); } catch (e) {}
        const menu = new PopupMenu.PopupMenu(actor, 0.5, St.Side.LEFT);
        menu.actor.add_style_class_name('vesper-rail-menu');
        Main.uiGroup.add_child(menu.actor);
        const mgr = new PopupMenu.PopupMenuManager(actor); mgr.addMenu(menu);
        for (const w of app.get_windows()) menu.addAction(w.get_title() || app.get_name(), () => Main.activateWindow(w));
        if (app.get_windows().length) menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
        menu.addAction('New window', () => app.open_new_window(-1));
        const fav = AppFavorites.getAppFavorites(), id = app.get_id();
        if (fav.isFavorite(id)) menu.addAction('Unpin from rail', () => fav.removeFavorite(id));
        else menu.addAction('Pin to rail', () => fav.addFavorite(id));
        if (app.state === Shell.AppState.RUNNING) menu.addAction('Quit', () => app.request_quit());
        menu.connect('open-state-changed', (m, open) => { if (!open) GLib.idle_add(GLib.PRIORITY_DEFAULT, () => { if (this._menuObj === menu) this._menuObj = null; try { menu.destroy(); } catch (e) {} return GLib.SOURCE_REMOVE; }); });
        this._menuObj = menu;
        menu.open(true);
    }

    // ---------- launch animation ----------
    _launch(app) {
        if (this._busy || this._dead) return;
        this._busy = true;
        GLib.timeout_add(GLib.PRIORITY_DEFAULT, 400, () => { this._busy = false; return GLib.SOURCE_REMOVE; });
        const size = 56;
        let [sx, sy] = global.get_pointer();
        const it = this._items.get(app.get_id());
        if (it && !it.dead) { const [x, y] = it.icon.get_transformed_position(); sx = x + ICON / 2; sy = y + ICON / 2; }
        const m = this._mon, cx = m.x + STRUT + (m.width - STRUT) / 2, cy = m.y + m.height / 2;
        const box = new St.Bin({style_class: 'vesper-flyer', width: size, height: size, child: app.create_icon_texture(ICON), x: sx - size / 2, y: sy - size / 2, reactive: false});
        box.set_pivot_point(0.5, 0.5);
        Main.uiGroup.add_child(box);
        box.ease({translation_y: -44, rotation_angle_y: 180, scale_x: 1.15, scale_y: 1.15, duration: 220, mode: E.EASE_OUT_QUAD,
            onComplete: () => box.ease({x: cx - size / 2, y: cy - size / 2, translation_y: 0, rotation_angle_y: 360, scale_x: 2.6, scale_y: 2.6, duration: 380, mode: E.EASE_IN_OUT_CUBIC,
                onComplete: () => { this._burst(cx, cy); box.ease({opacity: 0, scale_x: 3.4, scale_y: 3.4, duration: 220, mode: E.EASE_OUT_QUAD, onComplete: () => box.destroy()}); }})});
    }

    _burst(cx, cy) {
        for (let k = 0; k < 2; k++) {
            const r = new St.Widget({style_class: 'vesper-burst', width: 80, height: 80, x: cx - 40, y: cy - 40, reactive: false});
            r.set_pivot_point(0.5, 0.5); r.scale_x = r.scale_y = 0.4;
            Main.uiGroup.add_child(r);
            r.ease({scale_x: 4 + k * 2, scale_y: 4 + k * 2, opacity: 0, duration: 480 + k * 160, mode: E.EASE_OUT_QUAD, onComplete: () => r.destroy()});
        }
    }

    _hideDockSoon() {
        if (this._dockIdle) return;
        this._dockIdle = GLib.idle_add(GLib.PRIORITY_LOW, () => {
            this._dockIdle = 0;
            const em = Main.extensionManager;
            if (this._dead || em.lookup(DOCK)?.state !== ExtensionState.ACTIVE) return GLib.SOURCE_REMOVE;
            const dis = global.settings.get_strv('disabled-extensions');
            if (dis.includes(DOCK)) global.settings.set_strv('disabled-extensions', dis.filter(x => x !== DOCK));
            em.disableExtension(DOCK);
            return GLib.SOURCE_REMOVE;
        });
    }

    // keepDock: a theme recolour rebuilds the rail at once, so leave the Ubuntu dock switched off
    destroy(keepDock = false) {
        this._dead = true;
        if (this._dockSig) { Main.extensionManager.disconnect(this._dockSig); this._dockSig = 0; }
        if (this._dockStart) { Main.layoutManager.disconnect(this._dockStart); this._dockStart = 0; }
        if (this._dockIdle) { GLib.source_remove(this._dockIdle); this._dockIdle = 0; }
        if (this._waitId) { _off(Main.layoutManager, this._waitId); this._waitId = 0; }
        if (!this._started) { if (!keepDock) Main.extensionManager.enableExtension(DOCK); return; }
        if (this._qId) GLib.source_remove(this._qId);
        if (this._sweepId) GLib.source_remove(this._sweepId);
        for (const [o, id] of this._sigs) _off(o, id);
        this._sigs = [];
        try { this._menuObj?.destroy(); } catch (e) {}   // the menu may already be gone; never let that abort the cleanup
        this._menuObj = null;
        this._label.destroy();
        try { this._cw?.destroy(); } catch (e) { logError(e, 'vesper: coldwave cleanup'); } this._cw = null;
        try { this._status?.destroy(); } catch (e) { logError(e, 'vesper: rail status cleanup'); } this._status = null;
        Main.layoutManager.removeChrome(this._rail); this._rail.destroy();
        Main.layoutManager.removeChrome(this._strut); this._strut.destroy();
        this._items.clear();
        if (!keepDock) Main.extensionManager.enableExtension(DOCK);
    }
}
