import Gio from 'gi://Gio';

export class Sounds {
    constructor(dir, settings) {
        this._dir = dir;
        this._settings = settings;
        this._player = global.display.get_sound_player();
    }

    // one of name_0 .. name_{n-1} at random, at most once per `gap` ms (bursts of windows don't machine-gun)
    variant(name, n = 3, gap = 90) {
        const now = Date.now();
        this._last ??= {};
        if (now - (this._last[name] ?? 0) < gap) return;   // each sound has its own limit
        this._last[name] = now;
        this.play(`${name}_${Math.floor(Math.random() * n)}`);
    }

    play(name) {
        if (!this._settings.get_boolean('sounds')) return;
        const f = this._dir.get_child(`${name}.wav`);
        if (f.query_exists(null)) this._player.play_from_file(f, name, null);
    }
}
