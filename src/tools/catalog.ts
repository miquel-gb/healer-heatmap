import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parse as parseYaml } from "yaml";
import { buildCdCatalog, type CdCatalog } from "../shared/cdCatalog";

/** Loads config/cds.yaml (local tools only; the functions get the catalog bundled in milestone 7). */
export function loadCdCatalog(path = resolve(process.cwd(), "config/cds.yaml")): CdCatalog {
  return buildCdCatalog(parseYaml(readFileSync(path, "utf8")));
}
