/**
 * Analysis views over a /api/boss response (SPEC §8): CD ↔ boss mechanic
 * association and the per-kill strip plot. Pure functions, computed in the browser.
 */
import type { BossResponse } from "./schema";
import { spread, type Spread } from "./timeline";
import { killPhaseSpans, type TimeAxis } from "./timeAxis";

// ---------------------------------------------------------------- CD ↔ mechanic

export interface AssocWindow {
  /** A cast up to this long before a mechanic still counts (pre-casting). */
  beforeMs: number;
  /** A cast up to this long after a mechanic counts (reacting). */
  afterMs: number;
}

export const DEFAULT_ASSOC_WINDOW: AssocWindow = { beforeMs: 5000, afterMs: 15_000 };

export interface Association {
  abilityIdx: number;
  name: string;
  /** n-th use of the ability in the fight. */
  nth: number;
  /** Casts closest to this use. */
  casts: number;
  /** casts / all casts of the CD */
  share: number;
  /** Distinct kills contributing. */
  kills: number;
  /** Cast time minus mechanic time (ms); negative = cast before the mechanic. */
  delay: Spread;
}

export interface CdAssociation {
  spellIdx: number;
  name: string;
  spec: string;
  casts: number;
  /** Casts with no considered mechanic inside the window. */
  unmatched: number;
  /** Best matches first. */
  top: Association[];
}

/**
 * For each CD, which boss mechanic (n-th use in the fight) its casts sit
 * closest to, within [-beforeMs, +afterMs]. Reading: "Tranquility: 78 % of the
 * casts 0–4 s after the 2nd X". Only abilities in `abilities` are considered.
 */
export function cdAssociations(
  r: BossResponse,
  spellIdxs: readonly number[],
  abilities: ReadonlySet<number>,
  win: AssocWindow = DEFAULT_ASSOC_WINDOW,
  topN = 3,
): CdAssociation[] {
  // Per kill: events of the considered abilities, with their n-th use in the fight
  const events = new Map<number, Array<{ a: number; nth: number; t: number }>>();
  const counts = new Map<string, number>();
  for (const [k, a, t] of [...r.bossEvents].sort((x, y) => x[2] - y[2])) {
    if (!abilities.has(a)) continue;
    const key = `${k}:${a}`;
    const nth = (counts.get(key) ?? 0) + 1;
    counts.set(key, nth);
    let list = events.get(k);
    if (!list) events.set(k, (list = []));
    list.push({ a, nth, t });
  }

  return spellIdxs.map((spellIdx) => {
    const spell = r.spells[spellIdx]!;
    const groups = new Map<string, { a: number; nth: number; delays: number[]; kills: Set<number> }>();
    let casts = 0;
    let unmatched = 0;
    for (const [k, , s, t] of r.casts) {
      if (s !== spellIdx) continue;
      casts++;
      let best: { a: number; nth: number; d: number } | null = null;
      for (const e of events.get(k) ?? []) {
        const d = t - e.t;
        if (d < -win.beforeMs || d > win.afterMs) continue;
        // Closest wins; on a tie the mechanic before the cast
        if (!best || Math.abs(d) < Math.abs(best.d) || (Math.abs(d) === Math.abs(best.d) && d > best.d)) best = { a: e.a, nth: e.nth, d };
      }
      if (!best) {
        unmatched++;
        continue;
      }
      const key = `${best.a}:${best.nth}`;
      const g = groups.get(key) ?? { a: best.a, nth: best.nth, delays: [], kills: new Set<number>() };
      g.delays.push(best.d);
      g.kills.add(k);
      groups.set(key, g);
    }
    const top = [...groups.values()]
      .map((g) => ({
        abilityIdx: g.a,
        name: r.bossAbilities[g.a]?.name ?? `#${g.a}`,
        nth: g.nth,
        casts: g.delays.length,
        share: casts ? g.delays.length / casts : 0,
        kills: g.kills.size,
        delay: spread(g.delays),
      }))
      .sort((x, y) => y.casts - x.casts || x.nth - y.nth || x.abilityIdx - y.abilityIdx)
      .slice(0, topN);
    return { spellIdx, name: spell.name, spec: spell.spec, casts, unmatched, top };
  });
}

// ---------------------------------------------------------------- strip plot

export interface StripRow {
  kill: number;
  /** Casts of the chosen CD: axis position, healer slot, ms since the pull. */
  casts: Array<{ x: number; slot: number; t: number }>;
  /** Uses of the chosen boss ability (axis positions). */
  boss: Array<{ x: number; t: number }>;
  /** This kill's phases on the axis. */
  phases: Array<{ id: number; from: number; to: number }>;
}

/** One row per kill (in the given order): its casts of one CD, one boss ability and its phases. */
export function stripRows(
  r: BossResponse,
  axis: TimeAxis,
  kills: readonly number[],
  spellIdx: number | null,
  abilityIdx: number | null,
): StripRow[] {
  const fallbackId = r.phases[0]?.id ?? 1;
  return kills.map((k) => {
    const kill = r.kills[k]!;
    const casts = r.casts
      .filter(([ck, , s]) => ck === k && s === spellIdx)
      .map(([, slot, , t]) => ({ x: axis.toX(k, t), slot, t }))
      .sort((a, b) => a.t - b.t);
    const boss = r.bossEvents
      .filter(([bk, a]) => bk === k && a === abilityIdx)
      .map(([, , t]) => ({ x: axis.toX(k, t), t }))
      .sort((a, b) => a.t - b.t);
    const phases = kill.phases.length
      ? killPhaseSpans(kill, fallbackId).map((s) => ({
          id: Number(s.key.split("#")[0]),
          from: axis.toX(k, s.start),
          // the end belongs to the next phase: map the last instant of this one
          to: axis.toX(k, Math.max(s.start, s.end - 1)),
        }))
      : [];
    return { kill: k, casts, boss, phases };
  });
}
