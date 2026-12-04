/**
 * CD plan draft (SPEC §10, milestone 11): when the top kills use each CD,
 * turned into a Method Raid Tools (MRT) note. Pure functions over the heatmap.
 *
 * For each CD: runs of consecutive heatmap bins where it is cast form windows;
 * a window becomes a plan entry when at least `minShare` of the kills with that
 * spec cast it there. Entry time = median cast time inside the window. Entries
 * of the same CD closer than its cooldown keep the most used one.
 */
import type { BossResponse } from "./schema";
import type { TimeAxis } from "./timeAxis";
import { fmtTime, spread, type AbilityTrack, type Heatmap } from "./timeline";

export interface PlanOptions {
  /** Share of the kills with the spec that must use the CD in a window (0–1). */
  minShare: number;
  /** Cells below this share do not join a window (keeps windows tight). */
  cellShare?: number;
  /** Spell kinds included ("raid_cd", "external"). */
  kinds: ReadonlySet<string>;
  /** A window also needs this many kills (a spec seen in 2 kills says little). Default 3. */
  minKills?: number;
  /** Only these spec labels (all when absent). */
  specs?: ReadonlySet<string>;
}

export interface PlanEntry {
  spellIdx: number;
  spellId: number;
  name: string;
  spec: string;
  /** Axis position (median cast), its phase column (phase axis) and ms since that phase / the pull. */
  x: number;
  segment: number;
  offsetMs: number;
  /** Kills with the spec that cast it in the window, and their share. */
  kills: number;
  share: number;
  /** Closest boss ability use (median), if any within the axis' near window. */
  near: { name: string; nth: number; deltaMs: number } | null;
}

const DEFAULT_CELL_SHARE = 0.1;
const DEFAULT_MIN_KILLS = 3;

export function buildPlan(r: BossResponse, heatmap: Heatmap, tracks: readonly AbilityTrack[], opts: PlanOptions): PlanEntry[] {
  const { axis } = heatmap;
  const cellShare = opts.cellShare ?? DEFAULT_CELL_SHARE;
  const out: PlanEntry[] = [];

  for (const row of heatmap.rows) {
    const spell = r.spells[row.spellIdx]!;
    if (!opts.kinds.has(spell.kind) || (opts.specs && !opts.specs.has(spell.spec))) continue;

    // Windows: runs of contiguous bins (same phase column) with enough use
    const windows: number[][] = [];
    for (const c of row.cells) {
      if (c.pct < cellShare) continue;
      const last = windows.at(-1);
      const prev = last?.at(-1);
      if (last && prev === c.bin - 1 && contiguous(axis, prev, c.bin)) last.push(c.bin);
      else windows.push([c.bin]);
    }

    const candidates: PlanEntry[] = [];
    for (const bins of windows) {
      const inWindow = new Set(bins);
      const xs: number[] = [];
      const kills = new Set<number>();
      for (const [k, , s, t] of r.casts) {
        if (s !== row.spellIdx) continue;
        const x = axis.toX(k, t);
        if (!inWindow.has(axis.binOf(x))) continue;
        xs.push(x);
        kills.add(k);
      }
      const share = row.n ? kills.size / row.n : 0;
      if (!xs.length || share < opts.minShare || kills.size < (opts.minKills ?? DEFAULT_MIN_KILLS)) continue;
      const x = spread(xs).median;
      const segment = axis.mode === "phase" ? segmentAt(axis, x) : 0;
      candidates.push({
        spellIdx: row.spellIdx,
        spellId: spell.id,
        name: spell.name,
        spec: spell.spec,
        x,
        segment,
        offsetMs: axis.mode === "phase" ? x - (axis.segments[segment]?.from ?? 0) : x,
        kills: kills.size,
        share,
        near: nearest(tracks, x, axis.nearWindow),
      });
    }

    // Same CD twice within its cooldown: keep the most used window
    const gap = cooldownInAxis(axis, r, spell.cd * 1000);
    const kept: PlanEntry[] = [];
    for (const c of [...candidates].sort((a, b) => b.share - a.share || a.x - b.x)) {
      if (kept.every((k) => Math.abs(k.x - c.x) >= gap)) kept.push(c);
    }
    out.push(...kept);
  }
  return out.sort((a, b) => a.x - b.x || a.spec.localeCompare(b.spec) || a.spellIdx - b.spellIdx);
}

/** Bins b-1 and b touch (no gap between phase columns). */
function contiguous(axis: TimeAxis, a: number, b: number): boolean {
  const A = axis.bins[a];
  const B = axis.bins[b];
  return !!A && !!B && Math.abs(B.from - A.to) < 1e-6;
}

function segmentAt(axis: TimeAxis, x: number): number {
  let i = 0;
  axis.segments.forEach((s, j) => {
    if (x >= s.from) i = j;
  });
  return i;
}

/** A cooldown (ms) in axis units: % of the median kill in percent mode. */
function cooldownInAxis(axis: TimeAxis, r: BossResponse, ms: number): number {
  if (axis.mode !== "percent") return ms * 0.9;
  const dur = spread(r.kills.map((k) => k.dur)).median || 1;
  return (ms / dur) * 100 * 0.9;
}

function nearest(tracks: readonly AbilityTrack[], x: number, window: number): PlanEntry["near"] {
  let best: PlanEntry["near"] = null;
  for (const t of tracks) {
    for (const u of t.uses) {
      const d = x - u.median;
      if (Math.abs(d) > window * 1.6) continue;
      if (!best || Math.abs(d) < Math.abs(best.deltaMs)) best = { name: t.name, nth: u.nth, deltaMs: d };
    }
  }
  return best;
}

// ---------------------------------------------------------------- MRT note

export interface NoteOptions {
  /** Player name per spec label ("Druid-Restoration" → "Treeguy"); defaults to "Restoration Druid". */
  names: Readonly<Record<string, string>>;
  /** Append "(near 2nd X · 78%)" to each line. */
  details: boolean;
  /** First line (free text). */
  title?: string;
}

/** "Druid-Restoration" → "Restoration Druid" */
export function specDisplay(spec: string): string {
  const [cls, ...rest] = spec.split("-");
  return [...rest, cls].join(" ");
}

/** MRT time tag: {time:1:42} (absolute) or {time:0:35,p2} (time into phase 2, by WCL phase id). */
export function mrtTime(axis: TimeAxis, e: PlanEntry): string {
  const t = fmtTime(e.offsetMs);
  if (axis.mode !== "phase") return `{time:${t}}`;
  const id = axis.segments[e.segment]?.id;
  return id == null ? `{time:${t}}` : `{time:${t},p${id}}`;
}

const ord = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th")}`;

/** MRT note text: one timer line per entry. Percent mode is not supported by MRT: use absolute times. */
export function mrtNote(axis: TimeAxis, entries: readonly PlanEntry[], o: NoteOptions): string {
  const lines = o.title ? [o.title] : [];
  for (const e of entries) {
    const who = o.names[e.spec]?.trim() || specDisplay(e.spec);
    const extra = o.details
      ? ` (${e.near ? `${ord(e.near.nth)} ${e.near.name} · ` : ""}${Math.round(e.share * 100)}%)`
      : "";
    lines.push(`${mrtTime(axis, e)}{spell:${e.spellId}} ${who} - ${e.name}${extra}`);
  }
  return lines.join("\n");
}
