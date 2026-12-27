// ---- DECLARATIONS ----
uniform float t;
uniform float aspect;
float go_h11(float n) { return fract(sin(n * 127.1) * 43758.5453); }
float go_h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
vec3 go_pal(float x) { return 0.55 + 0.45 * cos(6.28318 * (x + vec3(0.0, 0.33, 0.67))); }
vec3 go_sky(vec2 uv) {
    vec3 bot = vec3(1.00, 0.70, 0.38);   // sunny orange
    vec3 mid = vec3(1.00, 0.40, 0.72);   // candy magenta
    vec3 top = vec3(0.42, 0.25, 0.98);   // electric violet
    vec3 c = mix(bot, mid, smoothstep(0.02, 0.42, uv.y));
    c = mix(c, top, smoothstep(0.40, 1.00, uv.y));
    // slow breathing hue drift
    c += 0.05 * vec3(sin(t * 0.05), sin(t * 0.04 + 2.0), sin(t * 0.06 + 4.0));
    return c;
}
// ---- CODE ----
vec2 uv = vec2(cogl_tex_coord_in[0].x, 1.0 - cogl_tex_coord_in[0].y);
vec2 p = vec2(uv.x * aspect, uv.y);
vec3 col = go_sky(uv);

// aurora ribbons
for (int i = 0; i < 3; i++) {
    float fi = float(i);
    float y0 = 0.63 + 0.085 * fi
             + 0.050 * sin(p.x * 1.30 + t * (0.11 + 0.03 * fi) + fi * 2.0)
             + 0.025 * sin(p.x * 3.10 - t * 0.07 + fi * 1.7);
    float d = uv.y - y0;
    float core = exp(-d * d * 900.0);
    float glow = exp(-abs(d) * 16.0);
    float curtain = smoothstep(0.0, 0.10, d) * exp(-d * 6.5)
                  * (0.55 + 0.45 * sin(p.x * 11.0 + t * 0.25 + fi * 4.0))
                  * (0.70 + 0.30 * sin(p.x * 2.3 - t * 0.13 + fi));
    vec3 ac = i == 0 ? vec3(0.30, 0.95, 1.00) : (i == 1 ? vec3(0.60, 1.00, 0.50) : vec3(1.00, 0.65, 1.00));
    col += ac * (core * 0.22 + glow * 0.10 + curtain * 0.20);
}

// twinkling sparkles in the upper sky (slow)
vec2 gq = p * 38.0;
vec2 gi = floor(gq);
float rnd = go_h21(gi);
if (rnd > 0.982) {
    vec2 f = fract(gq) - 0.5;
    float tw = 0.5 + 0.5 * sin(t * 0.9 + rnd * 70.0);
    float s = smoothstep(0.16, 0.0, length(f)) + 0.6 * smoothstep(0.05, 0.0, abs(f.x)) * smoothstep(0.35, 0.0, abs(f.y))
            + 0.6 * smoothstep(0.05, 0.0, abs(f.y)) * smoothstep(0.35, 0.0, abs(f.x));
    col += vec3(1.0, 0.97, 1.0) * s * tw * smoothstep(0.45, 0.80, uv.y) * 0.85;
}

// perspective grid floor (bottom of the screen), scrolling toward the viewer
float hz = 0.30;
if (uv.y < hz) {
    float z = hz / max(hz - uv.y, 0.0015);
    float gx = (p.x - aspect * 0.5) * z * 0.9;
    float gz = z * 1.6 - t * 0.35;
    float lx = abs(fract(gx) - 0.5);
    float lz = abs(fract(gz) - 0.5);
    float w = 0.025 * z;
    float line = max(1.0 - smoothstep(0.0, w, lx), 1.0 - smoothstep(0.0, w * 1.4, lz));
    float fade = exp(-z * 0.18) * smoothstep(hz, hz - 0.02, uv.y);
    col = mix(col, vec3(1.0, 0.95, 1.0), line * fade * 0.55);
    // horizon glow
    col += vec3(1.0, 0.85, 0.95) * exp(-(hz - uv.y) * 25.0) * 0.35;
}

// drifting bokeh orbs (wrap smoothly)
for (int i = 0; i < 14; i++) {
    float fi = float(i);
    float sp = 0.010 + 0.016 * go_h11(fi + 3.0);
    float cy = fract(go_h11(fi + 7.0) + t * sp);
    vec2 c = vec2((go_h11(fi) * 1.1 - 0.05 + 0.03 * sin(t * 0.2 + fi)) * aspect, cy * 1.2 - 0.1);
    float r = 0.025 + 0.065 * go_h11(fi + 11.0);
    float d = length(p - c);
    float disk = smoothstep(r, r * 0.55, d) * 0.16;
    float rim = smoothstep(r * 1.06, r, d) * smoothstep(r * 0.82, r, d) * 0.22;
    float life = sin(cy * 3.14159);
    col += go_pal(go_h11(fi + 5.0) + t * 0.01) * (disk + rim) * life;
}

// soft vignette + gentle highlight roll-off
float v = smoothstep(1.25, 0.35, length((uv - 0.5) * vec2(1.0, 0.9)));
col *= 0.86 + 0.14 * v;
col = mix(col, col / (1.0 + col * 0.35), smoothstep(0.75, 1.3, max(col.r, max(col.g, col.b))));
cogl_color_out = vec4(clamp(col, 0.0, 1.0), 1.0);
