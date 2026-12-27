import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import St from 'gi://St';
import Pango from 'gi://Pango';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

import {LiveWallpaper} from './wallpaper.js';
import {HomeMenu} from './home.js';
import {Sounds} from './sounds.js';
import {Gamepad} from './gamepad.js';
import {DesktopHud} from './widgets.js';
import {GameRail} from './gamerail.js';
import {glitch} from './glitch.js';
import {TCreset, c255} from './themecolors.js';
const _off = (o, id) => { if (!o || !id) return; try { if (!(o instanceof GObject.Object) || GObject.signal_handler_is_connected(o, id)) o.disconnect(id); } catch (e) {} };   // never disconnect twice (plain JS signal objects: just disconnect)

let booted = false;   // module scope survives disable/enable (e.g. lock/unlock), so the fanfare plays once per login

const HomeButton = GObject.registerClass(
class HomeButton extends PanelMenu.Button {
    _init(dir, cb) {
        super._init(0.0, 'Home', true);
        this._cb = cb;
        this.add_style_class_name('vesper-home-btn');
        const box = new St.BoxLayout({style_class: 'vesper-home-box'});
        box.add_child(new St.Label({text: '\u2726', y_align: Clutter.ActorAlign.CENTER, style_class: 'vesper-home-star'}));
        box.add_child(new St.Label({text: 'MENU', y_align: Clutter.ActorAlign.CENTER, style_class: 'vesper-home-label'}));
        this.add_child(box);
        for (const l of box.get_children()) l.clutter_text.ellipsize = Pango.EllipsizeMode.NONE;
    }

    vfunc_event(event) {
        const t = event.type();
        if (t === Clutter.EventType.BUTTON_RELEASE || t === Clutter.EventType.TOUCH_END) {
            this._cb();
            return Clutter.EVENT_STOP;
        }
        return Clutter.EVENT_PROPAGATE;
    }
});

export default class Vesper extends Extension {
    enable() {
        this._settings = this.getSettings();
        this._sounds = new Sounds(this.dir.get_child('sounds'), this._settings);
        this._wall = new LiveWallpaper(this.dir, this._settings);
        this._home = new HomeMenu(this, this._sounds, this._wall);
        this._hud = this._settings.get_boolean('desktop-widgets') ? new DesktopHud(this, this._wall) : null;
        try { this._rail = this._settings.get_boolean('game-rail') ? new GameRail(this) : null; }
        catch (e) { logError(e, 'vesper: side rail failed, falling back to the Ubuntu dock'); this._rail = null; Main.extensionManager.enableExtension('ubuntu-dock@ubuntu.com'); }
        this._pad = new Gamepad(btn => this._home.onPad(btn));
        // gentle glitch on new notification banners, and on the whole screen right after a theme switch
        const bin = Main.messageTray._bannerBin;
        if (bin) this._bannerId = bin.connect('child-added', (_b, child) => glitch(child, 240, 0.6));
        const flag = GLib.build_filenamev([GLib.get_user_cache_dir(), 'vesper', 'theme-switched']);
        if (GLib.file_test(flag, GLib.FileTest.EXISTS)) {
            GLib.unlink(flag);
            this._themeFx = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 120, () => { this._themeFx = 0; glitch(Main.layoutManager.uiGroup, 420, 0.9); return GLib.SOURCE_REMOVE; });
        }

        this._watchTheme();
        this._winSounds();

        Main.wm.addKeybinding('home-menu', this._settings, Meta.KeyBindingFlags.NONE,
            Shell.ActionMode.NORMAL | Shell.ActionMode.OVERVIEW, () => this._home.toggle());

        this._button = new HomeButton(this.dir, () => this._home.toggle());
        Main.panel.addToStatusArea('vesper-home', this._button, 0, 'left');

        if (!booted) {
            booted = true;
            const welcome = () => {
                if (this._settings.get_boolean('startup-sound')) this._sounds.play(Math.random() < 0.5 ? 'startup_aurora' : 'startup_pulse');
                if (this._settings.get_boolean('home-on-login'))
                    this._welcomeId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 1200, () => { this._welcomeId = 0; this._home.open(); return GLib.SOURCE_REMOVE; });
            };
            if (Main.layoutManager._startingUp)
                this._startupId = Main.layoutManager.connect('startup-complete', () => { Main.layoutManager.disconnect(this._startupId); this._startupId = 0; welcome(); });
        }

        if (GLib.getenv('VESPER_TEST')) this._selfTest(GLib.getenv('VESPER_TEST'));
    }

    // ---- glitch sounds for windows: open / close / minimize / restore / maximize / unmaximize (only while Burn My Windows draws its glitch, so sound and picture match)
    _winSounds() {
        const BMW = 'burn-my-windows@schneegans.github.com';
        const normal = actor => { try { const w = actor.meta_window; return w && !w.skip_taskbar && w.get_window_type() === Meta.WindowType.NORMAL; } catch (e) { return false; } };
        const on = () => !Main.layoutManager._startingUp && Main.extensionManager.lookup(BMW)?.state === 1;
        // Game Mode's window (the game library, opened by vesper-gamemode right after it writes its pid file) gets the
        // game-mode glitch instead of the normal window sound, and the power-up sound when it closes
        const gmPid = GLib.build_filenamev([GLib.get_user_cache_dir(), 'vesper', 'gamemode.pid']);
        const isGameMode = actor => {
            try {
                if (!/firefox/i.test(actor.meta_window.get_wm_class() ?? '')) return false;
                const f = Gio.File.new_for_path(gmPid).query_info('time::modified', 0, null);
                return Date.now() / 1000 - f.get_attribute_uint64('time::modified') < 25;
            } catch (e) { return false; }
        };
        this._gameWin = null;
        this._wmMap = global.window_manager.connect('map', (_wm, actor) => {
            if (!on() || !normal(actor)) return;
            if (!this._gameWin && isGameMode(actor)) { this._gameWin = actor; this._sounds.play('glitch_game'); }
            else this._sounds.variant('glitch_open');
        });
        this._wmDestroy = global.window_manager.connect('destroy', (_wm, actor) => {
            if (actor === this._gameWin) { this._gameWin = null; if (on()) this._sounds.play('glitch_game_off'); return; }
            if (on() && normal(actor)) this._sounds.variant('glitch_close');
        });
        this._wmMin = global.window_manager.connect('minimize', (_wm, actor) => { if (on() && normal(actor)) this._sounds.variant('glitch_minimize', 2); });
        this._wmUnmin = global.window_manager.connect('unminimize', (_wm, actor) => { if (on() && normal(actor)) this._sounds.variant('glitch_restore', 2); });
        this._wmSize = global.window_manager.connect('size-change', (_wm, actor, change) => {
            if (!on() || !normal(actor)) return;
            const C = Meta.SizeChange;
            if (change === C.MAXIMIZE || change === C.FULLSCREEN) this._sounds.variant('glitch_maximize', 2);
            else if (change === C.UNMAXIMIZE || change === C.UNFULLSCREEN) this._sounds.variant('glitch_unmaximize', 2);
        });
    }

    // ---- theme switch in place ----
    // vesper-theme writes the new colours and stylesheet, then touches ~/.cache/vesper/theme-switched.
    // We see that here and recolour without turning the extension off and on: the screen fades to the new
    // background colour, the stylesheet is reloaded, the parts that draw colours in code are rebuilt, and it
    // fades back with a glitch. Nothing else in GNOME is touched (the Ubuntu dock stays off, apps keep running).
    _watchTheme() {
        const dir = Gio.File.new_for_path(GLib.build_filenamev([GLib.get_user_cache_dir(), 'vesper']));
        try { dir.make_directory_with_parents(null); } catch (e) {}
        this._flag = dir.get_child('theme-switched');
        this._mon = dir.monitor_directory(Gio.FileMonitorFlags.NONE, null);
        this._monId = this._mon.connect('changed', (_m, f, _o, ev) => {
            if (!f.equal(this._flag) || (ev !== Gio.FileMonitorEvent.CREATED && ev !== Gio.FileMonitorEvent.CHANGES_DONE_HINT)) return;
            if (this._restyleId) GLib.source_remove(this._restyleId);
            this._restyleId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 150, () => { this._restyleId = 0; this._restyle(); return GLib.SOURCE_REMOVE; });
        });
    }

    _restyle() {
        if (this._restyling) { this._restyleAgain = true; return; }
        this._restyling = true;
        try { this._flag.delete(null); } catch (e) {}   // tells vesper-theme the switch was handled in place
        TCreset();
        const [r, g, b] = (() => { try { return c255('void') ?? [8, 8, 10]; } catch (e) { return [8, 8, 10]; } })();
        this._sounds?.play('glitch_theme');
        const veil = new St.Widget({reactive: false, opacity: 0, style: `background-color: rgb(${r},${g},${b});`});
        veil.add_constraint(new Clutter.BindConstraint({source: global.stage, coordinate: Clutter.BindCoordinate.ALL}));
        Main.layoutManager.uiGroup.add_child(veil);
        veil.ease({opacity: 235, duration: 170, mode: Clutter.AnimationMode.EASE_IN_QUAD, onComplete: () => {
            try { this._rebuildThemed(); } catch (e) { logError(e, 'vesper: theme recolour'); }
            Main.layoutManager.uiGroup.set_child_above_sibling(veil, null);
            veil.ease({opacity: 0, duration: 320, delay: 60, mode: Clutter.AnimationMode.EASE_OUT_QUAD, onComplete: () => {
                veil.destroy();
                this._restyling = false;
                if (this._restyleAgain) { this._restyleAgain = false; this._restyle(); }
            }});
            glitch(Main.layoutManager.uiGroup, 380, 0.8);
        }});
    }

    _rebuildThemed() {
        // stylesheet (menus, panels, buttons: everything styled by CSS)
        const ext = Main.extensionManager.lookup(this.uuid);
        const theme = St.ThemeContext.get_for_stage(global.stage).get_theme();
        if (ext?.stylesheet) { theme.unload_stylesheet(ext.stylesheet); theme.load_stylesheet(ext.stylesheet); }
        // parts that bake colours in at build time
        const homeOpen = this._home?._open;
        this._home?.close(true);
        this._home?.destroy();
        this._home = new HomeMenu(this, this._sounds, this._wall);
        this._hud?.destroy();
        this._hud = this._settings.get_boolean('desktop-widgets') ? new DesktopHud(this, this._wall) : null;
        if (this._rail) {
            try { this._rail.destroy(true); } catch (e) { logError(e, 'vesper: rail cleanup (recolour)'); }
            this._rail = null;
            try { this._rail = new GameRail(this); } catch (e) { logError(e, 'vesper: rail rebuild'); }
        }
        if (homeOpen) this._home.open();
        // the wallpaper follows its gsettings key by itself
    }

    // Used only in a throw-away headless test shell: screenshots the desktop and the Home menu.
    _selfTest(outDir) {
        const shot = (name, cb) => {
            const file = Gio.File.new_for_path(`${outDir}/${name}.png`);
            const stream = file.replace(null, false, Gio.FileCreateFlags.NONE, null);
            new Shell.Screenshot().screenshot(false, stream, (o, res) => {
                try { o.screenshot_finish(res); } catch (e) { log(`VESPER_TEST shot ${name} failed: ${e}`); }
                stream.close(null);
                log(`VESPER_TEST shot ${name}`);
                cb?.();
            });
        };
        const steps = [
            [4000, () => shot('1_desktop')],
            [1500, () => shot('1b_desktop_later')],
            [500, () => this._home.open()],
            [2000, () => shot('2_home')],
            [300, () => { this._home.onPad('right'); this._home.onPad('right'); }],
            [800, () => shot('3_home_ai')],
            [300, () => this._home.onPad('down')],
            [800, () => shot('4_home_items')],
            [300, () => { for (let i = 0; i < 3; i++) this._home.onPad('right'); }],
            [800, () => shot('5_system')],
            [300, () => this._home._setTab(this._home._tabs.length - 1, false)],
            [900, () => shot('5b_unit')],
            [300, () => this._home.onPad('lb')],
            [700, () => shot('5c_tab_left')],
            [300, () => this._home.close()],
            [800, () => { this._button.menu?.open?.(); Main.panel.statusArea.quickSettings?.menu?.open(); }],
            [1200, () => shot('6_quicksettings')],
            [300, () => { Main.panel.statusArea.quickSettings?.menu?.close(); Main.overview.show(); }],
            [1800, () => shot('7_overview')],
            [300, () => { Main.overview.hide(); log(`VESPER_TEST state ${JSON.stringify(this._wall.state)}`); }],
            [800, () => { log('VESPER_TEST done'); }],
        ];
        if (GLib.getenv('VESPER_TEST_WINDOWS')) {
            steps.length = 0;
            steps.push([3000, () => Main.layoutManager.emit('monitors-changed')]);
            steps.push([6000, () => shot('w0_rail')]);
            steps.push([200, () => this._rail?._scrollTo(1000, true)]);
            steps.push([600, () => shot('w0_rail_scrolled')]);
            steps.push([200, () => { const r = this._rail?._order?.[1]; if (r) { r.w.sync_hover = () => {}; r.w.hover = true; } }]);
            steps.push([500, () => shot('w0_rail_hover')]);
            steps.push([200, () => { const it = [...(this._rail?._items?.values() ?? [])][1]; if (it) this._rail._launch(it.app); }]);
            steps.push([150, () => shot('w0_launch1')]);
            steps.push([250, () => shot('w0_launch2')]);
            steps.push([250, () => shot('w0_launch3')]);
            steps.push([7000, () => shot('w1_windows')]);
            steps.push([300, () => Main.overview.show()]);
            steps.push([1800, () => shot('w2_overview')]);
            steps.push([300, () => { Main.overview.hide(); log('VESPER_TEST done'); }]);
        }
        if (GLib.getenv('VESPER_TEST_RAILREMOVE')) {      // remove rail items in memory only (real favourites untouched)
            steps.length = 0;
            steps.push([5000, () => shot('r0_before')]);
            steps.push([300, () => { const R = this._rail, orig = R._apps.bind(R); R._apps = () => orig().filter((a, i) => i !== 2 && i !== 4); R._rebuild(false); }]);
            steps.push([1500, () => shot('r1_after')]);
            steps.push([300, () => log('VESPER_TEST done')]);
        }
        if (GLib.getenv('VESPER_TEST_MENU')) {
            steps.length = 0;
            steps.push([6000, () => { this._home.open(); this._home._setTab(1, false); }]);
            steps.push([1500, () => shot('m1_learn')]);
            steps.push([300, () => this._home._setTab(this._home._tabs.length - 1, false)]);
            steps.push([1500, () => shot('m2_system')]);
        }
        if (GLib.getenv('VESPER_TEST_STATUS')) {
            steps.length = 0;
            steps.push([6000, () => shot('s0_desktop')]);
            steps.push([300, () => Main.panel.statusArea.quickSettings?.menu?.open()]);
            steps.push([900, () => shot('s1_quicksettings')]);
            steps.push([300, () => { Main.panel.statusArea.quickSettings?.menu?.close(); Main.panel.statusArea.dateMenu?.menu?.open(); }]);
            steps.push([900, () => shot('s2_calendar')]);
            steps.push([300, () => { Main.panel.statusArea.dateMenu?.menu?.close(); Main.overview.show(); }]);
            steps.push([1800, () => shot('s3_overview')]);
            steps.push([300, () => { Main.overview.hide(); log('VESPER_TEST done'); }]);
        }
        if (GLib.getenv('VESPER_TEST_SCENES')) {
            steps.length = 0;
            steps.push([3000, () => this._home.close(true)]);
            for (const sc of (GLib.getenv('VESPER_TEST_SCENES') === '1' ? ['arcade', 'aurora', 'sunrise', 'bubbles'] : GLib.getenv('VESPER_TEST_SCENES').split(','))) {
                steps.push([600, () => { this._hidden = Main.layoutManager.uiGroup.get_children().filter(c => c.visible && c !== Main.layoutManager._backgroundGroup && c !== global.window_group).concat(global.get_window_actors()); this._hidden.forEach(c => c.hide()); this._settings.set_string('wallpaper-scene', sc); }]);
                steps.push([2500, () => shot(`scene_${sc}`)]);
            }
            steps.push([500, () => { this._hidden?.forEach(c => c.show()); log('VESPER_TEST done'); }]);
        }
        let delay = 0;
        this._testIds = steps.map(([d, fn]) => { delay += d; return GLib.timeout_add(GLib.PRIORITY_DEFAULT, delay, () => { try { fn(); } catch (e) { log(`VESPER_TEST step error ${e}\n${e.stack}`); } return GLib.SOURCE_REMOVE; }); });
    }

    disable() {
        for (const k of ['_wmMap', '_wmDestroy', '_wmMin', '_wmUnmin', '_wmSize']) { _off(global.window_manager, this[k]); this[k] = 0; }
        if (this._restyleId) { GLib.source_remove(this._restyleId); this._restyleId = 0; }
        if (this._mon) { _off(this._mon, this._monId); this._mon.cancel(); this._mon = null; }
        if (this._bannerId) { _off(Main.messageTray._bannerBin, this._bannerId); this._bannerId = 0; }
        if (this._themeFx) { GLib.source_remove(this._themeFx); this._themeFx = 0; }
        (this._testIds || []).forEach(id => GLib.source_remove(id));
        this._testIds = null;
        if (this._welcomeId) GLib.source_remove(this._welcomeId);
        if (this._startupId) _off(Main.layoutManager, this._startupId);
        this._welcomeId = this._startupId = 0;
        Main.wm.removeKeybinding('home-menu');
        this._hud?.destroy();
        // while the screen is locked GNOME switches extensions off and back on: keep the Ubuntu dock off then
        // (flipping it on every lock is what broke it and left empty boxes behind the rail)
        try { this._rail?.destroy(Main.sessionMode.isLocked || Main.sessionMode.currentMode === 'unlock-dialog'); } catch (e) { logError(e, "vesper: rail cleanup"); } this._rail = null;
        this._home?.destroy();
        this._pad?.destroy();
        this._wall?.destroy();
        this._button?.destroy();
        this._hud = this._home = this._pad = this._wall = this._button = this._sounds = this._settings = null;
    }
}
