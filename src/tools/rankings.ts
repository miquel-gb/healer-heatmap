/**
 * pnpm tools rankings --encounter N --difficulty N [--metric speed|execution]
 *   [--filter "6.1.2"] [--top 25] [--region EU] [--max-pages 10] [--save name]
 *
 * Prints the kills the API returns for a composition filter, with links, so
 * they can be compared against the website (same `search=` string).
 */
import { canonicalCompFilter } from "../shared/compFilter";
import { RankingMetric } from "../shared/schema";
import { fetchRankings, reportUrl } from "../server/steps/rankings";
import { clientFromEnv } from "../server/wcl/client";
import { argNumber, argString, formatDuration, requireNumber } from "./args";
import { loadDevVars } from "./env";
import { saveFixture } from "./fixtures";

export function websiteRankingsUrl(p: {
  zoneId?: number;
  encounterId: number;
  difficulty: number;
  metric: string;
  filter: string;
}): string {
  const q = new URLSearchParams({ boss: String(p.encounterId), difficulty: String(p.difficulty), metric: p.metric });
  if (p.filter) q.set("search", p.filter);
  return `https://www.warcraftlogs.com/zone/rankings/${p.zoneId ?? "?"}?${q.toString()}`;
}

export async function rankings(args: string[]): Promise<void> {
  const encounterId = requireNumber(args, "--encounter");
  const difficulty = requireNumber(args, "--difficulty");
  const metric = RankingMetric.parse(argString(args, "--metric") ?? "speed");
  const filter = canonicalCompFilter(argString(args, "--filter") ?? "");
  const top = argNumber(args, "--top") ?? 25;
  const client = clientFromEnv(loadDevVars());
  const res = await fetchRankings(client, {
    encounterId,
    difficulty,
    metric,
    filter,
    top,
    maxPages: argNumber(args, "--max-pages") ?? 10,
    serverRegion: argString(args, "--region"),
  });
  console.log(
    `encounter ${encounterId} · difficulty ${difficulty} · metric ${metric} · filter "${filter || "(none)"}"` +
      ` → ${res.entries.length} kills in ${res.pagesFetched} page(s)${res.exhausted ? " (no more pages)" : ""}`,
  );
  if (res.entries.length < top) console.log(`⚠ fewer than ${top} kills match`);
  console.table(
    res.entries.map((e) => ({
      "#": e.rank,
      guild: e.guild ?? "-",
      server: `${e.server ?? "?"}-${e.region ?? "?"}`,
      time: formatDuration(e.duration),
      date: new Date(e.startTime).toISOString().slice(0, 10),
      healers: e.healers,
      log: reportUrl(e.code, e.fightId),
    })),
  );
  const zoneId = argNumber(args, "--zone");
  console.log(`Website: ${websiteRankingsUrl({ zoneId, encounterId, difficulty, metric, filter })}`);
  const s = client.budget.snapshot();
  if (s) console.log(`Points spent this hour: ${Math.round(s.pointsSpentThisHour * 100) / 100}/${s.limitPerHour}`);
  const save = argString(args, "--save");
  if (save) console.log(`Saved ${saveFixture(save, res)}`);
}
