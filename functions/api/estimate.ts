import { z } from "zod";
import { BossQuery } from "../../src/shared/schema";
import { bundledCatalogs } from "../../src/server/catalogs";
import { json, numberVar, type Env } from "../../src/server/env";
import { estimateBoss } from "../../src/server/estimate";

/**
 * GET /api/estimate?encounters=1,2,3&difficulty=…&metric=…&comp=…&mode=…&top=…
 * Estimated WCL points of loading each boss with these settings. D1 only.
 */
export const onRequestGet: PagesFunction<Env> = async ({ env, request }) => {
  const params = Object.fromEntries(new URL(request.url).searchParams);
  const ids = z
    .array(z.coerce.number().int().positive())
    .min(1)
    .max(30)
    .safeParse((params.encounters ?? "").split(",").filter(Boolean));
  if (!ids.success) return json({ error: "Invalid parameters: encounters" }, { status: 400 });
  const queries = ids.data.map((encounter) => BossQuery.safeParse({ ...params, encounter }));
  const bad = queries.find((q) => !q.success);
  if (bad && !bad.success)
    return json({ error: "Invalid parameters", issues: bad.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`) }, { status: 400 });
  const deps = { db: env.DB, catalogs: bundledCatalogs(), rankingsTtlHours: numberVar(env.RANKINGS_TTL_HOURS, 3) };
  // points: a normal load; refreshPoints: "Update" (re-requests the ranking)
  const estimates = await Promise.all(
    queries.map(async (q) => {
      const [load, refresh] = await Promise.all([
        estimateBoss(deps, { ...q.data!, refresh: false }),
        estimateBoss(deps, { ...q.data!, refresh: true }),
      ]);
      return { ...load, refreshPoints: refresh.points };
    }),
  );
  return json({ estimates }, { headers: { "Cache-Control": "no-store" } });
};
