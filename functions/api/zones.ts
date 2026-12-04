import { BudgetExhaustedError } from "../../src/server/budget";
import { json, numberVar, wclClient, type Env } from "../../src/server/env";
import { getZones } from "../../src/server/zones";

export const onRequestGet: PagesFunction<Env> = async ({ env }) => {
  try {
    const body = await getZones(env.DB, () => wclClient(env), {
      ttlHours: numberVar(env.GAME_META_TTL_HOURS, 24),
    });
    return json(body, { headers: { "Cache-Control": "public, max-age=300" } });
  } catch (err) {
    const status = err instanceof BudgetExhaustedError ? 503 : 502;
    const message = err instanceof Error ? err.message : "error desconocido";
    return json({ error: message }, { status });
  }
};
