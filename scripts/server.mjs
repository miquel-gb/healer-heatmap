// Local server control shared by the console launcher (scripts/start.mjs) and the
// launcher window (launcher/main.mjs): build if needed, migrate, serve on a fixed port.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
/** Default port. It only changes when you pick another in the launcher (saved in .launcher.json). */
export const DEFAULT_PORT = 8790;
const CONFIG = join(ROOT, ".launcher.json");

/** Ports a normal user can listen on. */
export const validPort = (p) => Number.isInteger(p) && p >= 1024 && p <= 65535;

/** The configured port (default 8790). */
export function getPort() {
  try {
    const p = JSON.parse(readFileSync(CONFIG, "utf8")).port;
    if (validPort(p)) return p;
  } catch {
    // no config yet: default
  }
  return DEFAULT_PORT;
}

/** Saves the port for the next start (launcher window and `pnpm start`). */
export function setPort(port) {
  if (!validPort(port)) throw new Error("The port must be a whole number from 1024 to 65535.");
  let cfg = {};
  try {
    cfg = JSON.parse(readFileSync(CONFIG, "utf8"));
  } catch {
    // new file
  }
  writeFileSync(CONFIG, JSON.stringify({ ...cfg, port }, null, 2) + "\n");
}

/** Address of the app in the browser. */
export const appUrl = (port = getPort()) => `http://healer.localhost:${port}/`;

const bin = {
  tsx: join(ROOT, "node_modules/tsx/dist/cli.mjs"),
  vite: join(ROOT, "node_modules/vite/bin/vite.js"),
  wrangler: join(ROOT, "node_modules/wrangler/bin/wrangler.js"),
};

/**
 * Node binary for the tools. In Electron, process.execPath is Electron itself, and the CLIs
 * misread their arguments under it (yargs detects Electron), so use the system Node there.
 */
const NODE = process.versions.electron ? "node" : process.execPath;
const NODE_ENV = { ...process.env };
delete NODE_ENV.ELECTRON_RUN_AS_NODE;

/** Runs a node script from node_modules; resolves on exit 0, rejects otherwise. Output goes to `out`. */
function run(script, args, out, what) {
  return new Promise((resolve, reject) => {
    const child = spawn(NODE, [script, ...args], { cwd: ROOT, env: NODE_ENV, stdio: ["ignore", "pipe", "pipe"] });
    child.stdout.on("data", (d) => out(String(d)));
    child.stderr.on("data", (d) => out(String(d)));
    child.on("error", (e) => reject(new Error(`${what} could not start (${e.message}). Is Node.js installed?`)));
    child.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`${what} failed (exit code ${code}). See the log.`))));
  });
}

/** Newest modification time (ms) of a file or of every file under a folder. */
function newest(path) {
  if (!existsSync(path)) return 0;
  const st = statSync(path);
  if (!st.isDirectory()) return st.mtimeMs;
  let max = 0;
  for (const name of readdirSync(path)) max = Math.max(max, newest(join(path, name)));
  return max;
}

/** True when this app already answers on the port (another launcher or `pnpm dev --port 8790`). */
export async function serving() {
  try {
    const res = await fetch(`http://127.0.0.1:${getPort()}/api/budget`, { signal: AbortSignal.timeout(1500) });
    const body = await res.json();
    return res.ok && typeof body === "object" && body !== null && "pointsLeft" in body;
  } catch {
    return false;
  }
}

/** True when nothing listens on the port. */
export function portFree(port = getPort()) {
  return new Promise((resolve) => {
    const s = createServer();
    s.once("error", () => resolve(false));
    s.once("listening", () => s.close(() => resolve(true)));
    s.listen(port, "127.0.0.1");
  });
}

/**
 * Checks, rebuilds the web app when its sources changed, and applies the local migrations.
 * `step` reports progress (short text), `out` the tools' output. Throws with a readable message.
 */
export async function prepare({ step, out, rebuild = false }) {
  if (!existsSync(bin.wrangler)) throw new Error("Dependencies are missing: run `pnpm install` first.");
  if (!existsSync(join(ROOT, ".dev.vars"))) {
    throw new Error("No .dev.vars: copy .dev.vars.example to .dev.vars and fill in your Warcraft Logs client.");
  }
  if (!(await portFree())) {
    throw new Error(`Port ${getPort()} is used by another program. Close it or pick another port.`);
  }

  const built = newest(join(ROOT, "dist/index.html"));
  const sources = Math.max(
    newest(join(ROOT, "src/web")),
    newest(join(ROOT, "src/shared")),
    newest(join(ROOT, "config")),
    newest(join(ROOT, "vite.config.ts")),
    newest(join(ROOT, "package.json")),
  );
  if (rebuild || !built || sources > built) {
    step("Generating catalogs…");
    await run(bin.tsx, ["src/tools/index.ts", "gen-catalogs"], out, "Generating catalogs");
    step("Building the web app…");
    await run(bin.vite, ["build", "--logLevel", "warn"], out, "The web build");
  }
  step("Applying database migrations…");
  await run(bin.wrangler, ["d1", "migrations", "apply", "DB", "--local"], out, "The database migration");
}

/** Starts the Pages dev server (Functions + local D1). Output goes to `out`. */
export function startServer(out) {
  const child = spawn(NODE, [bin.wrangler, "pages", "dev", "--port", String(getPort()), "--ip", "127.0.0.1"], {
    cwd: ROOT,
    env: { ...NODE_ENV, FORCE_COLOR: "0" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout.on("data", (d) => out(String(d)));
  child.stderr.on("data", (d) => out(String(d)));
  return child;
}

/** Stops the server and its workerd child (on Windows a plain kill leaves workerd running). */
export function stopServer(child) {
  if (!child || child.exitCode !== null) return;
  if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
  else child.kill("SIGTERM");
}

/** Resolves true once the server answers, false after `ms`. */
export async function waitReady(ms = 60_000) {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    if (await serving()) return true;
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}

/** Opens a URL in the default browser (console launcher; Electron uses shell.openExternal). */
export function openInBrowser(url) {
  const [cmd, args] =
    process.platform === "win32" ? ["cmd", ["/c", "start", '""', url]] : process.platform === "darwin" ? ["open", [url]] : ["xdg-open", [url]];
  spawn(cmd, args, { detached: true, stdio: "ignore", windowsVerbatimArguments: true }).unref();
}

/** Local D1 state (shared by the launcher, `pnpm dev` and `pnpm db:migrate`). */
const D1_DIR = join(ROOT, ".wrangler/state/v3/d1");

/** The local database file, or null when there is none yet. */
function dbFile() {
  const dir = join(D1_DIR, "miniflare-D1DatabaseObject");
  if (!existsSync(dir)) return null;
  const f = readdirSync(dir).find((n) => n.endsWith(".sqlite") && n !== "metadata.sqlite");
  return f ? join(dir, f) : null;
}

/** What the local database holds (read only), or null when it is empty or missing. */
export async function dbStats() {
  const file = dbFile();
  if (!file) return null;
  let bytes = 0;
  for (const n of readdirSync(dirname(file))) bytes += statSync(join(dirname(file), n)).size;
  try {
    const { DatabaseSync } = await import("node:sqlite");
    const db = new DatabaseSync(file, { readOnly: true });
    try {
      const n = (sql) => Number(db.prepare(sql).get()?.n ?? 0);
      return { kills: n("SELECT count(*) AS n FROM kills"), bosses: n("SELECT count(DISTINCT encounter_id) AS n FROM rankings"), bytes };
    } finally {
      db.close();
    }
  } catch {
    return { kills: null, bosses: null, bytes }; // tables missing or file busy: size only
  }
}

/**
 * Deletes the local database (every stored kill, ranking and game catalogue). The server
 * must be stopped; the next start recreates it through the migrations.
 */
export function clearDatabase() {
  try {
    rmSync(D1_DIR, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  } catch (e) {
    const busy = e && typeof e === "object" && "code" in e && (e.code === "EBUSY" || e.code === "EPERM");
    throw new Error(
      busy
        ? "The database is in use by another server (pnpm dev?). Close it and try again."
        : `Could not delete the database: ${e instanceof Error ? e.message : e}`,
    );
  }
}
