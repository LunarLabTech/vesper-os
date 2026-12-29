// The Core: the System readout inside the wallpaper's innermost ring.
// Same centre and radius as the "THE CIRCLE" block in templates/wall.glsl: (0.72 W, 0.50 H), inner ring 0.215 H.
// Four arc gauges (CPU top-left, GPU top-right, RAM bottom-left, TEMP bottom-right), values inside them,
// disk + network in the middle, background jobs along the bottom. Drawn with cairo in the theme's colours.
import St from 'gi://St';
import Pango from 'gi://Pango';
import PangoCairo from 'gi://PangoCairo';
import {c255} from './themecolors.js';

export const CORE = {x: 0.72, y: 0.50, r: 0.215};
const HOT = [255, 84, 112];
const QUAD = {cpu: 135, gpu: 45, mem: 225, temp: 315};       // gauge centre angle, degrees counter-clockwise from 3 o'clock
const SPAN = 64;

export class CoreReadout {
    constructor(parent, m) {
        this.R = CORE.r * m.height; const size = Math.round(this.R * 2);
        this.v = {cpu: [0, '--'], gpu: [0, '--'], mem: [0, '--'], temp: [0, '--'], disk: '--', net: ['--', '--']}; this.jobs = [];
        this.area = new St.DrawingArea({width: size, height: size, x: Math.round(m.width * CORE.x - this.R), y: Math.round(m.height * CORE.y - this.R), reactive: false});
        this.area.connect('repaint', a => { try { this._draw(a); } catch (e) { logError(e, 'vesper core'); } });
        parent.add_child(this.area);
    }
    set(k, frac, text) { this.v[k] = [Math.max(0, Math.min(1, frac)), text]; }
    setDisk(t) { this.v.disk = t; }
    setNet(d, u) { this.v.net = [d, u]; }
    setJobs(list) { this.jobs = list; this.area.queue_repaint(); }
    redraw() { this.area.queue_repaint(); }

    _rgba(cr, c, a = 1) { cr.setSourceRGBA(c[0] / 255, c[1] / 255, c[2] / 255, a); }
    _text(cr, s, font, x, y, c, a = 1, spacing = 0, align = 0.5) {
        const l = PangoCairo.create_layout(cr); l.set_text(s, -1);
        const fd = Pango.FontDescription.from_string(font); l.set_font_description(fd);
        if (spacing) { const at = Pango.AttrList.new(); at.insert(Pango.attr_letter_spacing_new(spacing * Pango.SCALE)); l.set_attributes(at); }
        const [, ext] = l.get_pixel_extents(); this._rgba(cr, c, a);
        cr.newPath(); cr.moveTo(x - ext.width * align, y - ext.height / 2); PangoCairo.show_layout(cr, l); cr.newPath();
        return ext.width;
    }
    _draw(area) {
        const cr = area.get_context(), R = this.R, c = R, u = Math.max(0.9, R / 300);   // u: 1 at 1440 px tall (inner ring 310 px); floor keeps text readable at 1080p
        const acc = c255('acc') || [220, 138, 221], text = c255('text') || [255, 255, 255], muted = c255('muted') || [140, 140, 140];
        const px = n => `${Math.max(7, Math.round(n * u))}px`;
        // faint glass disc so the readings stay readable over the wallpaper
        cr.newPath(); cr.arc(c, c, R * 0.95, 0, 2 * Math.PI); cr.setSourceRGBA(0, 0, 0, 0.35); cr.fill();
        const rg = R * 0.83; cr.setLineCap(1);
        for (const [k, deg] of Object.entries(QUAD)) {
            const [f, val] = this.v[k], a0 = -(deg + SPAN / 2) * Math.PI / 180, a1 = -(deg - SPAN / 2) * Math.PI / 180;
            cr.setLineWidth(4 * u); this._rgba(cr, muted, 0.22); cr.newPath(); cr.arc(c, c, rg, a0, a1); cr.stroke();
            if (f > 0.005) { cr.setLineWidth(4 * u); this._rgba(cr, f > 0.85 ? HOT : acc, 0.95); cr.newPath(); cr.arc(c, c, rg, a0, a0 + (a1 - a0) * f); cr.stroke(); }
            // value + name, placed inside the gauge
            const rad = deg * Math.PI / 180, tx = c + Math.cos(rad) * R * 0.52, ty = c - Math.sin(rad) * R * 0.50;
            this._text(cr, val, `Rajdhani SemiBold ${px(34)}`, tx, ty - 9 * u, f > 0.85 ? HOT : text);
            this._text(cr, {cpu: 'CPU', gpu: 'GPU', mem: 'RAM', temp: 'TEMP'}[k], `Chakra Petch SemiBold ${px(12)}`, tx, ty + 19 * u, muted, 1, 3 * u);
        }
        // middle: title, disk, network
        this._text(cr, '01 // SYSTEM', `Chakra Petch Bold ${px(12)}`, c, c - 22 * u, acc, 1, 4 * u);
        this._text(cr, `DISK ${this.v.disk} FREE`, `Chakra Petch SemiBold ${px(13)}`, c, c + 4 * u, text, 0.9, 2 * u);
        this._text(cr, `\u2193 ${this.v.net[0]}   \u2191 ${this.v.net[1]}`, `Rajdhani SemiBold ${px(16)}`, c, c + 28 * u, muted);
        // background jobs along the bottom
        if (this.jobs.length) {
            const y = c + R * 0.64, gap = 14 * u; let parts = this.jobs.map(([n, on]) => [`${on ? '\u25C6' : '\u25C7'} ${n}`, on]);
            const ws = parts.map(([s]) => { const l = PangoCairo.create_layout(cr); l.set_text(s, -1); l.set_font_description(Pango.FontDescription.from_string(`Chakra Petch SemiBold ${px(10)}`)); const at = Pango.AttrList.new(); at.insert(Pango.attr_letter_spacing_new(2 * u * Pango.SCALE)); l.set_attributes(at); return l.get_pixel_extents()[1].width; });
            let x = c - (ws.reduce((a, b) => a + b, 0) + gap * (ws.length - 1)) / 2;
            parts.forEach(([s, on], i) => { this._text(cr, s, `Chakra Petch SemiBold ${px(10)}`, x, y, on ? acc : muted, on ? 1 : 0.7, 2 * u, 0); x += ws[i] + gap; });
        }
        cr.$dispose();
    }
    destroy() { this.area?.destroy(); this.area = null; }
}
