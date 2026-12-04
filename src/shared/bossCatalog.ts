/**
 * Boss ability catalog (config/bosses/<encounterId>.yaml), already parsed from YAML.
 *
 * Each ability is timed from one kind of WCL event:
 *  - cast:   enemy casts (dataType Casts, hostilityType Enemies)
 *  - debuff: debuffs applied to players (dataType Debuffs, hostilityType Friendlies, applydebuff)
 *  - damage: damage taken by players (dataType DamageTaken, hostilityType Friendlies)
 * Events of the same ability closer than `merge_s` are one occurrence ("wave"),
 * e.g. a debuff applied to 20 players or a pulse hitting the whole raid.
 */
import { z } from "zod";
import { fnv1a } from "./cdCatalog";

export const BossEventSource = z.enum(["cast", "debuff", "damage"]);
export type BossEventSource = z.infer<typeof BossEventSource>;

export const BossAbilityKind = z.enum(["raid_damage", "tank", "targeted", "adds", "mechanic"]);
export type BossAbilityKind = z.infer<typeof BossAbilityKind>;

/** Default merge window per source (s). */
export const DEFAULT_MERGE_S: Record<BossEventSource, number> = { cast: 1, debuff: 3, damage: 3 };

export const BossCatalogFile = z.object({
  encounter: z.number().int().positive(),
  difficulty: z.number().int().nullish(),
  abilities: z.array(
    z.object({
      id: z.number().int().positive(),
      name: z.string(),
      kind: BossAbilityKind,
      source: BossEventSource,
      show: z.boolean().default(true),
      merge_s: z.number().nonnegative().optional(),
    }),
  ),
});

export interface BossAbility {
  id: number;
  name: string;
  kind: BossAbilityKind;
  source: BossEventSource;
  show: boolean;
  mergeS: number;
}

export interface BossCatalog {
  encounterId: number;
  difficulty: number | null;
  abilities: BossAbility[];
  /** Fingerprint of what is fetched (source, id, merge): stored events are stale when it changes. */
  version: string;
}

/** Pure: parsed YAML object → catalog. Throws on invalid shape or a duplicated (source, id). */
export function buildBossCatalog(raw: unknown): BossCatalog {
  const file = BossCatalogFile.parse(raw);
  const seen = new Set<string>();
  const abilities = file.abilities.map((a): BossAbility => {
    const key = `${a.source}:${a.id}`;
    if (seen.has(key)) throw new Error(`Ability ${key} listed twice for encounter ${file.encounter}`);
    seen.add(key);
    return { id: a.id, name: a.name, kind: a.kind, source: a.source, show: a.show, mergeS: a.merge_s ?? DEFAULT_MERGE_S[a.source] };
  });
  const fingerprint = abilities
    .map((a) => `${a.source}:${a.id}:${a.mergeS}`)
    .sort()
    .join(",");
  return { encounterId: file.encounter, difficulty: file.difficulty ?? null, abilities, version: fnv1a(fingerprint) };
}

/** Ability IDs of a catalog for one source. */
export function idsBySource(catalog: Pick<BossCatalog, "abilities">, source: BossEventSource): number[] {
  return [...new Set(catalog.abilities.filter((a) => a.source === source).map((a) => a.id))].sort((a, b) => a - b);
}
