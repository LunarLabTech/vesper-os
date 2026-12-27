// ---- DECLARATIONS ----
// "Unit ship": the PC as a 3D starship, drawn like a 90s anime mecha shot: flat blocks of colour, hard cel-shadow
// bands, thick ink outlines, hard specular glints. The hull is the case (front panel = nose, glass side panel with the
// board and GPU glowing inside), two engine pods are case fans that spin with CPU load, flames grow with GPU load,
// RAM sticks on the spine light up with memory use. A slow turntable shows it is really 3D.
// All colours come from the theme (base, acc, hi, warm), so it follows theme switching.
uniform float t;
uniform float aspect;
uniform float cpu;    // 0..1
uniform float gpu;    // 0..1
uniform float mem;    // 0..1
uniform float spin;   // fan angle (radians), integrated on the CPU side so speed changes never jump
uniform float travel; // distance flown, integrated on the CPU side (the world scrolls past by this much)
uniform float boost;  // 0..1, smoothed: how hard the PC is working right now
uniform vec3 base;    // theme dark
uniform vec3 acc;     // theme accent
uniform vec3 hi;      // theme highlight
uniform vec3 warm;    // theme second accent (flames, warnings)

float us_h(float n) { return fract(sin(n * 91.345) * 47453.21); }
mat2 us_rot(float a) { float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }
float us_box(vec3 p, vec3 b, float r) { vec3 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0) - r; }
float us_cylx(vec3 p, float r, float h) { vec2 d = abs(vec2(length(p.yz), p.x)) - vec2(r, h); return min(max(d.x, d.y), 0.0) + length(max(d, 0.0)); }
// material ids: 1 hull plate, 2 dark trim, 3 glass/emissive, 4 fan blades, 5 RAM, 6 accent stripe
vec2 us_min(vec2 a, vec2 b) { return a.x < b.x ? a : b; }

vec2 us_map(vec3 p) {
    // hull: the case lying on its side
    vec3 hp = p;
    vec2 r = vec2(us_box(hp - vec3(-0.05, 0.0, 0.0), vec3(0.62, 0.17, 0.24), 0.05), 1.0);
    // nose: the front panel, tapering in height and width to a blunt tip
    vec3 np = hp - vec3(0.57, 0.0, 0.0);
    float k = clamp(np.x / 0.40, 0.0, 1.0);
    float nose = us_box(np - vec3(0.20, 0.0, 0.0), vec3(0.20, 0.17 * (1.0 - 0.65 * k), 0.24 * (1.0 - 0.75 * k)), 0.03) * 0.8;
    r = us_min(r, vec2(nose, 1.0));
    // dark trim band around the hull
    r = us_min(r, vec2(us_box(hp - vec3(-0.05, -0.06, 0.0), vec3(0.635, 0.025, 0.255), 0.01), 2.0));
    // glass side panels (both sides), slightly proud of the hull
    r = us_min(r, vec2(us_box(vec3(hp.x + 0.12, hp.y - 0.04, abs(hp.z) - 0.245), vec3(0.34, 0.08, 0.012), 0.015), 3.0));
    // spine with RAM sticks
    r = us_min(r, vec2(us_box(hp - vec3(-0.12, 0.19, 0.0), vec3(0.36, 0.025, 0.06), 0.01), 2.0));
    vec3 rp = hp - vec3(-0.40, 0.25, 0.0);
    float cell = clamp(floor(rp.x / 0.075 + 0.5), 0.0, 7.0);
    rp.x -= cell * 0.075;
    r = us_min(r, vec2(us_box(rp, vec3(0.018, 0.04, 0.05), 0.006), 5.0 + cell * 0.01));
    // bridge dome and antenna
    r = us_min(r, vec2(length(hp - vec3(0.38, 0.17, 0.0)) - 0.09, 3.0));
    r = us_min(r, vec2(us_box(hp - vec3(0.45, 0.30, 0.0), vec3(0.005, 0.07, 0.005), 0.004), 2.0));
    // swept wings with an accent stripe
    vec3 wp = vec3(hp.x, hp.y + 0.02, abs(hp.z));
    wp.x += (wp.z - 0.24) * 0.9;                         // sweep back
    float wing = us_box(wp - vec3(-0.02, 0.0, 0.42), vec3(0.16, 0.012, 0.19), 0.01);
    wing = max(wing, -(wp.z - 0.24));
    r = us_min(r, vec2(wing, 1.0));
    r = us_min(r, vec2(us_box(wp - vec3(-0.02, 0.014, 0.44), vec3(0.15, 0.004, 0.025), 0.002), 6.0));
    // engine pods: ducted case fans at the wing tips, axis along x
    vec3 pp = vec3(hp.x + 0.30, hp.y, abs(hp.z) - 0.66);
    float duct = max(us_cylx(pp, 0.15, 0.10), -us_cylx(pp, 0.125, 0.2));
    r = us_min(r, vec2(duct, 2.0));
    r = us_min(r, vec2(us_box(pp - vec3(0.0, 0.0, 0.0), vec3(0.035, 0.012, 0.15), 0.006), 2.0)); // strut through the hub
    // fan: hub + 7 blades, twisted, spinning
    vec3 fp = pp;
    float ang = atan(fp.z, fp.y) + spin * (hp.z > 0.0 ? 1.0 : -1.0);
    float rad = length(fp.yz);
    float sector = 6.2831853 / 7.0;
    float a2 = mod(ang + rad * 3.0, sector) - sector * 0.5;
    float blade = max(max(abs(a2) * rad - 0.022, abs(fp.x + a2 * 0.05) - 0.012), rad - 0.12);
    blade = max(blade, 0.035 - rad);
    r = us_min(r, vec2(blade * 0.7, 4.0));
    r = us_min(r, vec2(us_cylx(fp, 0.04, 0.04), 2.0));
    return r;
}

vec3 us_normal(vec3 p) {
    vec2 e = vec2(0.0015, 0.0);
    return normalize(vec3(us_map(p + e.xyy).x - us_map(p - e.xyy).x, us_map(p + e.yxy).x - us_map(p - e.yxy).x, us_map(p + e.yyx).x - us_map(p - e.yyx).x));
}
// ---- CODE ----
vec2 uv = vec2(cogl_tex_coord_in[0].x, 1.0 - cogl_tex_coord_in[0].y);
vec2 q = uv * 2.0 - 1.0; q.x *= aspect;
float fit = min(aspect, 1.0);

// ---- background: hard two-tone sky bands, a big sun disc, halftone dots: a 90s anime title card
vec3 dark = base;
vec3 col = mix(dark * 0.8, mix(dark, acc, 0.22), step(0.15, uv.y));
col = mix(col, mix(dark, acc, 0.40), step(0.62, uv.y + 0.02 * sin(uv.x * 9.0)));
float sun = length(q - vec2(0.55 * fit, 0.42));
col = mix(col, mix(acc, hi, 0.55), step(sun, 0.36) * 0.55);
col = mix(col, mix(acc, hi, 0.80), step(sun, 0.36) * step(0.5, fract((q.y + 0.42) * 9.0)) * step(0.0, q.y - 0.30) * 0.35);
vec2 hd = fract(q * 46.0) - 0.5;
float dots = step(length(hd), 0.5 * smoothstep(-1.0, 0.3, q.y) * 0.6);
col = mix(col, dark * 0.6, dots * 0.35 * step(uv.y, 0.15));


// ---- camera: fixed three-quarter front view (the ship always flies the same way), shaking a little on boost
float yaw = 1.22 + 0.02 * sin(t * 0.21);
float pitch = 0.30;
vec3 ro = vec3(0.0, 0.0, 2.30);
ro.yz = us_rot(pitch) * ro.yz; ro.xz = us_rot(yaw) * ro.xz;
vec3 ta = vec3(0.05, 0.03 * sin(t * 0.9), 0.0);
ro += boost * 0.012 * vec3(us_h(floor(t * 24.0)) - 0.5, us_h(floor(t * 24.0) + 3.0) - 0.5, 0.0);
vec3 ww = normalize(ta - ro), uu = normalize(cross(ww, vec3(0.0, 1.0, 0.0))), vv = cross(uu, ww);
float fov = 1.9 - 0.18 * boost;                 // the view stretches a little at speed
vec3 rd = normalize(q.x / fit * 0.92 * uu + q.y / fit * 0.92 * vv + fov * ww);

// ---- march, remembering how close the ray came (for the ink silhouette) and the flame glow
float d = 0.0, near = 1e3, mat = 0.0, flame = 0.0;
vec3 pos = ro;
bool hit = false;
for (int i = 0; i < 90; i++) {
    pos = ro + rd * d;
    vec2 m = us_map(pos);
    near = min(near, m.x);
    if (m.x < 0.0012) { hit = true; mat = m.y; break; }
    d += m.x * 0.85;
    if (d > 6.0) break;
}

// flames: fixed small steps through the space behind the ship (in front of whatever the ray hit)
float dmax = hit ? d : 6.0;
for (int i = 0; i < 40; i++) {
    float fd = 1.6 + float(i) * 0.05;
    if (fd > dmax) break;
    vec3 fp0 = ro + rd * fd;
    vec3 fp = vec3(fp0.x + 0.40, fp0.y, abs(fp0.z) - 0.66);
    float flen = 0.22 + 0.40 * gpu + 0.45 * boost;
    float fu = clamp(-fp.x / flen, 0.0, 1.0);
    float wob = 1.0 + 0.15 * sin(t * 30.0 + fp.x * 40.0);
    flame += step(fp.x, 0.0) * step(length(fp.yz), 0.11 * (1.0 - fu) * wob) * (1.0 - fu) * 0.35;
    vec3 mp = fp0 - vec3(-0.69, 0.0, 0.0);
    float mu = clamp(-mp.x / (0.18 + 0.25 * cpu + 0.45 * boost), 0.0, 1.0);
    flame += step(mp.x, 0.0) * step(length(mp.yz), 0.09 * (1.0 - mu) * wob) * (1.0 - mu) * 0.30;
}

// ---- cel shading: 3 hard bands, hard rim, hard glints, flat material colours
vec3 L = normalize(vec3(0.6, 0.9, 0.45));
if (hit) {
    vec3 n = us_normal(pos);
    float dif = dot(n, L);
    float band = dif > 0.55 ? 1.0 : (dif > 0.05 ? 0.62 : 0.32);
    // cast shadow (one hard shadow ray)
    float sh = 1.0, sd = 0.02;
    for (int k = 0; k < 24; k++) { float h = us_map(pos + n * 0.004 + L * sd).x; if (h < 0.001) { sh = 0.0; break; } sd += max(h, 0.02); if (sd > 1.5) break; }
    band = min(band, sh > 0.5 ? 1.0 : 0.32);
    vec3 plate = mix(hi, vec3(0.92), 0.55);          // light hull plates
    vec3 trim = mix(dark, acc, 0.25);                 // dark trim
    vec3 c = plate;
    if (mat > 1.5 && mat < 2.5) c = trim;
    if (mat > 5.5) c = mix(warm, acc, 0.3);           // accent stripe
    if (mat > 3.5 && mat < 4.5) c = mix(acc, hi, 0.3);  // fan blades
    c *= band;
    if (mat > 2.5 && mat < 3.5) {                     // glass: flat emissive panel, board grid, GPU block glows with load
        vec3 gp = pos * 18.0;
        float grid = step(0.88, max(fract(gp.x), fract(gp.y)));
        c = mix(dark * 1.4, acc, 0.55) + hi * grid * 0.25;
        float gpuBlock = step(abs(pos.y + 0.0), 0.02) * step(abs(pos.x + 0.10), 0.22);
        c = mix(c, mix(warm, hi, 0.4), gpuBlock * (0.35 + 0.65 * gpu));
        if (dif > 0.6) c += 0.25;                     // hard window glint
    }
    if (mat > 4.5 && mat < 5.5) {                     // RAM sticks: lit with memory use
        float idx = floor((mat - 5.0) * 100.0 + 0.5);
        c = step(idx + 0.5, mem * 8.0) > 0.5 ? mix(hi, vec3(1.0), 0.3) : trim * band;
    }
    vec3 hv = normalize(L - rd);
    if (pow(max(dot(n, hv), 0.0), 60.0) > 0.5 && mat < 2.5) c = vec3(1.0);   // hard specular glint
    float rim = 1.0 - max(dot(n, -rd), 0.0);
    if (rim > 0.78) c = vec3(0.04, 0.035, 0.06);       // inner ink lines where the surface turns away
    col = c;
}

// ---- the ground rushing past underneath (3D plane, hard cel colours, grid scrolls by the distance flown)
if (!hit && rd.y < 0.0) {
    float tg = (-0.62 - ro.y) / rd.y;
    vec3 gp = ro + rd * tg;
    vec2 g = vec2(gp.x + travel, gp.z);
    float line = step(0.93, fract(g.x * 1.5)) + step(0.95, fract(g.y * 1.5));
    float far = smoothstep(9.0, 4.0, tg);
    vec3 gc = mix(dark * 0.85, mix(dark, acc, 0.18), step(0.5, fract(floor(g.x * 1.5) * 0.5)) * 0.6);
    gc = mix(gc, mix(dark, acc, 0.55), clamp(line, 0.0, 1.0) * far);
    float shadow = step(length((gp.xz - vec2(-0.05, 0.0)) * vec2(0.9, 1.4)), 0.62);
    gc *= 1.0 - 0.45 * shadow;
    col = mix(col, gc, far * step(0.0, -rd.y));
}
// ---- speed lines: hard white streaks flowing back along the ship's direction, only when boosting
vec2 sdir = normalize(vec2(dot(vec3(1.0, 0.0, 0.0), uu), dot(vec3(1.0, 0.0, 0.0), vv)));
vec2 sq = vec2(dot(q, sdir), dot(q, vec2(-sdir.y, sdir.x)));
float lane = floor(sq.y * 22.0);
float rnd = us_h(lane * 7.3);
float seg = fract(sq.x * 0.6 + travel * (0.8 + rnd) * 0.35 + rnd * 9.0);
float streak = step(0.75, rnd) * step(seg, 0.18 * boost) * step(abs(fract(sq.y * 22.0) - 0.5), 0.12);
if (!hit) col = mix(col, mix(hi, vec3(1.0), 0.5), streak * smoothstep(0.1, 0.4, boost));

// ink silhouette: the ray passed very close to the ship but missed
if (!hit && near < 0.012) col = vec3(0.04, 0.035, 0.06);

// flames: hard-edged layers, not soft glow
float fl = clamp(flame, 0.0, 1.0);
col = mix(col, warm, step(0.08, fl));
col = mix(col, mix(warm, vec3(1.0), 0.6), step(0.25, fl));
col = mix(col, vec3(1.0), step(0.5, fl));

// ---- HUD overlay: target brackets and a load gauge, like a 90s cockpit screen
vec2 a = abs(q - vec2(0.0, 0.02));
float br = step(a.x, 0.82 * fit) * step(0.78 * fit, a.x) * step(0.52, a.y) * step(a.y, 0.56)
         + step(0.80 * fit, a.x) * step(a.x, 0.82 * fit) * step(0.40, a.y) * step(a.y, 0.56);
col = mix(col, hi, clamp(br, 0.0, 1.0) * 0.9);
float gx = (uv.x - 0.08) / 0.30;
float gauge = step(0.06, uv.y) * step(uv.y, 0.075) * step(0.0, gx) * step(gx, 1.0);
col = mix(col, mix(dark, acc, 0.3), gauge);
col = mix(col, mix(hi, warm, step(0.6, gx)), gauge * step(gx, max(cpu, boost)) * step(0.5, fract(gx * 24.0)));
// faint scanlines, the only soft thing
col *= 0.94 + 0.06 * step(0.5, fract(uv.y * 240.0));
cogl_color_out = vec4(col, 1.0);
