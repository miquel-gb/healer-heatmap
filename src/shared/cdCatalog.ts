/**
 * Healer cooldown catalog (config/cds.yaml), already parsed from YAML.
 * Keys are spec labels "<class slug>-<spec slug>" (same as the composition signature).
 */
import { z } from "zod";

export const CdKind = z.enum(["raid_cd", "external", "personal", "utility"]);

export const CdCatalogFile = z.record(
  z.string().regex(/^[A-Za-z]+-[A-Za-z]+$/, "key must be <ClassSlug>-<SpecSlug>"),
  z.array(
    z.object({
      id: z.number().int().positive(),
      name: z.string(),
      cd: z.number().positive(),
      kind: CdKind,
    }),
  ),
);

export interface CdSpell {
  id: number;
  name: string;
  cd: number; // seconds
  kind: z.infer<typeof CdKind>;
  spec: string; // "Druid-Restoration"
}

export interface CdCatalog {
  spells: CdSpell[];
  /** Sorted unique spell IDs (what the WCL filter asks for). */
  ids: number[];
  /** Short fingerprint of `ids`: stored casts are stale when it changes. */
  version: string;
}

/** Pure: parsed YAML object → catalog. Throws on invalid shape or a spell listed twice for a spec. */
export function buildCdCatalog(raw: unknown): CdCatalog {
  const file = CdCatalogFile.parse(raw ?? {});
  const spells: CdSpell[] = [];
  for (const [spec, list] of Object.entries(file)) {
    const seen = new Set<number>();
    for (const s of list) {
      if (seen.has(s.id)) throw new Error(`Spell ${s.id} listed twice for ${spec}`);
      seen.add(s.id);
      spells.push({ ...s, spec });
    }
  }
  const ids = [...new Set(spells.map((s) => s.id))].sort((a, b) => a - b);
  return { spells, ids, version: fnv1a(ids.join(",")) };
}

/** WCL filterExpression selecting the catalog spells. */
export function castsFilterExpression(ids: readonly number[]): string {
  if (ids.length === 0) throw new Error("Empty cooldown catalog");
  return `ability.id IN (${ids.join(", ")})`;
}

/** 32-bit FNV-1a as 8 hex chars. */
export function fnv1a(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}
