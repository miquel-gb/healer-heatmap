/** Blocks of the boss view that the sidebar can hide and reorder (saved in IndexedDB prefs). */
export const BLOCKS = {
  timeline: "Timeline & heatmap",
  kills: "Kills table",
  assoc: "CD ↔ boss mechanic",
  strip: "Per kill",
  plan: "CD plan (MRT note)",
} as const;

/** Blocks that start hidden (the MRT note is usually written by hand: the draft is opt-in). */
const HIDDEN_BY_DEFAULT: ReadonlySet<string> = new Set(["plan"]);

/** Prefs key; bump it when the default order changes so saved layouts start from the new default. */
export const LAYOUT_PREF = "layout.v3";

export type BlockId = keyof typeof BLOCKS;
export type Layout = Array<{ id: BlockId; visible: boolean }>;

export const DEFAULT_LAYOUT: Layout = (Object.keys(BLOCKS) as BlockId[]).map((id) => ({ id, visible: !HIDDEN_BY_DEFAULT.has(id) }));

/**
 * A saved layout, cleaned: unknown or repeated blocks dropped; blocks added
 * since it was saved go right after the block they follow by default, with their default visibility.
 */
export function normalizeLayout(saved: unknown): Layout {
  const out: Layout = [];
  if (Array.isArray(saved)) {
    for (const b of saved as Array<{ id?: unknown; visible?: unknown }>) {
      const id = b?.id;
      if (typeof id === "string" && id in BLOCKS && !out.some((x) => x.id === id)) out.push({ id: id as BlockId, visible: b.visible !== false });
    }
  }
  DEFAULT_LAYOUT.forEach((d, i) => {
    if (out.some((x) => x.id === d.id)) return;
    const prev = i > 0 ? out.findIndex((x) => x.id === DEFAULT_LAYOUT[i - 1]!.id) : -1;
    out.splice(prev + 1, 0, { ...d });
  });
  return out;
}

/** Moves the block at `from` to position `to`. */
export function moveBlock(layout: Layout, from: number, to: number): Layout {
  if (from === to || from < 0 || from >= layout.length) return layout;
  const next = [...layout];
  const [b] = next.splice(from, 1);
  next.splice(Math.max(0, Math.min(next.length, to)), 0, b!);
  return next;
}

export function toggleBlock(layout: Layout, id: BlockId): Layout {
  return layout.map((b) => (b.id === id ? { ...b, visible: !b.visible } : b));
}
