// ---- DECLARATIONS ----
uniform float t;
uniform float aspect;
// ============================================================================
//  "Console OS" animated wallpaper — 4 scenes, GLSL ES 1.10 compatible
//
//  Globals expected:
//      uniform float aspect;
//
//  Each scene:
//      vec3 sceneN(vec2 uv, float t)
//      uv: 0..1, y=0 at bottom.  Aspect-corrected x = uv.x * aspect.
// ============================================================================

// ---------------------------------------------------------------------------
//  Shared helpers (h0_)
// ---------------------------------------------------------------------------
float h0_hash(vec2 p)
{
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

float h0_hash1(float n)
{
    return fract(sin(n * 91.3458) * 47453.5453);
}

float h0_noise(vec2 p)
{
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = h0_hash(i);
    float b = h0_hash(i + vec2(1.0, 0.0));
    float c = h0_hash(i + vec2(0.0, 1.0));
    float d = h0_hash(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

vec3 h0_pal(float t, vec3 a, vec3 b, vec3 c, vec3 d)
{
    return a + b * cos(6.28318 * (c * t + d));
}

// ---------------------------------------------------------------------------
//  Scene 1: "Aurora Arcade"
// ---------------------------------------------------------------------------
vec3 h1_ribbon(vec2 p, float t, float seed, float yBase, float amp,
               vec3 colA, vec3 colB)
{
    float x = p.x;
    float w = sin(x * 1.3 + t * 0.55 + seed) * 0.5
            + sin(x * 2.7 - t * 0.37 + seed * 2.1) * 0.28
            + sin(x * 0.7 + t * 0.21 + seed * 3.7) * 0.40;
    float y  = yBase + w * amp;
    float th = 0.055 + 0.035 * sin(x * 1.9 + t * 0.30 + seed * 5.0);
    float d  = abs(p.y - y);

    float body = smoothstep(th, 0.0, d);
    float glow = exp(-d * 9.0) * 0.55;

    // curtain streaks inside the ribbon
    float streak = 0.6 + 0.4 * sin(x * 14.0 + sin(x * 3.0 + t * 0.4) * 3.0 + t * 0.5);
    streak = mix(1.0, streak, 0.45);

    vec3 col = mix(colA, colB, clamp((p.y - y) / (th * 2.0) + 0.5, 0.0, 1.0));
    return col * (body * streak + glow);
}

vec3 scene1(vec2 uv, float t)
{
    // violet -> magenta -> cyan sky
    vec3 col = mix(vec3(0.24, 0.10, 0.52), vec3(0.62, 0.20, 0.72),
                   smoothstep(0.0, 0.55, uv.y));
    col = mix(col, vec3(0.10, 0.72, 0.95), smoothstep(0.45, 1.0, uv.y));
    col += 0.06 * sin(uv.x * aspect * 1.5 + t * 0.15) * sin(uv.y * 3.0 - t * 0.10);

    // three aurora ribbons, back to front
    col += h1_ribbon(vec2(uv.x * aspect, uv.y), t, 0.0, 0.72, 0.10,
                     vec3(0.30, 0.95, 0.85), vec3(0.85, 0.35, 1.00)) * 0.55;
    col += h1_ribbon(vec2(uv.x * aspect, uv.y), t, 2.3, 0.58, 0.13,
                     vec3(1.00, 0.35, 0.85), vec3(0.35, 0.75, 1.00)) * 0.70;
    col += h1_ribbon(vec2(uv.x * aspect, uv.y), t, 4.9, 0.42, 0.09,
                     vec3(0.55, 1.00, 0.45), vec3(0.95, 0.55, 1.00)) * 0.45;

    // drifting bokeh orbs
    for (int i = 0; i < 10; i++)
    {
        float fi = float(i);
        float s1 = h0_hash(vec2(fi, 1.7));
        float s2 = h0_hash(vec2(fi, 9.3));
        float s3 = h0_hash(vec2(fi, 4.1));

        float by = fract(s2 + t * (0.010 + 0.020 * s3));
        float bx = fract(s1 + 0.03 * sin(t * 0.12 + fi * 2.0) + t * 0.004);

        vec2 d2 = vec2((bx - s1) * aspect, by - by); // placeholder-free:
        vec2 c  = vec2(s1 * aspect, by);
        d2 = vec2(bx * aspect, by) - c;
        float r = 0.03 + 0.07 * s3;
        float dd = length(d2);

        float disc = smoothstep(r, r * 0.55, dd);
        float halo = exp(-dd * dd / (r * r * 1.5)) * 0.6;

        vec3 oc = h0_pal(s1 + 0.15 * sin(t * 0.10 + fi),
                         vec3(0.9, 0.7, 0.9), vec3(0.35, 0.35, 0.35),
                         vec3(1.0), vec3(0.0, 0.33, 0.67));
        col += oc * (disc * 0.10 + halo * 0.14);
    }

    // keep the middle calm for icons
    float edge = smoothstep(0.15, 0.90,
                            abs(uv.y - 0.5) + abs(uv.x - 0.5) * 0.3);
    col = mix(col, col * 0.94 + vec3(0.02), edge * 0.5);
    return col;
}

// ---------------------------------------------------------------------------
//  Scene 2: "Neon Grid Sunrise"
// ---------------------------------------------------------------------------
float h2_ridge(vec2 uv, float seed, float base, float amp, float freq)
{
    float x = uv.x * aspect * freq + seed;
    return base
         + sin(x * 1.0 + seed) * amp * 0.5
         + sin(x * 2.3 + seed * 1.7) * amp * 0.3
         + h0_noise(vec2(x * 1.5, seed)) * amp * 0.5;
}

vec3 scene2(vec2 uv, float t)
{
    float horizon = 0.42;
    vec2 p = vec2(uv.x * aspect, uv.y);

    // pastel sky: peach -> pink -> periwinkle
    vec3 col = mix(vec3(1.00, 0.78, 0.62), vec3(1.00, 0.55, 0.75),
                   smoothstep(horizon, 0.72, uv.y));
    col = mix(col, vec3(0.55, 0.55, 0.98), smoothstep(0.68, 1.0, uv.y));

    // --- big gradient sun with horizontal cuts
    vec2 sunC = vec2(aspect * 0.5, horizon + 0.20);
    vec2 sp = p - sunC;
    float sd = length(sp);
    float sunR = 0.26;
    float sunMask = smoothstep(sunR, sunR - 0.01, sd);

    float bandY = sp.y / sunR * 0.5 + 0.5;                 // 0 bottom, 1 top
    float bands = sin((sp.y + t * 0.015) * 55.0);
    float cutW  = smoothstep(0.75, 0.0, bandY);            // cuts near bottom
    float cut   = smoothstep(0.0, 0.35, bands + (1.0 - cutW) * 1.4);
    cut = mix(cut, 1.0, smoothstep(0.55, 0.85, bandY));
    sunMask *= cut;

    vec3 sunCol = mix(vec3(1.0, 0.35, 0.55), vec3(1.0, 0.92, 0.45),
                      clamp(sp.y / sunR * 0.5 + 0.5, 0.0, 1.0));
    float sunGlow = exp(-sd * sd / (sunR * sunR * 2.2)) * 0.5;
    col = mix(col, sunCol, sunMask);
    col += vec3(1.0, 0.60, 0.55) * sunGlow;

    // --- distant mountains (two parallax layers)
    float m1 = h2_ridge(uv, 3.0,  horizon + 0.045, 0.10, 2.2);
    float m2 = h2_ridge(uv, 11.0, horizon + 0.025, 0.06, 3.5);
    col = mix(col, vec3(0.72, 0.45, 0.85),
              smoothstep(m1 + 0.004, m1 - 0.004, uv.y) * 0.85);
    col = mix(col, vec3(0.55, 0.32, 0.78),
              smoothstep(m2 + 0.004, m2 - 0.004, uv.y) * 0.90);

    // --- perspective grid floor
    if (uv.y < horizon)
    {
        float gz = (horizon - uv.y) / horizon;             // 0 horizon, 1 bottom
        vec3 ground = mix(vec3(0.98, 0.62, 0.85), vec3(0.42, 0.22, 0.72), gz);

        float pz = 1.0 / (gz * 8.0 + 0.35);
        float scroll = pz + t * 0.35;                      // toward viewer

        float lh = abs(fract(scroll) - 0.5);
        float lw = 0.02 + gz * 0.06;
        float hLine = smoothstep(lw, 0.0, lh) * smoothstep(0.0, 0.08, gz);

        float vx = (p.x - aspect * 0.5) * pz;
        float lv = abs(fract(vx * 0.6) - 0.5);
        float vw = 0.02 + gz * 0.05;
        float vLine = smoothstep(vw, 0.0, lv) * smoothstep(0.0, 0.05, gz);

        float grid = max(hLine, vLine);
        vec3 lineCol = mix(vec3(0.35, 1.0, 1.0), vec3(1.0, 0.35, 0.9), gz);
        col = mix(ground, lineCol, grid * 0.9);

        // horizon haze
        col = mix(col, vec3(1.0, 0.75, 0.90), smoothstep(0.10, 0.0, gz) * 0.7);
    }
    return col;
}

// ---------------------------------------------------------------------------
//  Scene 3: "Crystal Hex Field"
// ---------------------------------------------------------------------------
float h3_hexDist(vec2 p)   // distance to pointy-top hexagon edge
{
    p = abs(p);
    return max(dot(p, vec2(0.8660254, 0.5)), p.y);
}

vec3 scene3(vec2 uv, float t)
{
    // bright teal/violet/orange base
    vec3 col = mix(vec3(0.95, 0.45, 0.65), vec3(0.35, 0.25, 0.80),
                   smoothstep(0.0, 0.60, uv.y));
    col = mix(col, vec3(0.15, 0.80, 0.85), smoothstep(0.55, 1.0, uv.y));
    col += 0.05 * sin(uv.x * aspect * 2.0 + t * 0.13) * vec3(0.5, 0.3, 0.6);

    // soft diagonal light shafts
    float shaft = sin((uv.x * aspect + uv.y * 0.6) * 3.0 - t * 0.20) * 0.5 + 0.5;
    shaft = pow(shaft, 6.0);
    col += vec3(1.0, 0.90, 0.70) * shaft * (0.10 + 0.15 * uv.y);

    // hex tiling (pointy-top, two interleaved grids)
    vec2 gp = vec2(uv.x * aspect, uv.y) * 6.0;
    gp.y += t * 0.25;

    vec2 rr = vec2(1.0, 1.7320508);
    vec2 hR = rr * 0.5;
    vec2 a  = mod(gp, rr) - hR;
    vec2 b  = mod(gp - hR, rr) - hR;
    vec2 gv = dot(a, a) < dot(b, b) ? a : b;
    vec2 cellId = gp - gv;

    float hd = h3_hexDist(gv);
    float tileR = 0.92;
    float tile = smoothstep(tileR, tileR - 0.06, hd);
    float edge = tile - smoothstep(tileR - 0.10, tileR - 0.02, hd);

    // color waves through the field
    float cid   = h0_hash(floor(cellId) + 0.5);
    float wave  = sin(cellId.x * 0.35 + cellId.y * 0.50 - t * 0.60) * 0.5 + 0.5;
    float wave2 = sin(cellId.y * 0.22 + t * 0.35 + cid * 6.28) * 0.5 + 0.5;

    vec3 tc = h0_pal(cid * 0.5 + wave * 0.4 + wave2 * 0.2,
                     vec3(0.75, 0.55, 0.85), vec3(0.45, 0.40, 0.45),
                     vec3(1.0), vec3(0.0, 0.25, 0.55));
    tc = mix(tc, vec3(1.0, 0.75, 0.35), wave2 * 0.35);   // sunny orange accents

    // glossy sheen toward top-left of each tile + gentle per-tile pulse
    float sheen = clamp(0.55 - (gv.x * 0.8660254 + gv.y * 0.5) * 0.9, 0.0, 1.0);
    sheen = sheen * sheen;
    float pulse = 0.90 + 0.10 * sin(t * 1.2 + cid * 6.2831);

    vec3 tileCol = tc * pulse + vec3(1.0, 0.95, 1.0) * sheen * 0.35;
    tileCol += vec3(1.0) * edge * 0.25;

    // glow in the gaps, then composite tiles
    float gapGlow = exp(-max(hd - tileR, 0.0) * 8.0) * 0.35;
    col += tc * gapGlow * (1.0 - tile);
    col = mix(col, tileCol, tile);

    // calm the center behind icons
    float centerCalm = smoothstep(0.18, 0.55,
        length(vec2((uv.x - 0.5) * aspect * 0.8, uv.y - 0.5)));
    col = mix(col * 0.96 + tc * 0.04, col, centerCalm * 0.6 + 0.4);
    return col;
}

// ---------------------------------------------------------------------------
//  Scene 4: "Bubble Pop"
// ---------------------------------------------------------------------------
vec3 scene4(vec2 uv, float t)
{
    // warm gradient: sunny -> coral -> soft violet
    vec3 col = mix(vec3(1.00, 0.85, 0.45), vec3(1.00, 0.55, 0.50),
                   smoothstep(0.0, 0.55, uv.y));
    col = mix(col, vec3(0.72, 0.45, 0.90), smoothstep(0.50, 1.0, uv.y));
    col += 0.05 * vec3(0.6, 0.3, 0.5) *
           sin(uv.x * aspect * 1.2 - t * 0.11 + uv.y * 2.0);

    vec2 p = vec2(uv.x * aspect, uv.y);

    for (int i = 0; i < 12; i++)
    {
        float fi = float(i);
        float s1 = h0_hash(vec2(fi, 3.1));
        float s2 = h0_hash(vec2(fi, 7.7));
        float s3 = h0_hash(vec2(fi, 13.3));

        float big   = step(0.66, s3);
        float r     = mix(0.025, 0.085, s1 * s1) * mix(1.0, 1.8, big);
        float rise  = mix(0.020, 0.045, s2) * mix(1.0, 0.6, big);

        float by = fract(s2 * 1.37 + t * rise);
        float bx = fract(s1 + 0.02 * sin(t * 0.15 + fi * 1.9));

        vec2 d2 = p - vec2(bx * aspect, by);
        float d = length(d2);

        if (d < r * 1.25)
        {
            float body  = smoothstep(r, r - 0.004, d);
            float inner = d / r;

            vec3 bc = h0_pal(s1 + s3 * 0.3 + 0.05 * sin(t * 0.10 + fi),
                             vec3(0.95, 0.75, 0.85), vec3(0.30, 0.35, 0.35),
                             vec3(1.0), vec3(0.85, 0.55, 0.35));

            vec3 bubble = mix(bc * 1.15, bc * 0.85, inner);

            // rim highlight ring, brighter toward top-right
            float rim = smoothstep(r * 0.72, r * 0.97, inner)
                      * smoothstep(r * 1.02, r * 0.94, inner);
            vec2 nd = d2 / max(d, 0.0001);
            rim *= 0.35 + 0.65 * clamp(nd.x * 0.5 + nd.y * 0.8 * 0.5 + 0.5, 0.0, 1.0);

            // small specular dot
            vec2 sp2 = d2 - vec2(r * 0.35, r * 0.40);
            float spec = exp(-dot(sp2, sp2) / (r * r * 0.03));

            vec3 bcol = bubble + vec3(1.0, 0.98, 0.95) * (rim * 0.8 + spec * 0.9);

            // soft outer glow
            float glow = exp(-max(d - r, 0.0) * 40.0) * 0.25 * (1.0 - body);
            col += bc * glow;

            col = mix(col, bcol, body * 0.85);   // translucent
        }
    }

    // warm lift at bottom + gentle center calm
    col += vec3(0.10, 0.05, 0.0) * smoothstep(0.35, 0.0, uv.y);
    float centerCalm = smoothstep(0.15, 0.50,
        length(vec2((uv.x - 0.5) * aspect * 0.7, uv.y - 0.5)));
    col = mix(col * 0.97, col, 0.4 + 0.6 * centerCalm);
    return col;
}

// ---- CODE ----
vec2 uv = vec2(cogl_tex_coord_in[0].x, 1.0 - cogl_tex_coord_in[0].y);
cogl_color_out = vec4(clamp(scene2(uv, t), 0.0, 1.0), 1.0);
