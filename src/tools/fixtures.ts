import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const DIR = resolve(process.cwd(), "tests/fixtures");

/** Guarda una respuesta real de WCL como fixture JSON (sin rateLimitData). */
export function saveFixture(name: string, data: unknown): string {
  mkdirSync(DIR, { recursive: true });
  const file = resolve(DIR, `${name}.json`);
  writeFileSync(file, JSON.stringify(data, null, 2) + "\n");
  return file;
}
