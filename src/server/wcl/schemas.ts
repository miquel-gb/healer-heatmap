/**
 * Esquemas zod de respuestas crudas de WCL, modelados a partir de
 * tests/fixtures/zones.json y tests/fixtures/classes.json.
 * Permisivos: listas nulas se tratan como vacías y las claves extra se ignoran.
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
