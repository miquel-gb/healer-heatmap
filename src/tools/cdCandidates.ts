/**
 * Pure analysis behind `pnpm tools discover-cds` (SPEC §6): from all the
 * casts of the healers in a few kills, propose cooldown candidates per spec.
 *
 * A spell is a candidate for a spec when, over the sampled healer-kills of
 * that spec, it is
 *  - used regularly (presence >= minPresence),
 *  - used rarely (consecutive casts of the same healer >= minIntervalS apart,
 *    and at most one cast per minIntervalS on average),
 *  - not shared by several classes (potions, healthstones, trinkets, racials…).
 * The result is a proposal for a human to review before it goes to cds.yaml.
 */
import { specLabel } from "../shared/composition";
import type { CdSpell } from "../shared/cdCatalog";
import type { KillHealer } from "../shared/schema";

export interface SampledKill {
  code: string;
  fightId: number;
  fightStartMs: number;
  durationMs: number;
  healers: KillHealer[];
  /** Class slug of every player actor (healers and others). */
  actorClass: ReadonlyMap<number, string>;
  /** Raw friendly cast events (any type; filtered here). */
  events: readonly unknown[];
}

export interface CdCandidate {
  spec: string;
  spellId: number;
  name: string;
  icon: string | null;
  /** Healer-kills of this spec in the sample. */
  samples: number;
  /** Fraction of those healer-kills where the spell was cast. */
  presence: number;
  /** Mean casts per healer-kill, among those that cast it. */
  usesPerKill: number;
  /** Shortest gap between two casts of the same healer (s); null if never cast twice. */
  minIntervalS: number | null;
  /** Classes that cast the spell in the sample (1 = class spell). */
  classes: string[];
  kind: CdSpell["kind"];
  inCatalog: boolean;
  /** Empty for a candidate; reasons for a rejected spell. */
  rejected: string[];
}

export interface CandidateOptions {
  minPresence?: number; // default 0.4
  minIntervalS?: number; // default 60
  abilities: ReadonlyMap<number, { name: string; icon?: string | null }>;
  catalogIds?: ReadonlySet<number>;
}

interface Cast {
  source: number;
  target: number | null;
  spell: number;
  t: number;
}

function readCast(raw: unknown): Cast | null {
  if (!raw || typeof raw !== "object") return null;
  const e = raw as Record<string, unknown>;
  if (e.type !== "cast") return null;
  const source = e.sourceID, spell = e.abilityGameID, t = e.timestamp;
  if (typeof source !== "number" || typeof spell !== "number" || typeof t !== "number" || spell <= 0) return null;
  return { source, spell, t, target: typeof e.targetID === "number" ? e.targetID : null };
}

/** Pure: guess the kind from targets: no target → raid, self → personal, other player → external. */
export function guessKind(casts: ReadonlyArray<{ source: number; target: number | null }>): CdSpell["kind"] {
  let raid = 0, self = 0, other = 0;
  for (const c of casts) {
    if (c.target == null || c.target < 0) raid++;
    else if (c.target === c.source) self++;
    else other++;
  }
  if (other > raid && other > self) return "external";
  if (self > raid && self > other) return "personal";
  return "raid_cd";
}

export function cdCandidates(kills: readonly SampledKill[], opts: CandidateOptions): CdCandidate[] {
  const minPresence = opts.minPresence ?? 0.4;
  const minIntervalMs = (opts.minIntervalS ?? 60) * 1000;

  // Classes casting each spell, over every player of every kill
  const spellClasses = new Map<number, Set<string>>();
  // spec → spell → per healer-kill casts
  const bySpec = new Map<string, { samples: number; spells: Map<number, Cast[][]> }>();

  for (const k of kills) {
    const casts = k.events.map(readCast).filter((c): c is Cast => c !== null);
    for (const c of casts) {
      const cls = k.actorClass.get(c.source);
      if (!cls) continue; // pets, NPCs
      let set = spellClasses.get(c.spell);
      if (!set) spellClasses.set(c.spell, (set = new Set()));
      set.add(cls);
    }
    for (const h of k.healers) {
      const spec = specLabel(h);
      let s = bySpec.get(spec);
      if (!s) bySpec.set(spec, (s = { samples: 0, spells: new Map() }));
      s.samples++;
      const mine = new Map<number, Cast[]>();
      for (const c of casts) {
        if (c.source !== h.actorId) continue;
        const list = mine.get(c.spell) ?? [];
        list.push(c);
        mine.set(c.spell, list);
      }
      for (const [spell, list] of mine) {
        const all = s.spells.get(spell) ?? [];
        all.push(list.sort((a, b) => a.t - b.t));
        s.spells.set(spell, all);
      }
    }
  }

  const out: CdCandidate[] = [];
  for (const [spec, s] of bySpec) {
    for (const [spellId, perKill] of s.spells) {
      const total = perKill.reduce((n, l) => n + l.length, 0);
      let minGap: number | null = null;
      for (const l of perKill) {
        for (let i = 1; i < l.length; i++) {
          const gap = l[i]!.t - l[i - 1]!.t;
          if (minGap === null || gap < minGap) minGap = gap;
        }
      }
      const presence = perKill.length / s.samples;
      const classes = [...(spellClasses.get(spellId) ?? [])].sort();
      const rejected: string[] = [];
      if (presence < minPresence) rejected.push(`presence ${Math.round(presence * 100)}%`);
      if (minGap !== null && minGap < minIntervalMs) rejected.push(`recast after ${Math.round(minGap / 1000)}s`);
      if (classes.length > 1) rejected.push(`shared by ${classes.join(", ")}`);
      const ab = opts.abilities.get(spellId);
      out.push({
        spec,
        spellId,
        name: ab?.name ?? `#${spellId}`,
        icon: ab?.icon ?? null,
        samples: s.samples,
        presence,
        usesPerKill: total / perKill.length,
        minIntervalS: minGap === null ? null : Math.round(minGap / 1000),
        classes,
        kind: guessKind(perKill.flat()),
        inCatalog: opts.catalogIds?.has(spellId) ?? false,
        rejected,
      });
    }
  }
  return out.sort((a, b) => (a.spec < b.spec ? -1 : a.spec > b.spec ? 1 : 0) || b.presence - a.presence || a.spellId - b.spellId);
}

/**
 * Pure: cooldown estimate from the shortest observed gap: nearest 30 s from
 * 90 s up, nearest 10 s below (casts are rarely exactly on cooldown).
 */
export function roundCd(gapS: number): number {
  return gapS >= 75 ? Math.max(90, Math.round(gapS / 30) * 30) : Math.max(10, Math.round(gapS / 10) * 10);
}

/** Pure: YAML proposal (accepted candidates only), same shape as config/cds.yaml. */
export function candidatesYaml(cands: readonly CdCandidate[]): string {
  const lines: string[] = [];
  let spec = "";
  for (const c of cands) {
    if (c.rejected.length) continue;
    if (c.spec !== spec) {
      spec = c.spec;
      lines.push(`${spec}:`);
    }
    const cd = c.minIntervalS === null ? "?" : roundCd(c.minIntervalS); // "?" = never recast: fill in the base cooldown
    lines.push(
      `  - {id: ${c.spellId}, name: ${JSON.stringify(c.name)}, cd: ${cd}, kind: ${c.kind}}` +
        `  # presence ${Math.round(c.presence * 100)}%, ${c.usesPerKill.toFixed(1)}/kill${c.minIntervalS === null ? ", never recast" : ""}${c.inCatalog ? "" : " · NEW"}`,
    );
  }
  return lines.join("\n") + "\n";
}
