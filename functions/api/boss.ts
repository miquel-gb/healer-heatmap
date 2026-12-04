import { BossQuery } from "../../src/shared/schema";
import { loadBoss } from "../../src/server/boss";
import { BudgetExhaustedError } from "../../src/server/budget";
import { bundledCatalogs } from "../../src/server/catalogs";
import { json, numberVar, wclClient, type Env } from "../../src/server/env";

export const onRequestGet: PagesFunction<Env> = async ({ env, request }) => {
  const params = Object.fromEntries(new URL(request.url).searchParams);
  const q = BossQuery.safeParse(params);
  if (!q.success) {
    return json({ error: "Invalid parameters", issues: q.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`) }, { status: 400 });
  }
  try {
    const body = await loadBoss(
      {
        db: env.DB,
        client: () => wclClient(env),
        catalogs: bundledCatalogs(),
        rankingsTtlHours: numberVar(env.RANKINGS_TTL_HOURS, 3),
        gameMetaTtlHours: numberVar(env.GAME_META_TTL_HOURS, 24),
      },
      q.data,
    );
    // The browser keeps its own copy (IndexedDB, milestone 8): no HTTP caching of a load
    return json(body, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    const status = err instanceof BudgetExhaustedError ? 503 : 502;
    const message = err instanceof Error ? err.message : "unknown error";
    return json({ error: message }, { status });
  }
};
