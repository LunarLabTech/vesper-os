/* Coldwave song review: finds suspicious songs, walks you through them, compares them with the official release. */
"use strict";
const EDITS = pref.get("edits", {});     // trackId -> { title, artist, cover }
const ONLINE = pref.get("online", {});   // trackId -> { s: "match" | "diff" | "none", title, artist, album, cover, d, my, src, rid }
const ISSUE_KEYS = Object.keys(ISSUES);

/* ---------- saved data: localStorage plus a copy in the app folder, so nothing is lost ---------- */
let bt; function backupData() { if (window.cw && window.cw.saveData) { clearTimeout(bt); bt = setTimeout(() => window.cw.saveData(JSON.stringify({ flags, edits: EDITS, online: ONLINE, favs: [...favs] })), 600); } }
async function restoreData() {
  if (!window.cw || !window.cw.loadData) return;
  try {
    const d = JSON.parse(await window.cw.loadData() || "null"); if (!d) return;
    // what is already in the player wins; the file only fills gaps
    for (const [mine, saved] of [[flags, d.flags], [EDITS, d.edits], [ONLINE, d.online]]) for (const k in saved || {}) if (!mine[k]) mine[k] = saved[k];
    if (!favs.size) (d.favs || []).forEach(x => favs.add(x));
  } catch {}
}
function saveEdits() { pref.set("edits", EDITS); backupData(); }
function applyEdits() { for (const t of library) { const e = EDITS[t.id]; if (!t.orig) t.orig = { title: t.title, artist: t.artist, cover: t.cover }; if (e) Object.assign(t, e); } }

/* ---------- why a song looks suspicious ---------- */
const NO_ARTIST = /^(na|n\/a|unknown( artist)?|)$/i, MESSY = /music video|soundtrack - \d|\bOST\b|_ | _|video footage|⧸|\bMV\b|official (video|audio)|lyrics?\b.*video/i;
function reasonsOf(t) {
  const on = ONLINE[t.id], e = EDITS[t.id] || {};
  let out = ((typeof SUSPECTS !== "undefined" && SUSPECTS[t.id]) || []).filter(([k]) => !(k === "pic" && e.cover) && !(on && on.s === "match" && (k === "song" || k === "ver")));
  if (NO_ARTIST.test(t.artist)) out = [...out, ["artist", 2, "No artist name"]];
  if (MESSY.test(t.title)) out = [...out, ["title", 2, "The name is messy (video title or track number in it)"]];
  if (on && on.s === "diff") out = [...out, ["song", 3, `Sounds different from the official "${on.title}" (yours ${fmt(on.my)}, official ${fmt(on.d)})`]];
  const f = flags[t.id]; if (f && f.i.includes("unknown")) out = [...out, ["unknown", 2, "You marked this one earlier"]];
  return out.sort((a, b) => b[1] - a[1]);
}
const score = t => reasonsOf(t).reduce((n, r) => n + r[1], 0);
const decided = t => { const f = flags[t.id]; return !!f && (f.k || f.i.some(k => k !== "unknown")); };
const FILTERS = {
  suspect: ["Suspicious", t => !decided(t) && score(t) > 0, "Not decided yet and something looks wrong, worst first"],
  flagged: ["To fix", t => !!flags[t.id] && flags[t.id].i.some(k => k !== "unknown"), "Songs you marked with a problem"],
  todo:    ["Undecided", t => !decided(t), "Every song you haven't decided on yet"],
  keep:    ["Good", t => !!flags[t.id] && flags[t.id].k, "Songs you confirmed are right"],
  all:     ["All", () => true, "Every song"],
};
function checkedList() {
  if (!FILTERS[cfilter]) cfilter = "suspect";
  const l = view.filter(i => FILTERS[cfilter][1](library[i]));
  return cfilter === "suspect" ? l.sort((a, b) => score(library[b]) - score(library[a])) : l;
}

/* ---------- decisions ---------- */
function toggleIssue(i, k) {
  const fl = flagOf(i), at = fl.i.indexOf(k);
  if (at >= 0) fl.i.splice(at, 1); else { fl.i.push(k); fl.k = false; if (k !== "unknown") fl.i = fl.i.filter(x => x !== "unknown"); }
  saveFlags();
}
function setGood(i, v) { const fl = flagOf(i); fl.k = v; if (v) fl.i = []; saveFlags(); }

/* ---------- the list ---------- */
const mk = (tag, cls, text, tip) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; if (tip) e.title = tip; return e; };
function checkRow(i) {
  const t = library[i], fl = flags[t.id] || { i: [], k: false }, r = mk("div", "crow" + (fl.i.length ? " flagged" : "") + (fl.k ? " keep" : "")); r.dataset.i = i;
  const img = mk("img"); img.loading = "lazy"; img.decoding = "async"; if (t.cover) img.src = t.cover;
  const m = mk("div", "m"); m.append(mk("div", "t ell", t.title, t.title), mk("div", "a ell", t.artist, t.artist)); r.append(img, m);
  const d = mk("button", "delbtn", undefined, `Delete "${t.title}" and its files (the name goes to the archive)`); d.innerHTML = '<svg><use href="#i-trash"/></svg>'; r.append(d);
  const why = reasonsOf(t); if (why.length && !fl.k) r.append(mk("div", "why", why.map(x => x[2]).join(" · ")));
  const box = mk("span", "issues");
  const ok = mk("button", "isu" + (fl.k ? " on" : ""), "Good", "Everything about this song is right"); ok.dataset.k = "ok"; box.append(ok);
  for (const [k, [label, tip]] of Object.entries(ISSUES)) { const c = mk("button", "isu" + (fl.i.includes(k) ? " on" : ""), label, tip); c.dataset.k = k; box.append(c); }
  r.append(box); return r;
}
function renderChecklist() {
  const frag = document.createDocumentFragment(), bar = mk("div"); bar.id = "cbar";
  const list = checkedList();
  const go = mk("button", "chip go", "Review one by one", "Play each song in this list and decide with one key"); go.onclick = () => list.length ? openReview(list[0]) : toast("Nothing in this list");
  const net = mk("button", "chip", scanning ? "Stop online check" : "Check online", "Compare every song with the official release: sound, name and length. Sends song names to Deezer and Apple Music"); net.id = "netBtn"; net.onclick = scanOnline;
  const rep = mk("button", "chip", "Save fix list", "Write everything you marked to fix-list.txt"); rep.onclick = saveReport;
  bar.append(go, net, rep);
  const br = mk("i"); br.style.flexBasis = "100%"; bar.append(br);
  for (const [f, [label, , tip]] of Object.entries(FILTERS)) {
    const b = mk("button", "chip" + (cfilter === f ? " on" : ""), label, tip); b.dataset.f = f;
    b.onclick = () => { cfilter = f; pref.set("cfilter2", f); renderChecklist(); $("list").scrollTop = 0; }; bar.append(b);
  }
  bar.append(mk("span", "cnt")); frag.append(bar);
  for (const i of list) frag.append(checkRow(i));
  if (!list.length) frag.append(mk("div", "empty", cfilter === "suspect" ? "Nothing suspicious left." : "No songs here."));
  $("list").replaceChildren(frag); bind("count", list.length); checkCounts();
}
function checkCounts() {
  document.querySelectorAll("#cbar [data-f]").forEach(b => { const [label, fn] = FILTERS[b.dataset.f]; b.textContent = `${label} ${library.filter(fn).length}`; });
  const c = document.querySelector("#cbar .cnt"); if (c) c.textContent = scanning ? scanText : `${library.filter(decided).length} of ${library.length} decided`;
}

/* ---------- review: one song at a time ---------- */
let rev = null, sample = new Audio();
const reviewOpen = () => $("revOvl").classList.contains("show");
function openReview(i) {
  const list = checkedList().map(x => library[x]); let at = list.indexOf(library[i]);
  if (at < 0) { list.unshift(library[i]); at = 0; }
  rev = { list, at }; $("revOvl").classList.add("show"); showReview(true);
}
function reviewClosed() { if (!rev) return; commitNames(); rev = null; sample.pause(); $("revOvl").classList.remove("show"); renderList(); }
function commitNames() {
  if (!rev || !$("rvT")) return;
  const t = rev.list[rev.at], title = $("rvT").value.trim(), artist = $("rvA").value.trim(), note = $("rvN").value.trim();
  if (title && (title !== t.title || artist !== t.artist)) {
    EDITS[t.id] = { ...EDITS[t.id], title, artist: artist || "Unknown artist" }; Object.assign(t, EDITS[t.id]);
    const i = library.indexOf(t); if (i >= 0) flagOf(i).i = flagOf(i).i.filter(k => k !== "title" && k !== "artist");
    saveEdits(); saveFlags(); if (i === cur) { bind("title", t.title); bind("artist", t.artist); }
  }
  const i = library.indexOf(t); if (i >= 0 && note !== (flagOf(i).n || "")) { flagOf(i).n = note; saveFlags(); }
}
function step(d) {
  commitNames(); const n = rev.at + d;
  if (n < 0) return; if (n >= rev.list.length) { reviewClosed(); return toast("That was the last one"); }
  rev.at = n; showReview(true);
}
function decide(k) {
  const i = library.indexOf(rev.list[rev.at]); if (i < 0) return;
  if (k === "ok") { setGood(i, true); return step(1); }
  commitNames(); toggleIssue(i, k); showReview(false);
}
function showReview(playIt) {
  const t = rev.list[rev.at], i = library.indexOf(t), fl = flagOf(i), on = ONLINE[t.id], box = $("rev"), top = mk("div", "top"), art = mk("div"), info = mk("div");
  if (playIt) sample.pause();
  const h = mk("h3"); h.append(mk("span", "", `Review ${rev.at + 1} of ${rev.list.length}`)); const x = mk("button", "chip", "Close (Esc)"); x.onclick = reviewClosed; h.append(x);
  const im = mk("img", "art"); if (t.cover) im.src = t.cover; art.append(im);
  if (t.canvas) { const v = mk("video", "art"); v.src = vfile(t.canvas); v.muted = v.loop = v.autoplay = true; art.append(v); }
  const input = (id, val, ph) => { const e = mk("input"); e.type = "text"; e.id = id; e.value = val; e.placeholder = ph; e.setAttribute("aria-label", ph); return e; };
  info.append(input("rvT", t.title, "Song name"), input("rvA", NO_ARTIST.test(t.artist) ? "" : t.artist, "Artist"), mk("div", "file", "File: " + (t.src || t.id).replace(/^music\//, "")));
  const why = reasonsOf(t); why.forEach(w => info.append(mk("div", "reason", w[2])));
  if (!why.length) info.append(mk("div", "file", "Nothing suspicious found."));
  const off = mk("div", "off");
  if (on && on.s !== "none") {
    const oi = mk("img"); if (on.cover) oi.src = on.cover; const tx = mk("div"); tx.style.flex = 1;
    tx.append(mk("b", "", on.title), mk("div", "", `${on.artist} · ${on.album || "single"} · ${fmt(on.d)}`), mk("div", "", on.s === "match" ? "Your file is the same recording" : "Your file sounds different from this"));
    const bs = mk("div", "btns");
    const p = mk("button", "chip", "Play official", "Play the official 30-second sample (O)"); p.id = "rvO"; p.onclick = () => playSample(t);
    const n = mk("button", "chip", "Use this name"); n.onclick = () => { $("rvT").value = on.title; $("rvA").value = on.artist; commitNames(); showReview(false); };
    const c = mk("button", "chip", "Use this cover"); c.onclick = async () => { try { const f = await window.cw.saveCover(on.coverBig || on.cover); EDITS[t.id] = { ...EDITS[t.id], cover: f }; t.cover = f; flagOf(i).i = flagOf(i).i.filter(k => k !== "pic"); saveFlags(); saveEdits(); if (i === cur) showTrack(t); commitNames(); showReview(false); } catch { toast("Couldn't download that cover"); } };
    bs.append(p, n, c); tx.append(bs); off.append(oi, tx);
  } else {
    off.append(mk("span", "", on ? "No official release found for this name." : "Not compared with the official release yet.")); off.append(mk("span", "sp"));
    const b = mk("button", "chip", on ? "Try again" : "Check online"); b.onclick = async () => { commitNames(); b.textContent = "Checking…"; b.disabled = true; try { await checkOne(t); } catch { toast("The online check failed. Are you online?"); } if (rev && rev.list[rev.at] === t) { commitNames(); showReview(false); } }; off.append(b);
  }
  info.append(off); top.append(art, info);
  const iss = mk("div", "iss");
  ISSUE_KEYS.forEach((k, n) => { const b = mk("button", "chip" + (fl.i.includes(k) ? " on" : ""), undefined, ISSUES[k][1]); b.append(mk("kbd", "", n + 1), ISSUES[k][0]); b.onclick = () => decide(k); iss.append(b); });
  const foot = mk("div", "foot"), btn = (label, fn, cls, tip) => { const b = mk("button", "chip " + (cls || ""), label, tip); b.onclick = fn; foot.append(b); };
  btn("← Back", () => step(-1)); btn("Play / pause", toggle, "", "Space"); btn("Skip 20 s", () => hop(20), "", "Jump ahead in the song (J)"); foot.append(mk("span", "sp"));
  btn("All good (Enter)", () => decide("ok"), "good", "Everything is right, go to the next song"); btn("Next →", () => step(1), "", "Go on without marking it good. Problems you marked are kept");
  box.replaceChildren(h, top, iss, input("rvN", fl.n || "", "Note: what should it be? A link to the right song works too"), foot);
  if (playIt && i !== cur) play(i, true, .15); else if (playIt && live().paused) toggle();
}
const hop = s => { const a = live(); if (a.duration) a.currentTime = Math.min(a.duration - 1, a.currentTime + s); };
addEventListener("keydown", e => {
  if (!rev || e.ctrlKey || e.altKey || e.metaKey) return;
  const typing = e.target.tagName === "INPUT" && e.target.type === "text", n = /^(Digit|Numpad)([1-9])$/.exec(e.code);
  if (typing) { if (e.key === "Enter") { e.target.blur(); commitNames(); showReview(false); } if (e.key === "Escape") e.target.blur(); if (e.key === "Enter" || e.key === "Escape") { e.preventDefault(); } e.stopImmediatePropagation(); return; }
  const act = n ? () => ISSUE_KEYS[n[2] - 1] && decide(ISSUE_KEYS[n[2] - 1]) : { Enter: () => decide("ok"), NumpadEnter: () => decide("ok"), ArrowRight: () => step(1), ArrowLeft: () => step(-1), Space: toggle, KeyJ: () => hop(20), KeyO: () => $("rvO") && $("rvO").click(), Escape: reviewClosed }[e.code];
  if (e.code !== "ArrowUp" && e.code !== "ArrowDown" && e.code !== "Tab") { e.stopImmediatePropagation(); if (act) { e.preventDefault(); if (!e.repeat) act(); } }
}, true);
$("revOvl").addEventListener("click", e => { if (e.target === $("revOvl")) reviewClosed(); });
async function playSample(t) {
  if (!sample.paused) { sample.pause(); return; }
  try {
    const hit = (await window.cw.lookup(query(t, ONLINE[t.id].title, ONLINE[t.id].artist))).find(r => r.rid === ONLINE[t.id].rid);
    if (!hit || !hit.preview) return toast("No sample available for this one");
    const buf = await window.cw.fetchSample(hit.preview); if (!rev) return;
    if (!live().paused) toggle(); sample.src = URL.createObjectURL(new Blob([buf])); sample.volume = volume; sample.play();
  } catch { toast("Couldn't load the sample"); }
}

/* ---------- sound fingerprint: is this the same recording as the official sample? ---------- */
const FP_SR = 8000, FP_W = 2048, FP_HOP = 160;
const fpEdges = Array.from({ length: 34 }, (_, k) => Math.floor(300 * Math.pow(2000 / 300, k / 33) * FP_W / FP_SR));
const fpWin = Float32Array.from({ length: FP_W }, (_, n) => .5 - .5 * Math.cos(2 * Math.PI * n / (FP_W - 1)));
const fpCos = Float32Array.from({ length: FP_W / 2 }, (_, k) => Math.cos(2 * Math.PI * k / FP_W)), fpSin = Float32Array.from({ length: FP_W / 2 }, (_, k) => Math.sin(2 * Math.PI * k / FP_W));
const fpRev = Uint16Array.from({ length: FP_W }, (_, i) => { let r = 0; for (let b = 0; b < 11; b++) r |= (i >> b & 1) << (10 - b); return r; });
function fft(re, im) {
  for (let i = 0; i < FP_W; i++) { const j = fpRev[i]; if (j > i) { let q = re[i]; re[i] = re[j]; re[j] = q; q = im[i]; im[i] = im[j]; im[j] = q; } }
  for (let n = 2; n <= FP_W; n <<= 1) { const h = n >> 1, st = FP_W / n; for (let i = 0; i < FP_W; i += n) for (let j = 0, k = 0; j < h; j++, k += st) { const a = i + j, b = a + h, c = fpCos[k], s = -fpSin[k], x = re[b] * c - im[b] * s, y = re[b] * s + im[b] * c; re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y; } }
}
async function fingerprint(buf) {
  const au = await new OfflineAudioContext(1, 1, FP_SR).decodeAudioData(buf), c0 = au.getChannelData(0), c1 = au.numberOfChannels > 1 ? au.getChannelData(1) : c0;
  const F = Math.max(0, Math.floor((c0.length - FP_W) / FP_HOP)), out = new Uint32Array(F), re = new Float32Array(FP_W), im = new Float32Array(FP_W); let prev = new Float32Array(33), now = new Float32Array(33);
  for (let f = 0, t0 = performance.now(); f < F; f++) {
    if (performance.now() - t0 > 12) { await new Promise(r => setTimeout(r)); t0 = performance.now(); }   // keep the player smooth
    for (let n = 0, o = f * FP_HOP; n < FP_W; n++) { re[n] = (c0[o + n] + c1[o + n]) * fpWin[n]; im[n] = 0; }
    fft(re, im);
    for (let b = 0; b < 33; b++) { let e = 1e-9; for (let k = fpEdges[b]; k <= fpEdges[b + 1]; k++) e += re[k] * re[k] + im[k] * im[k]; now[b] = Math.log(e); }
    let w = 0; for (let b = 0; b < 32; b++) if (now[b + 1] - now[b] - prev[b + 1] + prev[b] > 0) w |= 1 << b;
    out[f] = w >>> 0; [prev, now] = [now, prev];
  }
  return { bits: out, dur: au.duration };
}
const pop32 = v => { v -= v >>> 1 & 0x55555555; v = (v & 0x33333333) + (v >>> 2 & 0x33333333); return Math.imul(v + (v >>> 4) & 0x0f0f0f0f, 0x01010101) >>> 24; };
function distance(song, clip) {   // 0 = identical, about 0.45 = unrelated
  let best = 1; const n = clip.length;
  for (let o = 0; o + n <= song.length; o++) { let e = 0, c = 0; for (let i = 1; i < n; i += 4) { e += pop32(song[o + i] ^ clip[i]); c += 32; if (c === 3200 && e / c > .46) break; } if (e / c < best) best = e / c; }
  return best;
}

/* ---------- online check ---------- */
let scanning = false, scanText = "";
const plain = s => s.replace(/\s*[\(\[（【][^\)\]）】]*[\)\]）】]/g, " ").replace(/\s[-–]\s.*(remaster|version|edit|mix|instrumental).*$/i, "").replace(/_/g, " ").trim();
function query(t, title = t.title, artist = t.artist) { return { title: plain(title) || title, artist: NO_ARTIST.test(artist) || artist === "(edit)" ? "" : artist.split(/[\/,&]|\sfeat/)[0].trim() }; }
function rank(t, r, my) {
  const a = norm(plain(t.title)), b = norm(plain(r.title)), q = norm(query(t).artist), w = norm(r.artist), gap = Math.abs(r.d - my);
  const title = a === b ? 3 : a.length > 2 && b.length > 2 && (a.includes(b) || b.includes(a)) ? 1.5 : 0, artist = q && w && (w.includes(q) || norm(t.artist).includes(w)) ? 3 : 0;
  return { title, artist, total: title + artist + (gap < 2 ? 2 : gap < 6 ? 1 : 0) };
}
async function checkOne(t) {
  const file = t.src ? await (await fetch(t.src)).arrayBuffer() : await t.file.arrayBuffer(), mine = await fingerprint(file);
  const hits = (await window.cw.lookup(query(t))).map(r => ({ ...r, m: rank(t, r, mine.dur) })).filter(r => r.m.title || r.m.artist).sort((a, b) => b.m.total - a.m.total);
  let same = null, tried = 0;
  for (const r of hits.slice(0, 4)) {
    if (!r.preview) continue;
    try { const p = await fingerprint(await window.cw.fetchSample(r.preview)); tried++; if (distance(mine.bits, p.bits) < .36) { same = r; break; } } catch {}
  }
  // only call it different when the name AND the artist really are the same song
  const claim = hits.find(r => r.m.title === 3 && r.m.artist && r.preview), r = same || (tried && claim);
  ONLINE[t.id] = r ? { s: same ? "match" : "diff", title: r.title, artist: r.artist, album: r.album, cover: r.cover, coverBig: r.coverBig, d: r.d, my: mine.dur, rid: r.rid } : { s: "none" };
  pref.set("online", ONLINE); backupData();
}
async function scanOnline() {
  if (scanning) { scanning = false; return; }
  if (!window.cw || !window.cw.lookup) return toast("The online check needs the desktop app");
  const todo = library.filter(t => !ONLINE[t.id] && !decided(t) && t.artist !== "(edit)").sort((a, b) => score(b) - score(a));
  if (!todo.length) return toast("Everything has been checked online");
  scanning = true; $("netBtn").textContent = "Stop online check"; let n = 0, bad = 0;
  for (const t of todo) {
    if (!scanning) break;
    scanText = `Checking online: ${++n} of ${todo.length}`; checkCounts();
    try { await checkOne(t); bad = 0; } catch { if (++bad >= 3) { toast("Online check stopped: can't reach the music services"); break; } }
    await new Promise(r => setTimeout(r, 250));
  }
  const c = Object.values(ONLINE); scanning = false;
  if (!bad) toast(`Online: ${c.filter(x => x.s === "match").length} confirmed, ${c.filter(x => x.s === "diff").length} sound different, ${c.filter(x => x.s === "none").length} not found`);
  if (checkMode && !rev) renderChecklist();
}

/* ---------- fix list ---------- */
async function saveReport() {
  const bad = library.filter(FILTERS.flagged[1]); if (!bad.length) return toast("Nothing marked yet");
  const lines = [`Coldwave fix list, ${new Date().toLocaleString()}`, `${bad.length} songs to fix`, ""];
  for (const t of bad) {
    const f = flags[t.id], on = ONLINE[t.id];
    lines.push(`${t.title} — ${t.artist}`, `  Problems: ${f.i.map(k => ISSUES[k] ? ISSUES[k][0] : k).join(", ")}`); if (f.n) lines.push(`  Note: ${f.n}`);
    if (on && on.s !== "none") lines.push(`  Official: ${on.title} — ${on.artist} (${fmt(on.d)})`);
    lines.push(`  Audio: ${t.src || t.id}`); if (t.cover && !t.cover.startsWith("blob:")) lines.push(`  Cover: ${t.cover}`); if (t.canvas) lines.push(`  Banner: ${t.canvas}`); lines.push("");
  }
  if (!window.cw || !window.cw.saveReport) return toast("Saving needs the desktop app");
  try { await window.cw.saveReport(lines.join("\r\n")); toast("Saved fix-list.txt"); } catch { toast("Couldn't save the list"); }
}
