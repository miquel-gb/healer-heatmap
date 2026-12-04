import type { Zone, ZonesResponse } from "../shared/schema";

/**
 * Raids worth listing: 3+ bosses and a raid-sized difficulty. This drops
 * Mythic+ (5-player), Arena, Delves, "Complete Raid" zones (one full-clear
 * encounter) and test zones without bosses. Current (not frozen) raids first.
 */
export function listRaids(z: ZonesResponse): Zone[] {
  return z.expansions
    .flatMap((e) => e.zones)
    .filter((x) => x.encounters.length >= 3 && x.difficulties.some((d) => d.sizes.some((s) => s >= 10)))
    .sort((a, b) => Number(a.frozen) - Number(b.frozen) || b.id - a.id);
}

const TEST_ZONE = /\((PTR|Beta)\)|\bBeta\b/i;

/** Default raid: the current one with the most bosses, ignoring PTR/Beta copies. */
export function defaultRaid(raids: readonly Zone[]): Zone | null {
  const live = raids.filter((r) => !r.frozen);
  const pool = live.filter((r) => !TEST_ZONE.test(r.name));
  const from = pool.length ? pool : live.length ? live : raids;
  return [...from].sort((a, b) => b.encounters.length - a.encounters.length || b.id - a.id)[0] ?? null;
}
