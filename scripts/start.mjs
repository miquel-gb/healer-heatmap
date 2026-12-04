#!/usr/bin/env node
// Console launcher: builds the web app if it changed, applies the local D1 migrations,
// starts the Pages dev server (port 8790 unless changed in the launcher window) and opens the browser.
// Usage: node scripts/start.mjs [--rebuild] [--no-open]
// (The launcher window is launcher/main.mjs; both share scripts/server.mjs.)
import { appUrl, getPort, openInBrowser, prepare, serving, startServer, stopServer, waitReady } from "./server.mjs";

const PORT = getPort();
const URL = appUrl(PORT);

const args = process.argv.slice(2);
const log = (msg) => console.log(`\x1b[36m[healer]\x1b[0m ${msg}`);
const open = () => {
  if (args.includes("--no-open")) return;
  openInBrowser(URL);
  log(`Opened ${URL}`);
};

async function main() {
  if (await serving()) {
    log(`Already running on port ${PORT}.`);
    open();
    return;
  }
  try {
    await prepare({ step: log, out: (s) => process.stdout.write(s), rebuild: args.includes("--rebuild") });
  } catch (e) {
    console.error(`\x1b[31m[healer]\x1b[0m ${e instanceof Error ? e.message : e}`);
    process.exit(1);
  }

  log(`Starting the server on port ${PORT}… (close this window or press Ctrl+C to stop it)`);
  const server = startServer((s) => process.stdout.write(s));
  server.on("exit", (code) => process.exit(code ?? 0));
  const stop = () => stopServer(server);
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);

  if (await waitReady()) open();
  else log(`The server did not answer within a minute; open ${URL} by hand when it is ready.`);
}

void main();
