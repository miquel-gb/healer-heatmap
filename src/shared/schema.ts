/**
 * Contratos de la API propia (/api/*). Los importan las funciones y la web.
 */
import { z } from "zod";

export const Difficulty = z.object({ id: z.number().int(), name: z.string(), sizes: z.array(z.number().int()) });
export const Encounter = z.object({ id: z.number().int(), name: z.string() });
export const Zone = z.object({
  id: z.number().int(),
  name: z.string(),
  frozen: z.boolean(),
  difficulties: z.array(Difficulty),
  encounters: z.array(Encounter),
});
export const Expansion = z.object({ id: z.number().int(), name: z.string(), zones: z.array(Zone) });
export const Spec = z.object({ id: z.number().int(), name: z.string(), slug: z.string() });
export const GameClass = z.object({ id: z.number().int(), name: z.string(), slug: z.string(), specs: z.array(Spec) });

/** Respuesta de GET /api/zones */
export const ZonesResponse = z.object({
  expansions: z.array(Expansion), // más reciente primero
  classes: z.array(GameClass),
  meta: z.object({
    fetchedAt: z.string(), // ISO: cuándo se pidió a WCL
    source: z.enum(["cache", "wcl", "stale-cache"]),
    ttlHours: z.number(),
    warning: z.string().optional(),
  }),
});

export type Zone = z.infer<typeof Zone>;
export type Expansion = z.infer<typeof Expansion>;
export type GameClass = z.infer<typeof GameClass>;
export type ZonesResponse = z.infer<typeof ZonesResponse>;
