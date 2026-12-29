/* Coldwave — portable music player (Electron main process).
 * Serves this folder over localhost with HTTP Range support (instant seeking),
 * then opens the player in a frameless-chrome window. No system dependencies:
 * everything needed ships inside this folder. */
"use strict";
const { app, BrowserWindow, ipcMain, dialog } = require("electron");
const http = require("http");
const fs = require("fs");
const path = require("path");

const ROOT = __dirname;
// COLDWAVE_LIBRARY (set by the Vesper launcher, e.g. ~/Music/Coldwave): your songs, covers, videos and Coldwave's own
// lists live there, not in the app folder, so reinstalling or removing the app never touches them. The app's music/,
// covers/ and canvas/ folders become links into the library.
const LIB = process.env.COLDWAVE_LIBRARY ? path.resolve(process.env.COLDWAVE_LIBRARY) : ROOT;
if (LIB !== ROOT) for (const d of ["music", "covers", "canvas"]) {
  try {
    fs.mkdirSync(path.join(LIB, d), { recursive: true });
    const p = path.join(ROOT, d), st = fs.lstatSync(p, { throwIfNoEntry: false });
    if (st && !st.isSymbolicLink()) {                      // a real folder (fresh install): move anything in it to the library first
      for (const f of fs.readdirSync(p)) { const to = path.join(LIB, d, f); if (!fs.existsSync(to)) fs.renameSync(path.join(p, f), to); }
      fs.rmSync(p, { recursive: true, force: true });
    }
    if (!fs.existsSync(p)) fs.symlinkSync(path.join(LIB, d), p, "dir");
  } catch (e) { console.error("library link", d, e.message); }
}
const PREFERRED_PORT = 8765;

/* ---------------- crash log (laptop diagnostics) ---------------- */
function crashLog(kind, err) {
  try {
    const line = `${new Date().toISOString()} [${kind}] ${err && (err.stack || err.message) || err}\n`;
    fs.appendFileSync(path.join(ROOT, "crash.log"), line);
  } catch {}
}
process.on("uncaughtException", e => crashLog("uncaughtException", e));
process.on("unhandledRejection", e => crashLog("unhandledRejection", e));

/* ---------------- single instance ---------------- */
if (!app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }
/* Linux build: Coldwave is part of the Vesper desktop. It runs all session long (started hidden with --background);
   the window is the "deck", a drawer the shell extension slides out next to the rail. Closing only hides it.
   Commands come in as a second launch:  coldwave --deck | --show | --hide | --cmd play|next|prev|toggle|unf|volup|voldn | --quit */
const DECK = process.platform === "linux" && !process.env.COLDWAVE_CLASSIC;
let quitting = false, listenPort = 0;
const CMD_KEY = require("crypto").randomBytes(12).toString("hex");
function handleArgs(argv) {
  const a = argv.slice(1), has = f => a.includes(f), cmdAt = a.findIndex(x => x === "--cmd" || x.startsWith("--cmd="));
  const cmd = cmdAt < 0 ? null : a[cmdAt].includes("=") ? a[cmdAt].split("=")[1] : a[cmdAt + 1];
  if (has("--quit")) { quitting = true; app.quit(); return; }
  if (!win) return;
  if (cmd === "tidehouse") { tide ? tide.close() : tideOpen(); return; }
  if (cmd) { toMain("v-cmd", cmd); if (cmd === "unf" && !win.isVisible()) showDeck(); return; }
  if (has("--hide")) return win.hide();
  if (has("--show") || !DECK) return showDeck();
  if (has("--background")) return;
  win.isVisible() && win.isFocused() ? win.hide() : showDeck();    // --deck, or a plain launch from the menu: toggle
}
function showDeck() { if (!win) return; if (win.isMinimized()) win.restore(); win.show(); win.focus(); }
app.on("second-instance", (e, argv) => { if (mini) mini.close(); handleArgs(argv); });
app.on("before-quit", () => { quitting = true; });

/* Laptops with flaky hybrid GPUs: set COLDWAVE_NOGPU=1 to run without hardware acceleration. */
if (process.env.COLDWAVE_NOGPU) app.disableHardwareAcceleration();
// no usable graphics chip (virtual machines, some old laptops): let WebGL fall back to the software renderer, so Tidehouse
// still draws (slowly; its GPU budget then uses bigger pixels and 30 fps) instead of staying black
app.commandLine.appendSwitch("enable-unsafe-swiftshader");

/* ---------------- MIME types ---------------- */
const MIME = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".json": "application/json", ".mp3": "audio/mpeg", ".m4a": "audio/mp4", ".aac": "audio/aac",
  ".flac": "audio/flac", ".ogg": "audio/ogg", ".opus": "audio/opus", ".wav": "audio/wav",
  ".mp4": "video/mp4", ".webm": "video/webm", ".mov": "video/quicktime",
  ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".gif": "image/gif",
  ".ico": "image/x-icon", ".svg": "image/svg+xml", ".webp": "image/webp",
  ".woff2": "font/woff2", ".txt": "text/plain; charset=utf-8"
};

/* ---------------- static server with Range support ---------------- */
function serve(req, res) {
  let urlPath;
  try { urlPath = decodeURIComponent(new URL(req.url, "http://localhost").pathname); }
  catch { res.writeHead(400).end("bad request"); return; }
  if (urlPath === "/__cmd") {                  // the Vesper rail: /__cmd?k=<key from the state file>&c=deck|show|hide|play|next|prev|unf|...
    const q = new URL(req.url, "http://localhost").searchParams;
    if (!DECK || q.get("k") !== CMD_KEY) { res.writeHead(403).end("no"); return; }
    const c = q.get("c") || "";
    if (c === "deck") handleArgs(["", "--deck"]); else if (c === "show") handleArgs(["", "--show"]); else if (c === "hide") handleArgs(["", "--hide"]);
    else if (c === "quit") handleArgs(["", "--quit"]); else if (/^[a-z]{2,12}$/.test(c)) handleArgs(["", "--cmd", c]);
    res.writeHead(204).end(); return;
  }
  if (urlPath === "/") urlPath = "/player.html";
  const file = path.normalize(path.join(ROOT, urlPath));
  if (!file.startsWith(ROOT)) { res.writeHead(403).end("forbidden"); return; }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404, { "Content-Type": "text/plain" }).end("not found: " + urlPath); return; }
    const type = MIME[path.extname(file).toLowerCase()] || "application/octet-stream";
    const range = req.headers.range;
    if (range) {
      const m = /bytes=(\d*)-(\d*)/.exec(range);
      let start = m && m[1] ? parseInt(m[1], 10) : 0;
      let end = m && m[2] ? parseInt(m[2], 10) : st.size - 1;
      end = Math.min(end, st.size - 1);
      if (start > end || start >= st.size) { res.writeHead(416, { "Content-Range": `bytes */${st.size}` }).end(); return; }
      res.writeHead(206, {
        "Content-Type": type, "Accept-Ranges": "bytes", "Cache-Control": "no-cache",
        "Content-Range": `bytes ${start}-${end}/${st.size}`, "Content-Length": end - start + 1
      });
      // A file can vanish mid-stream (song deleted/renamed while playing) — an unhandled
      // 'error' on the stream used to take down the whole app. End the response instead.
      const rs = fs.createReadStream(file, { start, end });
      rs.on("error", () => { try { res.end(); } catch {} });
      req.on("close", () => rs.destroy());
      rs.pipe(res);
    } else {
      res.writeHead(200, { "Content-Type": type, "Accept-Ranges": "bytes", "Cache-Control": "no-cache", "Content-Length": st.size });
      if (req.method === "HEAD") res.end();
      else { const rs = fs.createReadStream(file); rs.on("error", () => { try { res.end(); } catch {} }); req.on("close", () => rs.destroy()); rs.pipe(res); }
    }
  });
}

/* ---------------- window ---------------- */
let win = null;
function createWindow(port) {
  const work = require("electron").screen.getPrimaryDisplay().workArea;
  win = new BrowserWindow({
    ...(DECK ? { width: 1120, height: Math.max(640, work.height - 24), minWidth: 900, minHeight: 560, frame: false, transparent: true, backgroundColor: "#00000000",
                 show: !process.argv.includes("--background") || !!process.env.COLDWAVE_SHOT }
             : { width: 1280, height: 860, minWidth: 900, minHeight: 560, backgroundColor: "#0d1114" }),
    title: "Coldwave", autoHideMenuBar: true,
    icon: path.join(ROOT, "icon", "icon-256.png"),
    webPreferences: { preload: path.join(ROOT, "preload.js"), contextIsolation: true, nodeIntegration: false, backgroundThrottling: !DECK }
  });
  const testPath = process.env.COLDWAVE_TEST_PATH;   // e.g. /player.html?check=1
  win.loadURL(`http://127.0.0.1:${port}${testPath || (DECK ? "/player.html?deck=1" : "/player.html")}`);
  if (DECK) {
    win.on("close", e => { if (!quitting) { e.preventDefault(); win.hide(); } });
    win.on("show", () => { toMain("v-cmd", "shown"); writeState(); });
    win.on("hide", () => writeState());
  }
  // Test hook (Linux build): COLDWAVE_SHOT=/path.png [COLDWAVE_SHOT_DELAY=ms] saves a screenshot of the window and quits.
  if (process.env.COLDWAVE_SHOT) win.webContents.once("did-finish-load", () => setTimeout(async () => {
    try { if (process.env.COLDWAVE_JS) { const r = await win.webContents.executeJavaScript(process.env.COLDWAVE_JS); console.log("COLDWAVE_JS:", JSON.stringify(r)); await new Promise(z => setTimeout(z, +(process.env.COLDWAVE_JS_WAIT || 1500))); }
      fs.writeFileSync(process.env.COLDWAVE_SHOT, (await win.webContents.capturePage()).toPNG());
      if (process.env.COLDWAVE_STEPS) for (const [js, name] of JSON.parse(fs.readFileSync(process.env.COLDWAVE_STEPS, "utf8"))) {   // test: [[js, shot-name], ...]
        try { const r = await win.webContents.executeJavaScript(js); fs.appendFileSync(process.env.COLDWAVE_SHOT + ".log", `${name}\t${JSON.stringify(r)}\n`); } catch (e) { fs.appendFileSync(process.env.COLDWAVE_SHOT + ".log", `${name}\tERROR ${e.message}\n`); }
        await new Promise(z => setTimeout(z, 900));
        const sw = name.startsWith("tide") && tide ? tide : win;                     // steps named tide* capture the Tidehouse window
        fs.writeFileSync(process.env.COLDWAVE_SHOT.replace(/\.png$/, `-${name}.png`), (await sw.webContents.capturePage()).toPNG());
      } } catch (e) { console.error("shot failed", e); }
    app.exit(0); }, +(process.env.COLDWAVE_SHOT_DELAY || 4000)));
  // Renderer or GPU process dying (common on laptops with hybrid graphics) used to kill the app.
  // Reload the window instead; log it so we can see how often it happens.
  win.webContents.on("render-process-gone", (e, details) => {
    crashLog("render-process-gone", `reason=${details.reason} exitCode=${details.exitCode}`);
    setTimeout(() => { if (win && !win.isDestroyed()) win.reload(); }, 300);
  });
  if (process.env.COLDWAVE_TEST) {
    win.webContents.once("did-finish-load", () => setTimeout(async () => {
      try {
        let extra = "";
        if (process.env.COLDWAVE_PLAYTEST) {
          await win.webContents.executeJavaScript(`document.querySelector('[data-act="play"]').click()`);
          await new Promise(r => setTimeout(r, 3500));
          extra = " | cur=" + await win.webContents.executeJavaScript(`document.querySelector('[data-b="cur"]').textContent`)
            + " playing=" + await win.webContents.executeJavaScript(`!document.querySelector('[data-act="play"] svg use').getAttribute('href').includes('i-play')`);
        }
        const img = await win.webContents.capturePage();
        require("fs").writeFileSync(process.env.COLDWAVE_SHOT || "/tmp/coldwave_shot.png", img.toPNG());
        console.log("COLDWAVE_TEST: screenshot saved, title=" + (await win.webContents.executeJavaScript("document.title")) + extra);
        if (process.env.COLDWAVE_DOMDUMP) {
          const dump = await win.webContents.executeJavaScript(process.env.COLDWAVE_DOMDUMP);
          console.log("COLDWAVE_DOM: " + JSON.stringify(dump));
        }
      } catch (e) { console.error("COLDWAVE_TEST:", e.message); }
      app.quit();
    }, 4000));
  }
  win.webContents.on("did-finish-load", () => { if (mini) win.webContents.send("mini-open", true); });   // reloaded after a crash
  win.on("closed", () => { win = null; if (mini) mini.close(); });
}

app.whenReady().then(() => {
  // GPU/utility process death (hybrid-graphics laptops) → reload instead of a dead app.
  app.on("child-process-gone", (e, details) => {
    crashLog("child-process-gone", `type=${details.type} reason=${details.reason}`);
    if ((details.type === "GPU" || details.type === "Utility") && win && !win.isDestroyed()) setTimeout(() => win.reload(), 300);
  });
  const server = http.createServer(serve);
  let listening = false, tries = 0;
  let busy = 0;
  const start = (port) => { if (!listening) server.listen(port, "127.0.0.1", () => { if (listening) return; listening = true;   // each failed try queued a callback: only the first may open the window
    listenPort = server.address().port; createWindow(listenPort); }); };
  server.on("error", (e) => {
    if (listening) return crashLog("server", e.message);
    // the saved library (localStorage) belongs to http://127.0.0.1:8765 — wait for that port before giving up on it
    if (e.code === "EADDRINUSE") { if (++busy <= 30) setTimeout(() => start(PREFERRED_PORT), 500); else { crashLog("server", "port 8765 busy for 15 s, using a random port (saved library not visible)"); start(0); } }
    else if (++tries < 3) setTimeout(() => start(PREFERRED_PORT), 500);   // transient lock on the port
    else dialog.showErrorBox("Coldwave", "Couldn't start the media server: " + e.message);
  });
  start(PREFERRED_PORT);
});

ipcMain.on("toggle-fullscreen", () => { const w = BrowserWindow.getFocusedWindow() || win; if (w) w.setFullScreen(!w.isFullScreen()); });

ipcMain.on("exit-fullscreen", () => { const w = BrowserWindow.getFocusedWindow() || win; if (w && w.isFullScreen()) w.setFullScreen(false); });

/* ---------------- user-added songs: pick files + save into the app folder ---------------- */
ipcMain.handle("pick-files", async () => {
  const r = await dialog.showOpenDialog(win, {
    title: "Add songs or videos", properties: ["openFile", "multiSelections"],
    filters: [{ name: "Media", extensions: ["mp3", "m4a", "aac", "flac", "ogg", "opus", "wav", "mp4", "webm", "mov"] }]
  });
  if (r.canceled) return [];
  return r.filePaths.map(p => { const b = fs.readFileSync(p); return { name: path.basename(p), data: b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) }; });
});

ipcMain.handle("save-track", (e, t) => {
  const ext = path.extname(t.name || "").toLowerCase() || ".mp3";
  const safe = (t.name || "track").replace(/\.[^.]+$/, "").replace(/[\\/:*?"<>|]+/g, "_").slice(0, 120);
  const uniq = (dir, baseName, fileExt) => { let n = baseName + fileExt, i = 2; while (fs.existsSync(path.join(ROOT, dir, n))) n = `${baseName}-${i++}${fileExt}`; return path.join(dir, n); };
  const out = {};
  if (t.audio) { const rel = uniq("music", safe, ext); fs.writeFileSync(path.join(ROOT, rel), Buffer.from(t.audio)); out.audio = "music/" + path.basename(rel); }
  if (t.video) { const vext = path.extname(t.videoName || "").toLowerCase() === ".webm" ? ".webm" : ".mp4"; const rel = uniq("canvas", safe, vext); fs.writeFileSync(path.join(ROOT, rel), Buffer.from(t.video)); out.canvas = "canvas/" + path.basename(rel); }
  if (t.coverDataUrl && /^data:image\/(jpeg|png);base64,/.test(t.coverDataUrl)) { const rel = uniq("covers", safe, ".jpg"); fs.writeFileSync(path.join(ROOT, rel), Buffer.from(t.coverDataUrl.split(",")[1], "base64")); out.cover = "covers/" + path.basename(rel); }
  return out;
});

/* ---------------- checklist: delete a song's data, keep its name in archive.txt ---------------- */
// archive.txt is plain text for humans — the player never reads it back into the library.
const ARCHIVE = path.join(LIB, "archive.txt");
function relSafe(rel) {                       // resolve inside ROOT only (no traversal)
  if (!rel || typeof rel !== "string") return null;
  const p = path.normalize(path.join(ROOT, rel));
  return p.startsWith(ROOT + path.sep) ? p : null;
}
ipcMain.handle("delete-track", (e, t) => {
  const removed = [];
  for (const key of ["audio", "cover", "canvas"]) {
    const p = relSafe(t && t[key]);
    if (!p || !fs.existsSync(p)) continue;
    try { fs.unlinkSync(p); removed.push(key + ": " + path.basename(p)); } catch (err) { crashLog("delete-track", err.message); }
  }
  let archived = false;
  const title = (t && t.title) || "?", artist = (t && t.artist) || "";
  const name = artist ? `${title} — ${artist}` : title;
  try {
    if (!fs.existsSync(ARCHIVE)) fs.writeFileSync(ARCHIVE, "Coldwave archive — every song that ever lived here\n");
    const lines = fs.readFileSync(ARCHIVE, "utf8").split(/\r?\n/);
    if (!lines.some(l => l.trim() === name || (l.startsWith(name + " |")))) {
      fs.appendFileSync(ARCHIVE, `${name} | ${new Date().toISOString().slice(0, 16).replace("T", " ")}\n`);
      archived = true;
    }
  } catch (err) { crashLog("archive", err.message); }
  return { removed, archived };
});
ipcMain.handle("read-archive", () => { try { return fs.existsSync(ARCHIVE) ? fs.readFileSync(ARCHIVE, "utf8") : ""; } catch { return ""; } });

app.on("window-all-closed", () => app.quit());

/* ---------------- review: saved data, fix list, online lookup ---------------- */
const DATA = path.join(LIB, "coldwave-data.json");
ipcMain.handle("load-data", () => { try { return fs.readFileSync(DATA, "utf8"); } catch { return ""; } });
ipcMain.handle("save-data", (e, s) => { JSON.parse(s); fs.writeFileSync(DATA + ".tmp", s); fs.renameSync(DATA + ".tmp", DATA); });
ipcMain.handle("save-report", (e, s) => { const f = path.join(LIB, "fix-list.txt"); fs.writeFileSync(f, "\ufeff" + String(s)); require("electron").shell.showItemInFolder(f); });

const MEDIA_HOST = /(^|\.)(dzcdn\.net|deezer\.com|mzstatic\.com|apple\.com)$/;
async function getURL(url) {
  const r = await require("electron").net.fetch(url, { signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error("HTTP " + r.status);
  return r;
}
async function getMedia(url) {                // only the two music services' own file servers
  const u = new URL(url); if (u.protocol !== "https:" || !MEDIA_HOST.test(u.hostname)) throw new Error("blocked host");
  return Buffer.from(await (await getURL(u.href)).arrayBuffer());
}
let appleNext = 0;
ipcMain.handle("lookup", async (e, { title, artist }) => {
  const out = [], seen = new Set(); let failed = 0;
  const deezer = async q => {
    const j = await (await getURL("https://api.deezer.com/search?limit=12&q=" + encodeURIComponent(q))).json();
    if (j.error) throw new Error(j.error.message);
    for (const r of j.data || []) if (!seen.has(r.id)) { seen.add(r.id); out.push({ rid: "dz" + r.id, title: r.title, artist: r.artist.name, album: r.album.title, cover: r.album.cover_medium, coverBig: r.album.cover_xl, d: r.duration, preview: r.preview }); }
  };
  try { await deezer(`${title} ${artist}`.trim()); } catch { failed++; }
  if (!out.length) {                          // Apple allows about 20 searches a minute, so it is only the second try
    const wait = appleNext - Date.now(); appleNext = Math.max(Date.now(), appleNext) + 3200; if (wait > 0) await new Promise(r => setTimeout(r, wait));
    try {
      const j = await (await getURL("https://itunes.apple.com/search?media=music&entity=song&limit=12&term=" + encodeURIComponent(`${title} ${artist}`.trim()))).json();
      for (const r of j.results || []) out.push({ rid: "ap" + r.trackId, title: r.trackName, artist: r.artistName, album: r.collectionName, cover: r.artworkUrl100, coverBig: (r.artworkUrl100 || "").replace("100x100", "1000x1000"), d: (r.trackTimeMillis || 0) / 1000, preview: r.previewUrl });
    } catch { if (failed) throw new Error("offline"); }
  }
  return out;
});
ipcMain.handle("fetch-sample", async (e, url) => { const b = await getMedia(url); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); });
/* ---------------- Vesper desktop bridge ---------------- */
const os = require("os");
const THEME_FILE = process.env.COLDWAVE_THEME_FILE || path.join(os.homedir(), ".config", "vesper", "theme.json");   // env: tests only
const STATE_DIR = path.join(process.env.XDG_CACHE_HOME || path.join(os.homedir(), ".cache"), "vesper"), STATE_FILE = path.join(STATE_DIR, "coldwave.json");
const readTheme = () => { try { return JSON.parse(fs.readFileSync(THEME_FILE, "utf8")); } catch { return null; } };
ipcMain.handle("v-theme", readTheme);
if (DECK) fs.watchFile(THEME_FILE, { interval: 1500 }, () => toMain("v-theme", readTheme()));
let lastState = {}, tide = null;   // tide: the Tidehouse window
function writeState(s) {
  if (!DECK) return;
  if (s) lastState = s;
  const out = { ...lastState, port: listenPort, key: CMD_KEY, cover: lastState.cover ? (relSafe(lastState.cover) || "") : "", visible: !!(win && win.isVisible()), tide: !!tide, pid: process.pid, at: Date.now() };
  try { fs.mkdirSync(STATE_DIR, { recursive: true }); fs.writeFileSync(STATE_FILE + ".tmp", JSON.stringify(out), { mode: 0o600 }); fs.renameSync(STATE_FILE + ".tmp", STATE_FILE); } catch {}
}
ipcMain.on("v-state", (e, s) => writeState(s && typeof s === "object" ? s : {}));
ipcMain.on("v-hide", () => { if (win) win.hide(); });
ipcMain.handle("v-pick-image", async () => {
  const r = await dialog.showOpenDialog(win, { title: "Pick a cover picture", properties: ["openFile"], filters: [{ name: "Pictures", extensions: ["jpg", "jpeg", "png", "webp"] }] });
  if (r.canceled || !r.filePaths[0]) return null;
  const b = fs.readFileSync(r.filePaths[0]); return { name: path.basename(r.filePaths[0]), data: b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) };
});
ipcMain.handle("v-save-cover", (e, c) => {
  const b = Buffer.from(c.data), ext = b[0] === 0x89 ? ".png" : b[0] === 0xff ? ".jpg" : b.slice(8, 12).toString() === "WEBP" ? ".webp" : null;
  if (!ext) throw new Error("not a picture");
  const safe = String(c.title || "cover").replace(/[\\/:*?"<>|]+/g, "_").slice(0, 100).trim() || "cover";
  const name = `${safe} [user-${require("crypto").createHash("sha1").update(b).digest("hex").slice(0, 8)}]${ext}`;
  fs.writeFileSync(path.join(ROOT, "covers", name), b); return "covers/" + name;
});
process.on("SIGTERM", () => { quitting = true; app.quit(); setTimeout(() => app.exit(0), 2500).unref(); });   // never hang on stop
app.on("will-quit", () => { try { const o = JSON.parse(fs.readFileSync(STATE_FILE, "utf8")); if (o.pid === process.pid) fs.writeFileSync(STATE_FILE, JSON.stringify({ ...o, playing: false, visible: false, pid: 0, key: "" })); } catch {} });

ipcMain.handle("save-cover", async (e, url) => {
  const b = await getMedia(url), ext = b[0] === 0x89 ? ".png" : b[0] === 0xff ? ".jpg" : null; if (!ext) throw new Error("not a picture");
  const name = "official-" + require("crypto").createHash("sha1").update(b).digest("hex").slice(0, 12) + ext;
  fs.writeFileSync(path.join(ROOT, "covers", name), b); return "covers/" + name;
});

/* ---------------- mini player: small frameless window, always on top ---------------- */
let mini = null, grab = null;
const MINI_MIN = { width: 56, height: 40 }, MINI_FILE = path.join(app.getPath("userData"), "mini.json");
const toMain = (ch, v) => { if (win && !win.isDestroyed()) win.webContents.send(ch, v); };
function miniBounds() {
  const { screen } = require("electron"); let b = null;
  try { b = JSON.parse(fs.readFileSync(MINI_FILE, "utf8")); } catch {}
  if (!b || ![b.x, b.y, b.width, b.height].every(Number.isFinite)) { const a = screen.getPrimaryDisplay().workArea; b = { width: 320, height: 64, x: a.x + a.width - 340, y: a.y + a.height - 84 }; }
  const a = screen.getDisplayMatching(b).workArea;            // a monitor may be gone since last time
  b.width = Math.min(Math.max(b.width, MINI_MIN.width), a.width); b.height = Math.min(Math.max(b.height, MINI_MIN.height), a.height);
  b.x = Math.min(Math.max(b.x, a.x), a.x + a.width - b.width); b.y = Math.min(Math.max(b.y, a.y), a.y + a.height - b.height);
  return b;
}
ipcMain.on("mini-open", () => {
  if (mini || !win) return;
  if (win.isFullScreen()) win.setFullScreen(false);
  mini = new BrowserWindow({
    ...miniBounds(), frame: false, transparent: true, resizable: false, maximizable: false, fullscreenable: false, thickFrame: false, alwaysOnTop: true, show: false,
    title: "Coldwave mini", icon: path.join(ROOT, "icon", "icon-256.png"),
    webPreferences: { preload: path.join(ROOT, "preload.js"), contextIsolation: true, nodeIntegration: false }
  });
  mini.setAlwaysOnTop(true, "screen-saver");                  // above the taskbar and other on-top windows
  mini.loadURL(new URL("/mini.html", win.webContents.getURL()).href);
  mini.once("ready-to-show", () => { if (!mini) return; mini.show(); if (win) win.hide(); });
  mini.webContents.on("render-process-gone", () => { if (mini) mini.close(); });
  mini.on("closed", () => { mini = grab = null; if (win && !win.isDestroyed()) { toMain("mini-open", false); win.show(); win.focus(); } });
});
ipcMain.on("mini-ready", () => toMain("mini-open", true));
/* ---- Tidehouse: the full-screen showpiece window (one per app; the deck feeds it ~30 times a second) ---- */
function tideOpen(mode) {
  if (tide) { tide.show(); tide.focus(); return; }
  const full = mode !== "window";
  if (!win) return;
  // remember the monitor (and, in window mode, the size and place) Tidehouse was on last time
  const TIDE_FILE = path.join(app.getPath("userData"), "tidehouse.json"), { screen } = require("electron");
  let at = {}; try { at = JSON.parse(fs.readFileSync(TIDE_FILE, "utf8")); } catch {}
  const disp = screen.getAllDisplays().find(d => d.id === at.display) || null;
  const inside = b => disp && b && b.x >= disp.bounds.x && b.y >= disp.bounds.y && b.x + b.width <= disp.bounds.x + disp.bounds.width && b.y + b.height <= disp.bounds.y + disp.bounds.height;
  const place = !full && inside(at.win) ? at.win : disp ? { x: disp.bounds.x + Math.max(0, (disp.bounds.width - 1280) >> 1), y: disp.bounds.y + Math.max(0, (disp.bounds.height - 720) >> 1), width: 1280, height: 720 } : { width: 1280, height: 720 };
  tide = new BrowserWindow({ fullscreen: full, ...place, frame: !full, minWidth: 480, minHeight: 270, backgroundColor: "#000000", show: false, title: "Tidehouse", autoHideMenuBar: true,
    icon: path.join(ROOT, "icon", "icon-256.png"), webPreferences: { preload: path.join(ROOT, "preload.js"), contextIsolation: true, nodeIntegration: false } });
  tide.loadURL(new URL("/tidehouse.html", win.webContents.getURL()).href);
  tide.once("ready-to-show", () => { if (tide) { tide.show(); toMain("v-cmd", "tide-open"); writeState(); } });
  tide.webContents.once("did-finish-load", () => setTimeout(() => tide && tide.webContents.executeJavaScript(`(() => { const g = document.createElement("canvas").getContext("webgl2"); if (!g) return "no webgl2"; const e = g.getExtension("WEBGL_debug_renderer_info"); return e ? g.getParameter(e.UNMASKED_RENDERER_WEBGL) : "webgl2"; })()`)
    .then(r => fs.appendFileSync(path.join(ROOT, "crash.log"), `${new Date().toISOString()} tidehouse renderer: ${r}\n`)).catch(() => {}), 1500));
  tide.webContents.on("render-process-gone", () => { if (tide) tide.close(); });
  const keep = () => { try { const b = tide.getBounds(), d = screen.getDisplayMatching(b); const o = { ...at, display: d.id }; if (!tide.isFullScreen()) o.win = b; fs.writeFileSync(TIDE_FILE, JSON.stringify(o)); } catch {} };
  tide.on("close", keep);
  tide.on("closed", () => { tide = null; toMain("v-cmd", "tide-closed"); writeState(); });
}
ipcMain.on("th-open", (e, m) => tideOpen(m));
ipcMain.on("th-close", () => { if (tide) tide.close(); });
ipcMain.on("th-toggle", (e, m) => tide ? tide.close() : tideOpen(m));
ipcMain.on("th-feed", (e, p) => { if (tide && !tide.isDestroyed()) tide.webContents.send("th-feed", p); });
ipcMain.on("mini-close", () => { if (mini) mini.close(); });
ipcMain.on("mini-state", (e, s) => { if (mini && !mini.isDestroyed()) mini.webContents.send("mini-state", s); });
ipcMain.on("mini-cmd", (e, c) => { if (["play", "next", "prev", "volup", "voldn"].includes(c)) toMain("mini-cmd", c); });
ipcMain.on("mini-grab", (e, d) => { if (mini) grab = { d: String(d), at: require("electron").screen.getCursorScreenPoint(), b: mini.getBounds() }; });
ipcMain.on("mini-drag", () => {
  if (!mini || !grab) return;
  const p = require("electron").screen.getCursorScreenPoint(), dx = p.x - grab.at.x, dy = p.y - grab.at.y, { d, b } = grab, r = { ...b };
  if (!d) { r.x += dx; r.y += dy; }
  if (d.includes("e")) r.width = Math.max(MINI_MIN.width, b.width + dx);
  if (d.includes("s")) r.height = Math.max(MINI_MIN.height, b.height + dy);
  if (d.includes("w")) { r.width = Math.max(MINI_MIN.width, b.width - dx); r.x = b.x + b.width - r.width; }
  if (d.includes("n")) { r.height = Math.max(MINI_MIN.height, b.height - dy); r.y = b.y + b.height - r.height; }
  mini.setBounds(r);
});
ipcMain.on("mini-drop", () => { grab = null; if (mini) try { fs.writeFileSync(MINI_FILE, JSON.stringify(mini.getBounds())); } catch {} });
