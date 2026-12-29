/* Coldwave preload — bridge for fullscreen, user-added songs, checklist delete/archive. */
"use strict";
const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("cw", {
  toggleFullscreen: () => ipcRenderer.send("toggle-fullscreen"),
  exitFullscreen: () => ipcRenderer.send("exit-fullscreen"),
  pickFiles: () => ipcRenderer.invoke("pick-files"),
  saveTrack: (payload) => ipcRenderer.invoke("save-track", payload),
  deleteTrack: (t) => ipcRenderer.invoke("delete-track", t),
  readArchive: () => ipcRenderer.invoke("read-archive"),
  mini: {
    open: () => ipcRenderer.send("mini-open"), close: () => ipcRenderer.send("mini-close"), ready: () => ipcRenderer.send("mini-ready"),
    state: (s) => ipcRenderer.send("mini-state", s), cmd: (c) => ipcRenderer.send("mini-cmd", c),
    grab: (d) => ipcRenderer.send("mini-grab", d), drag: () => ipcRenderer.send("mini-drag"), drop: () => ipcRenderer.send("mini-drop"),
    onOpen: (f) => ipcRenderer.on("mini-open", (e, v) => f(v)), onState: (f) => ipcRenderer.on("mini-state", (e, s) => f(s)), onCmd: (f) => ipcRenderer.on("mini-cmd", (e, c) => f(c))
  },
  th: {
    open: (m) => ipcRenderer.send("th-open", m), close: () => ipcRenderer.send("th-close"), toggle: (m) => ipcRenderer.send("th-toggle", m),
    feed: (p) => ipcRenderer.send("th-feed", p), onFeed: (f) => ipcRenderer.on("th-feed", (e, p) => f(p))
  },
  loadData: () => ipcRenderer.invoke("load-data"),
  saveData: (s) => ipcRenderer.invoke("save-data", s),
  saveReport: (s) => ipcRenderer.invoke("save-report", s),
  lookup: (q) => ipcRenderer.invoke("lookup", q),
  fetchSample: (u) => ipcRenderer.invoke("fetch-sample", u),
  saveCover: (u) => ipcRenderer.invoke("save-cover", u),
  vesper: {
    theme: () => ipcRenderer.invoke("v-theme"), onTheme: (f) => ipcRenderer.on("v-theme", (e, t) => f(t)),
    state: (s) => ipcRenderer.send("v-state", s), hide: () => ipcRenderer.send("v-hide"),
    onCmd: (f) => ipcRenderer.on("v-cmd", (e, c) => f(c)),
    pickImage: () => ipcRenderer.invoke("v-pick-image"), saveCover: (c) => ipcRenderer.invoke("v-save-cover", c)
  }
});
