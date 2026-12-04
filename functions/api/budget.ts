import { RATE_LIMIT_ONLY_QUERY } from "../../src/server/wcl/queries";
import { json, wclClient, type Env } from "../../src/server/env";

/**
 * GET /api/budget: the last known WCL points state of this server (free).
 * GET /api/budget?check=1 asks WCL (a minimal query, ~1 point) when the state is unknown.
 */
export const onRequestGet: PagesFunction<Env> = async ({ env, request }) => {
  const client = wclClient(env);
  try {
    if (!client.budget.snapshot() && new URL(request.url).searchParams.get("check") === "1") await client.query(RATE_LIMIT_ONLY_QUERY);
    const s = client.budget.snapshot();
    return json(
      s ? { pointsLeft: Math.round(s.pointsLeft), limitPerHour: s.limitPerHour, resetInS: s.pointsResetIn } : { pointsLeft: null },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : "unknown error" }, { status: 502 });
  }
};
