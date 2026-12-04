/**
 * Time axis modes (SPEC §8): every chart maps a kill's time (ms since the pull)
 * to an axis position through a TimeAxis, so the heatmap, phase bands, boss
 * abilities and the strip plot work the same in every mode.
 *
 * - absolute: ms since the pull.
 * - percent:  % of each kill's duration (0–100), to compare kills of different length.
 * - phase:    one column per phase, time since that phase started in the kill;
 *             phase pushes no longer shift the timers.
 */
import type { BossResponse } from "./schema";

export type TimeMode = "absolute" | "percent" | "phase";
export const TIME_MODES: readonly TimeMode[] = ["absolute", "percent", "phase"];

export interface AxisBin {
  from: number;
  to: number;
}

/** A phase column (phase mode only). */
export interface AxisSegment {
  /** Phase id and its occurrence within the kill (1 unless the phase repeats). */
  id: number;
  occurrence: number;
  name: string;
  intermission: boolean;
  /** Axis range of the column. */
  from: number;
  to: number;
  /** Kills that reached this phase. */
  kills: number;
}

export interface TimeAxis {
  mode: TimeMode;
  max: number;
  bins: AxisBin[];
  /** Phase columns; empty outside phase mode. */
  segments: AxisSegment[];
  /** Explicit tick positions (phase mode restarts the clock in each column). */
  ticks: number[] | null;
  /** ±5 s expressed in axis units, for "boss abilities near this window". */
  nearWindow: number;
  /** Axis position of a kill's time. */
  toX(kill: number, tMs: number): number;
  /** Phase column of a kill's time (phase mode), else 0. */
  segmentOf(kill: number, tMs: number): number;
  binOf(x: number): number;
  /** Short label (axis ticks). */
  fmt(x: number): string;
  /** Label with context (tooltips). */
  fmtLong(x: number): string;
}

const NEAR_MS = 5000;

/** "m:ss" */
export function fmtTime(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

function median(values: number[]): number {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  const m = (s.length - 1) / 2;
  return (s[Math.floor(m)]! + s[Math.ceil(m)]!) / 2;
}

const clampIdx = (i: number, n: number) => Math.max(0, Math.min(n - 1, i));

export function buildTimeAxis(r: BossResponse, mode: TimeMode, binS: number): TimeAxis {
  const binMs = Math.max(1, binS) * 1000;
  if (mode === "percent") return percentAxis(r, binMs);
  if (mode === "phase") return phaseAxis(r, binMs);
  return absoluteAxis(r, binMs);
}

function absoluteAxis(r: BossResponse, binMs: number): TimeAxis {
  const maxDur = Math.max(0, ...r.kills.map((k) => k.dur));
  const n = Math.max(1, Math.ceil(maxDur / binMs));
  return {
    mode: "absolute",
    max: n * binMs,
    bins: Array.from({ length: n }, (_, i) => ({ from: i * binMs, to: (i + 1) * binMs })),
    segments: [],
    ticks: null,
    nearWindow: NEAR_MS,
    toX: (_k, t) => t,
    segmentOf: () => 0,
    binOf: (x) => clampIdx(Math.floor(x / binMs), n),
    fmt: fmtTime,
    fmtLong: fmtTime,
  };
}

/** Bin width in % chosen so a bin lasts about `binMs` in a median-length kill. */
function percentAxis(r: BossResponse, binMs: number): TimeAxis {
  const dur = median(r.kills.map((k) => k.dur)) || binMs * 20;
  const n = Math.max(10, Math.min(200, Math.round(dur / binMs)));
  const w = 100 / n;
  const pct = (x: number) => `${Math.round(x)}%`;
  return {
    mode: "percent",
    max: 100,
    bins: Array.from({ length: n }, (_, i) => ({ from: i * w, to: (i + 1) * w })),
    segments: [],
    ticks: null,
    nearWindow: (NEAR_MS / dur) * 100,
    toX: (k, t) => {
      const d = r.kills[k]?.dur ?? 0;
      return d > 0 ? Math.min(100, Math.max(0, (t / d) * 100)) : 0;
    },
    segmentOf: () => 0,
    binOf: (x) => clampIdx(Math.floor(x / w), n),
    fmt: pct,
    fmtLong: (x) => `${x.toFixed(1).replace(/\.0$/, "")}% of the fight`,
  };
}

interface KillSpan {
  key: string;
  start: number;
  end: number;
}

/** A kill's phases as [start, end) spans, keyed by phase id and occurrence. */
export function killPhaseSpans(k: BossResponse["kills"][number], fallbackId: number): KillSpan[] {
  const ph = [...k.phases].sort((a, b) => a[1] - b[1]);
  if (!ph.length) ph.push([fallbackId, 0]);
  const seen = new Map<number, number>();
  return ph.map(([id, start], i) => {
    const occ = (seen.get(id) ?? 0) + 1;
    seen.set(id, occ);
    return { key: `${id}#${occ}`, start: i === 0 ? 0 : start, end: ph[i + 1]?.[1] ?? k.dur };
  });
}

function phaseAxis(r: BossResponse, binMs: number): TimeAxis {
  const info = new Map(r.phases.map((p) => [p.id, p]));
  const fallbackId = r.kills.flatMap((k) => k.phases).sort((a, b) => a[1] - b[1])[0]?.[0] ?? r.phases[0]?.id ?? 1;
  const spans = r.kills.map((k) => killPhaseSpans(k, fallbackId));

  // Column per phase occurrence: ordered by median start, as wide as its longest kill
  const stats = new Map<string, { starts: number[]; width: number }>();
  for (const ks of spans) {
    for (const s of ks) {
      const st = stats.get(s.key) ?? { starts: [], width: 0 };
      st.starts.push(s.start);
      st.width = Math.max(st.width, s.end - s.start);
      stats.set(s.key, st);
    }
  }
  const keys = [...stats].sort((a, b) => median(a[1].starts) - median(b[1].starts) || a[0].localeCompare(b[0]));
  const gap = binMs;
  const segments: AxisSegment[] = [];
  const bins: AxisBin[] = [];
  const firstBin: number[] = [];
  let x = 0;
  for (const [key, st] of keys) {
    const [id, occ] = key.split("#").map(Number) as [number, number];
    const p = info.get(id);
    const width = Math.max(binMs, st.width);
    const name = (p?.name ?? (r.phases.length ? `Phase ${id}` : "Whole fight")) + (occ > 1 ? ` (${occ})` : "");
    segments.push({ id, occurrence: occ, name, intermission: p?.intermission ?? false, from: x, to: x + width, kills: st.starts.length });
    firstBin.push(bins.length);
    for (let b = x; b < x + width; b += binMs) bins.push({ from: b, to: Math.min(b + binMs, x + width) });
    x += width + gap;
  }
  const max = Math.max(binMs, x - gap);
  const segIdx = new Map(keys.map(([key], i) => [key, i]));

  const spanAt = (kill: number, t: number) => {
    const ks = spans[kill] ?? [];
    let s = ks[0];
    for (const c of ks) if (t >= c.start) s = c;
    return s;
  };
  const segAtX = (x: number) => {
    let i = 0;
    for (let j = 0; j < segments.length; j++) if (x >= segments[j]!.from) i = j;
    return i;
  };

  // Ticks restart in each column: every 30 s (60 s for long fights)
  const step = max > 6 * 60_000 ? 60_000 : 30_000;
  const ticks = segments.flatMap((s) => {
    const out: number[] = [];
    for (let t = 0; s.from + t <= s.to; t += step) out.push(s.from + t);
    return out;
  });

  return {
    mode: "phase",
    max,
    bins,
    segments,
    ticks,
    nearWindow: NEAR_MS,
    toX: (kill, t) => {
      const s = spanAt(kill, t);
      if (!s) return 0;
      const seg = segments[segIdx.get(s.key) ?? 0]!;
      return Math.min(seg.to, seg.from + Math.max(0, t - s.start));
    },
    segmentOf: (kill, t) => {
      const s = spanAt(kill, t);
      return s ? (segIdx.get(s.key) ?? 0) : 0;
    },
    binOf: (x) => {
      const i = segAtX(x);
      const s = segments[i];
      if (!s) return 0;
      const last = (firstBin[i + 1] ?? bins.length) - 1;
      return Math.min(last, firstBin[i]! + Math.floor(Math.max(0, x - s.from) / binMs));
    },
    fmt: (x) => {
      const s = segments[segAtX(x)];
      return s && x <= s.to ? fmtTime(x - s.from) : "";
    },
    fmtLong: (x) => {
      const s = segments[segAtX(x)];
      return s ? `${s.name} +${fmtTime(Math.min(x, s.to) - s.from)}` : fmtTime(x);
    },
  };
}
