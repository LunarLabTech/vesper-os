// Minimal joystick reader (/dev/input/js*). Emits: up/down/left/right/select/back/home/x/y.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

const BUTTONS = {0: 'select', 1: 'back', 2: 'x', 3: 'y', 4: 'lb', 5: 'rb', 6: 'back', 7: 'home', 8: 'home', 10: 'home', 12: 'home'};
const TH = 16000;

export class Gamepad {
    constructor(cb) {
        this._cb = cb;
        this._streams = new Map();       // path -> {stream, cancel, axes}
        this._poll = GLib.timeout_add_seconds(GLib.PRIORITY_LOW, 3, () => { this._scan(); return GLib.SOURCE_CONTINUE; });
        this._scan();
    }

    _scan() {
        for (let i = 0; i < 4; i++) {
            const path = `/dev/input/js${i}`;
            if (this._streams.has(path) || !GLib.file_test(path, GLib.FileTest.EXISTS)) continue;
            try {
                const stream = Gio.File.new_for_path(path).read(null);
                const s = {stream, cancel: new Gio.Cancellable(), axes: {}};
                this._streams.set(path, s);
                this._read(path, s);
            } catch (e) { /* no permission or gone */ }
        }
    }

    _read(path, s) {
        s.stream.read_bytes_async(8, GLib.PRIORITY_DEFAULT, s.cancel, (st, res) => {
            let bytes;
            try { bytes = st.read_bytes_finish(res); } catch (e) { this._drop(path); return; }
            if (!bytes || bytes.get_size() < 8) { this._drop(path); return; }
            const b = bytes.toArray();
            const value = (b[4] | (b[5] << 8)) << 16 >> 16;
            const type = b[6], num = b[7];
            if (!(type & 0x80)) this._event(s, type & 0x7f, num, value);
            this._read(path, s);
        });
    }

    _event(s, type, num, value) {
        if (type === 1 && value === 1 && BUTTONS[num]) this._cb(BUTTONS[num]);
        if (type === 2) {
            const prev = s.axes[num] || 0;
            const dir = value > TH ? 1 : value < -TH ? -1 : 0;
            s.axes[num] = dir;
            if (dir === 0 || dir === prev) return;
            const horizontal = num % 2 === 0;   // 0 = left stick X, 1 = Y, 6/7 = d-pad
            if (num > 1 && num < 6) return;      // triggers / right stick
            this._cb(horizontal ? (dir > 0 ? 'right' : 'left') : (dir > 0 ? 'down' : 'up'));
        }
    }

    _drop(path) {
        const s = this._streams.get(path);
        if (!s) return;
        try { s.stream.close(null); } catch (e) {}
        this._streams.delete(path);
    }

    destroy() {
        GLib.source_remove(this._poll);
        for (const [p, s] of this._streams) { s.cancel.cancel(); try { s.stream.close(null); } catch (e) {} }
        this._streams.clear();
    }
}
