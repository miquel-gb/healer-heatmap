/**
 * Pure analysis behind `pnpm tools discover-boss-abilities` (SPEC §8):
 * crosses the enemy casts with the damage taken per ability over ~10 kills
 * and proposes the abilities for the boss timeline.
 *
 *  - Damage abilities present in most kills become candidates; kind by who
 *    takes the damage (tanks → tank, half the raid or more → raid_damage,
 *    otherwise targeted).
 *  - Each one is timed from the enemy cast with the same name when there is a
 *    consistent one (few casts per kill), else from the damage events.
 *  - Consistent enemy casts that do no damage are proposed as hidden mechanics.
 *  - show: true for raid damage with a meaningful share of the damage taken.
 */
import { DEFAULT_MERGE_S, type BossAbilityKind, type BossEventSource } from "../shared/bossCatalog";

export interface BossSample {
  code: string;
  fightId: number;
  fightStartMs: number;
  durationMs: number;
  /** Player actor IDs (to know the raid size) and the tanks among them. */
  players: number[];
  tanks: number[];
  /** Raw enemy cast events (any type; only `cast` is used). */
  casts: unknown[];
  /** Damage taken per ability and player, from table(dataType: DamageTaken). */
  damage: Array<{ abilityId: number; name: string; playerId: number; total: number }>;
}

export interface BossCandidate {
  id: number;
  name: string;
  source: BossEventSource;
  kind: BossAbilityKind;
  show: boolean;
  /** Fraction of kills where it happened. */
  presence: number;
  /** Mean occurrences per kill (merged like the step does). */
  usesPerKill: number;
  /** Share of all damage taken (0 for mechanics). */
  damageShare: number;
  /** Mean fraction of the raid hit per kill. */
  raidHit: number;
  /** The damage ability ID when timed from a cast with another ID. */
  damageId: number | null;
}

export interface BossCandidateOptions {
  /** Enemy ability names (masterData.abilities). */
  abilityNames: ReadonlyMap<number, string>;
  minPresence?: number; // default 0.6
  minDamageShare?: number; // default 0.01
  showDamageShare?: number; // default 0.03
  /** Above this many casts per kill an ability is spam (add autoattacks…): timed from damage instead. */
  maxCastsPerKill?: number; // default 30
}

const norm = (s: string) => s.trim().toLowerCase();

/** Pure: number of occurrences after merging events closer than `gapMs`. */
export function countWaves(times: readonly number[], gapMs: number): number {
  let n = 0;
  let last = -Infinity;
  for (const t of [...times].sort((a, b) => a - b)) {
    if (t - last > gapMs) n++;
    last = t;
  }
  return n;
}

export function bossCandidates(samples: readonly BossSample[], opts: BossCandidateOptions): BossCandidate[] {
  const minPresence = opts.minPresence ?? 0.6;
  const minShare = opts.minDamageShare ?? 0.01;
  const showShare = opts.showDamageShare ?? 0.03;
  const maxCasts = opts.maxCastsPerKill ?? 30;
  const n = samples.length;
  if (!n) return [];

  // Enemy casts: ability → per-kill occurrences
  const castUses = new Map<number, number[]>();
  samples.forEach((s, i) => {
    const times = new Map<number, number[]>();
    for (const raw of s.casts) {
      const e = raw as { type?: string; abilityGameID?: number; timestamp?: number };
      if (e.type !== "cast" || typeof e.abilityGameID !== "number" || typeof e.timestamp !== "number" || e.abilityGameID <= 0) continue;
      times.set(e.abilityGameID, [...(times.get(e.abilityGameID) ?? []), e.timestamp]);
    }
    for (const [id, ts] of times) {
      const arr = castUses.get(id) ?? new Array<number>(n).fill(0);
      arr[i] = countWaves(ts, DEFAULT_MERGE_S.cast * 1000);
      castUses.set(id, arr);
    }
  });

  // Damage: ability → per kill {total, players hit, tank damage}
  let allDamage = 0;
  const dmg = new Map<number, { name: string; perKill: Array<{ total: number; hit: number; tank: number }> }>();
  samples.forEach((s, i) => {
    const tanks = new Set(s.tanks);
    for (const d of s.damage) {
      allDamage += d.total;
      let a = dmg.get(d.abilityId);
      if (!a) dmg.set(d.abilityId, (a = { name: d.name, perKill: Array.from({ length: n }, () => ({ total: 0, hit: 0, tank: 0 })) }));
      const k = a.perKill[i]!;
      k.total += d.total;
      if (d.total > 0) k.hit++;
      if (tanks.has(d.playerId)) k.tank += d.total;
    }
  });

  const presenceOf = (arr: readonly number[]) => arr.filter((x) => x > 0).length / n;
  const meanPresent = (arr: readonly number[]) => {
    const p = arr.filter((x) => x > 0);
    return p.length ? p.reduce((a, b) => a + b, 0) / p.length : 0;
  };
  const castsByName = new Map<string, number[]>();
  for (const id of castUses.keys()) {
    const name = opts.abilityNames.get(id);
    if (name) castsByName.set(norm(name), [...(castsByName.get(norm(name)) ?? []), id]);
  }

  const out: BossCandidate[] = [];
  const usedCasts = new Set<number>();
  for (const [damageId, a] of dmg) {
    const present = a.perKill.map((k, i) => ({ ...k, raid: Math.max(1, samples[i]!.players.length) })).filter((k) => k.total > 0);
    const presence = present.length / n;
    const total = present.reduce((s, k) => s + k.total, 0);
    const share = allDamage ? total / allDamage : 0;
    if (presence < minPresence || share < minShare) continue;
    const raidHit = present.reduce((s, k) => s + Math.min(1, k.hit / k.raid), 0) / present.length;
    const tankShare = present.reduce((s, k) => s + k.tank, 0) / total;
    const kind: BossAbilityKind = tankShare >= 0.8 ? "tank" : raidHit >= 0.5 ? "raid_damage" : "targeted";

    // Same-named consistent enemy cast with few uses per kill (prefer the fewest)
    const cast = (castsByName.get(norm(a.name)) ?? [])
      .map((id) => ({ id, uses: castUses.get(id)! }))
      .filter((c) => presenceOf(c.uses) >= minPresence && meanPresent(c.uses) <= maxCasts)
      .sort((x, y) => meanPresent(x.uses) - meanPresent(y.uses) || x.id - y.id)[0];
    if (cast) usedCasts.add(cast.id);

    out.push({
      id: cast?.id ?? damageId,
      name: a.name,
      source: cast ? "cast" : "damage",
      kind,
      show: kind === "raid_damage" && share >= showShare,
      presence,
      usesPerKill: cast ? meanPresent(cast.uses) : 0, // unknown for damage (the table has no timing)
      damageShare: share,
      raidHit,
      damageId: cast && cast.id !== damageId ? damageId : null,
    });
  }

  // Consistent enemy casts that are not linked to damage: hidden mechanics (adds, phase changes…).
  // Several IDs often share a name (one per caster/step): keep one per name, the most consistent.
  const namesTaken = new Set(out.map((c) => norm(c.name)));
  const mechanics = [...castUses]
    .filter(([id]) => !usedCasts.has(id))
    .map(([id, uses]) => ({ id, uses, presence: presenceOf(uses), mean: meanPresent(uses) }))
    .sort((a, b) => b.presence - a.presence || a.mean - b.mean || a.id - b.id);
  for (const { id, presence, mean } of mechanics) {
    if (presence < Math.max(minPresence, 0.8) || mean > 10) continue;
    const name = norm(opts.abilityNames.get(id) ?? `#${id}`);
    if (namesTaken.has(name)) continue;
    namesTaken.add(name);
    out.push({
      id,
      name: opts.abilityNames.get(id) ?? `#${id}`,
      source: "cast",
      kind: "mechanic",
      show: false,
      presence,
      usesPerKill: mean,
      damageShare: 0,
      raidHit: 0,
      damageId: null,
    });
  }

  // Deduplicate (two damage abilities linked to the same cast): keep the most damaging
  const best = new Map<string, BossCandidate>();
  for (const c of out) {
    const key = `${c.source}:${c.id}`;
    const prev = best.get(key);
    if (!prev || c.damageShare > prev.damageShare) best.set(key, c);
  }
  return [...best.values()].sort(
    (a, b) => Number(b.show) - Number(a.show) || b.damageShare - a.damageShare || b.presence - a.presence || a.id - b.id,
  );
}

/** Pure: YAML file for config/bosses/<encounterId>.yaml. */
export function bossCandidatesYaml(
  encounter: { id: number; name: string; difficulty: number },
  cands: readonly BossCandidate[],
  header: string[] = [],
): string {
  const lines = [
    `# Boss timeline abilities for ${encounter.name} (SPEC.md §8).`,
    ...header.map((h) => `# ${h}`),
    "# Review: rename, change kind/show, or switch source (cast | debuff | damage). Only show: true is drawn.",
    `encounter: ${encounter.id}`,
    `difficulty: ${encounter.difficulty}`,
    "abilities:",
  ];
  for (const c of cands) {
    const notes = [
      `${Math.round(c.presence * 100)}% of kills`,
      c.damageShare ? `${(c.damageShare * 100).toFixed(1)}% of damage taken` : null,
      c.raidHit ? `hits ${Math.round(c.raidHit * 100)}% of raid` : null,
      c.usesPerKill ? `${c.usesPerKill.toFixed(1)}/kill` : null,
      c.damageId ? `damage id ${c.damageId}` : null,
    ].filter(Boolean);
    lines.push(
      `  - {id: ${c.id}, name: ${JSON.stringify(c.name)}, kind: ${c.kind}, source: ${c.source}, show: ${c.show}}  # ${notes.join(", ")}`,
    );
  }
  return lines.join("\n") + "\n";
}
