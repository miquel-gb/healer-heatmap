/**
 * zod schemas for raw WCL responses, modelled from
 * tests/fixtures/zones.json and tests/fixtures/classes.json.
 * Lenient: null lists are treated as empty and extra keys are ignored.
 */
import { z } from "zod";

const list = <T extends z.ZodType>(item: T) =>
  z
    .array(item)
    .nullish()
    .transform((v) => v ?? []);

export const WclDifficulty = z.object({
  id: z.number().int(),
  name: z.string(),
  sizes: list(z.number().int()),
});

export const WclEncounter = z.object({
  id: z.number().int(),
  name: z.string(),
  journalID: z.number().int().nullish(),
});

export const WclZone = z.object({
  id: z.number().int(),
  name: z.string(),
  frozen: z.boolean().nullish().transform((v) => v ?? false),
  difficulties: list(WclDifficulty),
  encounters: list(WclEncounter),
});

export const WclZonesData = z.object({
  worldData: z.object({
    expansions: list(
      z.object({
        id: z.number().int(),
        name: z.string(),
        zones: list(WclZone),
      }),
    ),
  }),
});
export type WclZonesData = z.infer<typeof WclZonesData>;

export const WclClassesData = z.object({
  gameData: z.object({
    classes: list(
      z.object({
        id: z.number().int(),
        name: z.string(),
        slug: z.string(),
        specs: list(z.object({ id: z.number().int(), name: z.string(), slug: z.string() })),
      }),
    ),
  }),
});
export type WclClassesData = z.infer<typeof WclClassesData>;

/**
 * fightRankings (untyped JSON), modelled from tests/fixtures/rankings-*.json.
 * WCL answers either a page of rankings or `{ error: "..." }` (HTTP 200),
 * e.g. "Invalid raid zone specified." for PTR zones.
 */
export const WclFightRankingEntry = z.object({
  report: z.object({ code: z.string(), fightID: z.number().int(), startTime: z.number().nullish() }),
  duration: z.number(),
  startTime: z.number(), // kill (fight) start, epoch ms
  deaths: z.number().nullish(),
  damageTaken: z.number().nullish(),
  tanks: z.number().nullish(),
  healers: z.number().nullish(),
  melee: z.number().nullish(),
  ranged: z.number().nullish(),
  bracketData: z.number().nullish(),
  guild: z.object({ id: z.number(), name: z.string(), faction: z.number().nullish() }).nullish(),
  server: z.object({ id: z.number(), name: z.string(), region: z.string() }).nullish(),
});
export type WclFightRankingEntry = z.infer<typeof WclFightRankingEntry>;

export const WclFightRankingsPage = z.object({
  page: z.number().int(),
  hasMorePages: z.boolean(),
  count: z.number().int(),
  rankings: list(WclFightRankingEntry),
});

export const WclFightRankings = z.union([WclFightRankingsPage, z.object({ error: z.string() })]);
export type WclFightRankings = z.infer<typeof WclFightRankings>;

/**
 * playerDetails (untyped JSON), modelled from tests/fixtures/fight.json.
 * Only what the composition checks need for now; milestone 3 extends it.
 */
const WclPlayerDetail = z.object({
  id: z.number().int(),
  name: z.string(),
  type: z.string(), // class slug, e.g. "Paladin"
  specs: list(z.object({ spec: z.string(), count: z.number().nullish() })),
});
export const WclPlayerDetails = z.object({
  data: z.object({
    playerDetails: z.object({
      tanks: list(WclPlayerDetail),
      healers: list(WclPlayerDetail),
      dps: list(WclPlayerDetail),
    }),
  }),
});
export type WclPlayerDetails = z.infer<typeof WclPlayerDetails>;
