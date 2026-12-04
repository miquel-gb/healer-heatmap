import { BossResponse, BudgetResponse, EstimateResponse, ZonesResponse, type BossQuery } from "../shared/schema";

async function getJson(url: string): Promise<unknown> {
  const res = await fetch(url);
  const body = (await res.json().catch(() => ({}))) as { error?: string; issues?: string[] };
  if (!res.ok) throw new Error(body.error ? `${body.error}${body.issues ? `: ${body.issues.join("; ")}` : ""}` : `HTTP ${res.status}`);
  return body;
}

export async function fetchZones(): Promise<ZonesResponse> {
  return ZonesResponse.parse(await getJson("/api/zones"));
}

export type BossParams = Omit<BossQuery, "refresh" | "region"> & { mode: "include" | "exact" };

export async function fetchBoss(p: BossParams, refresh: boolean): Promise<BossResponse> {
  const q = new URLSearchParams({
    encounter: String(p.encounter),
    difficulty: String(p.difficulty),
    metric: p.metric,
    comp: p.comp,
    mode: p.mode,
    top: String(p.top),
  });
  if (refresh) q.set("refresh", "1");
  return BossResponse.parse(await getJson(`/api/boss?${q.toString()}`));
}

function bossSearch(p: Omit<BossParams, "encounter">): URLSearchParams {
  return new URLSearchParams({ difficulty: String(p.difficulty), metric: p.metric, comp: p.comp, mode: p.mode, top: String(p.top) });
}

/** Estimated WCL points of loading each boss with these controls (free: D1 only). */
export async function fetchEstimates(encounters: readonly number[], p: Omit<BossParams, "encounter">): Promise<EstimateResponse["estimates"]> {
  const q = bossSearch(p);
  q.set("encounters", encounters.join(","));
  return EstimateResponse.parse(await getJson(`/api/estimate?${q.toString()}`)).estimates;
}

/** Server's last known WCL points; `check` asks WCL when unknown (~1 point). */
export async function fetchBudget(check = false): Promise<BudgetResponse> {
  return BudgetResponse.parse(await getJson(`/api/budget${check ? "?check=1" : ""}`));
}
