import { BudgetExhaustedError } from "../../src/server/budget";
import { bundledCatalogs } from "../../src/server/catalogs";
import { json, numberVar, wclClient, type Env } from "../../src/server/env";
import { getZones, healerSpecsFrom } from "../../src/server/zones";

export const onRequestGet: PagesFunction<Env> = async ({ env }) => {
  try {
    const body = await getZones(env.DB, () => wclClient(env), {
      ttlHours: numberVar(env.GAME_META_TTL_HOURS, 24),
    });
    const healerSpecs = healerSpecsFrom(body.classes, bundledCatalogs().cds.spells.map((s) => s.spec));
    return json({ ...body, healerSpecs }, { headers: { "Cache-Control": "public, max-age=300" } });
  } catch (err) {
    const status = err instanceof BudgetExhaustedError ? 503 : 502;
    const message = err instanceof Error ? err.message : "unknown error";
    return json({ error: message }, { status });
  }
};
