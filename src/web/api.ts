import { BossResponse, ZonesResponse, type BossQuery } from "../shared/schema";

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
