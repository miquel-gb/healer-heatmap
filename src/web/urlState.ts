/**
 * The view in the URL query, so a link opens the same raid, boss, composition
 * and view settings. Pure encode/decode; invalid values are dropped. Opening a
 * link never loads a boss by itself (nothing is fetched from WCL at start-up):
 * it selects it, and the user confirms the load.
 */
import type { RankingMetric } from "../shared/schema";
import { TIME_MODES, type TimeMode } from "../shared/timeAxis";
import type { KillOrder } from "../shared/timeline";

export type CompCounts = Record<string, number>;

export interface UrlState {
  raid?: number;
  diff?: number;
  boss?: number;
  metric?: RankingMetric;
  top?: number;
  /** Spec label → count; present (maybe empty = any composition) only when the URL sets it. */
  comp?: CompCounts;
  mode?: "include" | "exact";
  axis?: TimeMode;
  bin?: number;
  order?: KillOrder;
}

export const TOPS = [10, 25, 50] as const;
export const BINS = [2, 5, 10, 15] as const;
const LABEL = /^[A-Za-z]+-[A-Za-z]+$/;

const int = (v: string | null) => (v != null && /^\d+$/.test(v) ? Number(v) : undefined);
function oneOf<T extends string | number>(v: string | number | undefined, list: readonly T[]): T | undefined {
  return v !== undefined && (list as readonly (string | number)[]).includes(v) ? (v as T) : undefined;
}

export function decodeUrlState(search: string): UrlState {
  const q = new URLSearchParams(search);
  const out: UrlState = {
    raid: int(q.get("raid")),
    diff: int(q.get("diff")),
    boss: int(q.get("boss")),
    metric: oneOf(q.get("metric") ?? undefined, ["speed", "execution"] as const),
    top: oneOf(int(q.get("top")), TOPS),
    mode: oneOf(q.get("mode") ?? undefined, ["include", "exact"] as const),
    axis: oneOf<TimeMode>(q.get("axis") ?? undefined, TIME_MODES),
    bin: oneOf(int(q.get("bin")), BINS),
    order: oneOf(q.get("order") ?? undefined, ["rank", "date"] as const),
  };
  const comp = q.get("comp");
  if (comp != null) {
    out.comp = {};
    for (const part of comp.split(",").filter(Boolean)) {
      const [label, n] = part.split(":");
      const count = int(n ?? "1");
      if (label && LABEL.test(label) && count && count <= 5) out.comp[label] = count;
    }
  }
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v !== undefined)) as UrlState;
}

export function encodeUrlState(s: UrlState): string {
  const q = new URLSearchParams();
  if (s.raid != null) q.set("raid", String(s.raid));
  if (s.diff != null) q.set("diff", String(s.diff));
  if (s.boss != null) q.set("boss", String(s.boss));
  if (s.metric) q.set("metric", s.metric);
  if (s.top != null) q.set("top", String(s.top));
  if (s.comp) {
    q.set(
      "comp",
      Object.entries(s.comp)
        .filter(([, n]) => n > 0)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([l, n]) => `${l}:${n}`)
        .join(","),
    );
  }
  if (s.mode) q.set("mode", s.mode);
  if (s.axis) q.set("axis", s.axis);
  if (s.bin != null) q.set("bin", String(s.bin));
  if (s.order) q.set("order", s.order);
  return q.toString().replace(/%3A/g, ":").replace(/%2C/g, ",");
}
