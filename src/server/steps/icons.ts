/**
 * Ability icons (CD catalog spells and boss abilities) for the web: one
 * gameData request for the ids not seen before, cached forever in game_meta.
 * Icons are cosmetic: when points run out the response just lacks them.
 */
import { z } from "zod";
import { BudgetExhaustedError } from "../budget";
import { getGameMeta, putGameMeta } from "../cache";
import type { WclClient } from "../wcl/client";
import { abilityIconsQuery } from "../wcl/queries";

export const ICONS_KEY = "ability-icons";
/** Aliased fields per request (and its estimated cost). */
export const ICONS_CHUNK = 100;
export const ICONS_QUERY_COST = 1;

const IconsData = z.object({
  gameData: z.record(z.string(), z.object({ id: z.number().int(), icon: z.string().nullable() }).nullable()),
});

/** id → icon file ("spell_holy_flashheal.jpg"); "" = WCL knows no icon (not asked again). */
export type IconMap = Record<string, string>;

/** Pure: gameData response → icons for the requested ids. */
export function parseIcons(raw: unknown, ids: readonly number[]): IconMap {
  const data = IconsData.parse(raw).gameData;
  const out: IconMap = {};
  for (const id of ids) out[id] = data[`a${id}`]?.icon ?? "";
  return out;
}

export async function ensureIcons(db: D1Database, client: () => WclClient, ids: readonly number[], now: number): Promise<IconMap> {
  const stored = (await getGameMeta<IconMap>(db, ICONS_KEY))?.value ?? {};
  const missing = [...new Set(ids)].filter((id) => id > 0 && !(String(id) in stored));
  if (!missing.length) return stored;
  const icons: IconMap = { ...stored };
  try {
    for (let i = 0; i < missing.length; i += ICONS_CHUNK) {
      const chunk = missing.slice(i, i + ICONS_CHUNK);
      const { data } = await client().query(abilityIconsQuery(chunk), {}, { estimatedCost: ICONS_QUERY_COST });
      Object.assign(icons, parseIcons(data, chunk));
    }
  } catch (e) {
    if (!(e instanceof BudgetExhaustedError)) throw e;
  }
  await putGameMeta(db, ICONS_KEY, icons, now);
  return icons;
}
