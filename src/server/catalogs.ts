/**
 * Catalogs available to the functions (bundled from config/*.yaml by `pnpm gen:catalogs`).
 */
import { buildBossCatalog, type BossCatalog } from "../shared/bossCatalog";
import { buildCdCatalog, type CdCatalog } from "../shared/cdCatalog";
import { BOSS_YAMLS, CDS_YAML } from "./generated/catalogs";

let cached: { cds: CdCatalog; bosses: Map<number, BossCatalog> } | null = null;

export function bundledCatalogs(): { cds: CdCatalog; bosses: Map<number, BossCatalog> } {
  if (!cached) {
    const bosses = new Map<number, BossCatalog>();
    for (const raw of BOSS_YAMLS) {
      const c = buildBossCatalog(raw);
      bosses.set(c.encounterId, c);
    }
    cached = { cds: buildCdCatalog(CDS_YAML), bosses };
  }
  return cached;
}
