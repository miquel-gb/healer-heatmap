/**
 * Healer composition selection → WCL `filter` string (same syntax as the
 * website's `search=` URL parameter). Pure; used by the functions and the web.
 *
 * Each term is `<classId>.<specId>.<count>`, terms are comma separated:
 *   - count -1  → at least one of that spec
 *   - count N   → EXACTLY N players of that spec (verified Dec 2026 with
 *                 `pnpm tools comp-semantics`: 6.1.-1 = 6.1.1 ∪ 6.1.2, disjoint,
 *                 and playerDetails confirms 1 / 2 Holy Paladins)
 * The filter says nothing about specs not listed, so "exact composition"
 * (no extra healers) still needs the local signature check (milestone 3).
 * Class/spec IDs come from gameData.classes (never hardcoded).
 */

export interface CompTerm {
  classId: number;
  specId: number;
  /** Number of players of this spec. null/undefined/-1 = "at least one". */
  count?: number | null;
}

/** include: every chosen spec at least once (-1). exact: concrete counts. */
export type CompMode = "include" | "exact";

export const ANY_COUNT = -1;

function assertId(n: number, what: string): void {
  if (!Number.isInteger(n) || n <= 0) throw new Error(`Invalid ${what}: ${n}`);
}

/**
 * Builds the canonical filter string: terms merged per spec and sorted by
 * classId then specId, so the same selection always yields the same string
 * (it is also part of the D1 ranking cache key).
 */
export function buildCompFilter(terms: readonly CompTerm[], mode: CompMode): string {
  const merged = new Map<string, { classId: number; specId: number; count: number }>();
  for (const t of terms) {
    assertId(t.classId, "classId");
    assertId(t.specId, "specId");
    const raw = t.count ?? ANY_COUNT;
    if (mode === "exact" && (!Number.isInteger(raw) || raw < 1)) {
      throw new Error(`Exact mode needs a count >= 1 for ${t.classId}.${t.specId}`);
    }
    if (raw !== ANY_COUNT && (!Number.isInteger(raw) || raw < 1)) {
      throw new Error(`Invalid count for ${t.classId}.${t.specId}: ${raw}`);
    }
    const count = mode === "include" ? ANY_COUNT : raw;
    const key = `${t.classId}.${t.specId}`;
    const prev = merged.get(key);
    if (!prev) merged.set(key, { classId: t.classId, specId: t.specId, count });
    else if (mode === "exact") prev.count += count;
  }
  return [...merged.values()]
    .sort((a, b) => a.classId - b.classId || a.specId - b.specId)
    .map((t) => `${t.classId}.${t.specId}.${t.count}`)
    .join(",");
}

/** Parses a filter string (as in the website URL, `%2C` already decoded). */
export function parseCompFilter(filter: string): CompTerm[] {
  const s = filter.trim();
  if (s === "") return [];
  return s.split(",").map((term) => {
    const m = /^\s*(\d+)\.(\d+)\.(-1|\d+)\s*$/.exec(term);
    if (!m) throw new Error(`Invalid filter term: "${term}"`);
    return { classId: Number(m[1]), specId: Number(m[2]), count: Number(m[3]) };
  });
}

/** Normalises any filter string to its canonical form (keeps the counts as given). */
export function canonicalCompFilter(filter: string): string {
  const terms = parseCompFilter(filter);
  const exact = terms.every((t) => t.count !== ANY_COUNT);
  if (exact || terms.length === 0) return buildCompFilter(terms, "exact");
  // Mixed or include: keep each count as-is, just merge/sort
  return terms
    .slice()
    .sort((a, b) => a.classId - b.classId || a.specId - b.specId)
    .map((t) => `${t.classId}.${t.specId}.${t.count}`)
    .join(",");
}

export interface SpecLookupClass {
  id: number;
  slug: string;
  specs: ReadonlyArray<{ id: number; slug: string }>;
}

/** Resolves class/spec slugs (e.g. "Paladin", "Holy") to WCL IDs using gameData. */
export function resolveSpec(
  classes: readonly SpecLookupClass[],
  classSlug: string,
  specSlug: string,
): { classId: number; specId: number } {
  const c = classes.find((x) => x.slug.toLowerCase() === classSlug.toLowerCase());
  if (!c) throw new Error(`Unknown class: ${classSlug}`);
  const s = c.specs.find((x) => x.slug.toLowerCase() === specSlug.toLowerCase());
  if (!s) throw new Error(`Unknown spec ${specSlug} for ${classSlug}`);
  return { classId: c.id, specId: s.id };
}
