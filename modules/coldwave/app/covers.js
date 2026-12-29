/* Coldwave Cover Studio (owner 2026-12-29): songs often come from YouTube as MP4 videos.
   - readMp4Cover(buffer): the thumbnail many downloaders embed in the MP4 ('covr' atom), without ffmpeg
   - bestFrame(src): an automatic cover from the video itself (sharpest, best-lit of several sampled frames)
   - CoverStudio.open(i): Built-in · From the video (suggested frames + scrubber) · Picture · Design (title card in the theme's colours)
   Needs only Chromium (Electron ships the MP4/H.264/AAC decoders). */
(() => {
"use strict";
const $ = id => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };

/* ---------- 1. embedded thumbnail in an MP4 / M4A ---------- */
function readMp4Cover(buf) {
  const v = new DataView(buf), u8 = new Uint8Array(buf);
  const type = o => String.fromCharCode(u8[o + 4], u8[o + 5], u8[o + 6], u8[o + 7]);
  function walk(start, end, path) {
    let o = start;
    while (o + 8 <= end) {
      let size = v.getUint32(o); let hdr = 8;
      if (size === 1) { size = Number(v.getBigUint64(o + 8)); hdr = 16; } else if (size === 0) size = end - o;
      if (size < 8 || o + size > end) break;
      const t = type(o), want = path[0];
      if (t === want) {
        if (path.length === 1) return [o + hdr, o + size];
        const inner = t === "meta" ? o + hdr + 4 : o + hdr;           // meta is a "full box": 4 more bytes
        const r = walk(inner, o + size, path.slice(1)); if (r) return r;
      }
      o += size;
    }
    return null;
  }
  for (const p of [["moov", "udta", "meta", "ilst", "covr", "data"], ["moov", "meta", "ilst", "covr", "data"]]) {
    const r = walk(0, buf.byteLength, p);
    if (r) {
      const kind = v.getUint32(r[0]);                              // 13 = JPEG, 14 = PNG
      const img = u8.slice(r[0] + 8, r[1]); if (img.length < 100) continue;
      return new Blob([img], { type: kind === 14 ? "image/png" : "image/jpeg" });
    }
  }
  return null;
}

/* ---------- 2. frames from the video ---------- */
function loadVideo(src) {
  return new Promise((res, rej) => {
    const vd = document.createElement("video"); vd.muted = true; vd.preload = "auto"; vd.crossOrigin = "anonymous"; vd.src = src;
    vd.onloadedmetadata = () => res(vd); vd.onerror = () => rej(new Error("this video can't be read"));
  });
}
const seek = (vd, t) => new Promise(r => { const f = () => { vd.removeEventListener("seeked", f); r(); }; vd.addEventListener("seeked", f); vd.currentTime = t; });
function grab(vd, size = 1024) {                                   // centre square crop, like an album cover
  const s = Math.min(vd.videoWidth, vd.videoHeight), c = document.createElement("canvas"); c.width = c.height = size;
  c.getContext("2d").drawImage(vd, (vd.videoWidth - s) / 2, (vd.videoHeight - s) / 2, s, s, 0, 0, size, size); return c;
}
function frameScore(c) {                                           // sharp + not too dark/bright + colourful = a good cover
  const t = document.createElement("canvas"); t.width = t.height = 64; const x = t.getContext("2d"); x.drawImage(c, 0, 0, 64, 64);
  const d = x.getImageData(0, 0, 64, 64).data; let lum = 0, edge = 0, sat = 0; const L = new Float32Array(4096);
  for (let i = 0; i < 4096; i++) { const r = d[i * 4], g = d[i * 4 + 1], b = d[i * 4 + 2]; L[i] = .3 * r + .59 * g + .11 * b; lum += L[i]; sat += Math.max(r, g, b) - Math.min(r, g, b); }
  for (let y = 1; y < 63; y++) for (let xx = 1; xx < 63; xx++) { const i = y * 64 + xx; edge += Math.abs(4 * L[i] - L[i - 1] - L[i + 1] - L[i - 64] - L[i + 64]); }
  lum /= 4096; sat /= 4096; edge /= 3844;
  return edge * 1.0 + sat * .35 - Math.abs(lum - 115) * .25;
}
async function suggest(src, n = 8) {
  const vd = await loadVideo(src); const out = [], dur = vd.duration || 0;
  for (let k = 0; k < n; k++) {
    const t = dur * (0.06 + 0.88 * k / Math.max(1, n - 1)); await seek(vd, t); const c = grab(vd, 512);
    out.push({ t, c, s: frameScore(c) });
  }
  return { vd, frames: out.sort((a, b) => b.s - a.s) };
}
async function bestFrame(src) {
  const { vd, frames } = await suggest(src, 8); await seek(vd, frames[0].t); const c = grab(vd, 1024); vd.src = ""; return c;
}
const toBlob = c => new Promise(r => c.toBlob(r, "image/jpeg", .93));

/* ---------- 3. a designed cover (title card), in the theme's colours ---------- */
function themeColours() {
  const cs = getComputedStyle(document.body), g = (n, d) => (cs.getPropertyValue(n).trim() || d);
  return { acc: g("--v-acc", "rgb(220,138,221)"), hi: g("--v-hi", "rgb(234,185,235)"), strong: g("--v-strong", "rgb(28,113,216)"), base: g("--v-base", "rgb(13,13,13)"), text: g("--v-text", "rgb(255,255,255)") };
}
function designCover(c, { title, artist, layout, bg }) {
  const x = c.getContext("2d"), S = c.width, T = themeColours(); x.save(); x.clearRect(0, 0, S, S);
  x.fillStyle = T.base; x.fillRect(0, 0, S, S);
  if (bg) { x.globalAlpha = layout === "poster" ? .9 : .45; x.drawImage(bg, 0, 0, S, S); x.globalAlpha = 1; }
  const gr = x.createLinearGradient(0, S * .35, 0, S); gr.addColorStop(0, "rgba(0,0,0,0)"); gr.addColorStop(1, "rgba(0,0,0,.82)"); x.fillStyle = gr; x.fillRect(0, 0, S, S);
  const fit = (txt, max, px, font) => { let p = px; do { x.font = `${font} ${p}px Rajdhani, 'Share Tech Mono', sans-serif`; p -= 4; } while (x.measureText(txt).width > max && p > 24); return p; };
  x.strokeStyle = T.acc; x.lineWidth = S / 512;
  if (layout === "hud") {                                          // Vesper HUD: chamfered frame, corner brackets, mono caption
    const m = S * .06, ch = S * .05;
    x.beginPath(); x.moveTo(m + ch, m); x.lineTo(S - m, m); x.lineTo(S - m, S - m - ch); x.lineTo(S - m - ch, S - m); x.lineTo(m, S - m); x.lineTo(m, m + ch); x.closePath(); x.stroke();
    x.lineWidth = S / 170; const b = S * .07;
    for (const [px, py, dx, dy] of [[m, m, 1, 1], [S - m, m, -1, 1], [m, S - m, 1, -1], [S - m, S - m, -1, -1]]) { x.beginPath(); x.moveTo(px, py + dy * b); x.lineTo(px, py); x.lineTo(px + dx * b, py); x.stroke(); }
    x.fillStyle = T.text; fit(title.toUpperCase(), S * .76, S * .13, "700"); x.fillText(title.toUpperCase(), S * .12, S * .78);
    x.fillStyle = T.acc; x.font = `500 ${S * .045}px 'Share Tech Mono', monospace`; x.fillText((artist || "").toUpperCase() + "  //  COLDWAVE", S * .12, S * .86);
  } else if (layout === "big") {                                    // big stacked type
    const words = title.toUpperCase().split(/\s+/).slice(0, 4); x.fillStyle = T.text;
    words.forEach((w, k) => { fit(w, S * .84, S * .3, "800"); x.fillText(w, S * .08, S * (.3 + k * .22)); });
    x.fillStyle = T.acc; x.fillRect(S * .08, S * .9, S * .2, S * .012);
    x.font = `500 ${S * .04}px 'Share Tech Mono', monospace`; x.fillText((artist || "").toUpperCase(), S * .32, S * .915);
  } else {                                                          // poster: the picture, a thin rule, small caption
    x.fillStyle = T.text; fit(title, S * .84, S * .085, "600"); x.fillText(title, S * .08, S * .9);
    x.fillStyle = T.acc; x.fillRect(S * .08, S * .84, S * .84, S / 512);
    x.font = `500 ${S * .036}px 'Share Tech Mono', monospace`; x.fillText((artist || "").toUpperCase(), S * .08, S * .95);
  }
  x.restore(); return c;
}

/* ---------- 4. the studio window ---------- */
let box;
function ui() {
  if (box) return box;
  box = el("div", "ovl vstudio"); box.id = "vStudio";
  box.innerHTML = `<div class="vst vbr"><div class="vst-h"><b>COVER STUDIO</b><span id="vstSong"></span><button class="vchip" id="vstX">✕</button></div>
    <div class="vst-tabs"><button data-t="emb">Built-in</button><button data-t="vid">From the video</button><button data-t="pic">Picture</button><button data-t="des">Design</button></div>
    <div class="vst-body"><div class="vst-left" id="vstPane"></div><div class="vst-right"><canvas id="vstPrev" width="1024" height="1024"></canvas>
    <button class="vchip on" id="vstUse">Use this cover</button><small id="vstNote"></small></div></div></div>`;
  document.body.append(box);
  $("vstX").onclick = () => close();
  box.addEventListener("click", e => { if (e.target === box) close(); });
  box.querySelectorAll(".vst-tabs button").forEach(b => b.onclick = () => tab(b.dataset.t));
  return box;
}
let S = null;                                                       // current session
const prev = () => $("vstPrev"), note = t => { $("vstNote").textContent = t || ""; };
function show(canvasOrImg) { const x = prev().getContext("2d"); x.clearRect(0, 0, 1024, 1024); x.drawImage(canvasOrImg, 0, 0, 1024, 1024); S.ready = true; }
function close() { if (S && S.vd) S.vd.src = ""; S = null; if (box) box.classList.remove("show"); }

async function tab(t) {
  if (!S) return; S.tab = t; box.querySelectorAll(".vst-tabs button").forEach(b => b.classList.toggle("on", b.dataset.t === t));
  const pane = $("vstPane"); pane.replaceChildren(); note("");
  if (t === "emb") {
    if (S.emb) { const im = await createImageBitmap(S.emb); show(im); pane.append(el("p", "", "This video file has its own thumbnail inside (most YouTube downloaders put one there).")); }
    else pane.append(el("p", "", S.video ? "This file has no thumbnail inside. Try From the video or Design." : "Only video files can carry a built-in thumbnail."));
  } else if (t === "vid") {
    if (!S.video) { pane.append(el("p", "", "This song has no video. Use Picture or Design.")); return; }
    pane.append(el("p", "", "Suggested frames (sharpest first). Or drag the slider to any moment."));
    const grid = el("div", "vst-grid"); pane.append(grid); const sl = el("input"); sl.type = "range"; sl.min = 0; sl.max = 1000; sl.value = 200; pane.append(sl);
    try {
      const { vd, frames } = S.sug || (S.sug = await suggest(S.video, 8)); S.vd = vd;
      frames.forEach(f => { const c = f.c; c.className = "vst-fr"; c.onclick = async () => { await seek(vd, f.t); show(grab(vd)); }; grid.append(c); });
      sl.oninput = async () => { await seek(vd, vd.duration * sl.value / 1000); show(grab(vd)); };
      await seek(vd, frames[0].t); show(grab(vd));
    } catch (e) { note(e.message); }
  } else if (t === "pic") {
    const b = el("button", "vchip", "Choose a picture…"); pane.append(el("p", "", "Any JPG, PNG or WebP. It is cropped to a square from the middle."), b);
    b.onclick = async () => {
      const f = window.vesper && await window.vesper.pickImage(); if (!f) return;
      const im = await createImageBitmap(new Blob([f.data])); const s = Math.min(im.width, im.height), c = document.createElement("canvas"); c.width = c.height = 1024;
      c.getContext("2d").drawImage(im, (im.width - s) / 2, (im.height - s) / 2, s, s, 0, 0, 1024, 1024); show(c);
    };
  } else if (t === "des") {
    const ti = el("input"); ti.value = S.t.title; const ar = el("input"); ar.value = S.t.artist && S.t.artist !== "Unknown artist" ? S.t.artist : "";
    const lay = el("div", "vst-lay"); let L = "hud";
    for (const [k, n] of [["hud", "Vesper HUD"], ["big", "Big type"], ["poster", "Poster"]]) { const b = el("button", "vchip" + (k === L ? " on" : ""), n); b.onclick = () => { L = k; lay.querySelectorAll("button").forEach(x => x.classList.toggle("on", x === b)); draw(); }; lay.append(b); }
    const useBg = el("label", "", " use a video frame or the current cover behind it"); const cb = el("input"); cb.type = "checkbox"; cb.checked = !!(S.video || S.t.cover); useBg.prepend(cb);
    pane.append(el("p", "", "Title"), ti, el("p", "", "Artist"), ar, el("p", "", "Layout"), lay, useBg, el("p", "", "Colours follow the desktop theme."));
    let bgImg = null;
    const getBg = async () => {
      if (!cb.checked) return null; if (bgImg) return bgImg;
      try {
        if (S.video) { const { vd, frames } = S.sug || (S.sug = await suggest(S.video, 8)); S.vd = vd; await seek(vd, frames[0].t); bgImg = grab(vd); }
        else if (S.t.cover) { bgImg = await createImageBitmap(await (await fetch(S.t.cover)).blob()); }
      } catch {} return bgImg;
    };
    const draw = async () => { const c = document.createElement("canvas"); c.width = c.height = 1024; designCover(c, { title: ti.value || "Untitled", artist: ar.value, layout: L, bg: await getBg() }); show(c); };
    ti.oninput = ar.oninput = cb.onchange = draw; draw();
  }
}

async function open(i) {
  const t = (typeof library !== "undefined" ? library : [])[i]; if (!t) return;   // the player's global (let) library
  ui(); S = { i, t, ready: false, video: null, emb: null };
  $("vstSong").textContent = t.title;
  const vsrc = /\.(mp4|m4v|mov|webm)$/i.test(t.src) ? t.src : (t.canvas && /\.(mp4|webm|mov)$/i.test(t.canvas) ? t.canvas : null);
  S.video = vsrc;
  if (vsrc && /\.(mp4|m4v|mov)$/i.test(vsrc)) { try { S.emb = readMp4Cover(await (await fetch(vsrc)).arrayBuffer()); } catch {} }
  box.classList.add("show");
  $("vstUse").onclick = async () => {
    if (!S || !S.ready) return note("Pick or make a cover first");
    const blob = await toBlob(prev()); const f = new File([blob], "cover.jpg", { type: "image/jpeg" });
    const idx = S.i; close(); window.VCOVER_SET && window.VCOVER_SET(idx, f);
  };
  tab(S.emb ? "emb" : vsrc ? "vid" : "des");
}

window.VCOVERS = { readMp4Cover, bestFrame, suggest, designCover, open, toBlob };
})();
