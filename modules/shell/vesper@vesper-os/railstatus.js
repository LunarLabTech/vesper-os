// Rail status: the top bar is switched off and everything it held moves to the bottom of the left rail.
//   clock (time + date)  -> click opens the calendar & notifications (a dot shows unread notifications)
//   status icons          -> screen sharing / recording, app tray icons, keyboard, accessibility...
//   quick settings        -> Wi-Fi, sound, battery, power, stacked vertically; click opens the usual menu
// The real panel buttons are moved (not copied), so every menu keeps working; they open to the right of the rail.
// disable() puts everything back exactly where it was.
import GObject from 'gi://GObject';
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import St from 'gi://St';
import Pango from 'gi://Pango';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {c255} from './themecolors.js';
const _off = (o, id) => { if (!o || !id) return; try { if (!(o instanceof GObject.Object) || GObject.signal_handler_is_connected(o, id)) o.disconnect(id); } catch (e) {} };   // never disconnect twice (plain JS signal objects: just disconnect)

const css = (k, a = 1) => { const [r, g, b] = c255(k, 'rail'); return `rgba(${r},${g},${b},${a})`; };
const VERT = Clutter.Orientation.VERTICAL;

export class RailStatus {
    constructor(width) {
        this._moved = [];          // [actor, parent, index]
        this._shrunk = []; this._styled = [];
        this._menus = [];          // [boxPointer, oldSide, oldUserSide]
        this._sigs = [];
        this._idles = new Set(); this._dead = false;
        this._gone = new Set();      // objects GNOME destroyed while we held them: never touch these again
        const panel = Main.panel, lm = Main.layoutManager;

        // ---- hide the top bar and give its strip back to windows
        this._panelBox = lm.panelBox;
        lm._untrackActor(this._panelBox);
        this._panelBox.hide();

        // ---- our column
        this.actor = new St.BoxLayout({orientation: VERT, x_align: Clutter.ActorAlign.CENTER, reactive: false,
            width, style: `spacing: 6px; padding: 4px 0 10px 0; border-bottom: 1px solid ${css('muted', 0.35)};`});
        lm.addChrome(this.actor, {trackFullscreen: true});

        // clock
        const dm = panel.statusArea.dateMenu;
        this._clock = new St.Button({reactive: true, can_focus: true, track_hover: true,
            style: `border-radius: 10px; padding: 6px 0; background-color: transparent;`});
        const cb = new St.BoxLayout({orientation: VERT, x_align: Clutter.ActorAlign.CENTER});
        this._time = new St.Label({x_align: Clutter.ActorAlign.CENTER, style: `font-size: 19px; font-weight: 600; color: ${css('hi')}; letter-spacing: 1px;`});
        this._date = new St.Label({x_align: Clutter.ActorAlign.CENTER, style: `font-size: 11px; color: ${css('muted')}; letter-spacing: 2px;`});
        this._dot = new St.Widget({width: 8, height: 8, x_align: Clutter.ActorAlign.CENTER, visible: false,
            style: `border-radius: 4px; background-color: ${css('acc')}; margin-top: 3px;`});
        for (const l of [this._time, this._date]) { l.clutter_text.ellipsize = Pango.EllipsizeMode.NONE; l.clutter_text.line_wrap = false; }
        cb.add_child(this._time); cb.add_child(this._date); cb.add_child(this._dot);
        this._clock.set_child(cb); this._clock.set_width(width - 6);
        this._clock.connect('notify::hover', () => this._clock.set_style(`border-radius: 10px; padding: 6px 0; background-color: ${css('acc', this._clock.hover ? 0.14 : 0)};`));
        if (dm) {
            this._clock.connect('clicked', () => dm.menu.toggle());
            this._dmSource = dm.menu.sourceActor;
            dm.menu.sourceActor = this._clock;                     // the calendar pops out next to our clock
            this._sideMenu(dm.menu);
            if (dm._indicator) {
                const sync = () => { this._dot.visible = dm._indicator.visible; };
                this._sigs.push([dm._indicator, dm._indicator.connect('notify::visible', sync)]); sync();
            }
        }
        this.actor.add_child(this._clock);
        this._tick();

        // status icons + quick settings: move the real panel buttons
        this._icons = new St.BoxLayout({orientation: VERT, x_align: Clutter.ActorAlign.CENTER, style: 'spacing: 2px;'});
        this.actor.add_child(this._icons);
        const qs = panel.statusArea.quickSettings;
        for (const box of [panel._leftBox, panel._centerBox, panel._rightBox]) {
            for (const child of box.get_children()) {
                if (dm && child === dm.container) continue;               // replaced by our clock
                if (qs && child === qs.container) continue;               // goes last
                if (box === panel._leftBox) continue;                     // activities / our MENU button: the rail tip is the menu
                this._move(child, this._icons);
            }
        }
        // icons that appear later (tray apps, screen sharing) follow them into the rail
        this._sigs.push([panel._rightBox, panel._rightBox.connect('child-added', (_b, child) => {
            // runs a moment later: by then the rail may have been torn down (theme switch), so check first
            if (child !== qs?.container) this._idles.add(GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
                this._idles.delete(id);
                if (!this._dead && child.get_parent() === panel._rightBox) { try { this._move(child, this._icons); } catch (e) { logError(e, 'rail status: late icon'); } }
                return GLib.SOURCE_REMOVE;
            }));
            const id = [...this._idles].pop();
        })]);
        if (qs) {
            this._qsBox = qs._indicators ?? null;
            if (this._qsBox) { this._qsOld = this._qsBox.orientation; this._qsBox.orientation = VERT; }
            this._move(qs.container, this.actor);
            this._sideMenu(qs.menu);
        }
        this._ids = [GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 10, () => { this._tick(); return GLib.SOURCE_CONTINUE; })];
    }

    _move(actor, target) {
        if (this._dead) return;
        const parent = actor.get_parent();
        if (!parent) return;
        // Remember the way back, and watch both ends: putting a child back into a parent GNOME has already
        // destroyed crashes the whole shell (signal 11), which a JS try/catch can't stop.
        const rec = [actor, parent, parent.get_children().indexOf(actor), false];
        for (const o of [actor, parent]) this._watch(o, () => { rec[3] = true; });
        this._moved.push(rec);
        parent.remove_child(actor); target.add_child(actor);
        actor.x_align = Clutter.ActorAlign.CENTER;
        // an indicator's container stays 'visible' with its icon hidden and leaves a gap: follow the icon instead
        const kid = actor.get_first_child?.();
        if (kid && actor.get_n_children() === 1) { const f = () => { actor.visible = kid.visible; }; this._watch(kid); this._sigs.push([kid, kid.connect('notify::visible', f)]); f(); this._vis = [...(this._vis ?? []), actor]; }
        this._shrink(actor);
        // a moved button's menu opens to the right of the rail
        for (const btn of Object.values(Main.panel.statusArea))
            if (btn?.container === actor && btn.menu && btn !== Main.panel.statusArea.quickSettings) this._sideMenu(btn.menu);
    }

    // panel icons are sized for a wide bar; keep them small and tidy in the rail
    _shrink(actor) {
        const walk = a => { if (a instanceof St.Icon) { this._watch(a); a._vesperOld ??= a.get_style(); a.set_style('icon-size: 18px;'); this._shrunk.push(a); } a.get_children?.().forEach(walk); };
        walk(actor);
        if (actor instanceof St.Widget) { actor._vesperOldStyle ??= actor.get_style(); actor.set_style('padding: 3px 6px; margin: 0;'); this._styled.push(actor); }
    }

    _watch(o, also) {
        if (!o || this._gone.has(o) || o._vesperWatched === this) { return; }
        o._vesperWatched = this;
        this._sigs.push([o, o.connect('destroy', () => { this._gone.add(o); also?.(); })]);
    }

    _sideMenu(menu) {
        const bp = menu?._boxPointer;
        if (!bp || this._menus.some(m => m[0] === bp)) return;
        this._menus.push([bp, bp._arrowSide, bp._userArrowSide]);
        bp._arrowSide = bp._userArrowSide = St.Side.LEFT;
    }

    _tick() {
        const now = GLib.DateTime.new_now_local();
        this._time.text = now.format('%H:%M');
        this._date.text = now.format('%a %d').toUpperCase();
    }

    get height() { return this.actor.get_preferred_height(-1)[1]; }

    place(m, x, y) {
        this.actor.set_position(m.x + x, m.y + y);
        return this.height;
    }

    destroy() {
        this._dead = true;
        this._idles.forEach(id => GLib.source_remove(id)); this._idles.clear();
        this._ids?.forEach(id => GLib.source_remove(id));
        for (const [actor, parent, idx, gone] of this._moved.reverse()) {
            if (gone || this._gone.has(actor) || this._gone.has(parent)) continue;   // (parents are shared, so check the set)   // the actor or its old parent no longer exists: nothing to put back
            try {
                actor.get_parent()?.remove_child(actor);
                parent.insert_child_at_index(actor, Math.min(idx, parent.get_n_children()));
            } catch (e) { logError(e, 'rail status: restore'); }
        }
        this._moved = [];
        for (const [o, id] of this._sigs) { if (!this._gone.has(o)) _off(o, id); }
        for (const a of this._vis ?? []) { if (!this._gone.has(a)) try { a.visible = true; } catch (e) {} }
        for (const [bp, side, user] of this._menus) { bp._arrowSide = side; bp._userArrowSide = user; }
        const dm = Main.panel.statusArea.dateMenu;
        if (dm && this._dmSource) dm.menu.sourceActor = this._dmSource;
        if (this._qsBox) this._qsBox.orientation = this._qsOld;
        for (const a of this._shrunk) { if (!this._gone.has(a)) try { a.set_style(a._vesperOld ?? null); } catch (e) {} }
        for (const a of this._styled) { if (!this._gone.has(a)) try { a.set_style(a._vesperOldStyle ?? null); } catch (e) {} }
        // destroy while still on the stage (GNOME untracks chrome on destroy by itself); taking it off the stage
        // first made St style a widget that is no longer shown (a warning on every screen lock)
        this.actor.destroy();
        this._panelBox.show();
        Main.layoutManager._trackActor(this._panelBox, {affectsStruts: true, trackFullscreen: true});
    }
}
