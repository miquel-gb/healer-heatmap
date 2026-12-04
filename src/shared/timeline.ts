/**
 * Heatmap and boss timeline aggregation over a /api/boss response (SPEC §8).
 * Pure functions: the browser computes everything locally, no API cost.
 * Positions are in TimeAxis units (ms, % of the fight or per-phase columns).
 */
import type { BossResponse } from "./schema";
import type { TimeAxis } from "./timeAxis";

export { fmtTime } from "./timeAxis";

/** Linear-interpolated quantile of an ascending array (p in [0, 1]). */
export function quantile(sorted: readonly number[], p: number): number {
  if (!sorted.length) return NaN;
  const pos = (sorted.length - 1) * p;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (pos - lo);
}

export interface Spread {
  n: number;
  median: number;
  p25: number;
  p75: number;
}

export function spread(values: readonly number[]): Spread {
  const s = [...values].sort((a, b) => a - b);
  return { n: s.length, median: quantile(s, 0.5), p25: quantile(s, 0.25), p75: quantile(s, 0.75) };
}

// ---------------------------------------------------------------- heatmap

export interface HeatmapCell {
  bin: number;
  /** Kills (indices into response.kills) where the CD was cast in this bin. */
  kills: number[];
  /** kills.length / row.n */
  pct: number;
}

export interface HeatmapRow {
  spellIdx: number;
  spec: string;
  name: string;
  /** Kills with at least one healer of this spec (the denominator). */
  n: number;
  /** Total casts of this CD over those kills. */
  casts: number;
  /** Only bins with at least one kill. */
  cells: HeatmapCell[];
}

export interface Heatmap {
  axis: TimeAxis;
  rows: HeatmapRow[];
}

/**
 * One row per catalog CD of a spec present in the kills, grouped by spec;
 * cell value = share of the kills with that spec in which the CD was cast in
 * the bin (several casts in the same kill and bin count once; two healers of
 * the same spec are summed). Rows of CDs never cast are dropped.
 */
export function buildHeatmap(r: BossResponse, axis: TimeAxis): Heatmap {
  const rows: HeatmapRow[] = [];
  const specOrder = new Map(r.specs.map((s, i) => [s, i]));

  const spellsBySpec = r.spells
    .map((s, idx) => ({ s, idx }))
    .filter(({ s }) => specOrder.has(s.spec))
    .sort((a, b) => specOrder.get(a.s.spec)! - specOrder.get(b.s.spec)! || a.idx - b.idx);

  for (const { s, idx } of spellsBySpec) {
    const specIdx = specOrder.get(s.spec)!;
    const n = r.kills.filter((k) => k.healers.includes(specIdx)).length;
    const perBin = new Map<number, Set<number>>();
    let casts = 0;
    for (const [k, , spell, t] of r.casts) {
      if (spell !== idx) continue;
      casts++;
      const b = axis.binOf(axis.toX(k, t));
      let set = perBin.get(b);
      if (!set) perBin.set(b, (set = new Set()));
      set.add(k);
    }
    if (!casts || !n) continue;
    const cells = [...perBin]
      .sort((a, b) => a[0] - b[0])
      .map(([bin, set]) => ({ bin, kills: [...set].sort((a, b) => a - b), pct: set.size / n }));
    rows.push({ spellIdx: idx, spec: s.spec, name: s.name, n, casts, cells });
  }
  return { axis, rows };
}

// ---------------------------------------------------------------- phases

export interface PhaseBand extends Spread {
  id: number;
  name: string;
  intermission: boolean;
  /** Median start of the next phase (or the end of the axis for the last one). */
  end: number;
}

/**
 * Phase start spread across kills in axis units, in phase order. In phase mode
 * the columns are exact (no spread).
 */
export function phaseBands(r: BossResponse, axis: TimeAxis): PhaseBand[] {
  if (axis.mode === "phase") {
    return axis.segments.map((s) => ({
      id: s.id,
      name: s.name,
      intermission: s.intermission,
      n: s.kills,
      median: s.from,
      p25: s.from,
      p75: s.from,
      end: s.to,
    }));
  }
  const starts = new Map<number, number[]>();
  r.kills.forEach((k, ki) => {
    for (const [id, t] of k.phases) starts.set(id, [...(starts.get(id) ?? []), axis.toX(ki, t)]);
  });
  const names = new Map(r.phases.map((p) => [p.id, p]));
  const bands = [...starts]
    .map(([id, xs]) => ({ id, ...spread(xs) }))
    .sort((a, b) => a.median - b.median || a.id - b.id);
  const last = axis.mode === "percent" ? 100 : spread(r.kills.map((k) => k.dur)).median;
  return bands.map((b, i) => ({
    ...b,
    name: names.get(b.id)?.name ?? `Phase ${b.id}`,
    intermission: names.get(b.id)?.intermission ?? false,
    end: bands[i + 1]?.median ?? last,
  }));
}

// ---------------------------------------------------------------- boss abilities

export interface AbilityUse extends Spread {
  /** 1 = first use in the fight (in phase mode: in the phase column), 2 = second… */
  nth: number;
  /** Phase column (phase mode), else 0. */
  segment: number;
}

export interface AbilityTrack {
  abilityIdx: number;
  name: string;
  kind: string;
  show: boolean;
  /** Kills with boss data in which the ability happened at least once. */
  kills: number;
  uses: AbilityUse[];
}

/**
 * Per ability: the n-th occurrence's position spread across kills ("2nd Raid
 * Wipe ≈ 1:42"); in phase mode occurrences are counted per phase column. An
 * occurrence is kept when it happens in at least `minShare` of the kills that
 * have boss data.
 */
export function abilityTracks(r: BossResponse, axis: TimeAxis, minShare = 0.5): AbilityTrack[] {
  const withBoss = r.kills.filter((k) => k.boss).length;
  const minN = Math.max(1, Math.ceil(minShare * withBoss));
  const per = new Map<number, Map<number, number[]>>(); // ability → kill → times
  for (const [k, a, t] of r.bossEvents) {
    let m = per.get(a);
    if (!m) per.set(a, (m = new Map()));
    m.set(k, [...(m.get(k) ?? []), t]);
  }
  const out: AbilityTrack[] = [];
  r.bossAbilities.forEach((ab, a) => {
    const m = per.get(a);
    if (!m) return;
    const groups = new Map<string, { segment: number; nth: number; xs: number[] }>();
    for (const [k, ts] of m) {
      const count = new Map<number, number>();
      for (const t of ts.sort((x, y) => x - y)) {
        const segment = axis.segmentOf(k, t);
        const nth = (count.get(segment) ?? 0) + 1;
        count.set(segment, nth);
        const key = `${segment}:${nth}`;
        const g = groups.get(key) ?? { segment, nth, xs: [] };
        g.xs.push(axis.toX(k, t));
        groups.set(key, g);
      }
    }
    const uses = [...groups.values()]
      .map((g) => ({ nth: g.nth, segment: g.segment, ...spread(g.xs) }))
      .filter((u) => u.n >= minN)
      .sort((x, y) => x.segment - y.segment || x.nth - y.nth);
    if (uses.length) out.push({ abilityIdx: a, name: ab.name, kind: ab.kind, show: ab.show, kills: m.size, uses });
  });
  return out;
}

/** Boss ability uses whose median falls within ±window (axis units) of [from, to). */
export function usesNear(tracks: readonly AbilityTrack[], from: number, to: number, window = 5000) {
  const out: Array<{ name: string; nth: number; median: number }> = [];
  for (const t of tracks) {
    for (const u of t.uses) if (u.median >= from - window && u.median < to + window) out.push({ name: t.name, nth: u.nth, median: u.median });
  }
  return out.sort((a, b) => a.median - b.median);
}

/** "1st", "2nd", "3rd", "4th"… */
export function ordinal(n: number): string {
  const s = n % 100 >= 11 && n % 100 <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th");
  return `${n}${s}`;
}

// ---------------------------------------------------------------- kills

export type KillOrder = "rank" | "date";

/** Kill indices by ranking position (default) or by date, oldest first (closer to progress). */
export function orderKills(r: BossResponse, order: KillOrder): number[] {
  const idx = r.kills.map((_, i) => i);
  return order === "date"
    ? idx.sort((a, b) => r.kills[a]!.date - r.kills[b]!.date || a - b)
    : idx.sort((a, b) => r.kills[a]!.rank - r.kills[b]!.rank || a - b);
}

/** Link to a kill on the WCL website. */
export function killUrl(code: string, fid: number): string {
  return `https://www.warcraftlogs.com/reports/${code}#fight=${fid}`;
}
