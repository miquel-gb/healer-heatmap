/**
 * Composition helpers over playerDetails. Milestone 3 adds the full signature.
 */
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
