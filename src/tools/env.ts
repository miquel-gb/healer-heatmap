import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

/** Reads .dev.vars (KEY=VALUE format) without printing anything. Environment variables win. */
export function loadDevVars(path = resolve(process.cwd(), ".dev.vars")): Record<string, string> {
  const out: Record<string, string> = {};
  if (existsSync(path)) {
    for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
      const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
      if (!m || line.trimStart().startsWith("#")) continue;
      let v = m[2] ?? "";
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
      out[m[1]!] = v;
    }
  }
  for (const k of ["WCL_CLIENT_ID", "WCL_CLIENT_SECRET"]) {
    if (process.env[k]) out[k] = process.env[k]!;
  }
  return out;
}

export function mask(value: string | undefined): string {
  if (!value) return "(empty)";
  return value.length <= 6 ? "***" : `${value.slice(0, 4)}…(${value.length} chars)`;
}
