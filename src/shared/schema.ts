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

/** Phase start within a kill, relative to the pull. */
export const KillPhase = z.object({ id: z.number().int(), startMs: z.number() });
export type KillPhase = z.infer<typeof KillPhase>;

/** Phase names of an encounter (from report.phases). */
export const PhaseInfo = z.object({ id: z.number().int(), name: z.string(), intermission: z.boolean() });
export type PhaseInfo = z.infer<typeof PhaseInfo>;

/** A healer of a kill. IDs are null when the class/spec slug is not in gameData. */
export const KillHealer = z.object({
  actorId: z.number().int(),
  name: z.string(),
  classSlug: z.string(),
  specSlug: z.string(),
  classId: z.number().int().nullable(),
  specId: z.number().int().nullable(),
});
export type KillHealer = z.infer<typeof KillHealer>;

/** Kill details as stored in D1 (milestone 3). Never changes once stored. */
export const KillDetail = z.object({
  code: z.string(),
  fightId: z.number().int(),
  zoneId: z.number().int().nullable(),
  encounterId: z.number().int(),
  difficulty: z.number().int().nullable(),
  guild: z.string().nullable(),
  region: z.string().nullable(),
  killDate: z.number(), // epoch ms of the pull
  durationMs: z.number(),
  /** Pull time relative to the report start (ms): WCL event timestamps use this clock. */
  fightStartMs: z.number(),
  phases: z.array(KillPhase), // sorted by startMs; [] if the boss has no phases
  healers: z.array(KillHealer), // sorted by signature order
  compSignature: z.string(), // e.g. "Druid-Restoration|Paladin-Holy|Priest-Discipline"
  fetchedAt: z.number(),
});
export type KillDetail = z.infer<typeof KillDetail>;

/** A healer cooldown cast within a kill (milestone 4). */
export const KillCast = z.object({
  actorId: z.number().int(),
  spellId: z.number().int(),
  tMs: z.number(), // since the pull
  targetId: z.number().int().nullable(), // null/-1 from WCL = no target
});
export type KillCast = z.infer<typeof KillCast>;

/** One occurrence of a boss ability within a kill (milestone 6). */
export const KillBossEvent = z.object({
  abilityId: z.number().int(),
  tMs: z.number(), // since the pull (first event of the wave)
  kind: z.enum(["cast", "debuff", "damage"]), // event source it was timed from
});
export type KillBossEvent = z.infer<typeof KillBossEvent>;
