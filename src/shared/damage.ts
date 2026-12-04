/**
 * Average raid damage taken per axis bin (milestone 11 extra), from each
 * kill's WCL damage-taken curve (kills[].dmg). Pure, works in every time mode.
 *
 * Per kill: mean DTPS of its samples whose midpoint falls in the bin. Across
 * kills: mean and quartiles over the kills that cover the bin (a kill that
 * ended earlier, or never reached that phase, does not pull the mean down).
 */
import type { BossResponse } from "./schema";
import type { TimeAxis } from "./timeAxis";
import { quantile } from "./timeline";

export interface DamageBin {
  bin: number;
  from: number;
  to: number;
  /** Damage taken per second: mean over the kills covering the bin, and its quartiles. */
  mean: number;
  p25: number;
  p75: number;
  /** Kills that cover the bin. */
  kills: number;
}

export function damageCurve(r: BossResponse, axis: TimeAxis): DamageBin[] {
  const perBin = new Map<number, number[]>();
  r.kills.forEach((k, ki) => {
    const d = k.dmg;
    if (!d?.v.length) return;
    const sums = new Map<number, { s: number; n: number }>();
    d.v.forEach((v, i) => {
      const t = d.t0 + (i + 0.5) * d.step;
      if (t >= k.dur) return;
      const b = axis.binOf(axis.toX(ki, t));
      const acc = sums.get(b) ?? { s: 0, n: 0 };
      acc.s += v;
      acc.n++;
      sums.set(b, acc);
    });
    for (const [b, { s, n }] of sums) {
      const list = perBin.get(b) ?? [];
      list.push(s / n);
      perBin.set(b, list);
    }
  });
  return [...perBin]
    .sort((a, b) => a[0] - b[0])
    .map(([bin, values]) => {
      const s = [...values].sort((a, b) => a - b);
      const b = axis.bins[bin]!;
      return {
        bin,
        from: b.from,
        to: b.to,
        mean: s.reduce((a, v) => a + v, 0) / s.length,
        p25: quantile(s, 0.25),
        p75: quantile(s, 0.75),
        kills: s.length,
      };
    });
}

/** Kills of the response that carry a damage curve. */
export function killsWithDamage(r: BossResponse): number {
  return r.kills.filter((k) => k.dmg?.v.length).length;
}

/** "1.23M" / "850K" */
export function fmtDps(v: number): string {
  if (v >= 1e6) return `${(v / 1e6).toFixed(v >= 1e7 ? 1 : 2)}M`;
  if (v >= 1e3) return `${Math.round(v / 1e3)}K`;
  return String(Math.round(v));
}

/**
 * The `n` highest local maxima of the mean curve, at least `minGap` bins
 * apart (highest first). Only bins covered by at least half of the kills
 * with a curve count, so a lone long kill does not make a "peak".
 */
export function damagePeaks(curve: readonly DamageBin[], n = 5, minGap = 3): DamageBin[] {
  const most = Math.max(0, ...curve.map((d) => d.kills));
  const ok = curve.filter((d) => d.kills * 2 >= most);
  const isMax = (i: number) => {
    const d = ok[i]!;
    const prev = ok[i - 1];
    const next = ok[i + 1];
    return (!prev || prev.bin !== d.bin - 1 || prev.mean <= d.mean) && (!next || next.bin !== d.bin + 1 || next.mean < d.mean);
  };
  const out: DamageBin[] = [];
  for (const d of ok.filter((_, i) => isMax(i)).sort((a, b) => b.mean - a.mean)) {
    if (out.length >= n) break;
    if (out.every((p) => Math.abs(p.bin - d.bin) >= minGap)) out.push(d);
  }
  return out;
}
