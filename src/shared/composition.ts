/**
 * Healer composition of a kill: signature and local verification against a
 * composition filter. Pure; used by the functions and (later) the web.
 *
 * Why a local check: the WCL filter only constrains the specs it lists
 * (count N = exactly N, -1 = at least one), so an "exact" composition must
 * also reject kills with additional healers (docs/wcl-findings.md).
 */
import { ANY_COUNT, type CompMode, type CompTerm } from "./compFilter";

export interface HealerSpec {
  classSlug: string;
  specSlug: string;
  classId: number | null;
  specId: number | null;
}

/** "Class-Spec" label of a healer, e.g. "Paladin-Holy". */
export function specLabel(h: Pick<HealerSpec, "classSlug" | "specSlug">): string {
  return `${h.classSlug}-${h.specSlug}`;
}

/** Composition signature: sorted spec labels joined by "|". Independent of player order. */
export function compSignature(healers: readonly Pick<HealerSpec, "classSlug" | "specSlug">[]): string {
  return healers.map(specLabel).sort().join("|");
}

/** Stable healer order: by signature label, then by the given tiebreak (e.g. actor id). */
export function sortHealers<T extends Pick<HealerSpec, "classSlug" | "specSlug"> & { actorId: number }>(
  healers: readonly T[],
): T[] {
  return healers
    .slice()
    .sort((a, b) => (specLabel(a) < specLabel(b) ? -1 : specLabel(a) > specLabel(b) ? 1 : a.actorId - b.actorId));
}

/** Mode implied by a filter: exact when every term has a concrete count. */
export function inferCompMode(terms: readonly CompTerm[]): CompMode {
  return terms.length > 0 && terms.every((t) => (t.count ?? ANY_COUNT) !== ANY_COUNT) ? "exact" : "include";
}

export interface CompMatch {
  ok: boolean;
  /** Human-readable reasons when !ok. */
  reasons: string[];
}

/**
 * Does a kill's healer list satisfy the composition?
 *  - every term: count -1 → at least one healer of that spec; count N → exactly N
 *  - exact mode: additionally, no healers outside the listed specs
 */
export function matchComposition(
  healers: readonly Pick<HealerSpec, "classId" | "specId">[],
  terms: readonly CompTerm[],
  mode: CompMode = inferCompMode(terms),
): CompMatch {
  const reasons: string[] = [];
  const counts = new Map<string, number>();
  for (const h of healers) {
    const k = `${h.classId ?? "?"}.${h.specId ?? "?"}`;
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  const wanted = new Map<string, number>();
  for (const t of terms) {
    const k = `${t.classId}.${t.specId}`;
    const c = t.count ?? ANY_COUNT;
    const prev = wanted.get(k);
    wanted.set(k, prev === undefined ? c : prev === ANY_COUNT || c === ANY_COUNT ? ANY_COUNT : prev + c);
  }
  for (const [k, c] of wanted) {
    const n = counts.get(k) ?? 0;
    if (c === ANY_COUNT ? n < 1 : n !== c) reasons.push(`${k}: wanted ${c === ANY_COUNT ? ">=1" : c}, found ${n}`);
  }
  if (mode === "exact") {
    for (const [k, n] of counts) if (!wanted.has(k)) reasons.push(`${k}: ${n} extra healer(s)`);
  }
  return { ok: reasons.length === 0, reasons };
}
