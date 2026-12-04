/**
 * Composition helpers over playerDetails (untyped WCL JSON).
 */
import type { SpecLookupClass } from "../../shared/compFilter";
import { sortHealers } from "../../shared/composition";
import type { KillHealer } from "../../shared/schema";
import { WclPlayerDetails } from "../wcl/schemas";

/** Pure: how many players of a class/spec (by slugs) are in the fight. */
export function countSpec(playerDetailsRaw: unknown, classSlug: string, specSlug: string): number {
  const pd = WclPlayerDetails.parse(playerDetailsRaw).data.playerDetails;
  return [...pd.tanks, ...pd.healers, ...pd.dps].filter(
    (p) => p.type === classSlug && p.specs[0]?.spec === specSlug,
  ).length;
}

/** Pure: healer specs of the fight as "Class-Spec" strings, sorted. */
export function healerSpecs(playerDetailsRaw: unknown): string[] {
  const pd = WclPlayerDetails.parse(playerDetailsRaw).data.playerDetails;
  return pd.healers.map((p) => `${p.type}-${p.specs[0]?.spec ?? "?"}`).sort();
}

/** Main spec of a player: the one WCL saw most often (specs[] carries counts). */
function mainSpec(specs: ReadonlyArray<{ spec: string; count?: number | null }>): string {
  let best: { spec: string; count: number } | null = null;
  for (const s of specs) {
    const c = s.count ?? 0;
    if (!best || c > best.count) best = { spec: s.spec, count: c };
  }
  return best?.spec ?? "?";
}

/**
 * Pure: the healers of a fight (WCL's own role split), with class/spec IDs
 * resolved through gameData.classes by slug (case-insensitive). Unknown slugs
 * keep null IDs, so they count as "extra" healers in an exact check.
 */
export function extractHealers(playerDetailsRaw: unknown, classes: readonly SpecLookupClass[]): KillHealer[] {
  const pd = WclPlayerDetails.parse(playerDetailsRaw).data.playerDetails;
  const healers = pd.healers.map((p): KillHealer => {
    const specSlug = mainSpec(p.specs);
    const cls = classes.find((c) => c.slug.toLowerCase() === p.type.toLowerCase());
    const spec = cls?.specs.find((s) => s.slug.toLowerCase() === specSlug.toLowerCase());
    return {
      actorId: p.id,
      name: p.name,
      classSlug: p.type,
      specSlug,
      classId: cls?.id ?? null,
      specId: spec ? spec.id : null,
    };
  });
  return sortHealers(healers);
}
