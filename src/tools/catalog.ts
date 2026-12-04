import { existsSync, readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parse as parseYaml } from "yaml";
import { buildBossCatalog, type BossCatalog } from "../shared/bossCatalog";
import { buildCdCatalog, type CdCatalog } from "../shared/cdCatalog";

/** Loads config/cds.yaml (local tools only; the functions get the catalog bundled in milestone 7). */
export function loadCdCatalog(path = resolve(process.cwd(), "config/cds.yaml")): CdCatalog {
  return buildCdCatalog(parseYaml(readFileSync(path, "utf8")));
}

/** Loads every config/bosses/<encounterId>.yaml, keyed by encounter ID. */
export function loadBossCatalogs(dir = resolve(process.cwd(), "config/bosses")): Map<number, BossCatalog> {
  const out = new Map<number, BossCatalog>();
  if (!existsSync(dir)) return out;
  for (const f of readdirSync(dir).filter((f) => f.endsWith(".yaml")).sort()) {
    const c = buildBossCatalog(parseYaml(readFileSync(resolve(dir, f), "utf8")));
    if (f !== `${c.encounterId}.yaml`) throw new Error(`${f}: file name must be ${c.encounterId}.yaml`);
    out.set(c.encounterId, c);
  }
  return out;
}
