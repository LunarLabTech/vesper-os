// Unit status hologram: the PC as a 3D starship (shaders/unit-ship.glsl), flying one way. Fans spin with CPU load,
// flames grow with GPU load, RAM lights with memory, and the whole ship boosts (speed lines, faster ground, shake,
// rising engine pitch) when the PC works hard. It animates and makes sound ONLY while Unit status is on screen.
//
// Safety notes (GNOME Shell runs this in its own process, so a mistake here can take the desktop down):
// - GStreamer is loaded lazily and every call is wrapped; if anything fails the ship simply stays silent.
// - Looping uses SEGMENT seeks handled on the main loop (bus signal watch). Never use playbin's
//   'about-to-finish': it fires on a streaming thread and GJS blocks that (or crashes).
// - Theme colours come from ~/.config/vesper/theme.json and are re-read every time the ship starts,
//   so a theme switch shows up the next time Unit status is opened.
import Clutter from 'gi://Clutter';
import Cogl from 'gi://Cogl';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Shell from 'gi://Shell';
import St from 'gi://St';
const _off = (o, id) => { if (!o || !id) return; try { if (!(o instanceof GObject.Object) || GObject.signal_handler_is_connected(o, id)) o.disconnect(id); } catch (e) {} };   // never disconnect twice (plain JS signal objects: just disconnect)

const FPS = 30;
const RES = 0.5;   // draw at half resolution, shown scaled up: lighter, and the pixels suit the 90s look

function readText(path) {
    try { const [ok, d] = GLib.file_get_contents(path); return ok ? new TextDecoder().decode(d) : ''; } catch (e) { return ''; }
}

let ShipEffect = null;
function shipEffectClass(dir) {
    if (ShipEffect) return ShipEffect;
    const txt = new TextDecoder().decode(dir.get_child('shaders').get_child('unit-ship.glsl').load_contents(null)[1]);
    const [decl, code] = txt.split('// ---- CODE ----');
    const D = decl.replace('// ---- DECLARATIONS ----', ''), C = code;
    ShipEffect = GObject.registerClass({GTypeName: 'VesperUnitShipEffect'},
    class extends Shell.GLSLEffect {
        vfunc_build_pipeline() { this.add_glsl_snippet(Cogl.SnippetHook.FRAGMENT, D, C, false); }
        _init() {
            super._init();
            this._loc = {};
            for (const n of ['t', 'aspect', 'cpu', 'gpu', 'mem', 'spin', 'travel', 'boost', 'base', 'acc', 'hi', 'warm'])
                this._loc[n] = this.get_uniform_location(n);
        }
        set1(n, v) { this.set_uniform_float(this._loc[n], 1, [v]); }
        set3(n, v) { this.set_uniform_float(this._loc[n], 3, v); }
    });
    return ShipEffect;
}

// colours: theme.json gives 0..255 lists; fall back to the Vesper palette
function themeColors() {
    const fb = {base: [22, 20, 29], acc: [169, 155, 255], hi: [228, 225, 236], warm: [255, 196, 107]};
    let c = {};
    try { c = JSON.parse(readText(GLib.build_filenamev([GLib.get_user_config_dir(), 'vesper', 'theme.json']))).colors || {}; } catch (e) {}
    const pick = (k, alt) => (c[k] || c[alt] || fb[k]).map(v => v / 255);
    return {base: pick('base', 'void'), acc: pick('acc'), hi: pick('hi'), warm: pick('warm', 'warn')};
}

class EngineSound {
    constructor(dir) { this._dir = dir; this._pb = null; this._rate = 1; this._dead = false; }

    async start() {
        this._want = true;
        try {
            if (!this._Gst) { this._Gst = (await import('gi://Gst')).default; if (!this._Gst.is_initialized()) this._Gst.init(null); }
            if (this._dead || !this._want) return;   // closed again while GStreamer was loading
            const Gst = this._Gst;
            const pb = Gst.ElementFactory.make('playbin', 'vesper-ship-engine');
            if (!pb) return;
            pb.set_property('uri', this._dir.get_child('sounds').get_child('ship_cruise.wav').get_uri());
            pb.set_property('volume', 0.0);
            const bus = pb.get_bus(); bus.add_signal_watch();
            this._busId = bus.connect('message', (b, m) => {
                try {
                    if (m.type === Gst.MessageType.ASYNC_DONE && !this._looping) {
                        this._looping = true;
                        pb.seek(this._rate, Gst.Format.TIME, Gst.SeekFlags.FLUSH | Gst.SeekFlags.SEGMENT, Gst.SeekType.SET, 0, Gst.SeekType.NONE, -1);
                    } else if (m.type === Gst.MessageType.SEGMENT_DONE) {
                        pb.seek(this._rate, Gst.Format.TIME, Gst.SeekFlags.SEGMENT, Gst.SeekType.SET, 0, Gst.SeekType.NONE, -1);
                    } else if (m.type === Gst.MessageType.ERROR) { this.stop(); }
                } catch (e) { logError(e, 'unit ship: engine sound'); }
            });
            this._bus = bus; this._pb = pb; this._looping = false;
            pb.set_state(Gst.State.PLAYING);
        } catch (e) { logError(e, 'unit ship: no engine sound'); this._pb = null; }
    }

    // boost 0..1 → pitch (by playback rate, like an engine revving) and volume
    update(boost) {
        if (!this._pb || !this._looping) return;
        try {
            const rate = 1 + 0.55 * boost;
            if (Math.abs(rate - this._rate) > 0.02) {
                this._rate = rate;
                this._pb.seek(rate, this._Gst.Format.TIME, this._Gst.SeekFlags.INSTANT_RATE_CHANGE, this._Gst.SeekType.NONE, 0, this._Gst.SeekType.NONE, -1);
            }
            this._pb.set_property('volume', 0.16 + 0.22 * boost);
        } catch (e) {}
    }

    whoosh() {
        try { global.display.get_sound_player().play_from_file(this._dir.get_child('sounds').get_child('ship_boost.wav'), 'Boost', null); } catch (e) {}
    }

    stop() {
        this._want = false;
        try {
            if (this._pb) this._pb.set_state(this._Gst.State.NULL);
            if (this._bus) { _off(this._bus, this._busId); this._bus.remove_signal_watch(); }
        } catch (e) {}
        this._pb = this._bus = null; this._busId = 0; this._looping = false; this._rate = 1;
    }

    destroy() { this._dead = true; this.stop(); }
}

export class UnitShip {
    constructor(dir, w, h, {sound = true, soundOn = () => true} = {}) {
        this._soundOn = soundOn;
        this._dir = dir; this._w = w; this._h = h;
        const iw = Math.max(64, Math.round(w * RES)), ih = Math.max(64, Math.round(h * RES));
        // the actor draws at half size and is scaled up to fill the panel
        this._actorGone = false;
        this.actor = new St.Widget({width: iw, height: ih, scale_x: w / iw, scale_y: h / ih, opacity: 0, reactive: false,
            style: 'background-color: #000000;'});   // an empty widget paints nothing, so the effect needs a fill
        this.actor.connect('destroy', () => { this._actorGone = true; this.stop(); });   // destroyed with the menu
        try {
            this._fx = new (shipEffectClass(dir))();
            this.actor.add_effect(this._fx);
        } catch (e) { logError(e, 'unit ship: shader'); this._fx = null; }
        this._sound = sound ? new EngineSound(dir) : null;
        this._running = false;
        this._prevCpu = null;
        this._load = {cpu: 0, gpu: 0, mem: 0};
        this._spin = 0; this._travel = 0; this._boost = 0; this._t0 = GLib.get_monotonic_time();
        this._wasBoost = false; this._lastWhoosh = 0;
    }

    _sample() {
        // CPU from /proc/stat (own counters, so the Home menu's own readings are not disturbed)
        const f = readText('/proc/stat').split('\n')[0].split(/\s+/).slice(1).map(Number);
        const idle = f[3] + f[4], total = f.reduce((a, b) => a + b, 0);
        if (this._prevCpu) this._load.cpu = Math.max(0, Math.min(1, 1 - (idle - this._prevCpu[0]) / Math.max(1, total - this._prevCpu[1])));
        this._prevCpu = [idle, total];
        for (const c of ['card0', 'card1', 'card2']) {
            const v = readText(`/sys/class/drm/${c}/device/gpu_busy_percent`);
            if (v) { this._load.gpu = Math.max(0, Math.min(1, parseInt(v) / 100 || 0)); break; }
        }
        const m = readText('/proc/meminfo');
        const g = k => parseInt((m.match(new RegExp(`${k}:\\s+(\\d+)`)) || [0, 0])[1]);
        this._load.mem = 1 - g('MemAvailable') / Math.max(1, g('MemTotal'));
    }

    start() {
        if (this._running || !this._fx) return;
        this._running = true;
        const c = themeColors();
        for (const k of ['base', 'acc', 'hi', 'warm']) this._fx.set3(k, c[k]);
        this._fx.set1('aspect', this._w / Math.max(1, this._h));
        this._sample();
        this._sampleId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 500, () => { this._sample(); return GLib.SOURCE_CONTINUE; });
        let last = GLib.get_monotonic_time();
        this._frameId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, Math.round(1000 / FPS), () => {
            const now = GLib.get_monotonic_time(), dt = Math.min(0.1, (now - last) / 1e6); last = now;
            const L = this._load;
            const target = Math.max(0, Math.min(1, (Math.max(L.cpu, L.gpu) - 0.35) / 0.5));
            this._boost += (target - this._boost) * Math.min(1, dt * 1.5);
            this._spin += dt * (1.2 + 9 * L.cpu + 4 * this._boost);
            this._travel += dt * (0.8 + 5.5 * this._boost);
            const fx = this._fx;
            fx.set1('t', (now - this._t0) / 1e6); fx.set1('cpu', L.cpu); fx.set1('gpu', L.gpu); fx.set1('mem', L.mem);
            fx.set1('spin', this._spin % 6283.1853); fx.set1('travel', this._travel % 1000); fx.set1('boost', this._boost);
            fx.queue_repaint();
            this._sound?.update(this._boost);
            const boosting = this._boost > 0.6, sec = now / 1e6;
            if (boosting && !this._wasBoost && sec - this._lastWhoosh > 8 && this._soundOn()) { this._sound?.whoosh(); this._lastWhoosh = sec; }
            this._wasBoost = boosting;
            return GLib.SOURCE_CONTINUE;
        });
        if (this._soundOn()) this._sound?.start();
    }

    stop() {
        if (!this._running) return;
        this._running = false;
        if (this._frameId) GLib.source_remove(this._frameId);
        if (this._sampleId) GLib.source_remove(this._sampleId);
        this._frameId = this._sampleId = 0;
        this._sound?.stop();
    }

    destroy() {
        this.stop();
        this._sound?.destroy(); this._sound = null;
        // the menu may already have destroyed the actor along with its parent
        if (this.actor && !this._actorGone) this.actor.destroy();
        this.actor = null;
    }
}
