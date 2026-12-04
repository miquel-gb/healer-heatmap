import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const DIR = resolve(process.cwd(), "tests/fixtures");

/** Saves a real WCL response as a JSON fixture (without rateLimitData). */
export function saveFixture(name: string, data: unknown): string {
  mkdirSync(DIR, { recursive: true });
  const file = resolve(DIR, `${name}.json`);
  writeFileSync(file, JSON.stringify(data, null, 2) + "\n");
  return file;
}
