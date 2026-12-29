// Current Vesper theme colours for things drawn in code (rail, menu emblem ring).
// Read from ~/.config/vesper/theme.json (written by vesper-theme); re-read at most once a second.
import GLib from 'gi://GLib';
const FALLBACK = {acc: [169, 155, 255], strong: [124, 92, 255], acchi: [201, 190, 255], muted: [138, 134, 152], text: [200, 197, 211], hi: [239, 237, 245], base: [22, 20, 29], void: [13, 12, 18], warn: [255, 196, 107]};
let cache = FALLBACK, parts = {}, at = 0;
// part: 'rail', 'menu'... (the colour mixer can give a part its own palette); falls back to the main one
export function TCreset() { at = 0; }
export function TC(part) {
    const now = GLib.get_monotonic_time();
    if (now - at < 1e6) return part && parts[part] ? {...cache, ...parts[part]} : cache;
    at = now;
    try {
        const [, d] = GLib.file_get_contents(GLib.build_filenamev([GLib.get_user_config_dir(), 'vesper', 'theme.json']));
        const c = JSON.parse(new TextDecoder().decode(d)).colors;
        if (c) cache = {...FALLBACK, ...c};
        parts = JSON.parse(new TextDecoder().decode(d)).parts ?? {};
    } catch (e) {}
    return part && parts[part] ? {...cache, ...parts[part]} : cache;
}
// helpers: 0..255 and 0..1 component lists
export const c255 = (k, part) => TC(part)[k];
export const c01 = (k, part) => TC(part)[k].map(v => v / 255);
