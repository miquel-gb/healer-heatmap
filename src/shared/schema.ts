/**
 * Contracts of our own API (/api/*). Imported by both the functions and the web app.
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

/** GET /api/zones response */
export const ZonesResponse = z.object({
  expansions: z.array(Expansion), // newest first
  classes: z.array(GameClass),
  meta: z.object({
    fetchedAt: z.string(), // ISO: when it was fetched from WCL
    source: z.enum(["cache", "wcl", "stale-cache"]),
    ttlHours: z.number(),
    warning: z.string().optional(),
  }),
});

export type Zone = z.infer<typeof Zone>;
export type Expansion = z.infer<typeof Expansion>;
export type GameClass = z.infer<typeof GameClass>;
export type ZonesResponse = z.infer<typeof ZonesResponse>;

/** Ranking metrics usable with the composition filter (FightRankingMetricType values). */
export const RankingMetric = z.enum(["speed", "execution"]);
export type RankingMetric = z.infer<typeof RankingMetric>;

/** One kill from a ranking, compacted. */
export const RankingEntry = z.object({
  rank: z.number().int(), // 1-based position in our (filtered) list
  code: z.string(),
  fightId: z.number().int(),
  guild: z.string().nullable(),
  server: z.string().nullable(),
  region: z.string().nullable(),
  startTime: z.number(), // kill start, epoch ms
  duration: z.number(), // ms
  deaths: z.number().nullable(),
  healers: z.number().nullable(),
});
export type RankingEntry = z.infer<typeof RankingEntry>;
