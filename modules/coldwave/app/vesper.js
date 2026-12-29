/* Coldwave — Vesper deck (Linux build).
   The player as part of the desktop: a drawer that slides out of the Vesper rail.
   Adds: Library / Unfinished / Playlists / Queue / Check sections, a right-click song menu,
   cover fixing (drop an image on a song, or pick one), and three animated stage styles (pixel, 3D, ink).
   It reuses everything in player.html (playback, mixing, flags, edits, review) and only wraps a few functions. */
"use strict";
(() => {
const V = window.cw && window.cw.vesper;                      // desktop bridge (preload.js); absent in a plain browser
const DECK_MODE = /[?&]deck=1\b/.test(location.search) || pref.get("layout", "") === "deck";
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

/* ================= theme: follow the desktop ================= */
const ROOT = document.documentElement.style;
const rgb = a => `rgb(${a[0]},${a[1]},${a[2]})`;
let themeAcc = [169, 155, 255];
/* VISUALS (owner 2026-12-29): the look of the stages and Tidehouse can be set right here, without the system's theme settings */
const LOOKS = {"vesper":{"name":"VESPER","acc":[169,155,255],"strong":[124,92,255],"acchi":[193,183,247],"muted":[152,148,168],"text":[207,203,217],"hi":[228,225,236],"base":[22,20,29],"void":[13,12,18],"warm":[255,196,107]},"ivory":{"name":"IVORY EDGE","acc":[224,196,140],"strong":[184,146,78],"acchi":[229,209,169],"muted":[168,155,134],"text":[220,211,195],"hi":[236,228,212],"base":[26,21,16],"void":[16,13,9],"warm":[232,180,90]},"lunar":{"name":"LUNAR LAB","acc":[122,210,255],"strong":[47,151,214],"acchi":[164,220,250],"muted":[147,163,179],"text":[205,215,225],"hi":[227,235,242],"base":[17,26,35],"void":[11,17,24],"warm":[255,196,107]},"neon":{"name":"NEON GRID","acc":[236,220,78],"strong":[173,156,18],"acchi":[235,223,130],"muted":[163,158,136],"text":[216,211,193],"hi":[233,228,208],"base":[18,18,20],"void":[10,10,11],"warm":[255,176,0]},"deep":{"name":"DEEP SPACE","acc":[255,184,96],"strong":[184,115,42],"acchi":[243,204,156],"muted":[142,155,180],"text":[201,211,230],"hi":[226,233,246],"base":[11,18,34],"void":[6,11,23],"warm":[255,210,122]}};
const VIS = Object.assign({ follow: true, look: "vesper", accent: "", mix: 35, reaction: 60, life: "normal", tod: "clock", display: "full", presence: 35 }, (typeof pref !== "undefined" && pref.get("v.visuals", {})) || {});
let sysTheme = null;
const hexRgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)), mixRgb = (a, b, k) => a.map((v, i) => Math.round(v + (b[i] - v) * k));
function themeIn(t) { if (t) sysTheme = t; applyVisuals(); }
function applyVisuals() {
  let t = VIS.follow && sysTheme ? sysTheme : { id: VIS.look, colors: { ...LOOKS[VIS.look] } };
  if (VIS.accent && /^#[0-9a-f]{6}$/i.test(VIS.accent)) {
    const c = { ...t.colors, ...((t.parts && (t.parts.coldwave || t.parts.menu)) || {}) }, a = hexRgb(VIS.accent);
    t = { id: t.id, colors: { ...c, acc: a, acchi: mixRgb(a, c.hi || [255, 255, 255], .4) } };
  }
  applyTheme(t); if (typeof pal !== "undefined") pal = null;
}
function applyTheme(t) {
  if (!t || !t.colors) return;
  const c = { ...t.colors, ...((t.parts && (t.parts.coldwave || t.parts.menu)) || {}) };
  const map = { acc: "--v-acc", strong: "--v-strong", acchi: "--v-acchi", muted: "--v-muted", text: "--v-text", hi: "--v-hi", base: "--v-base", void: "--v-void" };
  for (const [k, v] of Object.entries(map)) if (Array.isArray(c[k])) ROOT.setProperty(v, rgb(c[k]));
  if (Array.isArray(c.acc)) { themeAcc = c.acc; ROOT.setProperty("--v-glow", `rgba(${c.acc.join(",")},.35)`); }
  if (Array.isArray(c.text)) { ROOT.setProperty("--v-line", `rgba(${c.text.join(",")},.13)`); ROOT.setProperty("--v-line2", `rgba(${c.text.join(",")},.25)`); }
  $("deck") && ($("deck").dataset.theme = t.id || "");
  tideTheme = { pal: c, id: t.id || "" };
}
let tideTheme = null;
if (V) { V.theme().then(themeIn).catch(() => applyVisuals()); V.onTheme(themeIn); } else applyVisuals();

/* ================= what is unfinished ================= */
// cover check: "ok" | "ph" (the app's generated initials picture, or a blank image) | "bad" (missing / broken)
const coverState = pref.get("v.coverState2", {});
const coverKey = c => c || "";
function noCover(t) { if (!t.cover) return true; const s = coverState[coverKey(t.cover)]; return s === "ph" || s === "bad"; }
const LABEL = { nocover: "No cover", ...Object.fromEntries(Object.entries(ISSUES).map(([k, v]) => [k, v[0]])) };
LABEL.song = "Wrong song"; LABEL.ver = "Wrong version"; LABEL.pic = "Wrong cover"; LABEL.title = "Name wrong"; LABEL.artist = "Artist wrong"; LABEL.banner = "Banner wrong";
function issuesOf(t) {
  const out = []; if (noCover(t)) out.push("nocover");
  const f = flags[t.id]; if (f && !f.k) for (const k of f.i) if (!out.includes(k)) out.push(k);
  return out;
}
const isUnfinished = t => issuesOf(t).length > 0;
const maybeOf = t => (typeof reasonsOf === "function" && !(flags[t.id] && (flags[t.id].k || flags[t.id].i.length))) ? reasonsOf(t) : [];

let checking = false;
async function checkCovers() {           // look at every cover once (cached), at idle speed
  if (checking) return; checking = true;
  const todo = [...new Set(library.map(t => t.cover).filter(c => c && !coverState[coverKey(c)]))];
  const cv = document.createElement("canvas"); cv.width = cv.height = 16; const cx = cv.getContext("2d", { willReadFrequently: true });
  let n = 0;
  for (const c of todo) {
    coverState[coverKey(c)] = await new Promise(res => {
      const im = new Image(); im.decoding = "async";
      im.onload = () => {
        try {
          if (im.naturalWidth < 24) return res("ph");
          cx.drawImage(im, 0, 0, 16, 16); const d = cx.getImageData(0, 0, 16, 16).data;
          const at = (x, y) => { const i = (y * 16 + x) * 4; return [d[i], d[i + 1], d[i + 2]]; };
          // placeholderCover(): a diagonal #1b2735 → #090a0f gradient with light-cyan initials in the middle
          const near = (p, q) => p.every((v, k) => Math.abs(v - q[k]) < 9);
          const corners = near(at(0, 0), [27, 39, 53]) && near(at(15, 15), [9, 10, 15]) && near(at(15, 0), [18, 24, 34]) && near(at(0, 15), [18, 24, 34]);
          let letters = false; for (let y = 4; y < 12 && !letters; y++) for (let xx = 3; xx < 13; xx++) { const p = at(xx, y); if (p[1] > 110 && p[2] > 120 && p[2] > p[0] + 30) { letters = true; break; } }
          res(corners && letters ? "ph" : "ok");
        } catch { res("ok"); }
      };
      im.onerror = () => res("bad");
      im.src = c;
    });
    if (++n % 12 === 0) { await new Promise(r => setTimeout(r, 30)); }
  }
  pref.set("v.coverState2", coverState); checking = false;
  if (library.some(t => t.cover && !coverState[coverKey(t.cover)])) setTimeout(checkCovers, 500);
  if (todo.length) { refreshCounts(); if (inDeck() && !checkMode) renderList(); nowInfo(); pushState(); }
}

/* ================= playlists + queue ================= */
let playlists = pref.get("v.playlists", []);            // [{ id, name, ids: [] }]
let queue = pref.get("v.queue", []);                    // track ids, played before the normal order
const savePL = () => pref.set("v.playlists", playlists);
const saveQ = () => { pref.set("v.queue", queue); if (sec === "queue") renderList(); };
const idxOf = id => library.findIndex(t => t.id === id);
function newPlaylist(name, ids = []) { const p = { id: "p" + Date.now().toString(36), name: name || `Playlist ${playlists.length + 1}`, ids: [...ids] }; playlists.push(p); savePL(); return p; }
function addToPlaylist(p, id) { if (!p.ids.includes(id)) { p.ids.push(id); savePL(); toast(`Added to ${p.name}`); } else toast(`Already in ${p.name}`); }

// queue goes first: wrap the player's own "what comes next" and "play"
const _neighbour = neighbour;
neighbour = function (step, from = cur) {
  if (step === 1 && from === cur && queue.length) { const i = idxOf(queue[0]); if (i >= 0) return i; queue.shift(); saveQ(); }
  return _neighbour(step, from);
};
const _play = play;
play = function (i, user, fade) {
  if (queue.length && library[i] && library[i].id === queue[0]) { queue.shift(); saveQ(); }
  const r = _play(i, user, fade); setTimeout(() => { pushState(); upNext(); }, 50); return r;
};
const _toggle = toggle;
toggle = function () { const r = _toggle(); setTimeout(pushState, 50); return r; };
ACT.play = toggle;

/* ================= deck DOM ================= */
const SECS = [["lib", "Library"], ["unf", "Unfinished"], ["pl", "Playlists"], ["queue", "Queue"], ["check", "Check"]];
let sec = pref.get("v.sec", "lib"); if (!SECS.some(s => s[0] === sec)) sec = "lib";
let ufilter = "all", umaybe = pref.get("v.umaybe", false), openPL = null, editing = null;
const STYLES = [["pixel", "Pixel"], ["voxel", "3D"], ["ink", "Ink"]];
let style = pref.get("v.style", "pixel"); if (!STYLES.some(s => s[0] === style)) style = "pixel";

function build() {
  const d = el("div"); d.id = "deck";
  d.innerHTML = `
  <header class="dk-top">
    <span class="dk-brand"><span class="star">✦</span>COLDWAVE <i>// AUDIO DECK</i></span>
    <nav class="dk-tabs">${SECS.map(([k, n], i) => `<button data-sec="${k}"><small>0${i + 1}</small>${n}${k === "unf" ? ' <span class="badge" id="vUnfN"></span>' : ""}</button>`).join("")}</nav>
    <span class="dk-tools">
      <button class="vchip" id="vAdd" title="Add songs (or drop audio files anywhere on the deck)">+ Songs</button>
      <button class="vchip" data-act="settings" title="Mixing, themes and more">Settings</button>
      <button class="vchip" id="vTide" title="Tidehouse: the full-screen scene for a second monitor (Super+Shift+O)">Tidehouse</button>
      <button class="vchip" id="vRoom" title="The old room view (L)">Room</button>
      <button class="vchip icon" id="vHide" title="Hide the deck (Esc · Super+Shift+M)">✕</button>
    </span>
  </header>
  <section class="dk-left">
    <div class="dk-stage vbr" data-s="${style}">
      <canvas id="vfx"></canvas>
      <div class="mslot"></div>
      <span class="stag vnum" id="vTag"></span><span class="stag2 vlabel" id="vTag2"></span>
      <div class="smode">${STYLES.map(([k, n]) => `<button class="vchip" data-style="${k}" title="Stage style: ${n}">${n}</button>`).join("")}<button class="vchip" id="vVis" title="Visuals: colours, motion and Tidehouse">✦ Visuals</button></div>
    </div>
    <div class="dk-now">
      <div class="title ell" data-b="title">Nothing playing</div>
      <div class="artist ell" data-b="artist">&nbsp;</div>
      <div class="nowiss" id="vNowIss"></div>
      <div class="seek"><div class="track"><div class="fill"></div></div></div>
      <div class="times vnum"><span data-b="cur">0:00</span><span data-b="dur">0:00</span></div>
      <div class="ctl">
        <button data-act="shuf" title="Shuffle (S)"><svg><use href="#i-shuf"/></svg></button>
        <button data-act="prev" title="Previous"><svg><use href="#i-prev"/></svg></button>
        <button data-act="play" class="playbtn" title="Play / pause (Space)"><svg><use data-b="pico" href="#i-play"/></svg></button>
        <button data-act="next" title="Next"><svg><use href="#i-next"/></svg></button>
        <button data-act="rep" title="Repeat (R)"><svg><use href="#i-rep"/></svg></button>
      </div>
      <div class="vol"><svg><use href="#i-vol"/></svg><input id="vVol" type="range" min="0" max="1" step="0.01"></div>
      <div class="nowtools" id="vNowTools">
        <button class="vchip" id="vMarkNow" title="Mark something wrong with this song">Mark problem</button>
        <button class="vchip" id="vFavNow" title="Favourite">♥</button>
        <button class="vchip" id="vPLNow" title="Add this song to a playlist">+ Playlist</button>
        <button class="vchip" data-act="canvas" title="Moving banner on/off (C)">Banner</button>
      </div>
    </div>
    <div class="dk-next"><div class="vlabel nh">Up next</div><div id="vNext"></div></div>
  </section>
  <section class="dk-panel">
    <div class="dk-bar" id="vBar"></div>
    <div class="dk-sub" id="vSub"></div>
    <div class="lslot"></div><span id="vPark" hidden></span>
  </section>
  <footer class="dk-foot">
    <span class="vlabel"><span class="pulse"></span>SYS // <b>COLDWAVE</b></span>
    <span class="vlabel" id="vFootLib"></span><span class="vlabel" id="vFootUnf"></span><span class="vlabel" id="vFootStyle"></span>
    <span class="vlabel r">SUPER+SHIFT+M · HIDE</span>
  </footer>`;
  document.body.append(d);
  const m = el("div"); m.id = "vmenu"; document.body.append(m);
  // the search box keeps its id (player.html listens to it); it lives in the deck bar while the deck is up
  d.querySelectorAll("[data-sec]").forEach(b => b.onclick = () => setSec(b.dataset.sec));
  d.querySelectorAll("[data-style]").forEach(b => b.onclick = () => setStyle(b.dataset.style));
  $("vHide").onclick = hideDeck;
  $("vRoom").onclick = () => setLayout("pane");
  fetch("scene/facility.jpg", { method: "HEAD" }).then(r => { if (!r.ok) $("vRoom").remove(); }).catch(() => $("vRoom") && $("vRoom").remove());   // no room scene in this copy (the public build has none)
  $("vTide").onclick = () => window.cw && window.cw.th && window.cw.th.toggle(VIS.display);
  $("vVis").onclick = () => visualsPanel();
  $("vAdd").onclick = () => $("addFiles") ? $("addFiles").click() : toast("Drop audio files on the deck");
  $("vVol").value = volume; $("vVol").oninput = e => setVolume(+e.target.value);
  $("vMarkNow").onclick = e => cur >= 0 && songMenu(cur, e.clientX, e.clientY, "mark");
  $("vFavNow").onclick = () => { if (cur < 0) return; const id = library[cur].id; favs.has(id) ? favs.delete(id) : favs.add(id); pref.set("favs", [...favs]); nowInfo(); if (sec === "lib") renderList(); };
  $("vPLNow").onclick = e => cur >= 0 && songMenu(cur, e.clientX, e.clientY, "pl");
}

/* ================= layout: deck <-> the old room ================= */
const SEARCH = $("search"), searchHome = SEARCH.parentNode, searchNext = SEARCH.nextSibling;
const _setLayout = setLayout;
setLayout = function (l) {
  if (l === "deck") {
    layout = "deck"; if (!forcedLayout) pref.set("layout", "deck");
    document.body.classList.remove("L-pane", "L-wall"); document.body.classList.add("L-deck");
    document.querySelector("#deck .mslot").append($("media"));
    document.querySelector("#deck .lslot").append($("list"));
    if (ambient) setAmbient(false);
    renderBar(); renderList(); return;
  }
  document.body.classList.remove("L-deck");
  searchHome.insertBefore(SEARCH, searchNext);
  return _setLayout(l);
};
ACT.layout = () => ambient ? setAmbient(false) : setLayout(layout === "deck" ? "pane" : layout === "pane" ? "wall" : "deck");
ACT.deck = () => setLayout("deck");
const inDeck = () => layout === "deck";

function setSec(s) {
  if (s === "check") { sec = "check"; pref.set("v.sec", s); if (!checkMode) setCheckMode(true); else renderList(); }
  else { sec = s; pref.set("v.sec", s); openPL = s === "pl" ? openPL : null; if (checkMode) setCheckMode(false); else renderList(); }
  $("list").scrollTop = 0;
}
const _setCheckMode = setCheckMode;
setCheckMode = function (v) { if (inDeck()) { if (v) sec = "check"; else if (sec === "check") sec = "lib"; } return _setCheckMode(v); };

/* ================= the panel ================= */
function renderBar() {
  if (!inDeck()) return;
  document.querySelectorAll("#deck [data-sec]").forEach(b => b.classList.toggle("sel", b.dataset.sec === sec));
  const bar = $("vBar"); $("vPark").append(SEARCH); bar.replaceChildren();
  const title = { lib: "Library", unf: "Unfinished", pl: openPL ? playlists.find(p => p.id === openPL)?.name || "Playlist" : "Playlists", queue: "Queue", check: "Check" }[sec];
  const h = el("span", "vh"); h.innerHTML = `${esc(title)}<small data-b="count"></small>`; bar.append(h);
  if (sec === "lib" || sec === "check") {
    bar.append(SEARCH);
    const sp = el("span", "sp"); bar.append(sp);
    if (sec === "lib") {
      const s = el("button", "vchip", { added: "Added", title: "A–Z", artist: "Artist" }[sortBy]); s.dataset.act = "sort"; s.title = "Sort"; bar.append(s);
      const f = el("button", "vchip" + (favOnly ? " on" : ""), "♥ Favourites"); f.dataset.act = "favs"; bar.append(f);
    }
  } else if (sec === "unf") {
    bar.append(el("span", "sp"));
    const m = el("button", "vchip" + (umaybe ? " on" : ""), "+ Maybe wrong"); m.title = "Also show songs the automatic check finds suspicious (not marked by you)";
    m.onclick = () => { umaybe = !umaybe; pref.set("v.umaybe", umaybe); renderList(); }; bar.append(m);
    const r = el("button", "vchip", "Review one by one"); r.title = "Play each unfinished song and decide with one key";
    r.onclick = () => { const l = unfList(); if (!l.length) return toast("Nothing unfinished here"); openReview(l[0]); }; bar.append(r);
    const s = el("button", "vchip", "Save fix list"); s.onclick = () => typeof saveReport === "function" && saveReport(); bar.append(s);
  } else if (sec === "pl") {
    bar.append(el("span", "sp"));
    if (openPL) {
      const p = playlists.find(x => x.id === openPL);
      const back = el("button", "vchip", "‹ All playlists"); back.onclick = () => { openPL = null; renderList(); }; bar.prepend(back);
      if (p) {
        const pa = el("button", "vchip on", "▶ Play"); pa.onclick = () => playFrom(p.ids.map(idxOf).filter(i => i >= 0), 0); bar.append(pa);
        const rn = el("button", "vchip", "Rename"); rn.onclick = () => { const n = prompt("Playlist name", p.name); if (n && n.trim()) { p.name = n.trim(); savePL(); renderList(); } }; bar.append(rn);
        const dl = el("button", "vchip", "Delete playlist"); dl.onclick = () => { if (confirm(`Delete the playlist "${p.name}"? (The songs stay in your library.)`)) { playlists = playlists.filter(x => x !== p); savePL(); openPL = null; renderList(); } }; bar.append(dl);
      }
    } else { const n = el("button", "vchip", "+ New playlist"); n.onclick = () => { const p = newPlaylist(prompt("Name of the new playlist", `Playlist ${playlists.length + 1}`) || undefined); openPL = p.id; renderList(); }; bar.append(n); }
  } else if (sec === "queue") {
    bar.append(el("span", "sp"));
    const c = el("button", "vchip", "Clear queue"); c.onclick = () => { queue = []; saveQ(); }; bar.append(c);
  }
  renderSub();
}
function renderSub() {
  const sub = $("vSub"); sub.replaceChildren();
  if (sec !== "unf") return;
  const all = library.filter(t => isUnfinished(t) || (umaybe && maybeOf(t).length));
  const cnt = k => all.filter(t => k === "all" ? true : k === "maybe" ? !isUnfinished(t) : issuesOf(t).includes(k)).length;
  const keys = ["all", "nocover", ...Object.keys(ISSUES).filter(k => k !== "del"), "del"]; if (umaybe) keys.push("maybe");
  for (const k of keys) {
    const n = cnt(k); if (!n && k !== "all" && ufilter !== k) continue;
    const b = el("button", "vchip" + (ufilter === k ? " on" : "")); b.innerHTML = `${esc(k === "all" ? "All" : k === "maybe" ? "Maybe" : LABEL[k])}<b>${n}</b>`;
    b.onclick = () => { ufilter = k; renderList(); }; sub.append(b);
  }
}

function unfList() {
  return library.map((_, i) => i).filter(i => {
    const t = library[i], is = issuesOf(t);
    if (!is.length && !(umaybe && maybeOf(t).length)) return false;
    if (ufilter === "all") return true;
    if (ufilter === "maybe") return !is.length;
    return is.includes(ufilter);
  }).sort((a, b) => issuesOf(library[b]).length - issuesOf(library[a]).length);
}

function tagsFor(t, small) {
  const box = el("span", "tags");
  for (const k of issuesOf(t)) box.append(el("span", "vtag" + (k === "nocover" ? " nc" : ""), LABEL[k] || k));
  if (!small && !box.childNodes.length) for (const r of maybeOf(t).slice(0, 2)) box.append(el("span", "vtag maybe", "? " + (LABEL[r[0]] || r[0])));
  return box;
}
function baseRow(i, n) {
  const t = library[i], r = el("div", "row" + (i === cur ? " cur" : "")); r.dataset.i = i;
  if (n !== undefined) r.append(el("span", "idx vnum", String(n).padStart(2, "0")));
  const img = el("img"); img.loading = "lazy"; img.decoding = "async"; if (t.cover) img.src = t.cover; r.append(img);
  const m = el("div", "m"); m.innerHTML = '<div class="t ell"></div><div class="a ell"></div>'; m.firstChild.textContent = t.title; m.lastChild.textContent = t.artist; r.append(m);
  return r;
}
function unfRow(i) {
  const t = library[i], r = baseRow(i); r.classList.add("urow");
  r.append(tagsFor(t));
  const why = maybeOf(t); if (why.length && !isUnfinished(t)) r.append(el("div", "why", why.map(x => x[2]).join(" · ")));
  if (editing === t.id) {
    const ed = el("div", "edit"), ti = el("input", "vinput"), ar = el("input", "vinput"), ok = el("button", "vchip on", "Save"), no = el("button", "vchip", "Cancel");
    ti.value = t.title; ar.value = t.artist; ti.placeholder = "Song name"; ar.placeholder = "Artist";
    ok.onclick = () => rename(i, ti.value, ar.value); no.onclick = () => { editing = null; renderList(); };
    [ti, ar].forEach(x => x.onkeydown = e => { e.stopPropagation(); if (e.key === "Enter") ok.click(); if (e.key === "Escape") no.click(); });
    ed.append(ti, ar, ok, no); r.append(ed); setTimeout(() => ti.focus(), 0);
  }
  const act = el("div", "uact"), f = flags[t.id] || { i: [] };
  act.append(el("span", "vlabel ml", "Mark"));
  const SHORT = { song: "Song", ver: "Version", pic: "Cover", banner: "Banner", title: "Name", artist: "Artist", dupe: "Dupe", unknown: "Not sure" };
  for (const k of Object.keys(SHORT)) {
    const b = el("button", "vchip" + (f.i.includes(k) ? " on warn" : ""), SHORT[k]); b.title = "Mark: " + ISSUES[k][1]; b.dataset.vk = k; act.append(b);
  }
  const hact = el("div", "hact");
  const mk = (txt, a, tip, cls = "") => { const b = el("button", "vchip " + cls, txt); b.dataset.va = a; b.title = tip; hact.append(b); };
  mk("Set cover", "cover", "Pick a picture for this song (or drop an image file on the row)");
  mk("Find", "find", "Look this song up online and compare (opens the review)");
  mk("Rename", "rename", "Fix the name or the artist");
  mk("Fixed ✓", "done", "Everything about this song is right now", "on");
  mk("Delete", "del", "Delete the song and its files (the name goes to the archive)");
  r.append(hact);
  r.append(act);
  return r;
}

function fillList(rows, emptyText) {
  const frag = document.createDocumentFragment();
  rows.forEach(r => frag.append(r));
  if (!rows.length) frag.append(el("div", "empty", emptyText));
  $("list").replaceChildren(frag);
}
function plCard(p) {
  const c = el("div", "plcard"), art = el("div", "art"), ids = p.ids.map(idxOf).filter(i => i >= 0);
  const pics = ids.map(i => library[i].cover).filter(Boolean).slice(0, 4);
  if (pics.length < 4) art.classList.add("one");
  for (const s of pics.length < 4 ? pics.slice(0, 1) : pics) { const im = el("img"); im.src = s; im.loading = "lazy"; art.append(im); }
  c.append(art, el("div", "n", p.name), el("div", "c vnum", `${ids.length} song${ids.length === 1 ? "" : "s"}`));
  return c;
}
const SMART = [
  { id: "@favs", name: "♥ Favourites", ids: () => library.filter(t => favs.has(t.id)).map(t => t.id) },
  { id: "@added", name: "Added by you", ids: () => library.filter(t => t.id.startsWith("u:")).map(t => t.id).reverse() },
  { id: "@unf", name: "Unfinished", ids: () => library.filter(isUnfinished).map(t => t.id) },
];
const plById = id => { const s = SMART.find(x => x.id === id); return s ? { ...s, ids: s.ids(), smart: true } : playlists.find(p => p.id === id); };

let recheckT = null;
function needCheck() { if (!checking && library.some(t => t.cover && !coverState[coverKey(t.cover)])) { clearTimeout(recheckT); recheckT = setTimeout(checkCovers, 400); } }
const _renderList = renderList;
renderList = function () {
  if (!inDeck() || checkMode) { const r = _renderList(); if (inDeck()) { renderBar(); decorate(); } refreshCounts(); return r; }
  renderBar(); needCheck();
  if (sec === "lib") { _renderList(); decorate(); }
  else if (sec === "unf") { view = unfList(); fillList(view.map(unfRow), checking ? "Checking covers…" : "Nothing unfinished. Every song has a cover and nothing is marked."); bind("count", view.length); }
  else if (sec === "queue") {
    const rows = [], q = queue.map(idxOf).filter(i => i >= 0);
    if (cur >= 0) { rows.push(el("div", "vh qh", "Now playing")); rows.push(baseRow(cur)); }
    rows.push(el("div", "vh qh", q.length ? "Next in queue" : "Queue is empty · right-click a song → Add to queue"));
    q.forEach((i, n) => { const r = baseRow(i, n + 1); r.dataset.q = n; rows.push(r); });
    const after = []; let at = cur; for (let k = 0; k < 15 && order.length; k++) { at = _neighbour(1, at); if (at < 0 || after.includes(at)) break; after.push(at); }
    if (after.length) { rows.push(el("div", "vh qh", "Then")); after.forEach(i => rows.push(baseRow(i))); }
    fillList(rows, ""); bind("count", q.length);
    document.querySelectorAll("#list .qh").forEach(h => { h.style.cssText = "font-size:11px;color:var(--v-muted);padding:12px 8px 6px;letter-spacing:.2em"; });
  }
  else if (sec === "pl") {
    if (openPL) {
      const p = plById(openPL); const ids = p ? p.ids.map(idxOf).filter(i => i >= 0) : [];
      fillList(ids.map((i, n) => { const r = baseRow(i, n + 1); r.dataset.pl = openPL; return r; }), "This playlist is empty. Right-click any song → Add to playlist.");
      bind("count", ids.length);
    } else {
      const g = el("div", "plgrid");
      for (const p of [...SMART.map(s => ({ ...s, ids: s.ids() })), ...playlists]) { const c = plCard(p); c.onclick = () => { openPL = p.id; renderList(); }; g.append(c); }
      const nc = el("div", "plcard new"); nc.innerHTML = '<div class="art">+</div><div class="n">New playlist</div><div class="c">empty</div>';
      nc.onclick = () => { const p = newPlaylist(prompt("Name of the new playlist", `Playlist ${playlists.length + 1}`) || undefined); openPL = p.id; renderList(); }; g.append(nc);
      $("list").replaceChildren(g); bind("count", playlists.length + SMART.length);
    }
  }
  refreshCounts();
};
function decorate() {           // library rows: show what is unfinished at a glance
  document.querySelectorAll("#list .row").forEach(r => { const t = library[+r.dataset.i]; if (t && isUnfinished(t)) r.insertBefore(tagsFor(t, true), r.querySelector(".fav")); });
}
function playFrom(list, at) { if (!list.length) return; view = list; rebuildOrder(); play(list[at], true); }

/* ================= list clicks (capture: ours first) ================= */
$("list").addEventListener("click", e => {
  if (!inDeck()) return;
  const r = e.target.closest(".row"); if (!r) return;
  const i = +r.dataset.i, t = library[i];
  const vk = e.target.closest("[data-vk]"), va = e.target.closest("[data-va]");
  if (vk) { e.stopPropagation(); toggleIssue(i, vk.dataset.vk); renderList(); pushState(); return; }
  if (va) {
    e.stopPropagation();
    const a = va.dataset.va;
    if (a === "cover") pickCover(i);
    else if (a === "find") openReview(i);
    else if (a === "rename") { editing = t.id; renderList(); }
    else if (a === "done") { setGood(i, true); toast(`"${t.title}" is done` + (noCover(t) ? " · it still needs a cover" : "")); renderList(); pushState(); }
    else if (a === "del") deleteTrack(i);
    return;
  }
  if (e.target.closest("input, .edit, .fav")) return;
  // playing from a section plays through that section (like starting a playlist)
  if (sec === "unf" || sec === "pl" || sec === "queue") {
    e.stopPropagation();
    if (r.dataset.q !== undefined) { queue.splice(+r.dataset.q, 1); saveQ(); }
    const list = [...$("list").querySelectorAll(".row")].map(x => +x.dataset.i);
    playFrom(sec === "queue" ? [i] : list, sec === "queue" ? 0 : list.indexOf(i));
  }
}, true);
document.addEventListener("click", e => { const r = e.target.closest("#vNext .row"); if (r) play(+r.dataset.i, true); });
document.addEventListener("contextmenu", e => { const r = e.target.closest("#vNext .row"); if (r) { e.preventDefault(); songMenu(+r.dataset.i, e.clientX, e.clientY); } });
$("list").addEventListener("contextmenu", e => { const r = e.target.closest(".row, .crow"); if (!r) return; e.preventDefault(); songMenu(+r.dataset.i, e.clientX, e.clientY); });
$("list").addEventListener("dblclick", e => { if (e.target.closest(".row") && inDeck() && sec === "lib") e.stopPropagation(); });

/* ================= right-click song menu ================= */
function songMenu(i, x, y, only) {
  const t = library[i], m = $("vmenu"); if (!t) return;
  m.replaceChildren();
  const item = (txt, fn, cls = "") => { const d = el("div", "mi " + cls, txt); d.onclick = () => { hideMenu(); fn(); }; m.append(d); };
  const head = txt => m.append(el("div", "mh", txt)), sepr = () => m.append(el("div", "ms"));
  if (!only) {
    head(t.title.length > 34 ? t.title.slice(0, 33) + "…" : t.title);
    item("▶  Play", () => play(i, true));
    item("⤵  Play next", () => { queue = queue.filter(x => x !== t.id); queue.unshift(t.id); saveQ(); toast("Plays next"); });
    item("≡  Add to queue", () => { queue.push(t.id); saveQ(); toast(`In queue · ${queue.length}`); });
    item((favs.has(t.id) ? "♥  Remove from favourites" : "♡  Add to favourites"), () => { favs.has(t.id) ? favs.delete(t.id) : favs.add(t.id); pref.set("favs", [...favs]); renderList(); nowInfo(); });
    sepr();
  }
  if (!only || only === "pl") {
    head("Add to playlist");
    for (const p of playlists) item("   " + p.name, () => { addToPlaylist(p, t.id); if (sec === "pl") renderList(); }, p.ids.includes(t.id) ? "on" : "");
    item("+  New playlist…", () => { const n = prompt("Name of the new playlist", `Playlist ${playlists.length + 1}`); if (n !== null) { const p = newPlaylist(n.trim() || undefined, [t.id]); toast(`Made ${p.name}`); if (sec === "pl") renderList(); } });
    const inPl = openPL && playlists.find(p => p.id === openPL);
    if (inPl && inPl.ids.includes(t.id) && sec === "pl") item("−  Remove from this playlist", () => { inPl.ids = inPl.ids.filter(x => x !== t.id); savePL(); renderList(); });
    if (!only) sepr();
  }
  if (!only || only === "mark") {
    head("Something wrong?");
    const f = flags[t.id] || { i: [] };
    for (const [k, [label, tip]] of Object.entries(ISSUES)) if (k !== "del") item("   " + (LABEL[k] || label), () => { toggleIssue(i, k); renderList(); nowInfo(); pushState(); }, f.i.includes(k) ? "on" : "");
    item("✓  It's all right", () => { setGood(i, true); renderList(); nowInfo(); pushState(); });
    sepr();
    item("🖼  Cover studio…", () => pickCover(i));
    item("✎  Rename…", () => { if (inDeck() && sec !== "unf") { const ti = prompt("Song name", t.title); if (ti === null) return; const ar = prompt("Artist", t.artist); if (ar === null) return; rename(i, ti, ar); } else { editing = t.id; renderList(); } });
  }
  if (!only) { sepr(); item("🗑  Delete song…", () => deleteTrack(i), "danger"); }
  m.classList.add("show");
  const w = m.offsetWidth, h = m.offsetHeight;
  m.style.left = Math.min(x, innerWidth - w - 6) + "px"; m.style.top = Math.max(6, Math.min(y, innerHeight - h - 6)) + "px";
}
function hideMenu() { $("vmenu").classList.remove("show"); }
document.addEventListener("pointerdown", e => { if (!e.target.closest("#vmenu")) hideMenu(); }, true);

/* ================= fixing a song ================= */
function rename(i, title, artist) {
  const t = library[i]; title = (title || "").trim(); artist = (artist || "").trim();
  if (!title) return toast("A song needs a name");
  EDITS[t.id] = { ...(EDITS[t.id] || {}), title, artist: artist || "Unknown artist" }; saveEdits(); Object.assign(t, EDITS[t.id]);
  const f = flags[t.id]; if (f) { f.i = f.i.filter(k => k !== "title" && k !== "artist"); saveFlags(); }
  editing = null; if (i === cur) { bind("title", t.title); bind("artist", t.artist); }
  renderList(); nowInfo(); pushState(); toast("Renamed");
}
async function setCover(i, file) {
  const t = library[i]; if (!V || !file) return;
  try {
    const rel = await V.saveCover({ id: t.id, title: t.title, name: file.name, data: await file.arrayBuffer() });
    EDITS[t.id] = { ...(EDITS[t.id] || {}), cover: rel }; saveEdits(); t.cover = rel; coverState[coverKey(rel)] = "ok"; pref.set("v.coverState2", coverState);
    const f = flags[t.id]; if (f) { f.i = f.i.filter(k => k !== "pic"); saveFlags(); }
    const ut = userTracks(); const u = ut.find(x => x.audio === t.src); if (u) { u.cover = rel; localStorage.setItem(USER_KEY, JSON.stringify(ut)); }
    if (i === cur) { $("cover").src = rel; $("poster").src = rel; pal = null; }
    renderList(); nowInfo(); pushState(); toast(`New cover for "${t.title}"`);
  } catch (e) { toast("Couldn't save that picture"); }
}
async function pickCover(i) {            // the Cover Studio: built-in thumbnail, video frames, a picture, or a designed cover
  if (!V) return toast("Needs the desktop app");
  if (window.VCOVERS) return window.VCOVERS.open(i);
  const f = await V.pickImage(); if (f) setCover(i, new File([f.data], f.name));
}
window.VCOVER_SET = (i, f) => setCover(i, f);
// drop a picture on a song row (or on the stage = the current song) to make it the cover
document.addEventListener("drop", e => {
  if (!inDeck() || !e.dataTransfer || !e.dataTransfer.files.length) return;
  const img = [...e.dataTransfer.files].find(f => IMAGE_EXT.test(f.name)); if (!img) return;
  const r = e.target.closest(".row, .crow"), st = e.target.closest(".dk-stage, .dk-now");
  const i = r ? +r.dataset.i : st ? cur : -1;
  e.preventDefault(); e.stopImmediatePropagation();
  if (i < 0) return toast("Drop the picture on a song (or on the player for the song that's playing)");
  setCover(i, img);
}, true);

/* ================= now playing info ================= */
function nowInfo() {
  if (!inDeck()) return;
  const box = $("vNowIss"); box.replaceChildren(); const t = library[cur];
  if (t) { const tg = tagsFor(t, true); if (tg.childNodes.length) box.append(...tg.childNodes); else if (flags[t.id] && flags[t.id].k) box.append(el("span", "vtag ok", "Checked ✓")); }
  $("vFavNow").classList.toggle("on", !!t && favs.has(t.id));
  $("vTag").textContent = cur >= 0 ? `${String(cur + 1).padStart(3, "0")} / ${library.length}` : "";
}
function upNext() {
  const box = $("vNext"); if (!box || !inDeck()) return; box.replaceChildren();
  let at = cur; const seen = [];
  for (let k = 0; k < 6 && order.length; k++) { at = neighbourPeek(at, k); if (at < 0 || seen.includes(at)) break; seen.push(at); }
  seen.forEach((i, n) => { const r = baseRow(i, n + 1); r.classList.add("nrow"); if (n < queue.length) r.append(el("span", "vtag maybe", "queue")); box.append(r); });
  if (!seen.length) box.append(el("div", "empty", "—"));
}
function neighbourPeek(from, k) { if (k < queue.length) { const i = idxOf(queue[k]); if (i >= 0) return i; } return _neighbour(1, from); }
function refreshCounts() { upNext();
  if (!$("vUnfN")) return;
  const n = library.filter(isUnfinished).length;
  $("vUnfN").textContent = n || "";
  $("vFootLib").textContent = `${library.length} tracks`;
  $("vFootUnf").textContent = n ? `${n} unfinished` : "all finished";
  $("vFootStyle").textContent = `stage // ${STYLES.find(s => s[0] === style)[1]}`;
  if (sec === "unf") renderSub();
}
const _showTrack = showTrack;
showTrack = function (t) {
  const st = document.querySelector(".dk-stage"); if (st && inDeck()) { st.classList.remove("swap"); void st.offsetWidth; st.classList.add("swap"); }
  const r = _showTrack(t); pal = null; setTimeout(() => { nowInfo(); pushState(); }, 30); return r; };
const _syncStage = syncStage;
syncStage = function () { const r = _syncStage(); document.body.classList.toggle("dk-paused", live().paused); return r; };

/* ================= stage styles ================= */
function setStyle(s) {
  style = s; pref.set("v.style", s);
  const st = document.querySelector(".dk-stage"); st.dataset.s = s;
  document.querySelectorAll("[data-style]").forEach(b => b.classList.toggle("on", b.dataset.style === s));
  $("vTag2").textContent = { pixel: "8-BIT // SKYLINE", voxel: "3D // RING", ink: "INK // MOUNTAINS" }[s];
  fx.reset(); refreshCounts();
}
let pal = null;                       // colours from the cover: { a: accent, b: second, d: dark }
function readPalette() {
  const im = $("cover"); const base = { a: themeAcc, b: [124, 92, 255], d: [13, 12, 18] };
  if (!im.complete || !im.naturalWidth) return base;
  try {
    const c = document.createElement("canvas"); c.width = c.height = 20; const x = c.getContext("2d", { willReadFrequently: true });
    x.drawImage(im, 0, 0, 20, 20); const d = x.getImageData(0, 0, 20, 20).data, px = [];
    for (let i = 0; i < d.length; i += 4) { const r = d[i], g = d[i + 1], b = d[i + 2], mx = Math.max(r, g, b), mn = Math.min(r, g, b); px.push({ c: [r, g, b], s: mx ? (mx - mn) / mx : 0, l: (mx + mn) / 2 }); }
    const vivid = px.filter(p => p.l > 60 && p.l < 230).sort((p, q) => q.s * q.l - p.s * p.l);
    const a = vivid[0] && vivid[0].s > .25 ? vivid[0].c : themeAcc;
    const hue = c => { const [r, g, b] = c.map(v => v / 255), mx = Math.max(r, g, b), mn = Math.min(r, g, b); if (mx === mn) return 0; const dd = mx - mn; return (mx === r ? (g - b) / dd : mx === g ? 2 + (b - r) / dd : 4 + (r - g) / dd) * 60; };
    const b2 = vivid.find(p => Math.abs(((hue(p.c) - hue(a)) + 540) % 360 - 180) > 50 && p.s > .2);
    const dark = px.slice().sort((p, q) => p.l - q.l)[Math.floor(px.length * .1)].c;
    const k = VIS.mix / 100;                                    // Colour mix: 0 = the theme only, 100 = the cover only
    return { a: mixRgb(themeAcc, a, k), b: mixRgb(themeAcc, b2 ? b2.c : themeAcc, k), d: dark.map(v => Math.min(v, 40)) };
  } catch { return base; }
}
const mix = (p, q, t) => p.map((v, i) => Math.round(v + (q[i] - v) * t));
const css = (c, al = 1) => `rgba(${c[0]},${c[1]},${c[2]},${al})`;

// own analyser, tapped before the master volume: the stage moves the same at any volume
const tap = (() => { try { const a = actx.createAnalyser(); a.fftSize = 256; a.smoothingTimeConstant = .8; decks.forEach(d => d.gain && d.gain.connect(a)); return a; } catch { return analyser; } })();
const spec = new Float32Array(32), fbin = new Uint8Array(tap.frequencyBinCount);
let bass = 0, bassAvg = 0, beat = 0, lastBeat = 0, energy = 0;
function listen(now) {
  const playing = !live().paused;
  if (window.VFAKE) { for (let k = 0; k < fbin.length; k++) fbin[k] = Math.max(0, 200 - k * .9 + 50 * Math.sin(now / 180 + k * .2)) * (k < 12 ? (.6 + .4 * Math.max(0, Math.sin(now / 240))) : 1); }
  else if (playing && useWA) tap.getByteFrequencyData(fbin); else fbin.fill(0);
  for (let i = 0; i < 32; i++) {
    const top = fbin.length * .86 - 3, lo = Math.floor(1 + Math.pow(i / 32, 1.7) * top), hi = Math.min(fbin.length, Math.floor(1 + Math.pow((i + 1) / 32, 1.7) * top) + 1);
    let s = 0; for (let k = lo; k < hi; k++) s += fbin[k]; const raw = Math.min(1, s / (hi - lo) / 255 * (.4 + VIS.reaction / 100));
    spec[i] += (raw - spec[i]) * (raw > spec[i] ? .55 : .1);
  }
  bass = (spec[0] + spec[1] + spec[2] + spec[3]) / 4; bassAvg += (bass - bassAvg) * .04;
  energy += ((spec.reduce((a, b) => a + b, 0) / 32) - energy) * .08;
  if (bass > .32 && bass > bassAvg * 1.3 && now - lastBeat > 260) { beat = 1; lastBeat = now; }
  beat *= .9;
}

const fx = (() => {
  const cv = () => $("vfx");
  let ctx, W = 0, H = 0, t0 = performance.now(), st = {};
  function size() {
    const c = cv(), r = c.getBoundingClientRect();
    if (style === "pixel") { if (c.width !== 128) { c.width = 128; c.height = 128; } c.classList.add("pix"); }
    else { c.classList.remove("pix"); const dpr = Math.min(2, devicePixelRatio || 1), w = Math.round(r.width * dpr) || 400; if (c.width !== w) { c.width = w; c.height = w; } }
    W = c.width; H = c.height; ctx = c.getContext("2d");
  }
  function reset() { st = {}; size(); }
  // shared "life": what the song is doing, so every stage can react to song changes, pauses and the clock
  const LIFE = () => ({ quiet: .5, normal: 1, lively: 1.8 }[VIS.life] || 1);
  let lastTrack = null, changedAt = -1e9, pausedAt = performance.now(), peak = 0;
  function life(now) {
    const a = live(), tr = library[cur], id = tr ? tr.id : "", playing = !a.paused;
    if (id !== lastTrack) { lastTrack = id; changedAt = now; peak = 0; }
    if (playing) pausedAt = now;
    peak = Math.max(peak * .9995, energy);
    return { id, playing, idle: now - pausedAt, sinceChange: now - changedAt, prog: a.duration ? a.currentTime / a.duration : 0,
             look: ($("deck") && $("deck").dataset.theme) || "vesper", hour: new Date().getHours() + new Date().getMinutes() / 60, crescendo: energy > .3 && energy >= peak * .995 };
  }
  const seed = str => { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0) / 4294967296; };

  /* ---- 1. PIXEL: 8-bit night city that pumps with the music, a little unit hopping on the roofs ---- */
  function pixel(t, P) {
    const x = ctx; x.imageSmoothingEnabled = false; const S = life(performance.now());
    if (!st.stars) {
      st.stars = Array.from({ length: 46 }, () => ({ x: Math.random() * 128 | 0, y: Math.random() * 70 | 0, p: Math.random() * 6 }));
      st.bld = Array.from({ length: 22 }, (_, i) => ({ w: 4 + (Math.random() * 5 | 0), h: 8 + Math.random() * 22, win: Math.random() }));
      st.hop = { x: 10, y: 0, vy: 0 }; st.scroll = 0; st.drops = [];
    }
    if (!st.sky || st.skyFor !== P) {        // 4 colour bands, Bayer-dithered where they meet (drawn once per palette)
      const sky = [mix(P.d, [0, 0, 0], .45), mix(P.d, P.b, .16), mix(P.d, P.b, .3), mix(P.d, P.a, .42)];
      const c = document.createElement("canvas"); c.width = c.height = 128; const g = c.getContext("2d");
      const B = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
      for (let y = 0; y < 128; y++) for (let xx = 0; xx < 128; xx++) {
        const v = Math.min(118, y) / 118 * 3, k = Math.floor(v), f = v - k, th = (B[(y & 3) * 4 + (xx & 3)] + .5) / 16;
        g.fillStyle = css(sky[Math.min(3, k + (f > th ? 1 : 0))]); g.fillRect(xx, y, 1, 1);
      }
      st.sky = c; st.skyFor = P;
    }
    x.drawImage(st.sky, 0, 0);
    for (const s of st.stars) { const on = Math.sin(t * 2 + s.p) > -.2; if (on) { x.fillStyle = css(mix(P.a, [255, 255, 255], .6), .5 + .5 * Math.sin(t * 3 + s.p)); x.fillRect(s.x, s.y, 1, 1); } }
    // striped moon
    const mr = 15 + beat * 2, mx = 98, my = 26;
    for (let yy = -mr; yy <= mr; yy++) {
      if ((yy + (t * 6 | 0)) % 5 === 0 && yy > 0) continue;
      const w = Math.sqrt(mr * mr - yy * yy) | 0; x.fillStyle = css(mix(P.a, [255, 230, 200], .35 + yy / mr * .2)); x.fillRect(mx - w, my + yy, w * 2, 1);
    }
    // skyline: building tops follow the spectrum
    st.scroll += .15 + energy * 1.4;
    let bx = -(st.scroll % 7) - 7, bi = Math.floor(st.scroll / 7);
    const roofs = [];
    while (bx < 128) {
      const b = st.bld[((bi % 22) + 22) % 22], s = spec[(((bi * 3) % 24) + 24) % 24];
      const h = Math.round(b.h + 10 + s * 30), top = 128 - 10 - h;
      x.fillStyle = css(mix(P.d, [0, 0, 0], .5)); x.fillRect(bx | 0, top, b.w + 2, h + 10);
      x.fillStyle = css(mix(P.d, P.b, .18)); x.fillRect((bx | 0) + 1, top + 1, b.w, h + 9);
      const busy = S.hour >= 18 || S.hour < 1 ? 1 : S.hour < 6 ? .25 : .55;          // windows follow the real clock: busy at 20:00, a few at 03:00
      for (let wy = top + 3; wy < 118; wy += 3) for (let wx = (bx | 0) + 2; wx < bx + b.w; wx += 2) {
        const k = (wx * 7 + wy * 13 + bi * 5) % 10;
        if (k < (2 + s * 3) * 2 * busy) {
          const shadow = (Math.floor(t * .35 * LIFE() + (bi * 3 + wy)) % 23) === 0 && (t * 2 % 1) < .7;   // someone walks past a lit window
          x.fillStyle = css(shadow ? mix(P.d, [0, 0, 0], .4) : mix(P.a, [255, 240, 180], .5), .55 + s * .45); x.fillRect(wx, wy, 1, 1);
        }
      }
      x.fillStyle = css(mix(P.d, P.b, .3)); const rx = (bx | 0) + 1 + (b.w >> 1);          // rooftops in the theme's style
      if (bi % 3 === 0) {
        if (S.look === "ivory") { x.fillRect(rx - 2, top - 1, 4, 1); x.fillRect(rx - 1, top - 2, 2, 1); x.fillRect(rx, top - 4, 1, 2); }
        else if (S.look === "lunar") { x.fillRect(rx - 1, top - 2, 3, 2); x.fillStyle = css(P.a, .8); x.fillRect(rx, top - 3, 1, 1); }
        else if (S.look === "neon") { x.fillStyle = css(bi % 2 ? P.a : P.b, .6 + .4 * Math.sin(t * 9 + bi)); x.fillRect(rx - 2, top - 4, 4, 2); }
        else if (S.look === "deep") { x.fillRect(rx, top - 6, 1, 6); if ((t * 1.5 + bi) % 2 < .5) { x.fillStyle = css([255, 80, 60]); x.fillRect(rx, top - 7, 1, 1); } }
        else { x.fillRect(rx, top - 5, 1, 5); x.fillRect(rx - 1, top - 3, 3, 1); }
      }
      roofs.push([bx, bx + b.w + 2, top]); bx += b.w + 3; bi++;
    }
    // ground grid
    x.fillStyle = css(mix(P.d, [0, 0, 0], .2)); x.fillRect(0, 118, 128, 10);
    x.fillStyle = css(P.a, .7); x.fillRect(0, 118, 128, 1);
    for (let gx = -(st.scroll * 2 % 12); gx < 128; gx += 12) { x.fillStyle = css(P.a, .35); x.fillRect(gx | 0, 120, 1, 8); }
    // the hopping unit (a tiny four-point star bot)
    const h = st.hop, sitting = !S.playing && S.idle > 1500;               // paused: the bot climbs onto the cover's frame and waits
    const frameY = Math.round(52 - 25.6 * parseFloat(getComputedStyle(document.querySelector(".dk-stage")).getPropertyValue("--cw-cover") || 1)) - 3;
    const roof = roofs.find(r => h.x >= r[0] && h.x <= r[1]), floor = sitting ? frameY : (roof ? roof[2] : 118) - 1;
    if (S.sinceChange < 120 && h.y >= floor - .5) h.vy = -5.5;                // a new song: a big happy jump
    if (beat > .95 && h.y >= floor - .5 && S.playing) h.vy = -3.2 - bass * 2 * LIFE();
    h.vy += .35; h.y = Math.min(floor, h.y + h.vy); if (h.y >= floor) h.vy = 0;
    h.x += ((sitting ? 64 + Math.sin(t * .3) * 14 : 22 + Math.sin(t * .4 * LIFE()) * 8) - h.x) * .04;
    const ux = h.x | 0, uy = h.y | 0, c1 = css(mix(P.a, [255, 255, 255], .7)), c2 = css(P.b);
    x.fillStyle = c1; x.fillRect(ux - 1, uy - 6, 3, 5); x.fillRect(ux - 2, uy - 4, 5, 1); x.fillRect(ux, uy - 8, 1, 9);
    x.fillStyle = c2; x.fillRect(ux, uy - 5, 1, 1);
    if (sitting && S.idle > 120000) {                                         // asleep after two minutes
      x.fillStyle = css(mix(P.a, [255, 255, 255], .6), .8); const zz = (t * .8) % 3;
      for (let k = 0; k < 2; k++) { const zx = ux + 3 + k * 3 + (zz | 0), zy = uy - 10 - k * 4 - (zz * 2 | 0); x.fillRect(zx, zy, 3, 1); x.fillRect(zx + 1, zy + 1, 1, 1); x.fillRect(zx, zy + 2, 3, 1); }
    }
    // falling pixel notes on beats
    if (beat > .95) st.drops.push({ x: Math.random() * 128 | 0, y: 0, v: 1 + Math.random() });
    st.drops = st.drops.filter(d => (d.y += d.v) < 118);
    for (const d of st.drops) { x.fillStyle = css(P.b, .9); x.fillRect(d.x, d.y | 0, 2, 2); x.fillRect(d.x + 2, (d.y | 0) - 3, 1, 4); }
    // scanline flicker
    x.fillStyle = "rgba(0,0,0,.07)"; for (let y = 0; y < 128; y += 2) x.fillRect(0, y, 128, 1);
  }

  /* ---- 2. 3D: a ring of light pillars orbiting the cover, over a scrolling floor grid ---- */
  function voxel(t, P) {
    const S = life(performance.now()), x = ctx, cx = W / 2, cy = H * .5, f = W * .9, cam = 5.6, tilt = .62 + Math.sin(t * .2) * .05;
    const g = x.createRadialGradient(cx, cy, 0, cx, cy, W * .75); g.addColorStop(0, css(mix(P.d, P.b, .25))); g.addColorStop(1, css(mix(P.d, [0, 0, 0], .6)));
    x.fillStyle = g; x.fillRect(0, 0, W, H);
    const proj = (X, Y, Z) => {        // rotate around x (tilt), then perspective
      const y2 = Y * Math.cos(tilt) - Z * Math.sin(tilt), z2 = Y * Math.sin(tilt) + Z * Math.cos(tilt) + cam;
      return [cx + X * f / z2, cy - y2 * f / z2, z2];
    };
    // floor grid
    x.lineWidth = Math.max(1, W / 500);
    const scroll = (t * (.4 + energy * 2)) % 1;
    for (let i = -8; i <= 8; i++) {
      const a = proj(i * .5, -1.1, -4), b = proj(i * .5, -1.1, 4);
      x.strokeStyle = css(P.a, .12); x.beginPath(); x.moveTo(a[0], a[1]); x.lineTo(b[0], b[1]); x.stroke();
    }
    for (let j = 0; j < 16; j++) {
      const z = -4 + (j + scroll) * .5, a = proj(-4, -1.1, z), b = proj(4, -1.1, z);
      x.strokeStyle = css(P.a, .05 + .12 * (1 - Math.abs(z) / 4)); x.beginPath(); x.moveTo(a[0], a[1]); x.lineTo(b[0], b[1]); x.stroke();
    }
    // stars in depth
    if (!st.pts) st.pts = Array.from({ length: 90 }, () => [Math.random() * 8 - 4, Math.random() * 4 - 1, Math.random() * 8 - 4]);
    for (const p of st.pts) { p[2] -= .01 + energy * .05; if (p[2] < -4) p[2] = 4; const q = proj(p[0], p[1], p[2]); if (q[2] > .3) { x.fillStyle = css(mix(P.a, [255, 255, 255], .6), Math.min(1, 1.5 / q[2])); const s = Math.max(1, W / 300 * 3 / q[2]); x.fillRect(q[0], q[1], s, s); } }
    // pillar ring
    const n = 32, R = 2.05, sc = S.sinceChange / 1000;
    st.notch = (st.notch || 0); if (st.lastId !== S.id) { st.lastId = S.id; st.notch0 = st.notch; st.notch += Math.PI * 2 / n; }
    const turn = sc < 1.6 ? (st.notch0 || 0) + (st.notch - (st.notch0 || 0)) * Math.min(1, Math.max(0, (sc - .5) / .6)) : st.notch;
    const rot = t * .25 * (S.playing ? 1 : .3) + turn, cols = [];
    const spark = !S.playing && S.idle > 1500 ? Math.floor(t * 2.2 * LIFE()) % n : -1;   // idle: one spark walks the pillar tops
    for (let i = 0; i < n; i++) {
      const ang = rot + i / n * Math.PI * 2, X = Math.cos(ang) * R, Z = Math.sin(ang) * R;
      const drop = sc < 1.6 ? Math.min(1, Math.max(0, Math.abs(sc - .55) * 2.2 - i * .012)) : 1;      // a new song: the pillars drop like lock tumblers and rise again
      const h = (.08 + spec[i % 32] * 1.6 + (i === spark ? .5 : 0)) * drop + .02, w = S.look === "deep" ? .05 : S.look === "vesper" ? .08 : .1;
      cols.push({ X, Z, h, w, i, ang, spark: i === spark });
    }
    cols.sort((a, b) => b.Z - a.Z);      // far first
    for (const c of cols) {
      const base = -1.1, top = base + c.h;
      const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([dx, dz]) => [c.X + dx * c.w, c.Z + dz * c.w]);
      const B = corners.map(([X, Z]) => proj(X, base, Z)), T = corners.map(([X, Z]) => proj(X, top, Z));
      const col = mix(P.a, P.b, c.i / n), lit = .35 + spec[c.i % 32] * .65;
      const face = (k, shade) => { const k2 = (k + 1) % 4; x.fillStyle = css(mix(col, [0, 0, 0], shade), lit); x.beginPath(); x.moveTo(B[k][0], B[k][1]); x.lineTo(B[k2][0], B[k2][1]); x.lineTo(T[k2][0], T[k2][1]); x.lineTo(T[k][0], T[k][1]); x.fill(); };
      face(0, .45); face(1, .25); face(2, .45); face(3, .25);
      x.fillStyle = css(mix(col, [255, 255, 255], c.spark ? .9 : .45), Math.min(1, lit + .2 + (c.spark ? .5 : 0))); x.beginPath(); T.forEach((p, k) => k ? x.lineTo(p[0], p[1]) : x.moveTo(p[0], p[1])); x.fill();
      const tc = proj(c.X, top, c.Z), sz = W * .02 / tc[2] * 4;                  // the top takes the theme's form
      x.fillStyle = css(mix(col, [255, 255, 255], .55), Math.min(1, lit + .25));
      if (S.look === "vesper") { const tp = proj(c.X, top + .14, c.Z); x.beginPath(); x.moveTo(T[0][0], T[0][1]); x.lineTo(tp[0], tp[1]); x.lineTo(T[1][0], T[1][1]); x.lineTo(T[2][0], T[2][1]); x.fill(); }
      else if (S.look === "ivory") x.fillRect(tc[0] - sz * .7, tc[1] - sz * .25, sz * 1.4, sz * .25);
      else if (S.look === "lunar") { x.beginPath(); x.ellipse(tc[0], tc[1], sz * .5, sz * .45, 0, Math.PI, 0); x.fill(); }
      else if (S.look === "deep" && (t * 1.3 + c.i * .37) % 2 < .4) { x.fillStyle = css(P.a); x.fillRect(tc[0] - 1, tc[1] - sz * .6, 2.5, 2.5); }
      if (c.spark) { x.fillStyle = css([255, 255, 255], .9); x.beginPath(); x.arc(tc[0], tc[1] - sz * .3, sz * .35, 0, 7); x.fill(); }
      // glow on the floor
      const fl = proj(c.X, base, c.Z); x.fillStyle = css(col, .12 * lit); x.beginPath(); x.ellipse(fl[0], fl[1], W * .03 / fl[2] * 4, W * .01 / fl[2] * 4, 0, 0, 7); x.fill();
    }
    // beat shock ring
    if (beat > .1) { const r = (1 - beat) * W * .6 + W * .2; x.strokeStyle = css(P.a, beat * .5); x.lineWidth = W / 220; x.beginPath(); x.ellipse(cx, cy + W * .12, r, r * .35, 0, 0, 7); x.stroke(); }
  }

  /* ---- 3. INK: layered brush mountains drifting past, an ink circle around the cover, petals in the wind ---- */
  function noise(v) { const i = Math.floor(v), f = v - i, h = n => { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s); }; const u = f * f * (3 - 2 * f); return h(i) * (1 - u) + h(i + 1) * u; }
  function ink(t, P) {
    const x = ctx, S = life(performance.now()), sd = seed(S.id || "-") * 97;
    const paper = mix(P.d, [24, 20, 30], .5);
    x.fillStyle = css(paper); x.fillRect(0, 0, W, H);
    const sun = x.createRadialGradient(W * .7, H * .28, 0, W * .7, H * .28, W * .4); sun.addColorStop(0, css(P.a, .35 + beat * .15)); sun.addColorStop(1, css(P.a, 0)); x.fillStyle = sun; x.fillRect(0, 0, W, H);
    for (let L = 0; L < 4; L++) {             // far → near ridges
      const sp = (L + 1) * .025, amp = H * (.09 + L * .045) * (1 + (L === 3 ? bass * .5 : energy * .4)), yb = H * (.5 + L * .12);
      x.fillStyle = css(mix(mix(paper, P.b, .5 - L * .1), [0, 0, 0], L * .2), .92);
      x.beginPath(); x.moveTo(0, H);
      for (let px = 0; px <= W; px += W / 90) {
        const u = px / W * 3 + t * sp * (S.playing ? 1 : .25) + L * 10 + sd;     // each song paints its own mountains
        x.lineTo(px, yb - (noise(u) * .7 + noise(u * 2.7) * .3) * amp - (L === 3 ? spec[Math.floor(px / W * 24)] * H * .05 : 0));
      }
      x.lineTo(W, H); x.fill();
      if (L > 0) { x.fillStyle = css(paper, .1); for (let k = 0; k < 40; k++) { const px = (k * 97.3 + L * 31) % W, u = px / W * 3 + t * sp * (S.playing ? 1 : .25) + L * 10 + sd, yy = yb - (noise(u) * .7 + noise(u * 2.7) * .3) * amp; x.fillRect(px, yy + 2, W / 60 * noise(k + L), 1); } }   // dry-brush streaks
      if (L < 3) { x.fillStyle = css(paper, .18); x.fillRect(0, yb - amp * .2, W, H * .03); }   // mist
    }
    // enso: a brush circle with a gap, thicker on the beat
    const R = W * .29, cx = W / 2, cy = H / 2, start = -Math.PI / 2, len = Math.PI * 2 * Math.max(.04, Math.min(1, S.prog));   // the circle is drawn as the song plays and closes on the last note
    for (let k = 0; k < 120; k++) {
      const a = start + k / 120 * len, wv = (Math.sin(k / 120 * Math.PI) * (W / 60) + W / 260) * (1 + beat * .8) * (.8 + noise(k * .3 + t) * .4);
      x.fillStyle = css(mix(P.a, [255, 255, 255], .15), .85 * Math.sin(k / 120 * Math.PI) + .1);
      x.beginPath(); x.arc(cx + Math.cos(a) * R, cy + Math.sin(a) * R, wv, 0, 7); x.fill();
    }
    // the heron: it stands in the mist and takes flight at the biggest crescendo
    if (!st.her) st.her = { x: .16, y: .73, fly: 0, vx: 0, vy: 0, cool: 0 };
    const hr = st.her;
    if (S.crescendo && !hr.fly && t > hr.cool && S.sinceChange > 8000) { hr.fly = 1; hr.vx = .0035; hr.vy = -.0028; }
    if (hr.fly) { hr.x += hr.vx * LIFE(); hr.y += hr.vy; hr.vy += .00002; if (hr.x > 1.1 || hr.y < -.1) { hr.fly = 0; hr.x = -.08; hr.y = .73; hr.cool = t + 40; hr.back = 1; } }
    else if (hr.back && hr.x < .16) hr.x += .0012; else hr.back = 0;
    { const X = hr.x * W, Y = hr.y * H, u = W / 140;
      const mg = x.createRadialGradient(X, Y - u * 2, 0, X, Y - u * 2, u * 14); mg.addColorStop(0, css(mix(paper, [255, 255, 255], .28), .55)); mg.addColorStop(1, css(paper, 0));
      x.fillStyle = mg; x.fillRect(X - u * 14, Y - u * 16, u * 28, u * 28);              // the mist it stands in
      x.fillStyle = css(mix(paper, [0, 0, 0], .8), .95);
      if (hr.fly) { const wv = Math.sin(t * 9) * u * 3; x.beginPath(); x.moveTo(X - u * 5, Y - wv); x.quadraticCurveTo(X, Y + u, X + u * 5, Y - wv); x.lineTo(X + u * 2, Y + u * .6); x.lineTo(X - u * 2, Y + u * .6); x.fill(); x.fillRect(X + u * 2, Y - u * .4, u * 3, u * .6); }
      else { x.beginPath(); x.ellipse(X, Y, u * 2.2, u * 1.1, -.3, 0, 7); x.fill(); x.fillRect(X - u * .3, Y, u * .35, u * 3.5); x.fillRect(X + u * .4, Y, u * .35, u * 3.5);
        x.beginPath(); x.moveTo(X + u * 1.4, Y - u * .6); x.quadraticCurveTo(X + u * 2.6, Y - u * 3.5, X + u * 1.8, Y - u * 4.2); x.lineTo(X + u * 2.2, Y - u * 4.4); x.quadraticCurveTo(X + u * 3.2, Y - u * 3.4, X + u * 1.9, Y - u * .4); x.fill();
        x.fillRect(X + u * 2.1, Y - u * 4.35, u * 1.8, u * .3); } }
    // petals
    if (!st.pet) st.pet = Array.from({ length: 26 }, () => ({ x: Math.random(), y: Math.random(), r: Math.random() * 6, s: .5 + Math.random() }));
    for (const p of st.pet) {
      p.x += (.0012 + energy * .006) * p.s; p.y += Math.sin(t + p.r) * .0008 + .0005; if (p.x > 1.05) { p.x = -.05; p.y = Math.random(); } if (p.y > 1.05) p.y = -.05;
      x.save(); x.translate(p.x * W, p.y * H); x.rotate(t * p.s + p.r); x.fillStyle = css(mix(P.b, [255, 220, 230], .5), .75);
      x.beginPath(); x.ellipse(0, 0, W / 110 * p.s, W / 260 * p.s, 0, 0, 7); x.fill(); x.restore();
    }
    // ink splash dots on strong beats
    if (beat > .95) { st.spl = st.spl || []; for (let k = 0; k < 6; k++) st.spl.push({ a: Math.random() * 7, r: R * (1.05 + Math.random() * .25), s: W / 120 * Math.random() + 2, life: 1 }); }
    if (st.spl) { st.spl = st.spl.filter(s => (s.life -= .02) > 0); for (const s of st.spl) { x.fillStyle = css(P.a, s.life * .8); x.beginPath(); x.arc(cx + Math.cos(s.a) * s.r, cy + Math.sin(s.a) * s.r, s.s * s.life, 0, 7); x.fill(); } }
    // grain
    x.fillStyle = "rgba(255,255,255,.025)"; for (let k = 0; k < 120; k++) x.fillRect(Math.random() * W, Math.random() * H, 1, 1);
  }

  function frame(now) {
    requestAnimationFrame(frame);
    if (!inDeck() || document.hidden) return;
    listen(now);
    if (!ctx) size();
    if (!pal) pal = readPalette();
    const t = (now - t0) / 1000;
    try { ({ pixel, voxel, ink })[style](t, pal); } catch (e) { console.error(e); }
    const ms = document.querySelector(".dk-stage .mslot");
    if (ms) ms.style.transform = `translate(-50%, -50%) scale(calc(var(--cw-cover, 1) * ${(1 + beat * .025).toFixed(4)}))`;
  }
  addEventListener("resize", () => size());
  window.VFX = () => ({ st: Object.keys(st), scroll: st.scroll, W, H, style, energy, bass, spec0: spec[0], pal });
  return { reset, start: () => requestAnimationFrame(frame) };
})();
$("cover").addEventListener("load", () => { pal = null; });

/* ================= talking to the desktop ================= */
let stTimer = null;
function pushState() {
  if (!V) return; clearTimeout(stTimer);
  stTimer = setTimeout(() => {
    const t = library[cur];
    V.state({ title: t ? t.title : "", artist: t ? t.artist : "", cover: t && t.cover ? t.cover : "", playing: !live().paused,
      unfinished: library.filter(isUnfinished).length, tracks: library.length, issues: t ? issuesOf(t) : [], style, accent: (pal || {}).a || themeAcc });
  }, 120);
}
decks.forEach(a => { a.addEventListener("play", pushState); a.addEventListener("pause", pushState); });
function hideDeck() { if (V) V.hide(); }
if (V) V.onCmd(c => {
  if (c === "unf") { if (!inDeck()) setLayout("deck"); setSec("unf"); }
  else if (c === "shown") { document.body.classList.remove("dk-in"); void document.body.offsetWidth; document.body.classList.add("dk-in"); }
  else if (c === "play" || c === "pause" || c === "toggle") { if (c === "toggle" || (c === "play") === live().paused) toggle(); }
  else if (c === "tide-open" || c === "tide-closed") tideSet(c === "tide-open");
  else if (ACT[c]) ACT[c]();
  pushState();
});
// keys: Esc hides the deck once nothing else is open; Ctrl+F searches the library
document.addEventListener("keydown", e => {
  if (!inDeck()) return;
  if (e.ctrlKey && e.key === "f") { e.preventDefault(); e.stopImmediatePropagation(); if (sec !== "lib" && sec !== "check") setSec("lib"); $("search").focus(); $("search").select(); return; }
  if (e.key === "Escape") {
    if ($("vmenu").classList.contains("show")) { hideMenu(); e.stopImmediatePropagation(); return; }
    const open = [...document.querySelectorAll(".ovl.show")].some(o => o !== $("errbox"));
    if (!open && !checkMode && !(e.target.tagName === "INPUT" && e.target.type !== "range") && !editing) { e.stopImmediatePropagation(); hideDeck(); }
    return;
  }
  if (e.target.tagName === "INPUT" && e.target.type !== "range") return;
  if (e.code === "KeyU" && !e.ctrlKey) { e.stopImmediatePropagation(); setSec("unf"); }
  if (e.code === "KeyQ" && !e.ctrlKey) { e.stopImmediatePropagation(); setSec("queue"); }
  if (e.code === "Digit1" || e.code === "Digit2" || e.code === "Digit3") { e.stopImmediatePropagation(); setStyle(STYLES[+e.key - 1][0]); }
}, true);
// keep the deck's own volume slider in step
const _setVolume = setVolume;
setVolume = function (v) { const r = _setVolume(v); if ($("vVol")) $("vVol").value = volume; return r; };

/* ================= go ================= */
build();
setStyle(style);
if (DECK_MODE) setLayout("deck");
fx.start();
// covers get checked once the library has loaded
(function waitLib(n) { if (library.length) { checkCovers(); refreshCounts(); nowInfo(); pushState(); } else if (n < 200) setTimeout(() => waitLib(n + 1), 150); })(0);
window.addEventListener("storage", () => {});
/* ================= Tidehouse feed: audio features, the song lights and the theme, ~30 times a second ================= */
let visRev = 1, visSent = 0, tideTimer = 0, tideSig = "", tideBeat = 0, tideThemeSent = null, tideLightsAt = 0;
function tideSet(open) {
  clearInterval(tideTimer); tideTimer = 0; tideSig = ""; tideThemeSent = null; visSent = 0; const b = $("vTide"); if (b) b.classList.toggle("on", open);
  if (open && window.cw && window.cw.th) tideTimer = setInterval(tideTick, 33);
}
function tideTick() {
  const now = performance.now(); if (!inDeck() || document.hidden) listen(now);       // the deck's own loop sleeps while it is hidden
  const a = live(), t = library[cur], s64 = new Array(64);
  for (let i = 0; i < 64; i++) { const f = i / 2, k = Math.min(31, Math.floor(f)), k2 = Math.min(31, k + 1); s64[i] = +(spec[k] + (spec[k2] - spec[k]) * (f - k)).toFixed(3); }
  const high = spec.slice(20).reduce((x, y) => x + y, 0) / 12;
  const p = { spec: s64, bass, energy, high, onset: lastBeat !== tideBeat ? 1 : 0, playing: !a.paused, progress: a.duration ? a.currentTime / a.duration : 0, dur: a.duration || 0,
              id: t ? t.id : "", title: t ? t.title : "", artist: t ? t.artist : "", cover: t && t.cover ? new URL(t.cover, location.href).href : "" };
  tideBeat = lastBeat;
  if (now - tideLightsAt > 2000) {                                                    // the shore: one light per song (sent only when something changed)
    tideLightsAt = now; const unf = library.filter(isUnfinished).length, sig = `${cur}:${library.length}:${favs.size}:${unf}`;
    if (sig !== tideSig) { tideSig = sig; p.lights = library.map((x, i) => ({ id: x.id, fav: favs.has(x.id), unf: isUnfinished(x), playing: i === cur })); }
  }
  if (tideTheme && tideTheme !== tideThemeSent) { tideThemeSent = tideTheme; p.pal = tideTheme.pal; p.theme = tideTheme.id; }
  if (visSent !== visRev) { visSent = visRev; Object.assign(p, { life: { quiet: .5, normal: 1, lively: 1.8 }[VIS.life], reaction: VIS.reaction / 100, tod: VIS.tod, coverPresence: VIS.presence / 100 }); }
  window.cw.th.feed(p);
}
/* ================= the VISUALS panel (a drawer over the list, so the stage stays visible as the preview) ================= */
function visualsPanel() {
  let box = $("vVisBox");
  if (!box) {
    box = el("div", "vvis vbr"); box.id = "vVisBox"; $("deck").append(box);
    box.addEventListener("click", e => e.stopPropagation());
  }
  if (box.classList.contains("show") && !visualsPanel.redraw) { box.classList.remove("show"); return; }
  visualsPanel.redraw = false;
  const seg = (key, opts) => `<div class="vseg">${opts.map(([v, n]) => `<button data-k="${key}" data-v="${v}" class="${VIS[key] === v ? "on" : ""}">${n}</button>`).join("")}</div>`;
  const rng = (key, l, r) => `<div class="vrng"><small>${l}</small><input type="range" min="0" max="100" data-k="${key}" value="${VIS[key]}"><small>${r}</small></div>`;
  box.innerHTML = `<div class="vvis-h"><b>VISUALS</b><small>the stage and Tidehouse; the desktop is not changed</small><button class="vchip icon" id="vVisX">✕</button></div>
    <label class="vrow"><span>Follow system theme</span><input type="checkbox" data-k="follow" ${VIS.follow ? "checked" : ""}></label>
    <div class="vrow col ${VIS.follow ? "off" : ""}"><span>Look</span><div class="vlooks">${Object.entries(LOOKS).map(([k, c]) =>
      `<button data-k="look" data-v="${k}" class="${VIS.look === k ? "on" : ""}" title="${c.name}"><i style="background:rgb(${c.base});border-color:rgb(${c.acc})"><em style="background:rgb(${c.acc})"></em><em style="background:rgb(${c.strong})"></em></i>${c.name}</button>`).join("")}</div></div>
    <div class="vrow"><span>Accent</span><input type="color" data-k="accent" value="${VIS.accent || "#" + themeAcc.map(v => v.toString(16).padStart(2, "0")).join("")}"><button class="vchip" data-reset="accent">${VIS.accent ? "Use the theme's" : "From the theme"}</button></div>
    <div class="vrow col"><span>Colour mix</span>${rng("mix", "Theme", "Cover")}</div>
    <div class="vrow col"><span>Reaction to the music</span>${rng("reaction", "Calm", "Strong")}</div>
    <div class="vrow col"><span>Life</span>${seg("life", [["quiet", "Quiet"], ["normal", "Normal"], ["lively", "Lively"]])}</div>
    <div class="vrow col"><span>Time of day (lit windows)</span>${seg("tod", [["clock", "Real clock"], ["night", "Always night"], ["song", "Follows the song"]])}</div>
    <div class="vrow col"><span>Cover presence</span>${rng("presence", "Small", "Large")}</div>
    <div class="vrow col"><span>Tidehouse</span>${seg("display", [["full", "Full screen"], ["window", "Window"]])}
      <button class="vchip on vtide-open">Open Tidehouse</button><small class="vhint">Tip: on a second monitor, open it there, or move it with Super+Shift+← / →. Esc closes it.</small></div>`;
  box.classList.add("show");
  const set = (k, v) => { VIS[k] = v; pref.set("v.visuals", VIS); visRev++; if (["follow", "look", "accent", "mix"].includes(k)) applyVisuals(); if (k === "presence") stageCover(); fx.reset(); pushState(); };
  $("vVisX").onclick = () => box.classList.remove("show");
  box.querySelectorAll("button[data-k]").forEach(b => b.onclick = () => { set(b.dataset.k, b.dataset.v); visualsPanel.redraw = true; visualsPanel(); });
  box.querySelectorAll("input[data-k]").forEach(i => i.oninput = () => set(i.dataset.k, i.type === "checkbox" ? i.checked : i.type === "range" ? +i.value : i.value));
  box.querySelectorAll("input[type=checkbox][data-k]").forEach(i => i.onchange = () => { visualsPanel.redraw = true; visualsPanel(); });
  box.querySelector("[data-reset]").onclick = () => { set("accent", ""); visualsPanel.redraw = true; visualsPanel(); };
  box.querySelector(".vtide-open").onclick = () => window.cw && window.cw.th && window.cw.th.open(VIS.display);
}
function stageCover() { const st = document.querySelector(".dk-stage"); if (st) st.style.setProperty("--cw-cover", (.7 + VIS.presence / 100 * .6).toFixed(3)); }
stageCover();
window.VDECK = { issuesOf, isUnfinished, noCover, setSec, setStyle, coverState, get sec() { return sec; } };   // for tests
})();
