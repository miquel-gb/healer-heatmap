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

/** A healer spec of the CD catalog, with its WCL IDs (composition picker). */
export const HealerSpec = z.object({
  label: z.string(), // "Paladin-Holy"
  classId: z.number().int(),
  specId: z.number().int(),
  className: z.string(),
  specName: z.string(),
});
export type HealerSpec = z.infer<typeof HealerSpec>;

/** GET /api/zones response */
export const ZonesResponse = z.object({
  expansions: z.array(Expansion), // newest first
  classes: z.array(GameClass),
  /** Specs with cooldowns in config/cds.yaml (added by the function, not cached). */
  healerSpecs: z.array(HealerSpec).optional(),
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

// ---------------------------------------------------------------- /api/boss

const boolParam = z
  .union([z.boolean(), z.enum(["1", "0", "true", "false", ""])])
  .transform((v) => v === true || v === "1" || v === "true");

/** GET /api/boss query parameters. */
export const BossQuery = z.object({
  encounter: z.coerce.number().int().positive(),
  difficulty: z.coerce.number().int().positive(),
  metric: RankingMetric.default("speed"),
  /** Composition filter in WCL syntax ("" = any composition). */
  comp: z.string().max(200).default(""),
  /** Local check: include = listed specs present; exact = also no extra healers. Default: inferred from comp. */
  mode: z.enum(["include", "exact"]).optional(),
  top: z.coerce.number().int().min(1).max(50).default(25),
  region: z
    .string()
    .regex(/^[A-Za-z]{2}$/)
    .transform((s) => s.toUpperCase())
    .optional(),
  /** Re-request the ranking even if the cached one is fresh (incremental: only new kills are fetched). */
  refresh: boolParam.default(false),
});
export type BossQuery = z.infer<typeof BossQuery>;

/** GET /api/boss response (SPEC §5): compact, with indices instead of repeated strings. */
/** Raid damage-taken curve of a kill (WCL graph, DamageTaken "Total" series). */
export interface KillDamage {
  /** First sample, ms after the pull; samples every stepMs. */
  t0Ms: number;
  stepMs: number;
  /** Damage taken per second (WCL smooths it); [] = WCL returned no data. */
  dtps: number[];
}

export const BossResponse = z.object({
  encounter: z.object({ id: z.number().int(), name: z.string(), difficulty: z.number().int() }),
  generatedAt: z.string(),
  phases: z.array(PhaseInfo),
  /** Catalog spells; casts reference them by index. */
  /** icon: WCL ability icon file (see abilityIconUrl); absent when unknown or in older cached responses. */
  spells: z.array(
    z.object({ id: z.number().int(), name: z.string(), spec: z.string(), kind: z.string(), cd: z.number(), icon: z.string().optional() }),
  ),
  /** Healer spec labels present in the kills ("Paladin-Holy"); kills[].healers reference them by index. */
  specs: z.array(z.string()),
  /** Boss catalog abilities (all, with `show`); bossEvents reference them by index. */
  bossAbilities: z.array(
    z.object({ id: z.number().int(), name: z.string(), kind: z.string(), source: z.string(), show: z.boolean(), icon: z.string().optional() }),
  ),
  kills: z.array(
    z.object({
      code: z.string(),
      fid: z.number().int(),
      rank: z.number().int(), // position in the cached ranking (1-based)
      guild: z.string().nullable(),
      region: z.string().nullable(),
      date: z.number(), // pull, epoch ms
      dur: z.number(), // ms
      healers: z.array(z.number().int()), // spec index per healer slot
      names: z.array(z.string()), // healer name per slot
      phases: z.array(z.tuple([z.number().int(), z.number()])), // [phaseId, startMs]
      boss: z.boolean(), // boss events available for this kill
      /** Raid damage taken per second, sampled every `step` ms from `t0` ms after the pull (absent: not loaded). */
      dmg: z.object({ t0: z.number(), step: z.number(), v: z.array(z.number()) }).optional(),
    }),
  ),
  /** [killIdx, healerSlotIdx, spellIdx, tMs] */
  casts: z.array(z.tuple([z.number().int(), z.number().int(), z.number().int(), z.number()])),
  /** [killIdx, abilityIdx, tMs] */
  bossEvents: z.array(z.tuple([z.number().int(), z.number().int(), z.number()])),
  meta: z.object({
    metric: RankingMetric,
    filter: z.string(),
    mode: z.enum(["include", "exact"]),
    top: z.number().int(),
    region: z.string().nullable(),
    rankingFetchedAt: z.string(),
    rankingSource: z.enum(["cache", "wcl", "stale-cache"]),
    /** Ranking entries examined / dropped by the local composition check / failed to load. */
    candidates: z.number().int(),
    rejected: z.number().int(),
    failed: z.number().int(),
    /** true when points ran out (or another load held the lock): fewer kills or data than possible. */
    partial: z.boolean(),
    warnings: z.array(z.string()),
    wclRequests: z.number().int(),
    pointsLeft: z.number().nullable(),
  }),
});
export type BossResponse = z.infer<typeof BossResponse>;

/** GET /api/estimate: estimated WCL points of loading each boss (D1 only, never calls WCL). */
export const EstimateResponse = z.object({
  estimates: z.array(
    z.object({
      encounter: z.number().int(),
      ranking: z.enum(["fresh", "stale", "missing"]),
      /** Kills already complete in D1. */
      stored: z.number().int(),
      /** A normal load, and "Update" (the ranking is re-requested). */
      points: z.number(),
      refreshPoints: z.number(),
    }),
  ),
});
export type EstimateResponse = z.infer<typeof EstimateResponse>;
export type BossEstimate = EstimateResponse["estimates"][number];

/** GET /api/budget: last known WCL points of the server (null = unknown until a request is made). */
export const BudgetResponse = z.object({
  pointsLeft: z.number().nullable(),
  limitPerHour: z.number().optional(),
  resetInS: z.number().optional(),
});
export type BudgetResponse = z.infer<typeof BudgetResponse>;
