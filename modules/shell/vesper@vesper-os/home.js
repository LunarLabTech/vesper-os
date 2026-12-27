// Field Menu — the ✦ menu as a game pause/inventory screen: tabs, item list, emblem, details, unit status.
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';
import St from 'gi://St';
import Pango from 'gi://Pango';
const btnLabel = (text, cls) => { const l = new St.Label({text, style_class: cls || ''}); l.clutter_text.ellipsize = Pango.EllipsizeMode.NONE; return l; };
const noEllipsize = a => { if (a instanceof St.Label) a.clutter_text.ellipsize = Pango.EllipsizeMode.NONE; for (const c of a.get_children()) noEllipsize(c); };
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {glitch} from './glitch.js';
import {c01} from './themecolors.js';
import {UnitShip} from './unitship.js';
import * as AppFavorites from 'resource:///org/gnome/shell/ui/appFavorites.js';

const HOME = GLib.get_home_dir();
export function loadShellConfig() {
    try {
        const p = GLib.build_filenamev([GLib.get_user_config_dir(), 'vesper', 'shell.json']);
        const [ok, d] = GLib.file_get_contents(p);
        return ok ? JSON.parse(new TextDecoder().decode(d)) : {};
    } catch (e) { return {}; }
}
const expand = p => p.replace(/^~(?=\/|$)/, HOME).replace('file://~/', `file://${HOME}/`);
const dec = new TextDecoder();

function readFile(path) {
    try { const [ok, d] = GLib.file_get_contents(path); return ok ? dec.decode(d) : ''; } catch (e) { return ''; }
}

function run(argv, cb) {
    try {
        const p = Gio.Subprocess.new(argv, Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_MERGE);
        p.communicate_utf8_async(null, null, (proc, res) => {
            let out = '';
            try { [, out] = proc.communicate_utf8_finish(res); } catch (e) {}
            cb?.(out ?? '', proc.get_successful());
        });
    } catch (e) { cb?.('', false); }
}

class Stats {
    constructor() { this._prev = null; this._card = null; }

    cpu() {
        const f = readFile('/proc/stat').split('\n')[0].split(/\s+/).slice(1).map(Number);
        const idle = f[3] + f[4], total = f.reduce((a, b) => a + b, 0);
        let pct = 0;
        if (this._prev) pct = 100 * (1 - (idle - this._prev[0]) / Math.max(1, total - this._prev[1]));
        this._prev = [idle, total];
        return Math.round(pct);
    }

    ram() {
        const m = readFile('/proc/meminfo');
        const g = k => parseInt((m.match(new RegExp(`${k}:\\s+(\\d+)`)) || [0, 0])[1]);
        return [(g('MemTotal') - g('MemAvailable')) / 1048576, g('MemTotal') / 1048576];
    }

    gpu() {
        if (!this._card) {
            for (const c of ['card0', 'card1', 'card2'])
                if (GLib.file_test(`/sys/class/drm/${c}/device/gpu_busy_percent`, GLib.FileTest.EXISTS)) { this._card = c; break; }
        }
        if (!this._card) return [0, 0];
        const d = `/sys/class/drm/${this._card}/device`;
        return [parseInt(readFile(`${d}/gpu_busy_percent`)) || 0,
            ((parseInt(readFile(`${d}/mem_info_gtt_used`)) || 0) + (parseInt(readFile(`${d}/mem_info_vram_used`)) || 0)) / 1e9];
    }

    diskFree() {
        try {
            const info = Gio.File.new_for_path(HOME).query_filesystem_info('filesystem::free', null);
            return info.get_attribute_uint64('filesystem::free') / 1e12;
        } catch (e) { return 0; }
    }
}

export class HomeMenu {
    constructor(ext, sounds, wallpaper) {
        this._ext = ext;
        this._sounds = sounds;
        this._wall = wallpaper;
        this._text = JSON.parse(dec.decode(ext.dir.get_child('text.json').load_contents(null)[1]));
        this._stats = new Stats();
        this._open = false;
        this._cat = 0;
        this._item = 0;
        this._row = 'cats';
        this._refreshCount = 0;
        this._tip = Math.floor(Math.random() * this._text.tips.length);
    }

    _loadMenu() {
        const user = GLib.build_filenamev([GLib.get_user_config_dir(), 'vesper', 'menu.json']);
        const path = GLib.file_test(user, GLib.FileTest.EXISTS) ? user : this._ext.dir.get_child('menu.json').get_path();
        return JSON.parse(readFile(path)).categories;
    }

    toggle() { this._open ? this.close() : this.open(); }

    open() {
        if (this._open) return;
        if (Main.overview.visible) Main.overview.hide();
        this._open = true;
        this._cats = this._loadMenu();
        this._build();
        noEllipsize(this._root);
        this._grab = Main.pushModal(this._root, {actionMode: Shell.ActionMode.SYSTEM_MODAL});
        this._root.grab_key_focus();
        this._root.opacity = 0;
        this._root.ease({opacity: 255, duration: 160, mode: Clutter.AnimationMode.EASE_OUT_QUAD});
        this._content.opacity = 0; this._content.translation_x = this._px(60);
        this._wipe.set_pivot_point(0, 0.5);
        this._wipe.ease({scale_x: 1, duration: 200, mode: Clutter.AnimationMode.EASE_IN_QUAD, onComplete: () => {
            this._wipe.set_pivot_point(1, 0.5);
            this._wipe.ease({scale_x: 0, duration: 260, mode: Clutter.AnimationMode.EASE_OUT_QUAD});
            this._content.ease({opacity: 255, translation_x: 0, duration: 320, mode: Clutter.AnimationMode.EASE_OUT_QUAD});
        }});
        this._sounds.play('open_menu');
        glitch(this._root, 300, 0.7);
        this._refresh();
        this._timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 1500, () => { if (!this._resting) this._refresh(); return GLib.SOURCE_CONTINUE; });
        this._tipTimer = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 9, () => { this._nextTip(); return GLib.SOURCE_CONTINUE; });
        this._wall?.setForceRun(true);
        // nobody touching anything for 3 min: freeze the menu's endless animations (ring, scan line, ship,
        // live wallpaper) so the GPU and Remote Desktop rest; the first key/mouse move wakes it
        this._idleMon = global.backend.get_core_idle_monitor();
        this._idleW = this._idleMon.add_idle_watch(180000, () => this._rest(true));
    }

    _rest(on) {
        if (!this._open || !this._root || on === !!this._resting) return;
        this._resting = on;
        if (on) {
            this._scan?.remove_all_transitions(); this._ring?.remove_all_transitions();
            this._ship?.stop(); this._wall?.setForceRun(false);
            this._activeW = this._idleMon.add_user_active_watch(() => { this._activeW = 0; this._rest(false); });
        } else {
            const H = this._root.height, px = this._px;
            if (this._scan) { this._scan.y = -px(150); this._scan.ease({y: H, duration: 9000, mode: Clutter.AnimationMode.LINEAR, repeatCount: -1}); }
            if (this._ring) { this._ring.rotation_angle_z = 0; this._ring.ease({rotation_angle_z: 360, duration: 40000, mode: Clutter.AnimationMode.LINEAR, repeatCount: -1}); }
            if (this._items?.[this._item]?.type === 'unit') this._ship?.start();
            this._wall?.setForceRun(true);
        }
    }

    close(silent = false) {
        this._ship?.stop();
        if (!this._open) return;
        this._open = false;
        if (this._timer) GLib.source_remove(this._timer);
        if (this._tipTimer) GLib.source_remove(this._tipTimer);
        this._timer = this._tipTimer = 0;
        for (const k of ['_idleW', '_activeW']) { if (this._idleMon && this._root && this[k]) try { this._idleMon.remove_watch(this[k]); } catch (e) {} this[k] = 0; }
        this._resting = false;
        if (this._grab) Main.popModal(this._grab);
        this._grab = null;
        this._wall?.setForceRun(false);
        if (!silent) this._sounds.play('close_menu');
        const root = this._root;
        this._root = null;
        root.ease({opacity: 0, duration: 180, mode: Clutter.AnimationMode.EASE_IN_QUAD, onComplete: () => root.destroy()});
    }

    // ---------- building (Field Menu layout) ----------
    // Tabs across the top (Q/E, LB/RB, ◀ ▶), the item list on the left (▲ ▼), a big rotating
    // emblem of the selected item in the middle, and its details + actions on the right.
    // The last tab, UNIT, shows the machine itself as a character sheet with live vitals.
    _build() {
        const mon = Main.layoutManager.primaryMonitor;
        const S = mon.height / 1080, px = v => Math.round(v * S);
        this._S = S; this._px = px;
        const W = mon.width, H = mon.height, M = px(70), TOP = px(132), BOT = px(118);
        this._root = new St.Widget({style_class: 'vesper-home fm-root', reactive: true, can_focus: true, x: mon.x, y: mon.y, width: W, height: H});
        const src = this._wall?.actorFor(mon.index);
        if (src) this._root.add_child(new Clutter.Clone({source: src, width: W, height: H}));
        this._root.add_child(new St.Widget({style_class: 'fm-tint', width: W, height: H}));
        const grid = new St.DrawingArea({width: W, height: H});
        grid.connect('repaint', a => {
            const cr = a.get_context(), [w, h] = a.get_surface_size(), step = px(48);
            cr.setSourceRGBA(...c01('text'), 0.035); cr.setLineWidth(1);
            for (let x = 0; x < w; x += step) { cr.moveTo(x + 0.5, 0); cr.lineTo(x + 0.5, h); }
            for (let y = 0; y < h; y += step) { cr.moveTo(0, y + 0.5); cr.lineTo(w, y + 0.5); }
            cr.stroke(); cr.$dispose();
        });
        this._root.add_child(grid);
        this._scan = new St.Widget({style_class: 'fm-scan', width: W, height: px(150), y: -px(150)});
        this._root.add_child(this._scan);
        this._scan.ease({y: H, duration: 9000, mode: Clutter.AnimationMode.LINEAR, repeatCount: -1});

        this._content = new St.Widget({width: W, height: H});
        this._root.add_child(this._content);
        const add = (a, x, y) => { a.set_position(x, y); this._content.add_child(a); return a; };

        // header line
        add(new St.Label({text: `${(this._text.os_name || 'VESPER').toUpperCase()}  ·  FIELD MENU`, style_class: 'fm-title'}), M, px(16));
        this._greet = add(new St.Label({text: this._greeting(), style_class: 'fm-greet'}), 0, px(18));
        this._clock = add(new St.Label({style_class: 'fm-clock'}), 0, px(12));
        // tabs
        this._tabsBox = add(new St.BoxLayout({style_class: 'fm-tabs', width: W - 2 * M}), M, px(54));
        this._tabsBox.add_child(new St.Label({text: 'Q', style_class: 'fm-key', y_align: Clutter.ActorAlign.CENTER}));
        this._tabs = this._cats.map(c => c.title).map((t, i) => {
            const b = new St.Button({child: btnLabel(t.toUpperCase()), style_class: 'fm-tab', can_focus: false}); b._text = t.toUpperCase();
            b.connect('clicked', () => this._setTab(i, true));
            this._tabsBox.add_child(b); return b;
        });
        this._tabsBox.add_child(new St.Label({text: 'E', style_class: 'fm-key', y_align: Clutter.ActorAlign.CENTER}));

        // left: item list
        this._listW = px(430);
        this._listHead = add(new St.BoxLayout({style_class: 'fm-list-head', width: this._listW}), M, TOP);
        this._listName = new St.Label({style_class: 'fm-list-head-label', x_expand: true}); this._listCount = new St.Label({style_class: 'fm-list-head-label'});
        this._listHead.add_child(this._listName); this._listHead.add_child(this._listCount);
        this._listScroll = add(new St.ScrollView({style_class: 'fm-list-scroll', width: this._listW + px(30), height: H - TOP - BOT - px(34),
            hscrollbar_policy: St.PolicyType.NEVER, vscrollbar_policy: St.PolicyType.EXTERNAL, overlay_scrollbars: true}), M - px(30), TOP + px(34));
        this._itemBox = new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL, style: `padding-left: ${px(30)}px;`});
        this._listScroll.set_child(this._itemBox);

        // middle: emblem / portrait
        const artX = M + this._listW + px(60), infoW = px(370), artW = W - artX - M - infoW - px(50), artH = H - TOP - BOT;
        this._art = add(new St.Widget({style_class: 'fm-art', width: artW, height: artH, clip_to_allocation: true}), artX, TOP);
        const ringS = Math.round(Math.min(artW, artH) * 0.72);
        this._ring = new St.DrawingArea({width: ringS, height: ringS, x: (artW - ringS) / 2, y: (artH - ringS) / 2});
        this._ring.connect('repaint', a => {
            const cr = a.get_context(), [w] = a.get_surface_size(), c = w / 2;
            cr.setSourceRGBA(...c01('text'), 0.5); cr.setLineWidth(1.2); cr.setDash([px(6), px(10)], 0);
            cr.arc(c, c, c - 2, 0, 2 * Math.PI); cr.stroke(); cr.setDash([], 0);
            cr.setSourceRGBA(...c01('text'), 0.18); cr.arc(c, c, c * 0.74, 0, 2 * Math.PI); cr.stroke();
            cr.setSourceRGBA(...c01('acc'), 0.9); cr.setLineWidth(3); cr.arc(c, c, c - 2, -0.4, 0.25); cr.stroke();
            for (let k = 0; k < 4; k++) { const an = k * Math.PI / 2; cr.moveTo(c + Math.cos(an) * (c * 0.8), c + Math.sin(an) * (c * 0.8)); cr.lineTo(c + Math.cos(an) * (c * 0.9), c + Math.sin(an) * (c * 0.9)); }
            cr.setSourceRGBA(...c01('hi'), 0.6); cr.setLineWidth(1.5); cr.stroke(); cr.$dispose();
        });
        this._ring.set_pivot_point(0.5, 0.5);
        this._art.add_child(this._ring);
        this._ring.ease({rotation_angle_z: 360, duration: 40000, mode: Clutter.AnimationMode.LINEAR, repeatCount: -1});
        this._emblem = new St.Bin({width: px(170), height: px(170), x: (artW - px(170)) / 2, y: (artH - px(170)) / 2});
        this._emblem.set_pivot_point(0.5, 0.5);
        this._art.add_child(this._emblem);
        // Unit status: a live 3D hologram of the PC as a starship (unitship.js); it only runs while it is shown
        this._ship = new UnitShip(this._ext.dir, artW, artH, {soundOn: () => this._sounds._settings.get_boolean('sounds')});
        this._portrait = this._ship.actor;
        this._art.add_child(this._portrait);
        for (const [cx, cy, cls] of [[px(14), px(14), 'fm-corner-tl'], [artW - px(32), artH - px(32), 'fm-corner-br']])
            this._art.add_child(new St.Widget({style_class: `fm-corner ${cls}`, width: px(18), height: px(18), x: cx, y: cy}));

        // right: details
        this._info = add(new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL, width: infoW, style_class: 'fm-info'}), W - M - infoW, TOP);
        this._iName = new St.Label({style_class: 'fm-name'}); this._iClass = new St.Label({style_class: 'fm-class'});
        this._iDesc = new St.Label({style_class: 'fm-desc'}); this._iDesc.clutter_text.line_wrap = true; this._iDesc.clutter_text.ellipsize = Pango.EllipsizeMode.NONE;
        this._iRows = new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL, style_class: 'fm-rows'});
        this._iActs = new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL, style_class: 'fm-acts'});
        for (const a of [this._iName, this._iClass, this._iDesc, this._iRows, this._iActs]) this._info.add_child(a);

        // footer
        const footer = add(new St.BoxLayout({style_class: 'fm-foot', width: W - 2 * M}), M, H - px(86));
        for (const [key, what] of [['Q  E', 'TAB'], ['▲ ▼', 'SELECT'], ['ENTER  Ⓐ', 'USE'], ['ESC  Ⓑ', 'BACK']]) {
            footer.add_child(new St.Label({text: key, style_class: 'fm-key', y_align: Clutter.ActorAlign.CENTER}));
            footer.add_child(new St.Label({text: what, style_class: 'fm-hint', y_align: Clutter.ActorAlign.CENTER}));
        }
        footer.add_child(new St.Widget({x_expand: true}));
        this._tipLabel = new St.Label({style_class: 'fm-tip', y_align: Clutter.ActorAlign.CENTER});
        footer.add_child(this._tipLabel);
        this._showTip();

        // the white wipe used when switching in and out
        this._wipe = new St.Widget({style_class: 'fm-wipe', width: W, height: H, scale_x: 0});
        this._root.add_child(this._wipe);

        this._root.connect('key-press-event', (a, ev) => this._onKey(ev));
        Main.layoutManager.uiGroup.add_child(this._root);
        // place right-aligned header bits once their size is known
        this._clock.text = GLib.DateTime.new_now_local().format('%H:%M');
        const [, cw] = this._clock.get_preferred_width(-1), [, gw] = this._greet.get_preferred_width(-1);
        this._clock.x = W - M - cw; this._greet.x = W - M - cw - px(28) - gw;
        this._tab = Math.min(this._tab ?? 0, this._tabs.length - 1);
        this._setTab(this._tab, false);
    }

    _icon(name, size) {
        if (name && name.startsWith('/'))
            return new St.Icon({gicon: Gio.FileIcon.new(Gio.File.new_for_path(name)), icon_size: size});
        return new St.Icon({icon_name: name || 'application-x-executable', icon_size: size, fallback_icon_name: 'application-x-executable'});
    }

    _resolve(it) {
        if (it.type === 'app') {
            const app = Shell.AppSystem.get_default().lookup_app(it.id);
            if (!app) return it.fallback ? this._resolve(it.fallback) : null;
            return {...it, app};
        }
        return it;
    }

    _unitItems() {
        return [
            {label: 'Unit status', type: 'unit', icon: 'computer'},
            {label: 'Lock screen', type: 'action', action: 'lock', icon: 'system-lock-screen', desc: 'Lock the screen. The unit keeps watch while you are away.'},
            {label: 'Log out', type: 'action', action: 'logout', icon: 'system-log-out', desc: 'End this session. Over Remote Desktop you will see the login screen again on reconnect.'},
            {label: 'Settings', type: 'app', id: 'org.gnome.Settings.desktop'},
        ].map(i => this._resolve(i)).filter(Boolean);
    }

    _setTab(i, sound) {
        const n = this._tabs.length;
        this._tab = (i + n) % n; this._isUnit = false;   // UNIT is no longer a tab: its items live in SYSTEM
        this._tabs.forEach((t, k) => k === this._tab ? t.add_style_pseudo_class('checked') : t.remove_style_pseudo_class('checked'));
        this._items = this._isUnit ? this._unitItems() : this._cats[this._tab].items.map(x => this._resolve(x)).filter(Boolean);
        this._listName.text = this._tabs[this._tab]._text;
        this._listCount.text = `${this._items.length} / ${this._items.length}`;
        this._itemBox.destroy_all_children();
        const px = this._px;
        this._itemActors = this._items.map((it, idx) => {
            const row = new St.Button({style_class: 'fm-row', can_focus: false, x_expand: true});
            const box = new St.BoxLayout({x_expand: true});
            const cur = new St.Label({text: '◆', style_class: 'fm-cur', y_align: Clutter.ActorAlign.CENTER, opacity: 0});
            const ic = it.app ? new St.Icon({gicon: it.app.get_icon(), icon_size: px(22)}) : this._icon(it.icon, px(22));
            ic.y_align = Clutter.ActorAlign.CENTER; ic.add_style_class_name('fm-row-icon');
            const lab = new St.Label({text: it.label.toUpperCase(), style_class: 'fm-row-label', y_align: Clutter.ActorAlign.CENTER, x_expand: true});
            const status = new St.Label({text: this._tag(it), style_class: 'fm-row-tag', y_align: Clutter.ActorAlign.CENTER});
            for (const a of [cur, ic, lab, status]) box.add_child(a);
            row.set_child(box); row._status = status; row._cur = cur;
            row.connect('clicked', () => { this._item = idx; this._updateSelection(false); this._activate(); });
            row.connect('notify::hover', () => { if (row.hover && this._item !== idx) { this._item = idx; this._updateSelection(true); } });
            row.opacity = 0; row.translation_x = -px(36);
            row.ease({opacity: 255, translation_x: 0, delay: idx * 35, duration: 260, mode: Clutter.AnimationMode.EASE_OUT_QUAD});
            this._itemBox.add_child(row);
            return row;
        });
        noEllipsize(this._itemBox);
        this._item = 0;
        this._refreshServices();
        this._updateSelection(false);
        if (sound) this._sounds.play('move');
    }

    _tag(it) {
        if (it.app) return it.app.state === Shell.AppState.RUNNING ? 'OPEN' : 'APP';
        if (it.action === 'sound-toggle') return this._sounds._settings.get_boolean('sounds') ? 'ON' : 'OFF';
        return {folder: 'FOLDER', uri: 'WEB', cmd: 'TOOL', service: '…', action: 'ACTION', unit: 'LIVE'}[it.type] || '';
    }

    _desc(it) {
        if (it.desc) return it.desc;
        if (it.app) return it.app.get_description() || `Opens ${it.app.get_name()}.`;
        if (it.type === 'folder') return `Opens ${it.path.replace(/^~\//, '~/')} in Files.`;
        if (it.type === 'service') return 'A background job. USE switches it on or off.';
        if (it.type === 'action') return {'sound-toggle': 'Every sound effect on the desktop, on or off: menus, window glitches, the typing text, game mode and the game library.', 'pause-all': 'Stops every background AI job and unloads all models. Use this before playing.', 'resume-all': 'Lets the background AI jobs continue where they stopped.'}[it.action] || '';
        if (it.type === 'cmd') return 'Runs a tool.';
        return '';
    }

    _class(it) {
        const cat = this._isUnit ? 'UNIT' : this._cats[this._tab].title.toUpperCase();
        const kind = it.app ? 'APP' : {folder: 'FOLDER', uri: 'WEB PAGE', cmd: 'TOOL', service: 'BACKGROUND JOB', action: 'ACTION', unit: 'THIS COMPUTER'}[it.type] || 'ITEM';
        return `${cat}  ·  ${kind}`;
    }

    _detailRows(it) {
        const rows = [];
        if (it.app) {
            const wins = it.app.get_windows().length;
            rows.push(['STATE', it.app.state === Shell.AppState.RUNNING ? 'OPEN' : 'NOT OPEN'], ['WINDOWS', `${wins}`]);
        } else if (it.type === 'folder') {
            const p = expand(it.path); let n = 0;
            try { const en = Gio.File.new_for_path(p).enumerate_children('standard::name', 0, null); while (en.next_file(null) && n < 999) n++; en.close(null); } catch (e) {}
            rows.push(['PATH', it.path], ['CONTAINS', `${n} items`]);
        } else if (it.type === 'service') rows.push(['UNIT', it.unit]);
        return rows;
    }

    _bar(label, frac, text) {
        const px = this._px, w = px(170);
        const row = new St.BoxLayout({style_class: 'fm-stat'});
        row.add_child(new St.Label({text: label, style_class: 'fm-stat-label', width: px(96), y_align: Clutter.ActorAlign.CENTER}));
        const track = new St.Widget({style_class: 'fm-stat-track', width: w, height: px(6), y_align: Clutter.ActorAlign.CENTER});
        const fill = new St.Widget({style_class: 'fm-stat-fill', width: 0, height: px(6)});
        track.add_child(fill); row.add_child(track);
        row.add_child(btnLabel(text, 'fm-stat-val'));
        fill.ease({width: Math.round(w * Math.max(0, Math.min(1, frac))), duration: 500, mode: Clutter.AnimationMode.EASE_OUT_QUAD});
        return row;
    }

    _fillInfo() {
        const it = this._items[this._item];
        this._iRows.destroy_all_children(); this._iActs.destroy_all_children();
        if (!it) { this._iName.text = ''; this._iClass.text = ''; this._iDesc.text = 'Nothing here yet.'; return; }
        this._iName.text = it.type === 'unit' ? (GLib.get_host_name() || 'UNIT').toUpperCase() : it.label.toUpperCase();
        this._iClass.text = this._class(it);
        if (it.type === 'unit') {
            this._iDesc.text = 'A live picture of this computer. The ship flies faster the busier the CPU and GPU are, and boosts when they work hard. The bars show how much of each part is in use right now.';
            this._unitBars();
        } else {
            this._iDesc.text = this._desc(it);
            for (const [k, v] of this._detailRows(it)) {
                const r = new St.BoxLayout({style_class: 'fm-kv'});
                r.add_child(new St.Label({text: k, style_class: 'fm-kv-k', width: this._px(96)})); r.add_child(new St.Label({text: v, style_class: 'fm-kv-v'}));
                this._iRows.add_child(r);
            }
        }
        const acts = [['USE', () => this._activate()]];
        if (it.app) {
            acts.push(['NEW WINDOW', () => { it.app.open_new_window(-1); this.close(true); }]);
            const fav = AppFavorites.getAppFavorites(), id = it.app.get_id();
            acts.push([fav.isFavorite(id) ? 'REMOVE FROM RAIL' : 'PIN TO RAIL', () => { fav.isFavorite(id) ? fav.removeFavorite(id) : fav.addFavorite(id); this._sounds.play('select'); this._fillInfo(); }]);
        }
        if (it.type === 'unit') acts.length = 0;
        acts.forEach(([t, fn], k) => {
            const b = new St.Button({child: btnLabel((k === 0 ? '▸  ' : '') + t), style_class: 'fm-act' + (k === 0 ? ' fm-act-main' : ''), can_focus: false, x_expand: true}); b.child.x_align = Clutter.ActorAlign.START;
            b.connect('clicked', fn); this._iActs.add_child(b);
        });
        noEllipsize(this._info);
    }

    _unitBars() {
        this._iRows.destroy_all_children();
        const [busy, gmem] = this._stats.gpu(), [used, total] = this._stats.ram(), cpu = this._lastCpu ?? this._stats.cpu();
        this._iRows.add_child(this._bar('CPU', cpu / 100, `${cpu}%`));
        this._iRows.add_child(this._bar('GPU', busy / 100, `${busy}%`));
        this._iRows.add_child(this._bar('RAM', used / Math.max(1, total), `${used.toFixed(0)} / ${total.toFixed(0)} G`));
        this._iRows.add_child(this._bar('GPU RAM', gmem / Math.max(1, total), `${gmem.toFixed(0)} G`));
        let free = 0, size = 1;
        try { const fi = Gio.File.new_for_path(HOME).query_filesystem_info('filesystem::free,filesystem::size', null); free = fi.get_attribute_uint64('filesystem::free') / 1e12; size = fi.get_attribute_uint64('filesystem::size') / 1e12; } catch (e) {}
        this._iRows.add_child(this._bar('DISK', 1 - free / Math.max(size, 0.001), `${free.toFixed(2)} TB free`));
        const up = parseFloat(readFile('/proc/uptime')) || 0;
        const r = new St.BoxLayout({style_class: 'fm-kv'});
        r.add_child(new St.Label({text: 'ON FOR', style_class: 'fm-kv-k', width: this._px(96)})); r.add_child(new St.Label({text: `${Math.floor(up / 3600)} h ${Math.floor(up % 3600 / 60)} min`, style_class: 'fm-kv-v'}));
        this._iRows.add_child(r);
    }

    _updateSelection(sound) {
        const it = this._items[this._item];
        this._itemActors.forEach((r, i) => {
            const sel = i === this._item;
            sel ? r.add_style_pseudo_class('selected') : r.remove_style_pseudo_class('selected');
            r.ease({translation_x: sel ? this._px(14) : 0, duration: 180, mode: Clutter.AnimationMode.EASE_OUT_QUAD});
            r._cur.ease({opacity: sel ? 255 : 0, duration: 120});
        });
        const row = this._itemActors[this._item];
        if (row) {
            const adj = this._listScroll.vadjustment;
            if (adj) {
                const [y, h] = [row.y, row.height];
                if (y < adj.value) adj.value = y - 10;
                else if (y + h > adj.value + adj.page_size) adj.value = y + h - adj.page_size + 10;
            }
        }
        const unit = it?.type === 'unit';
        this._portrait.ease({opacity: unit ? 255 : 0, duration: 300});
        if (unit && this._open) this._ship?.start(); else this._ship?.stop();
        this._ring.ease({opacity: unit ? 0 : 255, duration: 300});
        this._emblem.set_child(null);
        if (it && !unit) {
            const ic = it.app ? new St.Icon({gicon: it.app.get_icon(), icon_size: this._px(150)}) : this._icon(it.icon, this._px(150));
            ic.add_style_class_name('fm-emblem');
            this._emblem.set_child(ic);
            this._emblem.scale_x = this._emblem.scale_y = 0.6; this._emblem.rotation_angle_y = 80; this._emblem.opacity = 0;
            this._emblem.ease({scale_x: 1, scale_y: 1, rotation_angle_y: 0, opacity: 255, duration: 320, mode: Clutter.AnimationMode.EASE_OUT_BACK});
        }
        this._fillInfo();
        if (sound) this._sounds.play('move');
    }

    // ---------- input ----------
    _onKey(ev) {
        const k = ev.get_key_symbol();
        const map = {[Clutter.KEY_Left]: 'left', [Clutter.KEY_Right]: 'right', [Clutter.KEY_Up]: 'up', [Clutter.KEY_Down]: 'down',
            [Clutter.KEY_Return]: 'select', [Clutter.KEY_KP_Enter]: 'select', [Clutter.KEY_space]: 'select',
            [Clutter.KEY_Escape]: 'back', [Clutter.KEY_BackSpace]: 'back', [Clutter.KEY_Super_L]: 'home', [Clutter.KEY_Super_R]: 'home',
            [Clutter.KEY_Tab]: 'rb', [Clutter.KEY_ISO_Left_Tab]: 'lb', [Clutter.KEY_q]: 'lb', [Clutter.KEY_e]: 'rb', [Clutter.KEY_Q]: 'lb', [Clutter.KEY_E]: 'rb'};
        const act = map[k];
        if (!act) return Clutter.EVENT_PROPAGATE;
        this.onPad(act);
        return Clutter.EVENT_STOP;
    }

    onPad(act) {
        if (!this._open) { if (act === 'home') this.open(); return; }
        const nI = this._items.length;
        if (act === 'home' || act === 'back') { this.close(); return; }
        if (act === 'left' || act === 'lb') this._setTab(this._tab - 1, true);
        else if (act === 'right' || act === 'rb') this._setTab(this._tab + 1, true);
        else if ((act === 'up' || act === 'down') && nI) { this._item = (this._item + (act === 'down' ? 1 : -1) + nI) % nI; this._updateSelection(true); }
        else if (act === 'select') this._activate();
    }

    _activate() {
        const it = this._items[this._item];
        if (!it) return;
        this._sounds.play('select');
        const ctx = global.create_app_launch_context(0, -1);
        const card = this._itemActors[this._item];
        if (it.type === 'unit') return;
        card.ease({translation_x: this._px(30), duration: 90, mode: Clutter.AnimationMode.EASE_OUT_QUAD,
            onComplete: () => card.ease({translation_x: this._px(14), duration: 160, mode: Clutter.AnimationMode.EASE_OUT_BACK})});
        try {
            switch (it.type) {
            case 'app': it.app.activate(); this.close(true); break;
            case 'folder': {
                const path = expand(it.path);
                GLib.mkdir_with_parents(path, 0o755);
                Gio.AppInfo.launch_default_for_uri(Gio.File.new_for_path(path).get_uri(), ctx);
                this.close(true);
                break;
            }
            case 'uri': Gio.AppInfo.launch_default_for_uri(expand(it.uri), ctx); this.close(true); break;
            case 'cmd': {
                const argv = it.cmd.map(a => expand(a.replace('~/', `${HOME}/`)));
                if (it.terminal) GLib.spawn_async(null, ['ptyxis', '--new-window', '--', ...argv], null, GLib.SpawnFlags.SEARCH_PATH, null);
                else GLib.spawn_async(null, argv, null, GLib.SpawnFlags.SEARCH_PATH, null);
                this.close(true);
                break;
            }
            case 'service': this._toggleService(it, card); break;
            case 'action': this._action(it.action); break;
            }
        } catch (e) {
            logError(e, 'Vesper activate');
            this._sounds.play('error');
            Main.notifyError('Could not open', `${it.label}: ${e.message}`);
        }
    }

    _toggleService(it, card) {
        card._status.text = '…';
        run(['systemctl', '--user', 'is-active', it.unit], out => {
            const active = out.trim() === 'active' || out.trim() === 'activating';
            run(['systemctl', '--user', active ? 'stop' : 'start', it.unit], () => {
                this._sounds.play(active ? 'back' : 'levelup');
                this._refreshServices();
            });
        });
    }

    _action(name) {
        if (name === 'sound-toggle') {           // ONE switch for every sound effect (desktop, windows, typing, game library, GNOME)
            const on = !this._sounds._settings.get_boolean('sounds');
            this._sounds._settings.set_boolean('sounds', on);            // takes effect at once in the shell
            run([`${HOME}/.local/bin/vesper-sound`, on ? 'on' : 'off']);  // game library + GNOME event sounds
            const card = this._itemActors[this._item]; if (card?._status) card._status.text = on ? 'ON' : 'OFF';
            if (on) this._sounds.play('levelup');
            return;
        }
        if (name === 'lock') { this.close(true); Main.screenShield?.lock(true); return; }
        if (name === 'logout') { this.close(true); run(['gnome-session-quit', '--logout']); return; }
        if (name === 'pause-all' || name === 'resume-all') {
            // Hooks come from ~/.config/vesper/shell.json: {"pause_hooks": ["shell command", ...], "resume_hooks": [...]}
            const pause = name === 'pause-all';
            const hooks = (loadShellConfig()[pause ? 'pause_hooks' : 'resume_hooks'] || []).map(c => `(${c}) || true`);
            run(['sh', '-c', hooks.length ? hooks.join('; ') : 'true'], () => {
                this._sounds.play('levelup');
                Main.notify(pause ? 'Game mode ready' : 'Jobs resumed',
                    hooks.length ? (pause ? 'Background jobs paused.' : 'Background jobs started again.')
                                 : 'No hooks set yet: add pause_hooks / resume_hooks to ~/.config/vesper/shell.json.');
                this._refreshServices();
            });
        }
    }

    // ---------- live data ----------
    _refreshServices() {
        (this._items || []).forEach((it, i) => {
            if (it.type !== 'service') return;
            run(['systemctl', '--user', 'is-active', it.unit], out => {
                const card = this._itemActors?.[i];
                if (!card || !this._open) return;
                const s = out.trim();
                card._status.text = s === 'active' ? '● Running' : s === 'activating' ? '● Starting' : '⏸ Stopped';
                card._status.text = s === 'active' ? 'RUNNING' : s === 'activating' ? 'STARTING' : 'STOPPED';
                card._status.style_class = `fm-row-tag ${s === 'active' || s === 'activating' ? 'on' : 'off'}`;
            });
        });
    }

    _refresh() {
        if (!this._open) return;
        this._clock.text = GLib.DateTime.new_now_local().format('%H:%M');
        this._lastCpu = this._stats.cpu();
        if (this._items?.[this._item]?.type === 'unit') this._unitBars();
        if (this._refreshCount++ % 4 === 0) this._refreshServices();
    }

    _greeting() {
        const h = GLib.DateTime.new_now_local().get_hour();
        const time = h < 5 ? 'night' : h < 12 ? 'morning' : h < 18 ? 'afternoon' : h < 22 ? 'evening' : 'night';
        const opts = this._text.greetings.filter(g => g.time === time);
        const g = opts[Math.floor(Math.random() * opts.length)] || {text: 'Welcome back, {name}.'};
        const real = GLib.get_real_name();
        const name = real && real !== 'Unknown' ? real.split(' ')[0] : GLib.get_user_name();
        return g.text.replace('{name}', name.charAt(0).toUpperCase() + name.slice(1));
    }

    _showTip() { this._tipLabel.text = `${this._text.tips[this._tip % this._text.tips.length]}`; }

    _nextTip() {
        this._tip++;
        this._tipLabel.ease({opacity: 0, duration: 250, onComplete: () => { this._showTip(); this._tipLabel.ease({opacity: 255, duration: 300}); }});
    }

    destroy() {
        try { this._ship?.destroy(); } catch (e) { logError(e, 'unit ship cleanup'); } this._ship = null;
        if (this._open) this.close(true);
    }
}
