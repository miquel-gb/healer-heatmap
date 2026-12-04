/**
 * Zonas (raids/bosses/dificultades) y clases/specs, con caché en D1.
 */
import type { Expansion, GameClass, ZonesResponse } from "../shared/schema";
import { getGameMeta, isFresh, putGameMeta } from "./cache";
import type { WclClient } from "./wcl/client";
import { ZONES_AND_CLASSES_QUERY } from "./wcl/queries";
import { WclClassesData, WclZonesData } from "./wcl/schemas";

export const ZONES_KEY = "zones";
export const CLASSES_KEY = "classes";

/** Pura: respuesta cruda de WCL → modelo propio (más reciente primero). */
export function normalizeZones(raw: unknown): Expansion[] {
  const data = WclZonesData.parse(raw);
  return data.worldData.expansions
    .map((e) => ({
      id: e.id,
      name: e.name,
      zones: e.zones
        .map((z) => ({
          id: z.id,
          name: z.name,
          frozen: z.frozen,
          difficulties: z.difficulties.map((d) => ({ id: d.id, name: d.name, sizes: d.sizes })),
          encounters: z.encounters.map((enc) => ({ id: enc.id, name: enc.name })),
        }))
        .sort((a, b) => b.id - a.id),
    }))
    .sort((a, b) => b.id - a.id);
}

/** Pura: respuesta cruda de WCL → clases/specs. */
export function normalizeClasses(raw: unknown): GameClass[] {
  return WclClassesData.parse(raw)
    .gameData.classes.map((c) => ({
      id: c.id,
      name: c.name,
      slug: c.slug,
      specs: c.specs.map((s) => ({ id: s.id, name: s.name, slug: s.slug })),
    }))
    .sort((a, b) => a.id - b.id);
}

export interface GetZonesOptions {
  ttlHours: number;
  now?: () => number;
}

export async function getZones(
  db: D1Database,
  client: () => WclClient,
  opts: GetZonesOptions,
): Promise<ZonesResponse> {
  const now = opts.now ?? Date.now;
  const ttlMs = opts.ttlHours * 3_600_000;
  const [zones, classes] = await Promise.all([
    getGameMeta<Expansion[]>(db, ZONES_KEY),
    getGameMeta<GameClass[]>(db, CLASSES_KEY),
  ]);
  const t = now();
  if (zones && classes && isFresh(zones.fetchedAt, ttlMs, t) && isFresh(classes.fetchedAt, ttlMs, t)) {
    return build(zones.value, classes.value, Math.min(zones.fetchedAt, classes.fetchedAt), "cache", opts.ttlHours);
  }
  try {
    const { data } = await client().query(ZONES_AND_CLASSES_QUERY);
    const expansions = normalizeZones(data);
    const gameClasses = normalizeClasses(data);
    const fetchedAt = now();
    await Promise.all([
      putGameMeta(db, ZONES_KEY, expansions, fetchedAt),
      putGameMeta(db, CLASSES_KEY, gameClasses, fetchedAt),
    ]);
    return build(expansions, gameClasses, fetchedAt, "wcl", opts.ttlHours);
  } catch (err) {
    // Si hay algo guardado aunque esté caducado, mejor servirlo con aviso
    if (zones && classes) {
      const msg = err instanceof Error ? err.message : String(err);
      return build(zones.value, classes.value, Math.min(zones.fetchedAt, classes.fetchedAt), "stale-cache", opts.ttlHours, `No se pudo refrescar desde WCL: ${msg}`);
    }
    throw err;
  }
}

function build(
  expansions: Expansion[],
  classes: GameClass[],
  fetchedAt: number,
  source: ZonesResponse["meta"]["source"],
  ttlHours: number,
  warning?: string,
): ZonesResponse {
  return {
    expansions,
    classes,
    meta: { fetchedAt: new Date(fetchedAt).toISOString(), source, ttlHours, ...(warning ? { warning } : {}) },
  };
}
