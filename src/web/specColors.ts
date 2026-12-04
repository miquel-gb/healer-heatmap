/**
 * Colours of the heatmap: one hue per healer spec (WoW class colours, tuned
 * for the dark background; a second healer spec of the same class gets its
 * own hue), brighter = more kills. Boss abilities get a categorical palette.
 * Keyed by names, never by game IDs.
 */

/** Spec label → colour (the class colour, lightened where it is too dark on the dark theme). */
const SPEC: Record<string, string> = {
  "Druid-Restoration": "#ff7c0a",
  "Evoker-Preservation": "#33c3a0",
  "Monk-Mistweaver": "#00e68a",
  "Paladin-Holy": "#f48cba",
  "Priest-Holy": "#eef1f4",
  "Priest-Discipline": "#ffd75e",
  "Shaman-Restoration": "#3b9dff",
};

/** Class colours for specs not listed above. */
const CLASS: Record<string, string> = {
  DeathKnight: "#c41e3a",
  DemonHunter: "#a330c9",
  Druid: "#ff7c0a",
  Evoker: "#33c3a0",
  Hunter: "#aad372",
  Mage: "#3fc7eb",
  Monk: "#00e68a",
  Paladin: "#f48cba",
  Priest: "#eef1f4",
  Rogue: "#fff468",
  Shaman: "#3b9dff",
  Warlock: "#8788ee",
  Warrior: "#c69b6d",
};

export function specColor(spec: string): string {
  return SPEC[spec] ?? CLASS[spec.split("-")[0] ?? ""] ?? "#74c0fc";
}

/** Background the heat colours fade into (an empty heatmap cell). */
export const HEAT_BG = "#23262c";

const hex = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)) as [number, number, number];
const toHex = (rgb: number[]) =>
  `#${rgb
    .map((v) =>
      Math.round(Math.max(0, Math.min(255, v)))
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;

/** Linear mix of two #rrggbb colours (t = 0 → a, 1 → b). */
export function mix(a: string, b: string, t: number): string {
  const x = hex(a);
  const y = hex(b);
  return toHex(x.map((v, i) => v + (y[i]! - v) * t));
}

/** Heat colour of a cell: the spec colour, faded into the background for low shares (0–1). */
export function heatColor(spec: string, share: number): string {
  const s = Math.max(0, Math.min(1, share));
  return mix(HEAT_BG, specColor(spec), 0.18 + 0.82 * Math.pow(s, 0.85));
}

/** Categorical colours for boss abilities (distinct from the spec hues and readable on the dark theme). */
export const ABILITY_COLORS = [
  "#ff6b6b",
  "#4dd4ac",
  "#da77f2",
  "#74c0fc",
  "#ffd43b",
  "#f783ac",
  "#a9e34b",
  "#9775fa",
  "#66d9e8",
  "#ffa94d",
];

export function abilityColor(i: number): string {
  return ABILITY_COLORS[((i % ABILITY_COLORS.length) + ABILITY_COLORS.length) % ABILITY_COLORS.length]!;
}

/** "#rrggbb" + alpha → "rgba(…)" */
export function alpha(c: string, a: number): string {
  const [r, g, b] = hex(c);
  return `rgba(${r},${g},${b},${a})`;
}
