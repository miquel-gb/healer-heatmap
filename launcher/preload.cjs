// Bridge between the launcher window and the main process (only these calls are exposed).
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("launcher", {
  open: () => ipcRenderer.send("open"),
  start: () => ipcRenderer.send("start"),
  stop: () => ipcRenderer.send("stop"),
  clearDb: () => ipcRenderer.send("clear-db"),
  changePort: (port) => ipcRenderer.invoke("change-port", port),
  onEditPort: (fn) => ipcRenderer.on("edit-port", () => fn()),
  restart: (rebuild) => ipcRenderer.send("restart", rebuild),
  showLog: (show) => ipcRenderer.send("show-log", show),
  onState: (fn) => ipcRenderer.on("state", (_e, s) => fn(s)),
  onLog: (fn) => ipcRenderer.on("log", (_e, lines) => fn(lines)),
});
