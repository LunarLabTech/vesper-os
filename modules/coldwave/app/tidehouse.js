/* TIDEHOUSE: Coldwave's second-monitor showpiece (design-panel winner, 2026-12-29).
   A lone station in a night sea. The waves are the song you're hearing, and every light on the far shore is one of your songs.
   One WebGL2 pass at a low "art" resolution, scaled up by whole pixels. The sky is analytic, the water reflects it through
   wave normals, the station is drawn once per theme into an atlas, and the keeper is a tiny pixel sprite.
   Feed: window.TH.feed(packet) from the deck (IPC); without a deck, ?demo=1 makes a synthetic song. ?grey=1 = the monochrome gate. */
(() => {
"use strict";
const Q = new URLSearchParams(location.search);
const cv = document.getElementById("c");
const gl = cv.getContext("webgl2", { antialias: false, alpha: false, preserveDrawingBuffer: Q.has("shot"), powerPreference: "low-power" });
if (!gl) {                                                            // no WebGL 2 at all: say so instead of a black screen
  document.body.insertAdjacentHTML("beforeend", `<div style="position:fixed;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;color:#cfcbd9;font:16px/1.6 system-ui,sans-serif;text-align:center;padding:40px">
    <div style="font-size:22px;letter-spacing:4px;margin-bottom:14px">TIDEHOUSE</div>
    <div>This computer can't draw Tidehouse: it needs 3D graphics (WebGL 2), and none is available here.</div>
    <div style="opacity:.7;margin-top:6px">Common in virtual machines. Updating the graphics driver usually helps. Press Esc to close.</div></div>`);
  addEventListener("keydown", e => { if (e.key === "Escape" && window.cw && window.cw.th) window.cw.th.close(); });
  throw new Error("Tidehouse: no WebGL 2");
}
let W = 960, H = 540, SC = 2, budget = +(new URLSearchParams(location.search).get("budget") || 0), budAcc = 0, budN = 0;

/* ---------------- state fed by the deck ---------------- */
const F = { spec: new Float32Array(64), energy: 0, bass: 0, high: 0, onset: 0, playing: false, progress: 0, dur: 0, id: "", title: "", artist: "",
            cover: "", lights: [], theme: "vesper", pal: null, life: 1, reaction: .6, coverPresence: .35, grey: Q.has("grey") };
const DEFAULT_PAL = { acc: [220, 138, 221], strong: [28, 113, 216], acchi: [234, 185, 235], muted: [140, 140, 140], text: [255, 255, 255],
                      base: [13, 13, 13], void: [0, 0, 0], warm: [255, 214, 160] };

/* ---------------- shaders ---------------- */
const VS = `#version 300 es
in vec2 a; void main(){ gl_Position = vec4(a, 0., 1.); }`;
const FS = `#version 300 es
precision highp float;
uniform vec2 uRes; uniform float uT, uHor, uSb, uSwell, uHigh, uLamp, uBeam, uRain, uCoverMix, uGrey, uRingT, uRingA, uNight;
uniform float uTip, uTech, uTechOld, uWipe, uStTone, uStToneOld, uWeather, uTrain; uniform sampler2D tStationOld; uniform vec3 uMoon; uniform vec2 uLampPos, uRingPos, uFloat; uniform vec4 uKeeper;
uniform sampler2D tStation, tLights, tHist, tCover, tKeeper;
uniform vec3 cVoid, cBase, cMuted, cAcc, cHi, cStrong, cText, cWarm;
out vec4 o;
float TECH = 0.;
vec4 station(vec2 q){ ivec2 i = ivec2(q); return q.x < uWipe ? texelFetch(tStation, i, 0) : texelFetch(tStationOld, i, 0); }
float h1(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(h1(i), h1(i + vec2(1, 0)), f.x), mix(h1(i + vec2(0, 1)), h1(i + vec2(1, 1)), f.x), f.y); }
float fbm(vec2 p){ float a = .5, s = 0.; for (int i = 0; i < 4; i++) { s += a * n2(p); p = p * 2.03 + 7.1; a *= .5; } return s; }
float bayer(ivec2 p){ int x = p.x & 3, y = p.y & 3; int m[16] = int[16](0,8,2,10,12,4,14,6,3,11,1,9,15,7,13,5); return float(m[y * 4 + x]) / 16.; }

// the sky, everything above the horizon (also looked up, mirrored, by the water)
vec3 sky(vec2 p, float refl){
  float hy = uHor * uRes.y, y = clamp((p.y - hy) / (uRes.y - hy), 0., 1.);
  vec3 c = mix(mix(cBase, cMuted, .30) + cHi * .04, cVoid + cBase * .6, pow(y, .45)) + cMuted * .12 * exp(-y * 10.);
  vec2 m = uMoon.xy * uRes; float r = uMoon.z * uRes.y, d = length(p - m);
  c += cHi * .16 * exp(-d / (r * 2.4)) + cHi * .05 * exp(-d / (r * 9.));
  float rg = abs(fract(d / (r * 1.7) + .5) - .5) * r * 1.7;                         // the wallpaper's faint rings
  c += cMuted * .05 * smoothstep(1.2, 0., rg) * step(r * 1.3, d) * exp(-d / (r * 7.));
  float cl = fbm(vec2(p.x * .0045 + uT * .003, p.y * .028));                          // long thin cloud bands
  c = mix(c, cMuted * .16 + cBase * .9, smoothstep(.56, .82, cl) * .5 * smoothstep(.05, .45, y));
  float s = h1(floor(p));                                                             // stars
  if (s > (TECH == 4. ? .991 : .9962) && y > .1 && refl < .5) c += cText * (.25 + .3 * sin(uT * 1.7 + s * 91.)) * smoothstep(.1, .35, y) * (1. - smoothstep(.55, .8, cl));
  if (d < r) {                                                                        // the moon; the cover surfaces in it
    vec2 q = (p - m) / r; float lim = sqrt(max(0., 1. - dot(q, q)));
    vec3 mc = mix(cHi, cText, .45) * (.62 + .38 * lim);
    mc *= 1. - .09 * smoothstep(.45, .7, fbm(q * 1.6 + 4.)) * step(.1, lim);
    vec2 cu = q * .5 + .5; cu.y = 1. - cu.y; vec3 cov = texture(tCover, cu).rgb;
    mc = mix(mc, cov * (.55 + .45 * lim) + cHi * .08, uCoverMix);
    c = mix(c, mc, smoothstep(r, r - 1.2, d) * (1. - refl * .92));
  }
  if (TECH == 4.) {                                                                  // DEEP SPACE: the moon is a ringed planet
    vec2 rq = (p - m) / r; float e = length(rq * vec2(1., 3.6));
    if (abs(e - 1.8) < .16 && (rq.y < 0. || d > r)) c = mix(c, mix(cHi, cAcc, .35) * (.7 + .3 * sin(e * 40.)), .85 * (1. - refl * .7));
  }
  float ang = atan(p.y - m.y, p.x - m.x), pa = 1.5708 - uMoon.z * 0. ;                // playhead tick on the moon's rim (set by JS via uFloat.x)
  if (abs(d - r - 3.) < .8 && abs(mod(ang - uFloat.x + 3.14159, 6.28318) - 3.14159) < .045) c = cAcc * 1.2;
  vec4 L = texelFetch(tLights, ivec2(int(p.x), 0), 0);                               // far shore: ridge + one light per song
  float above = p.y - hy;
  if (above >= 0. && above < L.r * 14.) c = mix(c, cVoid + cBase * .7 + cMuted * .05, .9);
  if (L.g > .01 && abs(above - L.b * 14. - .5) < .6) c = mix(cHi, cWarm, L.a) * (.3 + 1.2 * L.g);
  vec2 lv = p - uLampPos; float dl = length(lv);                                     // the lamp's beam sweeping the sky
  float bx = cos(uBeam), side = sign(bx) * sign(lv.x);
  float beam = side > 0. ? smoothstep(.10, .0, abs(lv.y) / (abs(lv.x) + 8.) - .015) * exp(-dl / 380.) * abs(bx) : 0.;
  c += (cWarm * .5 + cHi * .3) * beam * uLamp * .55;
  c += cWarm * uLamp * exp(-dl / 7.) * (.6 + .4 * max(0., sin(uBeam)));
  if (uWeather == 0. || uWeather == 3.) {                                           // rain (heavier in NEON GRID)
    float rn = step((uWeather == 3. ? .978 : .988) - uRain * .02, h1(floor(vec2(p.x + p.y * .32, (p.y + uT * 260.) / 6.))));
    c += (uWeather == 3. ? cStrong * .25 + cMuted * .05 : cMuted * .10) * rn * uRain;
  } else if (uWeather == 1.) {                                                     // IVORY EDGE: drifting gold leaf
    vec2 q = p + vec2(sin(uT * .6 + p.y * .03) * 6., uT * 11.); float lf = step(.9978, h1(floor(q / 2.)));
    c += cAcc * .75 * lf * (refl < .5 ? 1. : .4);
  } else if (uWeather == 2.) c = mix(c, mix(cBase, cMuted, .32), .55 * exp(-y * 7.));   // LUNAR LAB: pale fog on the horizon
  if (TECH == 3. && refl < .5 && uTrain > -900.) {                                // NEON GRID: the elevated train in loud passages
    float ty = hy + 26. * uRes.y / 540., tx = p.x - uTrain;
    if (tx > 0. && tx < 170. && abs(p.y - ty) < 2.5) c = (abs(p.y - ty) < .8 && mod(tx, 7.) < 4.) ? cWarm * .9 + cAcc * .2 : cVoid + cBase * .6;
    if (abs(p.y - ty + 4.) < .5) c = mix(c, cMuted * .35, .8);
  }
  return c;
}

float wave(vec2 w, float zn){
  float t = uT;
  float h = sin(w.x * .05 + w.y * .32 - t * 1.05) * .55 + sin(-w.x * .11 + w.y * .55 - t * 1.6) * .28
          + sin(w.x * .27 + w.y * .95 - t * 2.4) * .12 + (n2(w * vec2(.35, .9) + vec2(0., -t * .7)) - .5) * .45;
  float hs = texture(tHist, vec2(fract(w.x * .0035 + .5), 1. - zn)).r;                // spectrum history: born at the horizon, ~12 s to reach you
  return h * (.45 + uSwell * .9 + hs * 1.25);
}

void main(){
  vec2 p = floor(gl_FragCoord.xy) + .5; float hy = uHor * uRes.y, sb = uSb * uRes.y;
  TECH = p.x < uWipe ? uTech : uTechOld;
  vec3 col;
  if (p.y >= hy) col = sky(p, 0.);
  else {
    float dy = hy - p.y, K = uRes.y * .55, z = K / dy, zn = clamp(log(z / (K / hy)) / log(hy), 0., 1.);
    vec2 w = vec2((p.x - uRes.x * .5) * z / (uRes.y * .9), z);
    float e = .25 + z * .02, h0 = wave(w, zn);
    float sx = (wave(w + vec2(e, 0.), zn) - h0) / e, sz = (wave(w + vec2(0., e), zn) - h0) / e;
    float near = clamp(dy / hy, 0., 1.), kx = 2. + 16. * near, ky = 3. + 46. * near;
    vec2 rp = vec2(p.x + sx * kx, 2. * hy - p.y + sz * ky + abs(sz) * ky * .6);
    if (TECH == 3.) rp.x += (h1(vec2(floor(p.y / 2.), floor(uT * 6.))) - .5) * 12. * (.25 + near);   // sliced reflections
    vec3 rc = sky(rp, 1.);
    float fres = mix(.9, .22, pow(near, .55));
    vec3 body = mix(cVoid + cBase * .5, mix(cBase, cMuted, .16), .5 + .35 * clamp(sz * .5, -1., 1.));
    if (TECH == 4.) { float cf = fbm(w * vec2(.03, .16) + vec2(uT * .04, 0.)); body = mix(cBase * .7, mix(cBase, cMuted, .42) + cStrong * .08, smoothstep(.3, .75, cf));
      body += cHi * .07 * smoothstep(.62, .7, cf); fres *= .3; }
    col = mix(body, rc, fres);
    if (TECH == 2.) { float cl = abs(fract(h0 * 1.6 + .5) - .5); col += cAcc * .30 * smoothstep(.07, .0, cl) * (.25 + .75 * near); }   // contour lines
    float crest = smoothstep(.62, .78, sz * .5 + .5 + (n2(vec2(p.x * (.05 + .1 * near), p.y * .9) + vec2(uT * .2, 0.)) - .5) * .5);   // crest dashes
    col += (cMuted * .22 + cHi * .05) * crest * (.25 + .75 * near) * step(.35, n2(vec2(p.x * .12, p.y * .7 - uT * .5)));
    vec2 pl = vec2((p.x - uLampPos.x) / 2.6, (p.y - sb) * 1.6);                                 // the lamp's warm pool around the station's foot
    col += cWarm * .16 * uLamp * exp(-length(pl) / 34.) * (.6 + .4 * step(.5, n2(vec2(p.x * .5, p.y * 1.5 + uT))));
    vec2 mp = uMoon.xy * uRes;                                                         // the moon's path: a broken column of glitter
    float mw = 3. + uMoon.z * uRes.y * (.3 + .85 * near), mx = abs(p.x + sx * kx * .5 - mp.x);
    float spark = step(.56 - .1 * near, n2(vec2(p.x * (.30 - .18 * near) + sx * 2., p.y * 1.25 + uT * 1.3 + sz * 2.))) * (.45 + .55 * smoothstep(-.25, .35, sz));
    col += mix(cHi, cText, .5) * spark * exp(-mx * mx / (mw * mw)) * (.55 + .4 * (1. - near)) * (1. - uCoverMix * .3);
    if (p.y < sb) {                                                                    // the station's reflection
      vec2 sp = vec2(p.x + sx * kx * 1.4, 2. * sb - p.y + sz * ky * 1.2);
      vec4 st = station(sp);
      if (st.a > .5) { vec3 sc = st.g > .5 ? cWarm * .55 * step(.5, fract(st.b * 7.3 + uNight)) : mix(cVoid, cBase * 1.6, st.r);
        col = mix(col, sc, .4 * (1. - near * .5) * step(.3, n2(vec2(p.x * .4, p.y * 1.2 + uT)))); }
    }
    vec4 L = texelFetch(tLights, ivec2(int(p.x + sx * kx), 0), 0);                   // broken light streaks under every shore light
    if (L.g > .01) { float st = exp(-dy / (3. + 26. * L.g)) * step(.5, n2(vec2(p.x * .7, p.y * 1.6 + uT * 2.2)));
      col += mix(cHi, cWarm, L.a) * st * L.g * .7; }
    vec2 lv = vec2(p.x - uLampPos.x, (p.y - sb) * 4.);                               // the lamp's path on the water
    col += cWarm * uLamp * .35 * exp(-abs(lv.x) / (6. + dy * .9)) * exp(-dy / 90.) * step(.5, n2(vec2(p.x * .6, p.y * 1.7 + uT * 1.4)));
    float glint = smoothstep(.85, 1.25, sx * .6 + sz * .9) * (.25 + uHigh * 1.6) * (1. - near * .5);   // glints on crests (treble)
    col += cText * glint * .35;
    if (TECH == 2.) col = mix(col, mix(cBase, cMuted, .3), .45 * exp(-dy / 22.));
    vec2 rv = vec2((p.x - uRingPos.x) / 3., (p.y - uRingPos.y));                    // one ring across the water on each beat
    float rr = length(rv), rad = 4. + uRingT * 38.;
    col += cHi * uRingA * smoothstep(1.2, 0., abs(rr - rad)) * step(p.y, sb + 1.) * .35 * exp(-uRingT * 1.6) * step(.4, n2(vec2(p.x * .5, p.y)));
    col = mix(col, cVoid, near * near * .45);
  }
  vec4 st = station(p);                                                               // the station itself
  bool solid = st.a > .5;
  if (solid) {
    float tone = p.x < uWipe ? uStTone : uStToneOld;
    if (st.g > .5 && st.b > .965 && st.b < .998) col = (fract(st.b * 127.5) < .5 ? cAcc : cStrong) * (.75 + .45 * step(.15, n2(vec2(uT * 4., st.b * 90.))));   // signs
    else if (st.g > .5) { float lit = step(.5, fract(st.b * 7.3 + uNight)); col = mix(mix(cBase * 1.2, cMuted * .5, tone), cWarm * 1.05 + cHi * .1, lit); }
    else { vec3 lo = mix(cVoid + cBase * .35, mix(cBase, cMuted, .5), tone), hi = mix(mix(cBase, cMuted, .4), cHi * .95, tone);
      col = st.r > .7 ? mix(cBase, cMuted, .75) + cHi * .08 + tone * cHi * .2 : mix(lo, hi, st.r); }
  }
  vec2 kp = p - uKeeper.xy;                                                          // the keeper
  if (kp.x >= 0. && kp.y >= 0. && kp.x < uKeeper.z && kp.y < uKeeper.w) {
    vec4 k = texelFetch(tKeeper, ivec2(kp), 0);
    if (k.a > .5) col = k.g > .5 ? cWarm * 1.3 : mix(mix(cBase, cMuted, .25), mix(cBase, cMuted, .7) + cHi * .1, k.r);
  }
  vec2 tp = p - uFloat.y * vec2(0.) - vec2(uLampPos.x, uTip);                       // the rail's star at the mast tip
  float star = max(step(abs(tp.x), .5) * step(abs(tp.y), 2.5), step(abs(tp.y), .5) * step(abs(tp.x), 2.5)) + step(length(tp), 1.);
  col = mix(col, cWarm * 1.2 + cHi * .2, clamp(star, 0., 1.) * (.45 + .55 * uLamp));
  col += cWarm * .12 * exp(-length(tp) / 4.) * uLamp;
  vec2 vg = gl_FragCoord.xy / uRes - .5; col *= 1. - dot(vg, vg) * .55;
  col = max(col, 0.);
  if (TECH == 1. && !solid) {                                                        // IVORY EDGE: engraving (line density = brightness)
    float L = dot(col, vec3(.3, .59, .11));
    if (L < .45) col = mod(p.y, 3.) < .4 + L * 5. ? mix(mix(cBase, cMuted, .35), cAcc * .9, smoothstep(.12, .42, L)) * (.55 + L) : cVoid + cBase * .5;
  }
  if (TECH == 3.) col *= .88 + .12 * mod(p.y, 2.);                                   // NEON GRID: scanlines
  if (uGrey > .5) col = vec3(dot(col, vec3(.3, .59, .11)));
  float lv = TECH == 2. ? 40. : 18.; col = floor(col * lv + (TECH == 2. ? .5 : bayer(ivec2(p)))) / lv;
  o = vec4(col, 1.);
}`;

function sh(type, src) { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; }
const prog = gl.createProgram(); gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(prog);
if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
gl.useProgram(prog);
const vb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
const al = gl.getAttribLocation(prog, "a"); gl.enableVertexAttribArray(al); gl.vertexAttribPointer(al, 2, gl.FLOAT, false, 0, 0);
const U = {}; for (const n of ["uTech", "uTechOld", "uWipe", "uStTone", "uStToneOld", "uWeather", "uTrain", "tStationOld", "uTip", "uRes", "uT", "uHor", "uSb", "uSwell", "uHigh", "uLamp", "uBeam", "uRain", "uCoverMix", "uGrey", "uRingT", "uRingA", "uNight", "uMoon",
  "uLampPos", "uRingPos", "uFloat", "uKeeper", "tStation", "tLights", "tHist", "tCover", "tKeeper", "cVoid", "cBase", "cMuted", "cAcc", "cHi", "cStrong", "cText", "cWarm"]) U[n] = gl.getUniformLocation(prog, n);

function tex(unit, filter) { const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t);
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, filter], [gl.TEXTURE_MAG_FILTER, filter], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  return t; }
const T = { stationOld: tex(5, gl.NEAREST), station: tex(0, gl.NEAREST), lights: tex(1, gl.NEAREST), hist: tex(2, gl.LINEAR), cover: tex(3, gl.LINEAR), keeper: tex(4, gl.NEAREST) };
gl.uniform1i(U.tStation, 0); gl.uniform1i(U.tLights, 1); gl.uniform1i(U.tHist, 2); gl.uniform1i(U.tCover, 3); gl.uniform1i(U.tKeeper, 4); gl.uniform1i(U.tStationOld, 5);
function upload(unit, t, src) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); }
const HIST_W = 64, HIST_H = 128, hist = new Uint8Array(HIST_W * HIST_H);
function pushHist() { hist.copyWithin(HIST_W, 0, HIST_W * (HIST_H - 1)); for (let i = 0; i < HIST_W; i++) hist[i] = Math.min(255, F.spec[i] * 255 * (.6 + F.reaction * .8));
  gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, T.hist); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, HIST_W, HIST_H, 0, gl.RED, gl.UNSIGNED_BYTE, hist); }
{ const c = document.createElement("canvas"); c.width = c.height = 4; const x = c.getContext("2d"); x.fillStyle = "#777"; x.fillRect(0, 0, 4, 4); upload(3, T.cover, c); }

/* ---------------- themes: one descriptor each (station, drawing technique, weather, sky) ---------------- */
const STYLE = {
  vesper: { station: "blade", tech: 0, weather: 0, tone: 0,   lamp: [1, 1] },      // graphite blade tower, fine rain, ordered dither
  ivory:  { station: "pavilion", tech: 1, weather: 1, tone: .15, lamp: [1, .8] },   // domed pavilion, engraving, drifting gold leaf
  lunar:  { station: "lab", tech: 2, weather: 2, tone: .85, lamp: [1, .6] },        // white rounded lab, contour lines, fog
  neon:   { station: "stack", tech: 3, weather: 3, tone: .1, lamp: [1, 1.2] },     // stacked chamfered tower, sliced reflections, the train
  deep:   { station: "spine", tech: 4, weather: 4, tone: .3, lamp: [1, .9] },      // a starship spine over a cloud ocean, ringed planet
};
const styleOf = id => STYLE[id] || STYLE.vesper;

/* ---------------- the station (one atlas per theme and size) ----------------
   encoded: R = shade (0 body .. 1 rim light), G = window (B = window id; B > 247 = a sign), A = solid */
const GEO = {};
function buildStation(kind) {
  const c = document.createElement("canvas"); c.width = W; c.height = H; const x = c.getContext("2d");
  const s = H / 540, cx = Math.round(W * .73), sb = Math.round(H * .62);
  const px = (X, Y, w, h, r = 0, g = 0, b = 0) => { x.fillStyle = `rgb(${r},${g},${b})`; x.fillRect(Math.round(X), Math.round(Y), Math.max(1, Math.round(w)), Math.max(1, Math.round(h))); };
  const poly = (pts, r = 0) => { x.fillStyle = `rgb(${r},0,0)`; x.beginPath(); pts.forEach(([a, b], i) => i ? x.lineTo(Math.round(a), Math.round(b)) : x.moveTo(Math.round(a), Math.round(b))); x.closePath(); x.fill(); };
  const disc = (X, Y, r, R = 0, G = 0, B = 0, a0 = 0, a1 = 6.2832) => { x.fillStyle = `rgb(${R},${G},${B})`; x.beginPath(); x.moveTo(X, Y); x.arc(X, Y, r, a0, a1); x.closePath(); x.fill(); };
  const win = (X, Y, w, h, k) => px(X, Y, w, h, 0, 255, (k * 37 + 128) & 239);
  const line = (x0, y0, x1, y1, sag, r = 70) => { x.fillStyle = `rgb(${r},0,0)`; for (let t = 0; t <= 1; t += .004) x.fillRect(Math.round(x0 + (x1 - x0) * t), Math.round(y0 + (y1 - y0) * t + Math.sin(t * Math.PI) * sag), 1, 1); };
  x.imageSmoothingEnabled = false;
  const dk = sb - 26 * s, deckTop = dk - 3 * s;
  if (kind !== "spine") for (let i = 0; i < 26; i++) { const rx = cx - 70 * s + (i * 5.6) * s + Math.sin(i * 7.3) * 3 * s, rh = (5 + 7 * Math.abs(Math.sin(i * 2.1))) * s; disc(rx + 3 * s, sb - rh / 2, rh * .75, i % 4 === 0 ? 70 : 30); }
  for (let i = -5; i <= 5; i++) px(cx + i * 10 * s, dk, 2 * s, sb - dk, 40);                            // deck on stilts
  px(cx - 58 * s, dk - 3 * s, 116 * s, 4 * s, 90); px(cx - 58 * s, dk - 10 * s, 116 * s, 1, 60);
  for (let i = -5; i <= 5; i++) px(cx + i * 11 * s, dk - 10 * s, 1, 8 * s, 60);
  const pierY = sb - 9 * s, pierL = cx - 190 * s; GEO.pierY = pierY; GEO.pierEnd = pierL + 4 * s;        // the pier, where the keeper fishes
  px(pierL, pierY, cx - 58 * s - pierL, 3 * s, 80); for (let X = pierL; X < cx - 60 * s; X += 16 * s) px(X, pierY, 2 * s, sb - pierY + 2 * s, 35);
  px(pierL, pierY - 6 * s, 1, 6 * s, 60);
  const hx = cx - 50 * s, hw = 30 * s, hh = 20 * s;                                                      // keeper's hut
  px(hx, deckTop - hh, hw, hh, 25); poly([[hx - 3 * s, deckTop - hh], [hx + hw / 2, deckTop - hh - 10 * s], [hx + hw + 3 * s, deckTop - hh]], 110);
  win(hx + 5 * s, deckTop - hh + 6 * s, 7 * s, 6 * s, 3); px(hx + 18 * s, deckTop - hh + 7 * s, 6 * s, hh - 7 * s, 10);
  GEO.hutDoor = hx + 21 * s; GEO.deckY = deckTop; GEO.towerDoor = cx; GEO.sb = sb; GEO.cx = cx; GEO.s = s;
  let lampY, tipY;
  if (kind === "pavilion") {                         // IVORY EDGE: a domed pavilion with filigree balconies
    const d1 = deckTop - 46 * s, w1 = 38 * s; px(cx - w1, d1, w1 * 2, deckTop - d1, 20);
    px(cx - w1, d1, 3 * s, deckTop - d1, 190);
    for (let k = -2; k <= 2; k++) { const X = cx + k * 14 * s - 4 * s; win(X, d1 + 12 * s, 8 * s, 22 * s, k + 5); disc(X + 4 * s, d1 + 12 * s, 4 * s, 0, 255, (k * 37 + 128) & 239, Math.PI, 2 * Math.PI); px(X - 2 * s, d1 + 8 * s, 1, deckTop - d1 - 8 * s, 110); }
    px(cx - w1 - 6 * s, d1 - 3 * s, (w1 + 6 * s) * 2, 3 * s, 140);
    for (let i = -w1 - 6 * s; i < w1 + 6 * s; i += 3 * s) { px(cx + i, d1 - 10 * s, 1, 7 * s, 100); disc(cx + i + 1.5 * s, d1 - 10 * s, 1.5 * s, 100, 0, 0, Math.PI, 2 * Math.PI); }
    const d2 = d1 - 40 * s, w2 = 25 * s; px(cx - w2, d2, w2 * 2, d1 - 3 * s - d2, 20); px(cx - w2, d2, 2 * s, d1 - d2, 180);
    for (const k of [-1, 0, 1]) disc(cx + k * 15 * s, d2 + 18 * s, 4 * s, 0, 255, (k * 41 + 90) & 239);
    disc(cx, d2, 27 * s, 25, 0, 0, Math.PI, 2 * Math.PI); disc(cx, d2, 27 * s, 170, 0, 0, Math.PI, Math.PI * 1.22);
    for (let a = Math.PI * 1.05; a < Math.PI * 1.95; a += .26) line(cx + Math.cos(a) * 27 * s, d2 + Math.sin(a) * 27 * s, cx, d2 - 27 * s, 0, 80);
    const cu = d2 - 27 * s; px(cx - 6 * s, cu - 14 * s, 12 * s, 14 * s, 0, 255, 255); px(cx - 8 * s, cu - 16 * s, 16 * s, 2 * s, 140);
    disc(cx, cu - 16 * s, 8 * s, 30, 0, 0, Math.PI, 2 * Math.PI); px(cx, cu - 40 * s, 1, 16 * s, 150);
    lampY = cu - 7 * s; tipY = cu - 40 * s;
  } else if (kind === "lab") {                      // LUNAR LAB: a white rounded tower with rings and a dish
    const top = H * .25, bw = 22 * s; x.fillStyle = "rgb(150,0,0)"; x.beginPath(); x.roundRect(cx - bw, top, bw * 2, deckTop - top, [bw, bw, 3 * s, 3 * s]); x.fill();
    x.fillStyle = "rgb(235,0,0)"; x.beginPath(); x.roundRect(cx - bw, top, 4 * s, deckTop - top, [bw, 0, 0, 3 * s]); x.fill();
    for (let Y = top + 40 * s; Y < deckTop - 20 * s; Y += 34 * s) { px(cx - bw, Y, bw * 2, 2 * s, 230); for (const dx of [-9, 9]) disc(cx + dx * s, Y + 16 * s, 3.5 * s, 0, 255, (Y * 7 + dx * 5) & 239); }
    x.fillStyle = "rgb(210,0,0)"; x.beginPath(); x.ellipse(cx, top + 70 * s, 46 * s, 5 * s, 0, 0, 6.2832); x.fill();
    px(cx - 44 * s, top + 70 * s, 88 * s, 1, 120);
    line(cx + bw, top + 34 * s, cx + 46 * s, top + 18 * s, 0, 160); disc(cx + 52 * s, top + 14 * s, 11 * s, 200, 0, 0, Math.PI * .65, Math.PI * 1.65);
    disc(cx, top - 6 * s, 11 * s, 0, 255, 255); px(cx, top - 36 * s, 1, 20 * s, 200);
    lampY = top - 6 * s; tipY = top - 36 * s;
  } else if (kind === "stack") {                    // NEON GRID: stacked chamfered blocks on stilts, cables and signs
    let Y = deckTop, k = 0;
    for (const [w, h, off] of [[62, 34, -4], [50, 40, 8], [56, 30, -6], [36, 34, 4], [24, 22, 0]]) {
      const X0 = cx + off * s - w * s / 2, Y0 = Y - h * s, ch = 6 * s;
      poly([[X0, Y], [X0, Y0 + ch], [X0 + ch, Y0], [X0 + w * s, Y0], [X0 + w * s, Y - ch], [X0 + w * s - ch, Y]], 20);
      poly([[X0, Y], [X0, Y0 + ch], [X0 + ch, Y0], [X0 + ch + 2 * s, Y0], [X0 + 2 * s, Y0 + ch], [X0 + 2 * s, Y]], 180);
      for (let wx = X0 + 8 * s; wx < X0 + w * s - 8 * s; wx += 9 * s) win(wx, Y0 + h * s * .35, 5 * s, 4 * s, k++);
      Y = Y0 - 2 * s;
    }
    const sx = cx + 30 * s, sy = deckTop - 120 * s;                         // a vertical sign of invented glyphs
    px(sx, sy, 12 * s, 60 * s, 15); for (let g = 0; g < 7; g++) { const gy = sy + 4 * s + g * 8 * s; px(sx + 3 * s, gy, 6 * s, 1.5 * s, 0, 255, 250); px(sx + 3 * s + (g % 3) * 2 * s, gy + 2 * s, 2 * s, 3 * s, 0, 255, 252); }
    px(cx - 40 * s, deckTop - 70 * s, 20 * s, 8 * s, 15); px(cx - 38 * s, deckTop - 68 * s, 16 * s, 4 * s, 0, 255, 254);
    line(cx - 10 * s, Y + 10 * s, cx - 52 * s, deckTop - 30 * s, 10 * s, 90); line(cx + 14 * s, Y + 20 * s, cx + 56 * s, deckTop - 4 * s, 12 * s, 90);
    px(cx, Y - 50 * s, 1, 50 * s, 140); px(cx - 4 * s, Y - 12 * s, 9 * s, 6 * s, 0, 255, 255);
    lampY = Y - 9 * s; tipY = Y - 50 * s;
  } else if (kind === "spine") {                    // DEEP SPACE: the docked spine of a starship, a bridge tower on top
    const hy0 = deckTop - 30 * s, L0 = cx - 150 * s, L1 = cx + 120 * s;
    poly([[L0, hy0 + 8 * s], [L0 + 18 * s, hy0], [L1, hy0], [L1 + 26 * s, hy0 + 12 * s], [L1, hy0 + 24 * s], [L0 + 18 * s, hy0 + 24 * s]], 25);
    px(L0 + 18 * s, hy0, L1 - L0 - 18 * s, 2 * s, 190);
    for (let X = L0 + 24 * s; X < L1; X += 12 * s) { px(X, hy0 + 2 * s, 1, 22 * s, 70); if ((X / s | 0) % 3 === 0) win(X + 4 * s, hy0 + 9 * s, 4 * s, 3 * s, X | 0); }
    for (let X = L0 + 30 * s; X < L1 - 10 * s; X += 22 * s) px(X, hy0 + 24 * s, 2 * s, deckTop - hy0 - 24 * s + 12 * s, 40);
    let Y = hy0; for (const [w, h] of [[56, 26], [40, 24], [26, 30]]) { const Y0 = Y - h * s; poly([[cx - w * s / 2 - 4 * s, Y], [cx - w * s / 2, Y0], [cx + w * s / 2, Y0], [cx + w * s / 2 + 6 * s, Y]], 22);
      px(cx - w * s / 2, Y0, 2 * s, h * s, 175); for (let wx = cx - w * s / 2 + 6 * s; wx < cx + w * s / 2 - 4 * s; wx += 7 * s) win(wx, Y0 + h * s * .4, 4 * s, 3 * s, wx | 0); Y = Y0; }
    px(cx - 1 * s, Y - 40 * s, 2 * s, 40 * s, 120); line(cx, Y - 30 * s, cx + 30 * s, Y - 6 * s, 0, 90); line(cx, Y - 26 * s, cx - 26 * s, Y - 4 * s, 0, 90);
    px(cx - 4 * s, Y - 46 * s, 8 * s, 6 * s, 0, 255, 255);
    lampY = Y - 43 * s; tipY = Y - 52 * s;
  } else {                                          // VESPER: the blade tower, echoing the rail's pointed tip
    const tb = deckTop, tt = H * .21, bw = 25 * s, tw = 16 * s;
    poly([[cx - bw, tb], [cx - tw, tt], [cx + tw, tt], [cx + bw, tb]], 0);
    poly([[cx - bw, tb], [cx - tw, tt], [cx - tw + 2 * s, tt], [cx - bw + 3 * s, tb]], 200);
    for (let Y = tt + 40 * s; Y < tb - 20 * s; Y += 44 * s) px(cx - bw + 3 * s, Y, (bw - 3 * s) * 2 - (Y - tt) / (tb - tt) * 0, 1, 60);
    for (let k = 0, Y = tt + 30 * s; Y < tb - 14 * s; Y += 15 * s, k++) for (const dx of [-8, 4]) win(cx + dx * s, Y, 3 * s, 5 * s, k * 3 + dx);
    px(cx - 3 * s, tb - 13 * s, 6 * s, 13 * s, 8);
    const lr = tt - 2 * s; px(cx - 21 * s, lr, 42 * s, 3 * s, 120); for (let i = -20; i <= 20; i += 5) px(cx + i * s, lr - 7 * s, 1, 7 * s, 90); px(cx - 21 * s, lr - 8 * s, 42 * s, 1, 120);
    const gb = lr - 2 * s, gt = gb - 20 * s; px(cx - 12 * s, gt, 24 * s, gb - gt, 0, 255, 255);
    for (const dx of [-12, -4, 4, 11]) px(cx + dx * s, gt, 1 * s, gb - gt, 50);
    poly([[cx - 15 * s, gt], [cx, gt - 34 * s], [cx + 15 * s, gt]], 30); poly([[cx - 15 * s, gt], [cx, gt - 34 * s], [cx - 13 * s, gt]], 190);
    px(cx, gt - 46 * s, 1, 12 * s, 140);
    line(cx - bw + 2 * s, tt + 60 * s, hx + hw / 2, deckTop - hh - 10 * s, 14 * s);
    lampY = (gt + gb) / 2; tipY = gt - 46 * s;
  }
  GEO.lamp = [cx, H - lampY]; GEO.tip = [cx, H - tipY];
  return c;
}
let curStyle = Q.get("theme") || "vesper", oldTech = 0, oldTone = 0, wipeAt = -1e9, lastCanvas = null;
function setStyle(id, animate) {                    // a theme switch: the lamp's beam sweeps the screen and everything it touches is rebuilt
  const st = styleOf(id), prev = styleOf(curStyle), c = buildStation(st.station);
  if (animate && lastCanvas) { upload(5, T.stationOld, lastCanvas); oldTech = prev.tech; oldTone = prev.tone; wipeAt = performance.now(); }
  else { upload(5, T.stationOld, c); oldTech = st.tech; oldTone = st.tone; wipeAt = -1e9; }
  upload(0, T.station, c); lastCanvas = c; curStyle = id; K.y = 0;
}

/* ---------------- the keeper: a 14-px figure with a lantern ---------------- */
const KW = 40, KH = 30, kc = document.createElement("canvas"); kc.width = KW; kc.height = KH; const kx = kc.getContext("2d");
const SPR = {
  stand: ["..###..", ".#####.", "..+++..", "..###..", ".#####.", "#######", "#.###.#", "#.###.L", "..###..", "..#.#..", "..#.#..", "..#.#..", ".##.##."],
  walk1: ["..###..", ".#####.", "..+++..", "..###..", ".#####.", "#######", "#.###.#", "..###.L", "..###..", ".#..#..", ".#...#.", "#....#.", "#.....#"],
  walk2: ["..###..", ".#####.", "..+++..", "..###..", ".#####.", "#######", "#.###.#", "..###.L", "..###..", "..##...", "..#.#..", "..#.#..", ".##.#.."],
  sit:   ["..###..", ".#####.", "..+++..", "..###..", ".#####.", "#######", "######.", "..####L", ".#####.", ".#...#.", ".#...#."],
};
const K = { x: 0, y: 0, tx: 0, state: "stand", t: 0, face: 1, fishing: 0, bob: 0 };
function drawKeeper(now) {
  kx.clearRect(0, 0, KW, KH);
  const fr = K.state === "walk" ? (Math.floor(now / 180) % 2 ? SPR.walk1 : SPR.walk2) : K.state === "fish" ? SPR.sit : SPR.stand;
  const ox = 16, oy = KH - fr.length - 2 - (K.state === "stand" && Math.floor(now / 1400) % 5 === 0 ? 1 : 0);
  fr.forEach((row, r) => [...row].forEach((ch, c) => {
    if (ch === ".") return; const X = K.face > 0 ? ox + c : ox + 6 - c;
    kx.fillStyle = ch === "L" ? "rgb(0,255,0)" : ch === "+" ? "rgb(255,0,0)" : (K.face > 0 ? c <= 2 : c >= 4) ? "rgb(150,0,0)" : "rgb(40,0,0)"; kx.fillRect(X, oy + r, 1, 1);
  }));
  if (K.state === "fish") {                                       // rod, line and a bobbing float
    const hx = K.face > 0 ? ox + 7 : ox - 1, hy = oy + 6; kx.fillStyle = "rgb(110,0,0)";
    for (let i = 0; i < 12; i++) kx.fillRect(hx + K.face * i, hy - Math.round(i * .7), 1, 1);
    const ex = hx + K.face * 12, ey = hy - 8, by = KH - 1 - Math.round(1 + Math.sin(now / 700) * .8 + (K.bite > now ? 1 : 0));
    for (let Y = ey; Y < by; Y++) if (Y % 2 === 0) kx.fillRect(ex, Y, 1, 1);
    kx.fillStyle = "rgb(0,255,0)"; kx.fillRect(ex, by, 1, 1);
  }
  gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, T.keeper); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, kc); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
}
let pausedSince = performance.now(), nextWander = 0;
function keeperBrain(now, dt) {
  const s = GEO.s || 1, onPier = K.y === GEO.pierY;
  if (!F.playing && now - pausedSince > 6000) {                    // the music stopped: go fishing at the end of the pier
    if (!onPier) { K.y = GEO.pierY; K.x = GEO.cx - 60 * s; }
    K.tx = GEO.pierEnd + 6; if (Math.abs(K.x - K.tx) < 1) { K.state = "fish"; K.face = -1; if (Math.random() < dt / 9000) K.bite = now + 900; return; }
  } else {
    if (onPier && K.x > GEO.cx - 62 * s) { K.y = GEO.deckY; K.x = GEO.cx - 56 * s; }
    if (onPier) K.tx = GEO.cx - 58 * s;
    else if (now > nextWander) { K.tx = [GEO.hutDoor, GEO.towerDoor - 10 * s, GEO.cx + 40 * s, GEO.cx - 30 * s][Math.floor(Math.random() * 4)]; nextWander = now + 7000 + Math.random() * 9000 / F.life; }
    if (!K.y) { K.y = GEO.deckY; K.x = GEO.hutDoor; }
  }
  const d = K.tx - K.x; if (Math.abs(d) < 1) { K.state = "stand"; return; }
  K.state = "walk"; K.face = Math.sign(d); K.x += Math.sign(d) * Math.min(Math.abs(d), dt * .012 * s);
}

/* ---------------- the far shore: one light per song ---------------- */
let shore = null;
function hash(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0) / 4294967296; }
function buildShore(lights) {
  const ridge = new Float32Array(W), n = (x) => { let s = 0, a = .62, f = 1 / 260; for (let i = 0; i < 5; i++) { s += a * (Math.sin(x * f * 6.283 + i * 1.7) * .5 + .5) * (Math.sin(x * f * 2.3 + i * 2.9) * .5 + .5); f *= 2.2; a *= .45; } return s; };
  let tot = 0; const cdf = new Float32Array(W);
  for (let x = 0; x < W; x++) { const r = Math.max(0, n(x) * 1.25 - .05); ridge[x] = Math.min(1, r) * (x > W * .97 ? 0 : 1); tot += ridge[x] ** 2 + .002; cdf[x] = tot; }
  const col = new Array(W).fill(null);
  lights.forEach((L, i) => {
    const u = hash(L.id || String(i)) * tot; let x = cdf.findIndex(v => v >= u); if (x < 0) x = W - 1;
    for (let k = 0; k < W && col[x]; k++) x = (x + (k % 2 ? k : -k) + W) % W;
    col[x] = { ...L, y: hash((L.id || i) + "y") * ridge[x] * .9, ph: hash((L.id || i) + "p") * 6.283, per: 6 + 4 * hash((L.id || i) + "q"), br: hash((L.id || i) + "b") < .1 };
  });
  shore = { ridge, col, buf: new Uint8Array(W * 4) };
}
function updateShore(now) {
  if (!shore) return; const b = shore.buf, t = now / 1000;
  for (let x = 0; x < W; x++) {
    const L = shore.col[x]; b[x * 4] = shore.ridge[x] * 255;
    if (!L) { b[x * 4 + 1] = 0; continue; }
    let g = L.br ? .55 : .2;
    if (L.unf) g = .08 + .22 * Math.max(0, Math.sin(t * 6.283 / L.per + L.ph)) ** 3;      // unfinished songs gutter, slowly and out of phase
    if (L.fav) g = Math.max(g, .5);
    if (styleOf(curStyle).tech === 4 && !L.playing) g *= Math.floor(t * 1.3 + L.ph) % 3 === 0 ? 1.4 : .35;   // navigation beacons
    if (L.playing) g = 1;
    b[x * 4 + 1] = g * 255; b[x * 4 + 2] = L.y * 255; b[x * 4 + 3] = L.fav ? 255 : 40;
  }
  gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, T.lights); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, W, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, b);
}

/* ---------------- palette ---------------- */
function setPalette(p) {
  p = { ...DEFAULT_PAL, ...(p || {}) }; if (!p.warm || p.warm.join() === "255,255,255") p.warm = [255, 210, 150];
  const v = (n, k) => gl.uniform3f(U[n], p[k][0] / 255, p[k][1] / 255, p[k][2] / 255);
  v("cVoid", "void"); v("cBase", "base"); v("cMuted", "muted"); v("cAcc", "acc"); v("cHi", "acchi"); v("cStrong", "strong"); v("cText", "text"); v("cWarm", "warm");
  document.body.style.setProperty("--acc", `rgb(${p.acc})`); document.body.style.setProperty("--text", `rgb(${p.text})`);
}

/* ---------------- size ---------------- */
function resize() {
  const dw = innerWidth * devicePixelRatio, dh = innerHeight * devicePixelRatio;
  SC = Math.max(1, Math.round(Math.min(dw / 960, dh / 540))) + (budget >= 1 ? 1 : 0); W = Math.ceil(dw / SC); H = Math.ceil(dh / SC);
  cv.width = W; cv.height = H; cv.style.width = W * SC / devicePixelRatio + "px"; cv.style.height = H * SC / devicePixelRatio + "px";
  gl.viewport(0, 0, W, H); setStyle(curStyle, false); buildShore(F.lights.length ? F.lights : demoLights()); K.y = 0;
}

/* ---------------- demo feed (no deck) ---------------- */
function demoLights() { return Array.from({ length: 400 }, (_, i) => ({ id: "s" + i, fav: hash("f" + i) < .06, unf: hash("u" + i) < .08, playing: i === 7 })); }
let demoT0 = performance.now();
function demoFeed(now) {
  const t = (now - demoT0) / 1000, beat = (t * 2) % 1, kick = Math.exp(-beat * 7);
  for (let i = 0; i < 64; i++) F.spec[i] = Math.max(0, Math.min(1, (i < 6 ? kick * .9 : 0) + .35 * Math.exp(-i / 18) + .25 * Math.sin(t * 1.3 + i * .4) ** 2 * Math.exp(-i / 30) + .08 * Math.random()));
  F.bass = kick * .8; F.energy = .45 + .2 * Math.sin(t * .2); F.high = .3 + .3 * Math.sin(t * .7) ** 2; F.onset = beat < .02 ? 1 : 0;
  F.playing = !Q.has("paused"); F.progress = (t / 200) % 1; F.dur = 200;
  if (!F.title) { F.title = "Demo song"; F.artist = "Coldwave"; }
}

/* ---------------- loop ---------------- */
let train = -1000, last = performance.now(), swell = 0, high = 0, lamp = 1, lampOff = 0, beamA = 0, ringT = 9, ringA = 0, coverMix = 0, coverUntil = 0, lastId = "", frame = 0, histAcc = 0, lastDraw = 0;
const t0 = performance.now();
function loop(now) {
  requestAnimationFrame(loop);
  if (document.hidden) return;
  const idleFor = F.playing ? 0 : now - pausedSince, minGap = F.playing ? (budget >= 2 ? 33 : 0) : idleFor > 300000 ? 2000 : 66;   // paused: 15 fps; after 5 min: a still picture
  if (now - lastDraw < minGap - 1) return;
  // GPU budget: if frames keep taking over 20 ms while playing, use coarser pixels first, then cap at 30 fps
  if (F.playing && budget < 2 && lastDraw) { budAcc += Math.min(100, now - lastDraw); if (++budN >= 120) { if (budAcc / budN > 20) { budget++; if (budget === 1) resize(); } budAcc = budN = 0; } }
  const dt = Math.min(100, now - last); last = now; lastDraw = now;
  if (Q.has("demo") || !window.TH_FED) demoFeed(now);
  if (F.playing) pausedSince = now;
  if (F.id !== lastId) { lastId = F.id; lampOff = now; coverUntil = now + 8000; if (F.cover) loadCover(F.cover); }
  const k = 1 - Math.exp(-dt / 60);                                    // instant response (~50 ms) for swell, lamp and glints
  swell += ((F.playing ? F.bass * F.reaction * 1.3 : 0) - swell) * k; high += ((F.playing ? F.high : 0) - high) * k;
  if (F.onset && F.playing) { ringT = 0; ringA = .6 + F.reaction * .4; }
  ringT += dt / 1000; ringA *= Math.exp(-dt / 1400);
  const sinceChange = now - lampOff;                                   // song change: the lamp goes dark, then sweeps once
  lamp = sinceChange < 900 ? 0 : Math.min(1, (sinceChange - 900) / 600) * (.75 + (F.playing ? .25 * swell + .3 * ringA : 0));
  if (!F.playing && idleFor > 300000) lamp = (Math.floor(now / 2000) % 15 === 0) ? .8 : .15;
  beamA += dt / 1000 * (sinceChange < 4000 || now - wipeAt < 1600 ? 2.4 : .35 + .25 * (F.energy || 0));
  const cm = now < coverUntil ? 1 : F.coverPresence; coverMix += (cm - coverMix) * (1 - Math.exp(-dt / 900));
  histAcc += dt; if (histAcc > 100) { histAcc = 0; pushHist(); }
  keeperBrain(now, dt); drawKeeper(now); updateShore(now);
  const s = GEO.s, prog = F.progress || 0;
  gl.uniform2f(U.uRes, W, H); gl.uniform1f(U.uT, (now - t0) / 1000); gl.uniform1f(U.uHor, .55); gl.uniform1f(U.uSb, 1 - GEO.sb / H);
  gl.uniform1f(U.uSwell, swell); gl.uniform1f(U.uHigh, high); gl.uniform1f(U.uLamp, lamp); gl.uniform1f(U.uBeam, beamA);
  gl.uniform1f(U.uRain, .5 + .5 * (F.energy || 0)); gl.uniform1f(U.uCoverMix, coverMix); gl.uniform1f(U.uGrey, F.grey ? 1 : 0);
  gl.uniform1f(U.uRingT, ringT); gl.uniform1f(U.uRingA, ringA); gl.uniform1f(U.uNight, nightPhase());
  gl.uniform3f(U.uMoon, .08 + .52 * prog, .74 + .12 * Math.sin(Math.PI * prog), .075);
  gl.uniform2f(U.uFloat, Math.PI / 2 - prog * Math.PI * 2, 0);
  gl.uniform2f(U.uLampPos, GEO.lamp[0], GEO.lamp[1]); gl.uniform1f(U.uTip, GEO.tip[1] + 2); gl.uniform2f(U.uRingPos, GEO.cx, H - GEO.sb);
  gl.uniform4f(U.uKeeper, Math.round(K.x - 16 - 3), Math.round(H - K.y), KW, KH);
  const sty = styleOf(curStyle), wp = (now - wipeAt) / 1500;
  gl.uniform1f(U.uTech, sty.tech); gl.uniform1f(U.uTechOld, oldTech); gl.uniform1f(U.uStTone, sty.tone); gl.uniform1f(U.uStToneOld, oldTone);
  gl.uniform1f(U.uWipe, wp >= 1 ? 1e6 : wp < 0 ? -1 : wp * wp * (3 - 2 * wp) * (W + 40) - 20); gl.uniform1f(U.uWeather, sty.weather);
  if (sty.tech === 3 && F.playing && F.energy > .42 && train < -900 && Math.random() < dt / 4000) train = -180;
  if (train > -900) { train += dt * .09; if (train > W + 20) train = -1000; }
  gl.uniform1f(U.uTrain, train);
  gl.drawArrays(gl.TRIANGLES, 0, 3); frame++;
  document.getElementById("bi").style.width = (prog * 100).toFixed(2) + "%";
}
function nightPhase() {                            // which windows are lit: by the real clock, always deep night, or by how loud the song is
  if (F.tod === "night") return .62;
  if (F.tod === "song") return F.playing ? (F.energy > .45 ? .1 : F.energy > .25 ? .35 : .62) : .62;
  const h = new Date().getHours(); return h >= 1 && h < 6 ? .62 : h >= 18 || h < 1 ? .1 : .35; }   // fewer windows lit late at night
function loadCover(url) { const im = new Image(); im.onload = () => upload(3, T.cover, im); im.src = url; }

/* ---------------- deck connection ---------------- */
window.TH = {
  feed(p) { window.TH_FED = 1; const { spec, lights, pal, theme, ...rest } = p; if (theme && STYLE[theme] && theme !== curStyle && !F.lockLook) setStyle(theme, true); Object.assign(F, rest); if (spec) F.spec.set(spec); if (lights) { F.lights = lights; buildShore(lights); } if (pal) setPalette(pal);
    if (p.title !== undefined) { document.getElementById("tt").textContent = p.title; document.getElementById("ta").textContent = p.artist || ""; } },
  state: () => ({ W, H, SC, budget, frame, style: curStyle, K: { ...K } }),
  setStyle: (id) => setStyle(id, true),
};
let hideT; addEventListener("mousemove", () => { document.body.classList.add("awake"); document.body.classList.remove("nocursor"); clearTimeout(hideT);
  hideT = setTimeout(() => { document.body.classList.remove("awake"); document.body.classList.add("nocursor"); }, 3000); });
document.getElementById("tt").textContent = F.title;
addEventListener("resize", resize);
if (window.cw && window.cw.th) window.cw.th.onFeed(p => window.TH.feed(p));
addEventListener("keydown", e => { if (e.key === "Escape" && window.cw && window.cw.th) window.cw.th.close(); });
setPalette(null); resize(); requestAnimationFrame(loop);
})();
