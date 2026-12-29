// ---- DECLARATIONS ----
// "Void": dark graphite station glass, violet light falling in from the upper right,
// slow orbital rings, a faint measurement grid and drifting dust. Calm by design: it sits behind the HUD widgets.
uniform float t;
uniform float aspect;
float vd_h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vd_noise(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(vd_h21(i), vd_h21(i + vec2(1.0, 0.0)), f.x), mix(vd_h21(i + vec2(0.0, 1.0)), vd_h21(i + vec2(1.0, 1.0)), f.x), f.y);
}
float vd_fbm(vec2 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++) { s += a * vd_noise(p); p = p * 2.03 + 7.1; a *= 0.5; } return s; }
float vd_ring(vec2 p, vec2 c, float r, float w) { return smoothstep(w, 0.0, abs(length(p - c) - r)); }
// ---- CODE ----
const float MOTION = 2.0;   // 0: only the rings move  1: + drifting dust  2: + moving light
vec2 uv = vec2(cogl_tex_coord_in[0].x, 1.0 - cogl_tex_coord_in[0].y);
vec2 p = vec2(uv.x * aspect, uv.y);
vec3 voidc = vec3(0.051, 0.047, 0.071);      // #0d0c12
vec3 graph = vec3(0.086, 0.078, 0.114);      // #16141d
vec3 violet = vec3(0.486, 0.361, 1.0);       // #7c5cff
vec3 laven = vec3(0.663, 0.608, 1.0);        // #a99bff
vec3 silver = vec3(0.784, 0.773, 0.827);     // #c8c5d3

// base: vertical graphite gradient + slow nebula haze
vec3 col = mix(voidc, graph, smoothstep(0.0, 1.0, uv.y * 0.7 + 0.15));
float tl = MOTION > 1.5 ? t : 0.0, td = MOTION > 0.5 ? t : 0.0;
float neb = vd_fbm(p * 1.6 + vec2(tl * 0.006, -tl * 0.004));
col += violet * 0.06 * smoothstep(0.45, 0.85, neb);

// light falling in from the upper right (a distant window)
vec2 lc = vec2(aspect * 0.86, 1.08);
float ld = length(p - lc);
col += violet * 0.22 * exp(-ld * 2.1);
col += laven * 0.05 * exp(-ld * 6.0);
// soft god-rays: angular noise around the light
float ang = atan(p.y - lc.y, p.x - lc.x);
float rays = vd_noise(vec2(ang * 9.0 + tl * 0.03, tl * 0.05)) * smoothstep(1.6, 0.2, ld) * (0.8 + 0.2 * sin(tl * 0.3));
col += violet * 0.05 * rays;

// THE CIRCLE (owner design 2026-12-29): 6 layers around one centre, each at its own speed. The innermost turns
// clockwise; every layer turns against its neighbours, so the outermost dotted ring turns counter-clockwise.
// The desktop's System readout sits inside the innermost ring (widgets.js uses the same centre and radius).
vec2 oc = vec2(aspect * 0.72, 0.50);
vec2 q = p - oc;
float rr = length(q);
float a = atan(q.y, q.x);                                   // counter-clockwise; +w*t below = clockwise on screen
const float TAU = 6.2831853;
float a1 = a + t * 0.100;                                   // 1 innermost: clockwise
float a2 = a - t * 0.072;                                   // 2 counter
float a3 = a + t * 0.048;                                   // 3 clockwise
float a4 = a - t * 0.033;                                   // 4 counter
float a5 = a + t * 0.023;                                   // 5 clockwise
float a6 = a - t * 0.016;                                   // 6 outermost dots: counter-clockwise
// 1: thin ring, fine ticks inside it, three bright markers
col += silver * 0.14 * vd_ring(p, oc, 0.215, 0.0014);
col += silver * 0.10 * step(0.80, fract(a1 * 72.0 / TAU)) * smoothstep(0.007, 0.0, abs(rr - 0.205)) * step(rr, 0.212);
col += laven * 0.55 * smoothstep(0.462, 0.49, abs(fract(a1 * 3.0 / TAU) - 0.5)) * smoothstep(0.004, 0.0, abs(rr - 0.215));
// 2: 24 dashes
col += laven * 0.16 * step(0.35, fract(a2 * 24.0 / TAU)) * vd_ring(p, oc, 0.250, 0.0018);
// 3: two long arcs with bright ends
float s3 = fract(a3 / TAU * 2.0);
col += silver * 0.15 * step(0.12, s3) * vd_ring(p, oc, 0.290, 0.0016);
col += laven * 0.45 * smoothstep(0.02, 0.0, abs(s3 - 0.13)) * vd_ring(p, oc, 0.290, 0.004);
// 4: a wide, faint segmented band (12 blocks, every other one dimmer)
float s4 = fract(a4 * 12.0 / TAU), blk = floor(a4 * 12.0 / TAU);
col += mix(laven, silver, 0.5) * (mod(blk, 2.0) < 0.5 ? 0.05 : 0.022) * step(0.06, s4) * step(s4, 0.94) * smoothstep(0.011, 0.008, abs(rr - 0.335));
// 5: fine ring with 120 ticks outward, a longer one every 10th
col += silver * 0.10 * vd_ring(p, oc, 0.385, 0.0012);
float k5 = fract(a5 * 120.0 / TAU), big = step(fract(a5 * 12.0 / TAU), 1.0 / 120.0 * 1.2);
col += silver * 0.12 * step(0.86, k5) * smoothstep(0.0, 0.002, rr - 0.386) * step(rr, 0.386 + 0.006 + 0.010 * big);
// 6: 90 dots, the outermost layer
vec2 d6 = vec2(fract(a6 * 90.0 / TAU) - 0.5, (rr - 0.450) / (TAU * 0.450 / 90.0));
col += laven * 0.28 * smoothstep(0.16, 0.06, length(d6));

// measurement grid, fading toward the top and edges
vec2 g = abs(fract(p * 14.0) - 0.5);
float grid = smoothstep(0.495, 0.5, max(g.x, g.y));
col += silver * grid * 0.018 * smoothstep(0.9, 0.1, uv.y);

// drifting dust: three parallax layers
for (int k = 0; k < 3; k++) {
    float fk = float(k);
    float sc = 22.0 + fk * 18.0;
    vec2 dp = p * sc + vec2(td * (0.08 + fk * 0.05), td * (0.03 + 0.02 * fk));
    vec2 cell = floor(dp), f = fract(dp) - 0.5;
    float h = vd_h21(cell + fk * 13.0);
    vec2 off = vec2(vd_h21(cell + 3.1), vd_h21(cell + 7.7)) - 0.5;
    float d = length(f - off * 0.7);
    float tw = 0.6 + 0.4 * sin(t * (0.6 + h * 1.4) + h * 40.0);
    col += mix(laven, silver, h) * step(0.93, h) * smoothstep(0.06 - fk * 0.012, 0.0, d) * tw * (0.55 - fk * 0.13);
}

// a slow horizontal scan line
float sy = fract(tl * 0.018 + 0.37);
col += laven * 0.035 * smoothstep(0.004, 0.0, abs(uv.y - sy));

// fine scanlines + vignette
col *= 0.96 + 0.04 * sin(uv.y * 900.0);
vec2 vq = uv - 0.5;
col *= 1.0 - 0.55 * dot(vq, vq);
cogl_color_out = vec4(clamp(col, 0.0, 1.0), 1.0);
