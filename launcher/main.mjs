// Launcher window (Electron): starts the local server, shows its state and log in a small
// window and opens the app in the default browser. Closing the window asks whether to
// keep it in the tray (server running) or quit (server stopped); the answer can be remembered.
// Run: pnpm app (or the "Healer heatmap" shortcut / .cmd).
import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, shell, Tray } from "electron";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  appUrl,
  clearDatabase,
  dbStats,
  getPort,
  portFree,
  prepare,
  serving,
  setPort,
  startServer,
  stopServer,
  validPort,
  waitReady,
} from "../scripts/server.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
app.setName("Healer heatmap");
if (process.platform === "win32") app.setAppUserModelId("local.healer-heatmap");
const SMALL = { width: 460, height: 215 };
const WITH_LOG = { width: 640, height: 480 };
const MAX_LOG = 400;
/** HEALER_NO_OPEN=1 keeps the browser closed (testing). */
const AUTO_OPEN = !process.env.HEALER_NO_OPEN;
const ICON = join(HERE, process.platform === "win32" ? "icon.ico" : "icon.png");

/** @type {BrowserWindow | null} */
let win = null;
/** @type {Tray | null} */
let tray = null;
let trayHinted = false;

/** Launcher settings, kept in Electron's user data folder. onClose: ask | tray | quit */
const PREFS_FILE = () => join(app.getPath("userData"), "launcher.json");
let prefs = { onClose: "ask" };
function loadPrefs() {
  try {
    prefs = { ...prefs, ...JSON.parse(readFileSync(PREFS_FILE(), "utf8")) };
  } catch {
    // first run or unreadable: defaults
  }
}
function savePrefs() {
  try {
    writeFileSync(PREFS_FILE(), JSON.stringify(prefs, null, 2));
  } catch {
    // not critical: the choice is just asked again next time
  }
}
/** @type {import("node:child_process").ChildProcess | null} */
let server = null;
/** Bumped by every start/stop: a start that is still preparing gives up when it changes. */
let run = 0;
let quitting = false;
/** starting | running | external | stopped | error */
let state = { status: "starting", text: "Starting…", url: appUrl(), port: getPort() };
const logLines = [];

const send = (channel, payload) => win?.webContents.send(channel, payload);
const up = () => state.status === "running" || state.status === "external";
const setState = (status, text) => {
  state = { ...state, status, text };
  if (process.env.HEALER_DEBUG) console.log(`[state] ${status}: ${text}`);
  send("state", state);
  updateTray();
};
const log = (chunk) => {
  // Strip ANSI colours; wrangler never prints secret values (it shows them as "(hidden)")
  const lines = chunk.replace(/\x1b\[[0-9;]*m/g, "").split(/\r?\n/).filter((l) => l.trim());
  if (!lines.length) return;
  logLines.push(...lines);
  if (logLines.length > MAX_LOG) logLines.splice(0, logLines.length - MAX_LOG);
  send("log", lines);
};
const openApp = () => void shell.openExternal(appUrl());

async function start({ rebuild = false, open = true } = {}) {
  const my = ++run;
  if (await serving()) {
    if (my !== run) return;
    setState(server ? "running" : "external", server ? "Running" : "Already running (started outside this window)");
    if (open && AUTO_OPEN) openApp();
    return;
  }
  setState("starting", "Preparing…");
  try {
    await prepare({ step: (t) => my === run && setState("starting", t), out: log, rebuild });
  } catch (e) {
    if (my === run) setState("error", e instanceof Error ? e.message : String(e));
    return;
  }
  if (my !== run) return; // stopped while preparing
  setState("starting", "Starting the server…");
  const child = startServer(log);
  server = child;
  child.on("exit", (code) => {
    if (server !== child) return;
    server = null;
    if (!quitting) setState("error", `The server stopped (exit code ${code ?? "?"}). See the log.`);
  });
  if (await waitReady()) {
    if (my !== run) return;
    setState("running", "Running");
    if (open && AUTO_OPEN) openApp();
  } else if (server === child) {
    setState("error", "The server did not answer within a minute. See the log.");
  }
}

function stop() {
  run++;
  const old = server;
  server = null;
  stopServer(old);
  if (old) log("[launcher] Server stopped.");
  setState("stopped", "Stopped");
}

function restart(rebuild) {
  const old = server;
  server = null;
  stopServer(old);
  void start({ rebuild, open: false });
}

/** Asks for confirmation, stops the server, deletes the local database and starts again. */
async function clearDb() {
  const parent = win ?? undefined;
  if (state.status === "external") {
    await dialog.showMessageBox(parent, {
      type: "info",
      title: "Healer heatmap",
      message: "The server was started outside this window.",
      detail: "Stop it (for example the pnpm dev console) and start it from here to clear the database.",
    });
    return;
  }
  const stats = await dbStats();
  if (!stats) {
    await dialog.showMessageBox(parent, { type: "info", title: "Healer heatmap", message: "The local database is already empty." });
    return;
  }
  const mb = (stats.bytes / 1024 / 1024).toFixed(1);
  const what =
    stats.kills == null ? `${mb} MB of stored data` : `${stats.kills} stored kills from ${stats.bosses} bosses (${mb} MB)`;
  const { response } = await dialog.showMessageBox(parent, {
    type: "warning",
    title: "Healer heatmap",
    message: "Clear the local database?",
    detail: `This deletes ${what}, plus the cached rankings and game data. Loading them again spends Warcraft Logs points. The server restarts. This cannot be undone.`,
    buttons: ["Clear database", "Cancel"],
    defaultId: 1,
    cancelId: 1,
    noLink: true,
  });
  if (response !== 0) return;

  run++;
  const old = server;
  server = null;
  stopServer(old);
  setState("starting", "Clearing the database…");
  try {
    clearDatabase();
  } catch (e) {
    log(`[launcher] ${e instanceof Error ? e.message : e}`);
    setState("error", e instanceof Error ? e.message : String(e));
    return;
  }
  log(`[launcher] Database cleared (${what}).`);
  void start({ open: false });
}

/** Saves a new port and restarts the server on it. Returns an error message, or null when done. */
async function changePort(port) {
  if (!validPort(port)) return "Use a whole number from 1024 to 65535.";
  const old = getPort();
  if (port === old) return null;
  if (!(await portFree(port))) return `Port ${port} is in use by another program.`;
  run++;
  const running = server;
  server = null;
  stopServer(running);
  try {
    setPort(port);
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
  state = { ...state, url: appUrl(port), port };
  log(`[launcher] Port changed from ${old} to ${port}.`);
  void start({ open: false });
  return null;
}

function showWindow() {
  if (!win) return createWindow();
  win.show();
  if (win.isMinimized()) win.restore();
  win.focus();
}

function updateTray() {
  if (!tray) return;
  const label = { starting: "Starting…", running: "Running", external: "Running (outside)", stopped: "Stopped", error: "Error" }[state.status];
  tray.setToolTip(`Healer heatmap · ${label}`);
  const idle = state.status === "stopped" || state.status === "error";
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: `Healer heatmap · ${label}`, enabled: false },
      { type: "separator" },
      { label: "Open in browser", enabled: up(), click: openApp },
      { label: "Show window", click: showWindow },
      { type: "separator" },
      idle
        ? { label: "Start server", click: () => void start({ open: false }) }
        : { label: "Stop server", enabled: state.status !== "external", click: stop },
      { label: "Restart server", enabled: state.status !== "starting" && state.status !== "external", click: () => restart(false) },
      { type: "separator" },
      {
        label: `Change port (${getPort()})…`,
        click: () => {
          showWindow();
          send("edit-port");
        },
      },
      { label: "Clear database…", enabled: state.status !== "starting", click: () => void clearDb() },
      { type: "separator" },
      {
        label: "Ask what closing the window does",
        type: "checkbox",
        checked: prefs.onClose === "ask",
        click: (item) => {
          prefs.onClose = item.checked ? "ask" : "tray";
          savePrefs();
        },
      },
      { label: "Quit (stops the server)", click: () => app.quit() },
    ]),
  );
}

function hideToTray() {
  win?.hide();
  if (!trayHinted && process.platform === "win32") {
    trayHinted = true;
    tray?.displayBalloon({ title: "Healer heatmap", content: "Still running here. Click the icon to show the window.", iconType: "info" });
  }
}

async function onCloseRequested() {
  if (!win) return;
  let choice = prefs.onClose;
  if (choice === "ask") {
    const running = server !== null || state.status === "starting";
    const { response, checkboxChecked } = await dialog.showMessageBox(win, {
      type: "question",
      title: "Healer heatmap",
      message: "Close Healer heatmap?",
      detail: running
        ? "Keep the server running in the tray, or quit and stop it."
        : "Keep the launcher in the tray, or quit it.",
      buttons: ["Minimize to tray", "Quit", "Cancel"],
      defaultId: 0,
      cancelId: 2,
      noLink: true,
      checkboxLabel: "Remember my choice (change it from the tray menu)",
    });
    if (response === 2) return;
    choice = response === 0 ? "tray" : "quit";
    if (checkboxChecked) {
      prefs.onClose = choice;
      savePrefs();
      updateTray();
    }
  }
  if (choice === "tray") hideToTray();
  else app.quit();
}

function createTray() {
  tray = new Tray(nativeImage.createFromPath(join(HERE, "icon.png")).resize({ width: 16, height: 16 }));
  tray.on("click", showWindow);
  tray.on("double-click", showWindow);
  updateTray();
}

function createWindow() {
  win = new BrowserWindow({
    ...WITH_LOG,
    minWidth: SMALL.width,
    minHeight: SMALL.height,
    maximizable: false,
    fullscreenable: false,
    title: "Healer heatmap",
    backgroundColor: "#1a1b1e",
    icon: ICON,
    autoHideMenuBar: true,
    webPreferences: { preload: join(HERE, "preload.cjs"), contextIsolation: true, sandbox: true },
  });
  win.setMenu(null);
  win.loadFile(join(HERE, "index.html"));
  win.webContents.on("did-finish-load", () => {
    send("state", state);
    send("log", logLines);
  });
  // Links in the window open in the default browser, never inside it
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("http")) void shell.openExternal(url);
    return { action: "deny" };
  });
  // Closing asks: keep running in the tray, or quit and stop the server
  win.on("close", (e) => {
    if (quitting) return;
    e.preventDefault();
    void onCloseRequested();
  });
  win.on("closed", () => (win = null));
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    showWindow();
    if (up()) openApp();
  });

  ipcMain.on("open", openApp);
  ipcMain.on("start", () => void start({ open: false }));
  ipcMain.on("stop", stop);
  ipcMain.on("clear-db", () => void clearDb());
  ipcMain.handle("change-port", (_e, port) => changePort(Number(port)));
  ipcMain.on("restart", (_e, rebuild) => restart(Boolean(rebuild)));
  ipcMain.on("show-log", (_e, show) => {
    if (!win) return;
    const size = show ? WITH_LOG : SMALL;
    win.setSize(size.width, size.height, true);
  });

  app.whenReady().then(() => {
    loadPrefs();
    createTray();
    createWindow();
    void start();
  });
  app.on("window-all-closed", () => app.quit());
  app.on("before-quit", () => {
    quitting = true;
    run++;
    stopServer(server);
    tray?.destroy();
  });
}
