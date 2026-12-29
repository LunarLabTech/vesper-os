/* Mini player link: tells the small always-on-top window what is playing and runs its buttons. */
"use strict";
let miniOn = false;
const miniAPI = window.cw && window.cw.mini;
function miniState(showVol) {
  if (!miniOn) return; const t = library[cur], a = live();
  miniAPI.state({ title: t ? t.title : "Nothing playing", artist: t ? t.artist : "", cover: t && t.cover || "", paused: a.paused, pos: a.duration ? Math.min(1, a.currentTime / a.duration) : 0, volume, showVol: !!showVol });
}
function openMini() { if (!miniAPI) return toast("The mini player needs the desktop app"); closeOverlays(); miniAPI.open(); }
if (miniAPI) {
  miniAPI.onOpen(v => { miniOn = v; miniState(); });
  miniAPI.onCmd(c => {
    if (c === "volup" || c === "voldn") { setVolume(volume + (c === "volup" ? .05 : -.05)); return miniState(true); }
    if (ACT[c]) ACT[c](); setTimeout(miniState, 60);
  });
  decks.forEach(d => ["play", "pause", "seeked"].forEach(ev => d.addEventListener(ev, () => miniState())));
  setInterval(miniState, 500);
}
