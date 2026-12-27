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
vec2 uv = vec2(cogl_tex_coord_in[0].x, 1.0 - cogl_tex_coord_in[0].y);
vec2 p = vec2(uv.x * aspect, uv.y);
vec3 voidc = vec3(0.051, 0.047, 0.071);      // #0d0c12
vec3 graph = vec3(0.086, 0.078, 0.114);      // #16141d
vec3 violet = vec3(0.486, 0.361, 1.0);       // #7c5cff
vec3 laven = vec3(0.663, 0.608, 1.0);        // #a99bff
vec3 silver = vec3(0.784, 0.773, 0.827);     // #c8c5d3

// base: vertical graphite gradient + slow nebula haze
vec3 col = mix(voidc, graph, smoothstep(0.0, 1.0, uv.y * 0.7 + 0.15));
float neb = vd_fbm(p * 1.6 + vec2(t * 0.006, -t * 0.004));
col += violet * 0.06 * smoothstep(0.45, 0.85, neb);

// light falling in from the upper right (a distant window)
vec2 lc = vec2(aspect * 0.86, 1.08);
float ld = length(p - lc);
col += violet * 0.22 * exp(-ld * 2.1);
col += laven * 0.05 * exp(-ld * 6.0);
// soft god-rays: angular noise around the light
float ang = atan(p.y - lc.y, p.x - lc.x);
float rays = vd_noise(vec2(ang * 9.0, t * 0.05)) * smoothstep(1.6, 0.2, ld);
col += violet * 0.05 * rays;

// orbital rings, slowly rotating arcs centred off-screen right
vec2 oc = vec2(aspect * 0.80, 0.42);
vec2 q = p - oc;
float a = atan(q.y, q.x);
for (int i = 0; i < 3; i++) {
    float fi = float(i);
    float r = 0.30 + 0.13 * fi;
    float spin = t * (0.020 + 0.012 * fi) * (mod(fi, 2.0) < 0.5 ? 1.0 : -1.0);
    float seg = step(0.0, sin(a * (2.0 + fi) + spin * 6.2831));          // dashed arcs
    float ring = vd_ring(p, oc, r, 0.0016 + 0.0006 * fi) * (0.35 + 0.65 * seg);
    col += mix(silver, laven, fi * 0.4) * ring * (0.16 - fi * 0.035);
    // tick marks around the outer ring
    if (i == 2) {
        float ticks = step(0.94, fract(a * 60.0 / 6.2831)) * smoothstep(0.006, 0.0, abs(length(q) - r - 0.012));
        col += silver * ticks * 0.10;
    }
}

// measurement grid, fading toward the top and edges
vec2 g = abs(fract(p * 14.0) - 0.5);
float grid = smoothstep(0.495, 0.5, max(g.x, g.y));
col += silver * grid * 0.018 * smoothstep(0.9, 0.1, uv.y);

// drifting dust: three parallax layers
for (int k = 0; k < 3; k++) {
    float fk = float(k);
    float sc = 22.0 + fk * 18.0;
    vec2 dp = p * sc + vec2(t * (0.08 + fk * 0.05), t * (0.03 + 0.02 * fk));
    vec2 cell = floor(dp), f = fract(dp) - 0.5;
    float h = vd_h21(cell + fk * 13.0);
    vec2 off = vec2(vd_h21(cell + 3.1), vd_h21(cell + 7.7)) - 0.5;
    float d = length(f - off * 0.7);
    float tw = 0.6 + 0.4 * sin(t * (0.6 + h * 1.4) + h * 40.0);
    col += mix(laven, silver, h) * step(0.93, h) * smoothstep(0.06 - fk * 0.012, 0.0, d) * tw * (0.55 - fk * 0.13);
}

// a slow horizontal scan line
float sy = fract(t * 0.018);
col += laven * 0.035 * smoothstep(0.004, 0.0, abs(uv.y - sy));

// fine scanlines + vignette
col *= 0.96 + 0.04 * sin(uv.y * 900.0);
vec2 vq = uv - 0.5;
col *= 1.0 - 0.55 * dot(vq, vq);
cogl_color_out = vec4(clamp(col, 0.0, 1.0), 1.0);
