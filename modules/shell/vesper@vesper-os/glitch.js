// Short, gentle "signal glitch" for shell actors: a few horizontal bands slip sideways,
// red/blue split a little and a faint line in the theme colour flickers through.
// Used sparingly (menu open, notifications, theme switch). Colour and strength come from
// ~/.config/vesper/theme.json, written by vesper-theme.
import Clutter from 'gi://Clutter';
import Cogl from 'gi://Cogl';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Shell from 'gi://Shell';

const DECL = `
uniform float t;
uniform float st;
uniform vec3 col;
float gh(float x) { return fract(sin(x * 91.345) * 43758.5453); }`;
const CODE = `
vec2 uv = cogl_tex_coord_in[0].xy;
float fr = floor(t * 28.0);
float band = floor(uv.y * 22.0 + gh(fr) * 7.0);
float r = gh(band * 1.37 + fr * 3.1);
float shift = (r > 0.70 ? (r - 0.70) / 0.30 : 0.0) * (gh(band + fr) - 0.5) * 0.09 * st;
float split = 0.004 * st;
vec4 c = texture2D(cogl_sampler0, vec2(uv.x + shift, uv.y));
c.r = texture2D(cogl_sampler0, vec2(uv.x + shift + split, uv.y)).r;
c.b = texture2D(cogl_sampler0, vec2(uv.x + shift - split, uv.y)).b;
float ln = step(0.988, gh(floor(uv.y * 160.0) + fr * 1.7)) * st;
c.rgb += col * ln * 0.45 * c.a;
cogl_color_out = c * cogl_color_in.a;`;

const GlitchEffect = GObject.registerClass({GTypeName: 'VesperGlitchEffect'},
class GlitchEffect extends Shell.GLSLEffect {
    _init() {
        super._init();
        this._t = this.get_uniform_location('t');
        this._s = this.get_uniform_location('st');
        this._c = this.get_uniform_location('col');
    }
    vfunc_build_pipeline() { this.add_glsl_snippet(Cogl.SnippetHook.FRAGMENT, DECL, CODE, true); }
    set(t, st, col) {
        this.set_uniform_float(this._t, 1, [t]);
        this.set_uniform_float(this._s, 1, [st]);
        this.set_uniform_float(this._c, 3, col);
        this.queue_repaint();
    }
});

function theme() {
    try {
        const [, d] = GLib.file_get_contents(GLib.build_filenamev([GLib.get_user_config_dir(), 'vesper', 'theme.json']));
        const j = JSON.parse(new TextDecoder().decode(d));
        return {col: j.glitch.map(v => v / 255), k: j.calm ?? 1};
    } catch (e) { return {col: [169 / 255, 155 / 255, 1], k: 1}; }
}

// glitch(actor, ms, strength): strength ~0.6 subtle, 1 normal. Envelope: quick hit, soft decay.
export function glitch(actor, ms = 260, strength = 0.8) {
    if (!actor || actor._vesperGlitch) return;
    const th = theme(), fx = new GlitchEffect();
    actor._vesperGlitch = fx;
    actor.add_effect_with_name('vesper-glitch', fx);
    const t0 = GLib.get_monotonic_time();
    let id = 0, destroyId = 0;
    // stop once, whichever comes first: the effect running out or the actor being destroyed
    const finish = () => { if (destroyId) { try { actor.disconnect(destroyId); } catch (e) {} destroyId = 0; } actor._vesperGlitch = null; };
    id = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 16, () => {
        const k = (GLib.get_monotonic_time() - t0) / 1000 / ms;
        if (k >= 1 || !actor.get_stage()) {
            try { actor.remove_effect(fx); } catch (e) {}
            id = 0; finish();
            return GLib.SOURCE_REMOVE;
        }
        const env = k < 0.15 ? k / 0.15 : Math.pow(1 - (k - 0.15) / 0.85, 1.6);
        fx.set(k * ms / 1000, env * strength * th.k, th.col);
        return GLib.SOURCE_CONTINUE;
    });
    destroyId = actor.connect('destroy', () => { destroyId = 0; if (id) GLib.source_remove(id); id = 0; finish(); });
}
